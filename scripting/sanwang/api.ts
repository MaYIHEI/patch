// sanwang / api.ts
// 账号数据查询 (中国移动; 联通见 unicom.ts)
//
// 职责:
// - 从 BoxJS 导入登录凭证 (一次性), 存进 Keychain
// - 每次刷新: 用凭证续登拿新会话 → 查话费 / 流量 / 积分
// - 5 分钟内复用缓存, 网络故障降级到缓存
// - 错误分类: no_cred / auth / network / schema

import { fetch } from 'scripting'
import { _h, _e, _d, _n, _c, _s } from './crypto'
import { record, clearHistory } from './history'
import { setName } from './settings'

// DOM 的 Storage class 类型与 Scripting 全局 Storage 冲突，手动 cast
const AppStorage = Storage as unknown as {
  get<T = unknown>(key: string): T | null
  set(key: string, value: unknown): void
  remove(key: string): void
}

// ────────────────────────────────────────────────────────────
// 配置常量
// ────────────────────────────────────────────────────────────
// 多账号: 按手机号分开存, 小组件参数填尾号选账号
const KEYCHAIN_ACCOUNTS = 'cmcc.accounts'   // 已导入的手机号列表 (JSON)
const KEYCHAIN_LOGIN = 'cmcc.login.'        // + 手机号: 登录信封 (查询信封由它合成)
const KEYCHAIN_SESSION = 'cmcc.session.'    // + 手机号: 会话 cookie, 失效才重新续登
const KEYCHAIN_PATH = 'cmcc.loginPath.'     // + 手机号: 续登路径, 没存用 P_LOGIN (不放进信封, 信封整份签名)
const LEGACY_LOGIN = 'cmcc.login'           // 0.2.0 及以前的单账号凭证, 首次读取时迁移

// 与 paperclip 签到脚本的 BoxJS 键一致
const BOXJS_LOGIN = 'cmcc_login'
const BOXJS_PATH = 'cmcc_login_path'   // {手机号: 续登路径}, 一键登录抓到的信封只能走 uamonekeylogin

const CACHE_KEY = 'cmcc.last_response.'    // + 手机号
const CACHE_TTL_MS = 5 * 60 * 1000   // 5 分钟内复用缓存
const STALE_OK_MS = 6 * 60 * 60 * 1000   // 6 小时内网络故障可降级到缓存 (带 ⚠ 标记)

const HOST_LOGIN = 'client.app.coc.10086.cn'
const HOST_BIZ = 'clientaccess.10086.cn'
const P_LOGIN = '/biz-orange/LN/uamrandcodelogin/autoLogin'
const P_FEE = '/biz-orange/BN/payFeesQuery/getPayFeesQueryInfo'
const P_REMAIN = '/biz-orange/BH/newPlanRemainQry/getNewPlanRemainQry'
const P_POINTS = '/biz-orange/BN/scoreQueryService/getScoreQuery'
const P_USER = '/biz-orange/BN/userInformationService/getUserInformation'
const P_ACCOUNT = '/biz-orange/BH/accoutQry/getAccoutInfo'   // 账本: 实时余额 (含欠费) / 本月消费
// 运行时还原的常量串: [UA, SG, L1, L2, L3, B1, B2, B3]
const [UA, SG, L1, L2, L3, B1, B2, B3] = _s('9/2DpUlEAS3F4YfsETNIcoqwutOxaXYQMtip07l+RVdmg6Ta8wldDC3B58zzDzZXba/2/pm9W3AScuH2k6REfgAs5fmPqEBmFizW6o+vLHMyLj7ayq6MZiwnOeWhp6Q9Riwcm+CqmB5gO3CWy7iQbQ4zEB3ryM+FSEsZAsjDortlHwgK4e6YuG14I3fU46K1HWEQPAuOyJqwVlgfZfjCxqFCW2Fxnrfe/B81UHSQsdb1HQsi').split('\n')

export * from './types'
import { CmccError, type Account, type Carrier, type FlowPart, type LedgerItem } from './types'
import { isUnicom, loadUnicom, saveUnicom, removeUnicom, BOXJS_UNICOM } from './unicom'
import { isTelecom, loadTelecom, addTelecom, removeTelecom } from './telecom'
export { telecomRaw } from './telecom'

// ────────────────────────────────────────────────────────────
// 主入口
// ────────────────────────────────────────────────────────────
/** 每个号最近一次查询的错误, 查成功或缓存还新时没有; 用旧缓存顶上时原因也在这里 */
export const lastError = new Map<string, Error>()

