// 直接问京东、拼多多, 不开网页. 发的是官方页面自己发的请求, 只用来看
// - 京东: 官方页面没有签名时也照样发, 这里就不带签名. 京东不给时由 shops.ts 退回官方页面
// - 拼多多: 登录后官方服务器会把数据直接写在网页里, 当普通文件取一次就有. 接口要不到时同样退回
// - 不算签名, 不解验证
import { fetch } from 'scripting'
import { log } from './log'
import { ParcelError, UA } from './taobao'

export type Cookies = { name: string; value: string; domain: string }[]
/** 拼多多顺便给了新的登录, 由 shops.ts 存下. sent 是这次发出去的那份 */
export const pddFresh = { save: (_token: string, _sent: string) => {} }
const tokenOf = (cookies: Cookies) => cookies.find(c => c.name === 'PDDAccessToken')?.value ?? ''
function seeToken(res: any, cookies: Cookies) {
  const sent = tokenOf(cookies), got = tokenOf((res.cookies ?? []).filter((c: any) => /(^|\.)yangkeduo\.com$/.test(c.domain) && !(c.expiresDate && new Date(c.expiresDate).getTime() < Date.now())))
  if (sent && got.length > 20 && got !== sent) pddFresh.save(got, sent)
}
const s = (v: unknown) => typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : ''
/** 只带那个网站自己的 Cookie */
export const cookieFor = (host: string, all: Cookies) => all.filter(c => { const d = c.domain.replace(/^\./, ''); return host === d || host.endsWith(`.${d}`) }).map(c => `${c.name}=${c.value}`).join('; ')

/** 排查用: 每个接口上次的结果 */
const said: Record<string, string> = {}, tally: Record<string, string> = {}, asked: Record<string, number> = {}          // 每次的结果, 看是一直不给还是问多了才不给
export const directReport = (id: 'jd' | 'pdd' | 'dy') => Object.entries(said).filter(([k]) => k.startsWith(`${id}:`)).map(([k, v]) => `直连 ${k.slice(id.length + 1)}: ${v}${tally[k] ? `, 每次:${tally[k]}` : ''}`).join('\n')
/** 整个接口被拒后十分钟内不再问, 免得一直碰. 存在本机, 重开脚本也算. 只是这一单没有的不算 */
const REST = 10 * 60_000
const REFUSED_KEY = 'express.refused'
const AppStorage = Storage as unknown as { get<T>(k: string): T | null; set(k: string, v: unknown): void }
const refused = () => AppStorage.get<Record<string, number>>(REFUSED_KEY) ?? {}
const gens: Record<string, number> = {}             // 登录变了, 旧的结果不再算数
/** 只清这一家的, 别家的停顿还算 */
export const forgetDirect = (id: string) => { gens[id] = (gens[id] ?? 0) + 1; AppStorage.set(REFUSED_KEY, Object.fromEntries(Object.entries(refused()).filter(([k]) => !k.startsWith(`${id}:`)))) }
/** 问一次接口, 记下结果 */
export async function askOnce(key: string, work: () => Promise<{ data: any; why: string; no?: boolean; mark?: string }>): Promise<any> {
  if (Date.now() - (refused()[key] ?? 0) < REST) { said[key] ??= '十分钟内被拒过, 这次没问'; log(`${key}: 十分钟内被拒过, 没问`); return null }
  const id = key.split(':')[0], from = gens[id], gap = asked[key] ? `${Math.round((Date.now() - asked[key]) / 1000)}秒后` : ''
  asked[key] = Date.now()
  try {
    const { data, why, no, mark = '' } = await work()
    said[key] = data ? '有' : why
    log(`${key}: ${said[key]}`)
    tally[key] = ((tally[key] ?? '') + ' ' + gap + mark + (data ? '成' : '拒')).slice(-120)
    if (no && gens[id] === from) AppStorage.set(REFUSED_KEY, { ...refused(), [key]: Date.now() })
    return data
  } catch (e) { said[key] = `没连上: ${(e as Error).message}`; log(`${key}: ${said[key]}`); throw new ParcelError('net', '没连上网络，稍后再试') }          // 没网时开网页也没用
}

