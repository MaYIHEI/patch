// sanwang / telecom.ts
// 中国电信账号数据查询
//
// - 电信 App 禁止抓包, 改用手机号 + 服务密码登录营业厅接口, 拿 token 查询
// - token 能用就直接查; 查不动时用服务密码重新登录一次再查
// - 密码只在用户本机 Keychain, 只发往电信自己的登录接口

import { fetch } from 'scripting'
import { CmccError, type Account, type FlowPart, type LedgerItem } from './types'

// Keychain: telecom.login.<手机号> = { password, device, token, provinceCode, cityCode }
// device: 用户做过短信授权的「信任设备」ID, 没授权的新设备用密码登录会报 3006. 授权流程见 telecom_auth.tsx
const KEYCHAIN_LOGIN = 'telecom.login.'

const URL_LOGIN = 'https://appgologin.189.cn:9031/login/client/userLoginNormal'
const URL_QUERY = 'https://appfuwu.189.cn:9021/query/'
const CLIENT_TYPE = '#12.2.0#channel50#iPhone 14 Pro#'
const HEAD = { shopId: '20002', source: '110003', sourcePassword: 'Sid98s' }
// 营业厅 App 登录用的 RSA 公钥 (公开), e = 65537
const RSA_N = BigInt('0xc190b4f5e53855833ebf34e97ab3c18d3e87dd5b359b0a45a791a026eced8b8e43351fb74cbf3922a9dc54d368da9864472d7fd934c0971e73dc5bfb0386214204dd7ca85bf2f20e9561bf50b6ba08d3d7b5efab3e642b62bfb85b8a7d9c0938fdf625299c4968666d7d9701f2a3af6ee543223cca6ad3f5ca04ef2562137f83')

const FLUX_FIELDS = { queryFlag: '0', accessAuth: '1' }

type Cred = { password: string; device?: string; token?: string; provinceCode?: string; cityCode?: string }

export const isTelecom = (tel: string) => Keychain.contains(KEYCHAIN_LOGIN + tel)

export function removeTelecom(tel: string): void {
  Keychain.remove(KEYCHAIN_LOGIN + tel)
}

/** 添加电信号: 先登录一次验证密码, 成功才保存 */
export async function addTelecom(tel: string, password: string, device: string): Promise<void> {
  if (!/^1\d{10}$/.test(tel)) throw new CmccError('schema', '手机号格式不对')
  if (!password) throw new CmccError('schema', '服务密码为空')
  if (!device) throw new CmccError('schema', '设备 ID 为空')
  await login(tel, { password, device })
}

export async function loadTelecom(tel: string): Promise<Account> {
  const data = await queryData(tel)
  // 套餐名在流量包接口里; 查不到不影响主数据
  const cred = JSON.parse(Keychain.get(KEYCHAIN_LOGIN + tel)!) as Cred
  const pkg = await query(tel, cred, 'userFluxPackage', FLUX_FIELDS).catch(() => null)
  return buildAccount(tel, data, pkg)
}

/** 诊断: 已知三个查询接口返回的全部字段路径和值, 用来找积分、网龄这类还没接上的数据 */
export async function telecomRaw(tel: string): Promise<string> {
  const lines: string[] = []
  const walk = (x: unknown, path: string): void => {
    if (Array.isArray(x)) return x.forEach((v, i) => walk(v, `${path}[${i}]`))
    if (x && typeof x === 'object') return Object.entries(x).forEach(([k, v]) => walk(v, path ? `${path}.${k}` : k))
    lines.push(`${path} = ${String(x).slice(0, 40)}`)
  }
  lines.push('【qryImportantData 主查询】')
  walk(await queryData(tel), '')
  const cred = JSON.parse(Keychain.get(KEYCHAIN_LOGIN + tel)!) as Cred
  const d = new Date()
  const extra: [string, Record<string, string>][] = [
    ['userFluxPackage 流量包明细', FLUX_FIELDS],
    ['qryShareUsage 共享用量', { billingCycle: `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}` }],
  ]
  for (const [title, fields] of extra) {
    lines.push('', `【${title}】`)
    const code = title.split(' ')[0]
    walk((await query(tel, cred, code, fields).catch(e => `失败: ${(e as Error).message}`)) ?? '没有数据 (返回码不是 0000)', '')
  }
  return lines.join('\n')
}