/**
 * selector: 手机号或尾号; 空则取第一个账号
 * limit: 最多等几毫秒. 小组件约 15 秒没画面会被系统判超时, 到时间就先用缓存; App 里不限
 */
export async function loadAccount(selector?: string, limit?: number): Promise<Account> {
  const tels = listAccounts()
  if (tels.length === 0) throw new CmccError('no_cred', '未导入登录凭证')
  const want = selector?.trim()
  const tel = want ? tels.find(t => t.endsWith(want)) : tels[0]
  if (!tel) throw new CmccError('no_cred', `没有尾号 ${want} 的账号`)

  lastError.delete(tel)
  const cached = readCache(tel)
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return { ...cached, stale: false }

  try {
    const job = (isTelecom(tel) ? loadTelecom(tel) : isUnicom(tel) ? loadUnicom(tel) : loadCmcc(tel)).then(account => {
      writeCache(tel, account)
      record(tel, account)
      return account
    })
    return await (limit ? Promise.race([job, timeout(limit)]) : job)
  } catch (err) {
    lastError.set(tel, err as Error)
    if (cached && Date.now() - cached.fetchedAt < STALE_OK_MS) return { ...cached, stale: true }
    throw err
  }
}

const timeout = (ms: number) => new Promise<never>((_, no) => setTimeout(() => no(new CmccError('network', '查询超时')), ms))

/** 按导入的凭证认运营商 */
export const carrierOf = (tel: string): Carrier => (isTelecom(tel) ? 'telecom' : isUnicom(tel) ? 'unicom' : 'cmcc')

async function loadCmcc(tel: string): Promise<Account> {
  const login = Keychain.get(KEYCHAIN_LOGIN + tel)!
  return withSession(tel, login, cookie => queryAll(cookie, queryFromLogin(login)))
}

// 先用上次的会话查; 查不动 (过期 / 被踢) 再续登重试一次
async function withSession<T>(tel: string, login: string, fn: (cookie: string) => Promise<T>): Promise<T> {
  const saved = Keychain.get(KEYCHAIN_SESSION + tel)
  try {
    return await fn(saved ?? await renewSession(login, tel))
  } catch (e) {
    if (!saved) throw e
    return fn(await renewSession(login, tel))
  }
}

/** 诊断: 话费接口完整返回 (只有金额字段, 不含个人信息), 跳过缓存实时查询 */
export async function feeRaw(tel: string): Promise<string> {
  const login = Keychain.get(KEYCHAIN_LOGIN + tel)
  if (!login) throw new CmccError('no_cred', '未导入登录凭证')
  const query = queryFromLogin(login)
  return JSON.stringify(await withSession(tel, login, cookie => bizCall(P_FEE, query, cookie)), null, 1)
}

// 话费 / 流量必需; 积分 / 用户信息失败不影响主流程
async function queryAll(cookie: string, query: string): Promise<Account> {
  const [fee, ledger, remain, points, user] = await Promise.all([
    bizCall(P_FEE, query, cookie),
    bizCall(P_ACCOUNT, ledgerQuery(query), cookie).catch(() => null),
    bizCall(P_REMAIN, query, cookie),
    bizCall(P_POINTS, query, cookie).catch(() => null),
    bizCall(P_USER, query, cookie).catch(() => null),
  ])
  return buildAccount(fee, ledger, remain, points, user, query)
}

// 账本查询的 reqBody 多了起止月份, 查本月
function ledgerQuery(query: string): string {
  const q = JSON.parse(query)
  const d = new Date()
  const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  return JSON.stringify({ ...q, reqBody: { ...q.reqBody, beginMonth: month, endMonth: month } })
}

// ────────────────────────────────────────────────────────────
// 网络层
// ────────────────────────────────────────────────────────────
type Rsp = { retCode?: string; retDesc?: string; rspBody?: any }

function signedHeaders(host: string, path: string, J: string, sid: string, qen: string): Record<string, string> {
  const t = String(Date.now()), n = _n()
  const xk = JSON.parse(J).xk || ''
  const xtoken = _e(xk + '_' + path + '_' + t + '_' + n, B1, B3)
  return {
    'Content-Type': 'application/Json',
    'User-Agent': UA,
    'x-qen': qen,
    'x-time': t,
    'x-nonce': n,
    'xs': _h('https://' + host + path + '_' + J + '_' + SG),
    'x-token': xtoken,
    'x-sign': _h(xtoken + '_' + t + '_' + n + '_' + sid),
  }
}