// ── 京东 ────────────────────────────────────────────────
// 官方网页自己写着的版本号, 跟着它的 app 版本走
const VERSION = '16.2.50', BUILD = '2612.08.02'
const TENANT = { externalLoginType: '1', bizType: '2', appType: '3', platform: 3, token: '3852b12f8c4d869b7ed3e2b3c68c9436', tenantCode: 'jgm', bizModelCode: '2', bizModeClientType: 'M', appVersion: VERSION, businessVersion: BUILD }
const PLACE = { latitude: '', longitude: '', sdkToken: '', realLatitude: 0, realLongitude: 0, realArea: '0_0_0_0', locationAccessEnabled: false, from: '-100' }
/** 官方页面也是从 Cookie 里读这个编号, 没有就写 unknown */
const visitor = (cookies: Cookies) => cookies.find(c => c.name === '__jda')?.value.split('.')[1] || 'unknown'
/** one: 只问某一页或某个包裹, 没给也不影响别的 */
const jd = (cookies: Cookies, fn: string, body: object, one = false) => askOnce(`jd:${fn}`, async () => {
  const form = { body: JSON.stringify({ ...TENANT, ...body }), t: Date.now(), client: 'mSite', clientVersion: VERSION, build: '30636', loginType: 2, isBackground: 'N', lang: 'zh_CN', networkType: 'unknown',
    uemps: '0-0-999', xAPIClientLanguage: 'zh_CN', xAPIRegion: 'CN', xAPITz: 'Asia/Shanghai', xAPIClientMode: '0', xAPICurrency: 'CNY', xAPIDevice: '1', xAPILockdownMode: '0', xAPINeoType: '999', xAPIOSName: 'iphone', xAPITaroBizVersion: BUILD, openudid: visitor(cookies), uuid: visitor(cookies), xAPIUserTags: '0',
    screen: `${Math.round(Device.screen.height)}*${Math.round(Device.screen.width)}`, osVersion: UA.match(/OS (\d+_\d+)/)![1].replace('_', '.'), xAPIScval2: 'wx', area: '0_0_0_0' }
  const res = await fetch(`https://api.m.jd.com/api?appid=order&functionId=${fn}`, {
    method: 'POST', timeout: 10,
    headers: { 'User-Agent': UA, Origin: 'https://o.m.jd.com', Referer: 'https://o.m.jd.com/', 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookieFor('api.m.jd.com', cookies) },
    body: Object.entries(form).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&'),
  } as any)
  const text = await res.text()
  let r: any = null
  try { r = JSON.parse(text) } catch { /* 不是数据就是没给 */ }
  const ok = s(r?.code) === '0'
  // 只有拒绝整个接口的代码才先停一停. 其他的多半只是这一单没有
  return { data: ok ? r : null, mark: one ? '小' : '', no: !ok && (s(r?.code) === '601' || (!one && (!r || /^(3|302|60\d)$/.test(s(r.code))))), why: `没给, ${res.status}, 代码 ${s(r?.code) || '没有'} ${(s(r?.tips) || s(r?.message) || s(r?.msg)).replace(/\d/g, '0').slice(0, 40)}`.trim() }
})
export const jdPage = (cookies: Cookies, page: number) => jd(cookies, 'newUserAllOrderList', { ...PLACE, fromType: '3', page: String(page), pagesize: '10', newMyOrder: '1', newUiSwitch: '1', tabId: '0', isDegradeToZh: '', feedsFrequencyControl: '', paramMap: {} }, page > 1)
export const jdDetail = (cookies: Cookies, orderId: string) => jd(cookies, 'myOrderInfo', { ...PLACE, fromType: '3', orderId, areaCode: '', step: null, isFromRecycle: false, buyFiveFlag: '', guideShowTime: '', logisticsResearchCloseTime: '', userResearch: { timeStamp: '', count: 0, userOpeTime: '' },
  bannerCloseTime: '', jingxiCloseTime: '', npsFloorCloseTime: '', crossBannerAdCloseTime: '', adBannerCloseTime: '', adBannerManualCloseTime: '', adDisinterestBannerTime: '', isDegradeToZh: '', openSystemNotice: '0' })