async function queryData(tel: string): Promise<any> {
  const raw = Keychain.get(KEYCHAIN_LOGIN + tel)
  if (!raw) throw new CmccError('no_cred', '未添加服务密码')
  const cred = JSON.parse(raw) as Cred
  if (cred.token) {
    const data = await query(tel, cred)
    if (data) return data
  }
  const data = await query(tel, await login(tel, cred))
  if (!data) throw new CmccError('auth', '登录后查询仍失败')
  return data
}

/** token 失效时返回 null; code 是接口名, 默认主查询 */
async function query(tel: string, cred: Cred, code = 'qryImportantData', fields?: Record<string, string>): Promise<any> {
  const fieldData = fields ?? { provinceCode: cred.provinceCode ?? '', cityCode: cred.cityCode ?? '', shopId: HEAD.shopId, isChinatelecom: '0' }
  const res = await post(URL_QUERY + code, {
    content: { fieldData: { ...fieldData, account: shift(tel) }, attach: 'test' },
    headerInfos: { code, clientType: CLIENT_TYPE, timestamp: stamp(), ...HEAD, userLoginName: shift(tel), token: cred.token },
  })
  const r = res?.responseData
  return r?.resultCode === '0000' && r?.data ? r.data : null
}

/** 用服务密码登录, 新 token 存回 Keychain */
async function login(tel: string, cred: Cred): Promise<Cred> {
  const ts = stamp().slice(0, 12) + '00'
  const device = cred.device
  if (!device) throw new CmccError('auth', '电信登录失败: 这个号还没授权设备, 请重新添加')
  const res = await post(URL_LOGIN, {
    content: {
      fieldData: {
        accountType: '',
        authentication: shift(cred.password),
        deviceUid: `3${tel}`,
        androidId: shift(device),
        isChinatelecom: '0',
        loginAuthCipherAsymmertric: rsa(`iPhone 14 15.4.0${device.slice(0, 12)}${tel}${ts}${cred.password}0$$$0.`),
        loginType: '4',
        phoneNum: shift(tel),
        systemVersion: '15.4.0',
      },
      attach: 'iPhone',
    },
    headerInfos: { code: 'userLoginNormal', clientType: CLIENT_TYPE, timestamp: ts, ...HEAD, userLoginName: shift(tel) },
  })
  const r = res?.responseData
  const ok = r?.data?.loginSuccessResult
  if (r?.resultCode !== '0000' || !ok?.token) {
    const why = [r?.resultCode, r?.resultDesc].filter(Boolean).join(' ') || JSON.stringify(res).slice(0, 120)
    if (r?.resultCode === '3006') throw new CmccError('auth', `电信登录失败: ${why} (设备 ID 没授权或已失效, 请重新添加这个号)`)
    throw new CmccError('auth', `电信登录失败: ${why}`)
  }
  const next: Cred = { password: cred.password, device, token: String(ok.token), provinceCode: String(ok.provinceCode ?? ''), cityCode: String(ok.cityCode ?? '') }
  Keychain.set(KEYCHAIN_LOGIN + tel, JSON.stringify(next))
  return next
}

export async function post(url: string, body: unknown, headers: Record<string, string> = {}): Promise<any> {
  let res: Response
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8', ...headers }, body: JSON.stringify(body) })
  } catch (e) {
    throw new CmccError('network', String(e))
  }
  const text = await res.text()
  console.log('[telecom]', url.split('/').pop(), res.status, text.slice(0, 60))
  if (!res.ok) throw new CmccError('network', `HTTP ${res.status}`)
  try {
    return JSON.parse(text)
  } catch {
    throw new CmccError('schema', '电信接口返回的不是 JSON')
  }
}