async function post(url: string, headers: Record<string, string>, body: string): Promise<Response> {
  try {
    return await fetch(url, { method: 'POST', headers, body })
  } catch (e) {
    throw new CmccError('network', `fetch failed: ${(e as Error).message}`)
  }
}

function parseRsp(text: string, key: string, iv: string): Rsp {
  try {
    return JSON.parse(_d(text, key, iv)) as Rsp
  } catch {
    throw new CmccError('schema', 'response not decodable')
  }
}

/** 静默换取会话 cookie (JSESSIONID / UID / ticketID) */
async function renewSession(login: string, tel: string): Promise<string> {
  // 每次重新生成, 旧值几天后失效
  const lo = JSON.parse(login)
  lo.reqBody = { ...lo.reqBody, cellNum: _c(lo.tel), sysTime: String(Math.floor(Date.now() / 1000)) }
  const J = JSON.stringify(lo)
  // 自带一个随机会话串并按它签名, 否则服务端按系统回带的旧会话验签会报 950102
  const sid = [8, 4, 4, 4, 12].map(n => Array.from({ length: n }, () => ((Math.random() * 16) | 0).toString(16)).join('')).join('-')
  const path = Keychain.get(KEYCHAIN_PATH + tel) || P_LOGIN
  const headers = { ...signedHeaders(HOST_LOGIN, path, J, sid, '14'), 'Cookie': 'JSESSIONID=' + sid }
  const res = await post('https://' + HOST_LOGIN + path, headers, _e(J, L1, L3))
  if (!res.ok) throw new CmccError('network', `HTTP ${res.status}`)
  const out = parseRsp(await res.text(), L2, L3)
  console.log('[cmcc login]', out.retCode, out.retDesc)
  // 214100: 风控要求验证, 需要在中国移动 App 里完成, 不是凭证失效
  if (out.retCode === '214100') throw new CmccError('risk', `${out.retDesc ?? ''} [214100]`)
  if (out.retCode !== '000000') throw new CmccError('auth', `${out.retDesc ?? ''} [${out.retCode}]`)

  // 服务端把三个 cookie 合在一个 Set-Cookie 头里, 按名字逐个取
  const raw = res.headers.get('set-cookie') ?? ''
  const cookie = ['JSESSIONID', 'UID', 'ticketID']
    .map(name => {
      const v = raw.match(new RegExp(name + '=([^;,\\s]+)'))?.[1]
      return v ? `${name}=${v}` : ''
    })
    .filter(Boolean)
    .join('; ')
  if (!cookie.includes('JSESSIONID')) throw new CmccError('schema', 'login returned no session')
  Keychain.set(KEYCHAIN_SESSION + tel, cookie)
  return cookie
}

// 所有查询共用一份信封: 登录信封的顶层字段 + reqBody {cellNum}
function queryFromLogin(login: string): string {
  const lo = JSON.parse(login)
  return JSON.stringify({ ...lo, reqBody: { cellNum: lo.tel } })
}

async function bizCall(path: string, J: string, cookie: string): Promise<any> {
  const sid = cookie.match(/JSESSIONID=([^;]+)/)?.[1] ?? ''
  const headers = { ...signedHeaders(HOST_BIZ, path, J, sid, '2'), 'Cookie': cookie }
  const res = await post('https://' + HOST_BIZ + path, headers, _e(J, B1, B3))
  if (!res.ok) throw new CmccError('network', `HTTP ${res.status}`)
  const out = parseRsp(await res.text(), B2, B3)
  console.log('[cmcc biz]', path.split('/').pop(), out.retCode, out.retDesc)
  if (out.retCode === '410000') throw new CmccError('auth', '会话失效')
  if (out.retCode !== '000000' || !out.rspBody) throw new CmccError('schema', `${out.retDesc ?? ''} [${out.retCode}]`)
  return out.rspBody
}

// ────────────────────────────────────────────────────────────
// 解析层
// ────────────────────────────────────────────────────────────
// unit: "03" = MB, "04" = GB
function toMB(v: string | undefined, unit: string | undefined): number {
  const n = parseFloat(v ?? '0') || 0
  return unit === '04' ? n * 1024 : n
}