// trackExtendMap: 官方在 iPhone 上发的是对象, 不是文字
const track = (orderId: string, code = '', child = code) => ({ orderId, virtual3cChildOrderId: child, trackExtendMap: {}, packageCode: code, bigTrack: '1', isDegradeToZh: '' })
export const jdTrack = (cookies: Cookies, orderId: string) => jd(cookies, 'orderTrackBusiness', { ...track(orderId), showMap: '1', firstPackage: '', shareData: '', fromPage: '' })
/** 一单里别的包裹 */
export const jdPack = (cookies: Cookies, orderId: string, code: string, child: string) => jd(cookies, 'orderTrackBusiness', { ...track(orderId, code, child || code), showMap: '0', firstPackage: '2', shareData: '', fromPage: '' }, true)
export const jdMap = (cookies: Cookies, orderId: string) => jd(cookies, 'orderTrackMap', track(orderId))

// ── 拼多多 ──────────────────────────────────────────────
const PDD = 'https://mobile.yangkeduo.com'
/** 从 at 后面的第一个 { 开始, 取出完整的一段 JSON */
export function jsonAfter(html: string, mark: RegExp): any {
  const at = html.search(mark), from = at < 0 ? -1 : html.indexOf('{', at)
  // 中间隔了别的字, 说明那里写的是 null
  if (from < 0 || /null|;/.test(html.slice(at, from).replace(/^[^=>]*[=>]/, ''))) return null
  for (let i = from, deep = 0, text = false; i < html.length; i++) {
    const c = html[i]
    if (text) { if (c === '\\') i++; else if (c === '"') text = false } else if (c === '"') text = true
    else if (c === '{') deep++
    else if (c === '}' && !--deep) { try { return JSON.parse(html.slice(from, i + 1)) } catch { return null } }
  }
  return null
}
const headers = (cookies: Cookies, path: string) => ({ 'User-Agent': UA, Referer: `${PDD}${path}`, Cookie: cookieFor('mobile.yangkeduo.com', cookies) })
/** 官方页面里写着的数据. ok 看里面有没有要的 */
export const pddPage = (cookies: Cookies, path: string, ok: (r: any) => boolean) => askOnce(`pdd:${path.replace(/^\/|\?.*/g, '')}`, async () => {
  const res = await fetch(`${PDD}${path}`, { timeout: 12, headers: headers(cookies, '/') } as any), html = await res.text()
  seeToken(res, cookies)
  const r = jsonAfter(html, /window\.rawData\s*=/) ?? jsonAfter(html, /id="__NEXT_DATA__"/)?.props?.pageProps?.initialState ?? null
  return { data: r && ok(r) ? r : null, no: !r, why: `没给, ${res.status}, ${r ? `里面: ${Object.keys(r).join(' ')}` : '页面里没写数据'}` }
})
/** 官方接口. 没给时 error_code 是原因 */
export const pddAsk = (cookies: Cookies, path: string, body: object, ok: (r: any) => boolean, get = false) => askOnce(`pdd:${path}`, async () => {
  const query = get ? Object.entries(body).filter(([, v]) => v !== undefined).map(([k, v]) => `&${k}=${encodeURIComponent(String(v))}`).join('') : ''
  const res = await fetch(`${PDD}/proxy/api/api/${path}?pdduid=${cookies.find(c => c.name === 'pdd_user_id')?.value ?? 0}${query}`, {
    method: get ? 'GET' : 'POST', timeout: 12, headers: { ...headers(cookies, '/orders.html'), Origin: PDD, 'Content-Type': 'application/json;charset=UTF-8', AccessToken: tokenOf(cookies) }, ...(get ? {} : { body: JSON.stringify(body) }),
  } as any)
  seeToken(res, cookies)
  let r: any = null
  try { r = JSON.parse(await res.text()) } catch { /* 不是数据就是没给 */ }
  const code = s(r?.error_code) || s(r?.errorCode)
  return { data: r && ok(r) ? r : null, no: !get && (!r || !!code), why: `没给, ${res.status}, 代码 ${code || '没有'}` }
})
