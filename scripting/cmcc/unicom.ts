// cmcc / unicom.ts
// 中国联通账号数据查询
//
// - Cookie 能用就直接查; 查不动时用 token_online 换一套新 Cookie 再查一次
// - 续登会换一个新的 token_online, 必须存回去, 下次用新的
// - 接口不签名不加密, 只认 Cookie

import { fetch } from 'scripting'
import { CmccError, type Account, type FlowPart } from './types'

// Keychain: unicom.login.<手机号> = { appId, token, cookie }
const KEYCHAIN_LOGIN = 'unicom.login.'
// BoxJS: 抓取插件存的数组, 每项 { appId, token, cookie }, 手机号取 Cookie 里的 c_mobile
export const BOXJS_UNICOM = 'unicom_login'

const ORIGIN = 'https://m.client.10010.com'
const P_ONLINE = '/mobileService/onLine.htm'
const P_SUMMARY = '/mobileserviceimportant/home/queryUserInfoSeven'
const P_DETAIL = '/servicequerybusiness/operationservice/queryOcsPackageFlowLeftContentRevisedInJune'
const VERSION = 'iphone_c@13.0200'
const UA = `ChinaUnicom4.x/13.2 (com.chinaunicom.mobilebusiness; iOS 18.0) Alamofire/4.7.3 unicom{version:${VERSION}}`

type Cred = { appId: string; token: string; cookie: string }

export const isUnicom = (tel: string) => Keychain.contains(KEYCHAIN_LOGIN + tel)

export async function loadUnicom(tel: string): Promise<Account> {
  const raw = Keychain.get(KEYCHAIN_LOGIN + tel)
  if (!raw) throw new CmccError('no_cred', '未导入登录凭证')
  const cred = JSON.parse(raw) as Cred
  try {
    return await queryAll(tel, cred.cookie)
  } catch (e) {
    if (!(e instanceof CmccError) || e.kind !== 'auth') throw e
    return queryAll(tel, await relogin(tel, cred))
  }
}

// 余额必需; 流量明细失败时只少流量和语音
async function queryAll(tel: string, cookie: string): Promise<Account> {
  const [summary, detail] = await Promise.all([
    call(`${P_SUMMARY}?version=${VERSION}&desmobiel=${tel}&showType=0`, cookie),
    call(P_DETAIL, cookie, 'POST').catch(e => {
      if (e instanceof CmccError && e.kind === 'auth') throw e
      return null
    }),
  ])
  if (summary.code !== 'Y') throw new CmccError('auth', `余额查询返回 ${summary.code}`)
  return buildAccount(tel, summary, detail)
}

async function call(path: string, cookie: string, method = 'GET'): Promise<any> {
  let res: Response
  try {
    res = await fetch(ORIGIN + path, { method, headers: { 'User-Agent': UA, Accept: 'application/json', Cookie: cookie } })
  } catch (e) {
    throw new CmccError('network', `fetch failed: ${(e as Error).message}`)
  }
  if (!res.ok) throw new CmccError('network', `HTTP ${res.status}`)
  const text = await res.text()
  console.log('[unicom]', path.split('?')[0].split('/').pop(), text.slice(0, 40))
  // Cookie 失效时返回纯文本 999999 / 999998
  if (/^\s*99999[89]\s*$/.test(text)) throw new CmccError('auth', `登录失效 [${text.trim()}]`)
  try {
    return JSON.parse(text)
  } catch {
    throw new CmccError('schema', 'response not JSON')
  }
}