/** 185935 → "181.58G", 512 → "512M" */
export function formatFlow(mb: number): string {
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)}G`
  return `${Number(mb.toFixed(1))}M`
}

// 品牌码: "03" "09" 已对照套餐名确认 (都是动感地带), 其余按中国移动通用编码; 未知代码不显示
const BRANDS: Record<string, string> = { '01': '全球通', '02': '神州行', '03': '动感地带', '09': '动感地带' }

function num(v: unknown): number | undefined {
  const n = parseFloat(String(v))
  return Number.isNaN(n) ? undefined : n
}

// "5年3个月" / "8个月" → 5.25 / 0.67
function parseNetYears(v: unknown): number | undefined {
  const m = String(v ?? '').match(/^(?:(\d+)年)?(?:(\d+)个月)?$/)
  if (!m || (!m[1] && !m[2])) return undefined
  return Number(m[1] ?? 0) + Number(m[2] ?? 0) / 12
}

function buildAccount(fee: any, ledger: any, remain: any, points: any, user: any, query: string): Account {
  // 余额 / 本月消费优先取账本: 欠费号在话费接口里 balance / payAmount 都是 0, 账本里才是真实的负数和消费
  const book = ledger?.accoutQryInfoHis?.[0]
  const balance = num(book?.allThisMonthBill) ?? num(fee?.balance)
  if (balance === undefined) throw new CmccError('schema', 'missing balance')

  // flowtype "0" = 通用, "1" = 定向
  const flows: any[] = remain?.newPlanRemainQryRes?.planRemianFlowListRes?.planRemianFlowRes ?? []
  const part = (type: string): FlowPart | undefined => {
    const f = flows.find(x => x.flowtype === type)
    if (!f) return undefined
    return {
      totalMB: toMB(f.flowSumNum, f.unit),
      usedMB: toMB(f.flowUsdNum, f.unit),
      remainMB: toMB(f.flowRemainNum, f.unit),
    }
  }

  const v = remain?.newPlanRemainQryRes?.planRemianVoiceListRes?.planRemianVoiceInfoRes?.[0]

  const tel = String(JSON.parse(query).tel ?? '')
  const u = user?.userInfo
  return {
    balance,
    monthFee: num(book?.allThisMonthOutBill) ?? num(fee?.payAmount),
    general: part('0'),
    targeted: part('1'),
    voice: v ? {
      total: num(v.voiceSumNum) ?? 0,
      used: num(v.voiceUsdNum) ?? 0,
      remain: num(v.voiceRemainNum) ?? 0,
    } : undefined,
    points: num(points?.pointValue),
    user: u ? {
      brand: BRANDS[u.userBrand],
      starLevel: num(u.starLevel),
      starScore: num(u.starScore),
      channel: u.userChannel || undefined,
      netYears: parseNetYears(u.userAge),
    } : undefined,
    ledger: parseLedger(book),
    phoneTail: tel.slice(-4),
    stale: false,
    fetchedAt: Date.now(),
  }
}

// 账本每个账户下有一个扣费数组 (元素带 expendNum / expendName / expendTime), 字段名没有抓到稳定样本, 按元素形状找
function parseLedger(book: any): LedgerItem[] | undefined {
  const items: LedgerItem[] = []
  for (const acc of book?.accoutQryInfo ?? []) {
    for (const v of Object.values(acc ?? {})) {
      if (!Array.isArray(v) || v[0]?.expendNum === undefined) continue
      for (const x of v) {
        const amount = num(x.expendNum)
        const m = String(x.expendTime ?? '').match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/)
        if (amount === undefined || !m) continue
        items.push({ name: String(x.expendName ?? ''), amount, time: new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() })
      }
    }
  }
  return items.length ? items.sort((a, b) => b.time - a.time) : undefined
}

// ────────────────────────────────────────────────────────────
// 缓存层 — Storage (NSUserDefaults 底层, 不进 iCloud, 不同步)
// 只存查询结果, 不存凭证
// ────────────────────────────────────────────────────────────
export function readCache(tel: string): Account | null {
  try {
    const s = AppStorage.get<string>(CACHE_KEY + tel)
    return s ? JSON.parse(s) as Account : null
  } catch {
    return null
  }
}

function writeCache(tel: string, account: Account): void {
  try {
    AppStorage.set(CACHE_KEY + tel, JSON.stringify(account))
  } catch {
    // 缓存写失败不影响主流程
  }
}

// ────────────────────────────────────────────────────────────
// 配置写入 — 供配置脚本 (index.tsx) 调用
// ────────────────────────────────────────────────────────────
async function readBoxJS(host: string, key: string): Promise<string> {
  let res: Response
  try {
    res = await fetch(`https://${host}/query/data/${key}`)
  } catch (e) {
    throw new CmccError('network', `连不上 BoxJS (${host}), 确认 Loon 已开启: ${(e as Error).message}`)
  }
  if (!res.ok) throw new CmccError('network', `BoxJS HTTP ${res.status}`)
  const json = await res.json() as { val?: string }
  if (!json.val) throw new CmccError('no_cred', `BoxJS 里没有 ${key}`)
  return json.val
}