// ────────────────────────────────────────────────────────────
// 解析: 余额单位元, 流量 KB, 语音分钟
// ────────────────────────────────────────────────────────────
function buildAccount(tel: string, d: any, pkg: any): Account {
  const idx = d?.balanceInfo?.indexBalanceDataInfo
  const balance = num(idx?.balance)
  if (balance === undefined) throw new CmccError('schema', 'missing balance')
  const arrear = num(idx?.arrear) ?? 0
  const part = (f: any): FlowPart | undefined => {
    const used = num(f?.used), remain = num(f?.balance)
    if (used === undefined || remain === undefined || used + remain <= 0) return undefined
    return { totalMB: (used + remain) / 1024, usedMB: used / 1024, remainMB: remain / 1024 }
  }
  // 「星卡（39元日租版）」只留「星卡」, 小组件放不下全名
  const brand = String(pkg?.mainProductOFFInfo?.productOFFName ?? '').replace(/[（(].*$/, '').trim()
  const v = d?.voiceInfo?.voiceDataInfo
  const vUsed = num(v?.used), vRemain = num(v?.balance)
  const vTotal = num(v?.total) || (vUsed ?? 0) + (vRemain ?? 0)
  return {
    balance: balance >= 0 && arrear > 0 ? balance - arrear : balance,
    monthFee: num(d?.balanceInfo?.phoneBillRegion?.subTitleHh),
    general: part(d?.flowInfo?.commonFlow),
    targeted: part(d?.flowInfo?.specialAmount),
    voice: vTotal > 0 && vUsed !== undefined && vRemain !== undefined ? { total: vTotal, used: vUsed, remain: vRemain } : undefined,
    points: num(d?.integralInfo?.integral),
    user: brand ? { brand } : undefined,
    ledger: parseFees(d?.balanceInfo?.phoneBillBars),
    phoneTail: tel.slice(-4),
    stale: false,
    fetchedAt: Date.now(),
  }
}

/** 本月费用明细; 没有扣费时间, 记成本月 1 号, 金额大的在前 */
function parseFees(bars: any): LedgerItem[] | undefined {
  const d = new Date()
  const time = new Date(d.getFullYear(), d.getMonth(), 1).getTime()
  const items: LedgerItem[] = (Array.isArray(bars) ? bars : [])
    .map((b: any) => ({ name: String(b?.title ?? ''), amount: num(b?.barRightSubTitle) ?? 0, time }))
    .filter((x: LedgerItem) => x.name && x.amount)
  return items.length ? items.sort((a, b) => b.amount - a.amount) : undefined
}

function num(v: unknown): number | undefined {
  const n = parseFloat(String(v ?? ''))
  return Number.isFinite(n) ? n : undefined
}

/** 电信接口里手机号和密码的简单变换: 每个字符编码 +2 */
export const shift = (s: string) => [...s].map(c => String.fromCharCode(c.charCodeAt(0) + 2)).join('')

/** 北京时间 yyyyMMddHHmmss */
export function stamp(): string {
  const d = new Date(Date.now() + 8 * 3600e3)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`
}

/** RSA PKCS#1 v1.5 公钥加密, 输出 base64 */
export function rsa(text: string): string {
  const msg = [...text].map(c => c.charCodeAt(0))
  if (msg.some(c => c > 0x7e)) throw new CmccError('schema', '服务密码只能是数字或英文字符')
  const k = 128
  if (msg.length > k - 11) throw new CmccError('schema', '服务密码太长')
  const block = [0, 2]
  while (block.length < k - msg.length - 1) block.push(1 + Math.floor(Math.random() * 255))
  block.push(0, ...msg)
  let m = BigInt('0x' + block.map(b => b.toString(16).padStart(2, '0')).join(''))
  let r = 1n, e = 65537n
  while (e > 0n) {
    if (e & 1n) r = (r * m) % RSA_N
    m = (m * m) % RSA_N
    e >>= 1n
  }
  return base64(r.toString(16).padStart(k * 2, '0').match(/../g)!.map(h => parseInt(h, 16)))
}

export function base64(bytes: number[]): string {
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0)
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=')
  }
  return out
}