/** token_online 换新 Cookie; 新 token 和 Cookie 存回 Keychain */
async function relogin(tel: string, cred: Cred): Promise<string> {
  if (!cred.appId || !cred.token) throw new CmccError('auth', '没有自动续期凭证')
  let res: Response
  try {
    res = await fetch(ORIGIN + P_ONLINE, {
      method: 'POST',
      headers: { 'User-Agent': UA, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `appId=${encodeURIComponent(cred.appId)}&token_online=${encodeURIComponent(cred.token)}&version=${VERSION}`,
    })
  } catch (e) {
    throw new CmccError('network', `fetch failed: ${(e as Error).message}`)
  }
  if (!res.ok) throw new CmccError('network', `HTTP ${res.status}`)
  let out: any
  try {
    out = JSON.parse(await res.text())
  } catch {
    throw new CmccError('auth', '续登失败')
  }
  console.log('[unicom login]', out.code, out.desc ?? out.dsc ?? '')
  if (String(out.code) !== '0') throw new CmccError('auth', `续登失败 [${out.code}]`)

  const cookie = mergeCookies(cred.cookie, res.headers.get('set-cookie') ?? '')
  if (!/(^|; )ecs_token=/.test(cookie)) throw new CmccError('schema', 'login returned no ecs_token')
  const next: Cred = { appId: cred.appId, token: out.token_online || cred.token, cookie }
  Keychain.set(KEYCHAIN_LOGIN + tel, JSON.stringify(next))
  return cookie
}

/** 旧 Cookie 按名字覆盖上新下发的值; Set-Cookie 可能被合成一行, 按「, 名字=」切开 */
function mergeCookies(old: string, setCookie: string): string {
  const jar = new Map<string, string>()
  for (const part of old.split(';')) {
    const i = part.indexOf('=')
    if (i > 0) jar.set(part.slice(0, i).trim(), part.slice(i + 1).trim())
  }
  for (const line of setCookie.split(/,\s*(?=[^;,\s=]+=)/)) {
    const pair = line.split(';')[0]
    const i = pair.indexOf('=')
    if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim())
  }
  return [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
}

// ────────────────────────────────────────────────────────────
// 解析
// ────────────────────────────────────────────────────────────
function num(v: unknown): number | undefined {
  const n = parseFloat(String(v))
  return Number.isNaN(n) ? undefined : n
}

function buildAccount(tel: string, summary: any, detail: any): Account {
  const items: any[] = summary?.data?.dataList ?? []
  const item = (type: string) => items.find(x => x.type === type)
  const balance = num(item('fee')?.number)
  if (balance === undefined) throw new CmccError('schema', 'missing balance')

  // flowSumList 的 flowtype: "1" 通用, "2" 定向 (专属流量); 单位 MB
  const part = (type: string): FlowPart | undefined => {
    const f = (detail?.flowSumList ?? []).find((x: any) => String(x.flowtype) === type)
    const used = num(f?.xusedvalue), remain = num(f?.xcanusevalue)
    if (used === undefined || remain === undefined) return undefined
    return { totalMB: used + remain, usedMB: used, remainMB: remain }
  }

  const v = (detail?.resources ?? []).find((x: any) => String(x.type).toLowerCase() === 'voice')
  const vRemain = num(v?.remainResource), vUsed = num(v?.userResource)

  return {
    balance,
    general: part('1'),
    targeted: part('2'),
    voice: vRemain !== undefined && vUsed !== undefined ? { total: vRemain + vUsed, used: vUsed, remain: vRemain } : undefined,
    points: num(item('point')?.number),
    phoneTail: tel.slice(-4),
    stale: false,
    fetchedAt: Date.now(),
  }
}

// ────────────────────────────────────────────────────────────
// 导入 / 删除 — 供 api.ts 调用
// ────────────────────────────────────────────────────────────
/** BoxJS 里的值 → 手机号和凭证; 手机号取 Cookie 里的 c_mobile */
export function saveUnicom(items: unknown[]): string[] {
  const tels: string[] = []
  for (const it of items) {
    const c = (typeof it === 'string' ? JSON.parse(it) : it) as Cred
    const tel = c?.cookie?.match(/(?:^|;\s*)c_mobile=(1\d{10})/)?.[1]
    if (!tel) throw new CmccError('schema', 'BoxJS 里的联通凭证格式不对')
    // 只抓到余额查询的 Cookie 时没有 appId / token: 能查, 过期后不能自动续期
    Keychain.set(KEYCHAIN_LOGIN + tel, JSON.stringify({ appId: c.appId ?? '', token: c.token ?? '', cookie: c.cookie }))
    tels.push(tel)
  }
  return tels
}

export const removeUnicom = (tel: string) => Keychain.remove(KEYCHAIN_LOGIN + tel)