/** 已导入的手机号, 按导入顺序 */
export function listAccounts(): string[] {
  const raw = Keychain.get(KEYCHAIN_ACCOUNTS)
  if (raw) return JSON.parse(raw) as string[]
  const legacy = Keychain.get(LEGACY_LOGIN)
  if (!legacy) return []
  const tel = String(JSON.parse(legacy).tel)
  Keychain.set(KEYCHAIN_LOGIN + tel, legacy)
  Keychain.set(KEYCHAIN_ACCOUNTS, JSON.stringify([tel]))
  Keychain.remove(LEGACY_LOGIN)
  Keychain.remove('cmcc.session')
  return [tel]
}

/** 保存拖动后的账号顺序 */
export function setAccountOrder(tels: string[]): void {
  Keychain.set(KEYCHAIN_ACCOUNTS, JSON.stringify(tels))
}

// BoxJS 里没有这个键时当作 0 个号, 其他错误照常抛出
const orNone = (e: unknown): string[] => {
  if (e instanceof CmccError && e.kind === 'no_cred') return []
  throw e
}

/**
 * 导入 BoxJS 里的全部移动号和联通号; 同号覆盖, 新号追加. 返回导入的手机号
 * cmcc_login 是登录信封数组 (paperclip r5 起); 旧版是单个信封. unicom_login 见 unicom.ts
 */
export async function importFromBoxJS(host: string): Promise<string[]> {
  const paths = await readBoxJS(host, BOXJS_PATH).then(JSON.parse, e => (orNone(e), {})) as Record<string, string>
  const cmcc = await readBoxJS(host, BOXJS_LOGIN).then(raw => importCmcc(raw, paths), orNone)
  const unicom = await readBoxJS(host, BOXJS_UNICOM).then(raw => saveUnicom(JSON.parse(raw)), orNone)
  const imported = [...cmcc, ...unicom]
  if (!imported.length) throw new CmccError('no_cred', 'BoxJS 里没有中国移动或中国联通的 Cookie, 先打开对应 App 让插件抓取')
  const tels = listAccounts()
  for (const tel of imported) {
    if (!tels.includes(tel)) tels.push(tel)
    AppStorage.remove(CACHE_KEY + tel)
  }
  Keychain.set(KEYCHAIN_ACCOUNTS, JSON.stringify(tels))
  return imported
}

/** 电信: 手机号 + 服务密码, 登录成功才加入账号列表 */
export async function addTelecomAccount(tel: string, password: string, device: string): Promise<void> {
  await addTelecom(tel, password, device)
  const tels = listAccounts()
  if (!tels.includes(tel)) Keychain.set(KEYCHAIN_ACCOUNTS, JSON.stringify([...tels, tel]))
  AppStorage.remove(CACHE_KEY + tel)
}

function importCmcc(raw: string, paths: Record<string, string>): string[] {
  const parsed = JSON.parse(raw)
  const logins: string[] = Array.isArray(parsed) ? parsed : [raw]
  return logins.map(login => {
    const { xk, tel } = JSON.parse(login)
    if (!xk || !tel) throw new CmccError('schema', 'BoxJS 里的凭证格式不对')
    Keychain.set(KEYCHAIN_LOGIN + tel, login)
    Keychain.remove(KEYCHAIN_SESSION + tel)
    const path = paths[String(tel)]
    if (path) Keychain.set(KEYCHAIN_PATH + tel, path)
    else Keychain.remove(KEYCHAIN_PATH + tel)
    return tel
  })
}

export async function removeAccount(tel: string): Promise<void> {
  Keychain.set(KEYCHAIN_ACCOUNTS, JSON.stringify(listAccounts().filter(t => t !== tel)))
  Keychain.remove(KEYCHAIN_LOGIN + tel)
  Keychain.remove(KEYCHAIN_SESSION + tel)
  Keychain.remove(KEYCHAIN_PATH + tel)
  removeUnicom(tel)
  removeTelecom(tel)
  AppStorage.remove(CACHE_KEY + tel)
  clearHistory(tel)
  setName(tel, '')
}

/** 清掉所有账号的查询缓存, 下次刷新实时查询 */
export function clearCache(): void {
  for (const tel of listAccounts()) AppStorage.remove(CACHE_KEY + tel)
}
