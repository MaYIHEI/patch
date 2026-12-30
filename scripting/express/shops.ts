// 京东、拼多多和两家官方商城的订单. 先直接问 (京东、拼多多见 direct.ts), 问不到再在后台打开官方页面, 只读它拿到的数据
// 读法移植自 Halo0sama/ExpressAssistant 和 xianhe51920/handycode (都是 MIT, 见 LICENSE)
// - 登录 Cookie 只存 Keychain, 只放回各自官方域名的网页里
// - 网页要登录或验证时就停下, 由用户在官方页面里自己完成
import { Script, fetch } from 'scripting'
import { cookieFor, directReport, forgetDirect, jdDetail, jdMap, jdPack, jdPage, jdTrack, pddAsk, pddFresh, pddPage } from './direct'
import { log, place } from './log'
import { ownKey } from './parcels'
import { JD_LOGO, forgetMen, kdPhoto, kdList, kdMan, kdManReport, kdMap, kdSigns, kdSteps } from './jdexpress'
import { ETA, ParcelError, UA, STEPS_KEY, UNSENT, cachedParcels, enough, etaIn, isNo, loadTrace, maskPhone, noEta, stamp, telIn, webImage } from './taobao'
import { STORES, STORE_IDS, isStore } from './stores'
import type { Ask, StoreId } from './stores'
import type { More, Pack, Parcel, Point, SpotInfo, Step, Trace, Track } from './taobao'

export type ShopId = 'jd' | 'pdd' | StoreId
export const SHOPS: Record<ShopId, { name: string; orders: string; enter?: string; site: RegExp; sso?: RegExp; cookie?: string; login: RegExp; read: (order: any) => Parcel | null }> = {
  jd: { name: '京东', orders: 'https://trade.m.jd.com/order/orderlist_jdm.shtml?orderType=all&source=m_outer_jx_order', site: /(^|\.)jd\.com$/i, cookie: 'pt_key', login: /\/\/(plogin|passport)\.|nopassword/i, read: fromJd },
  pdd: { name: '拼多多', orders: 'https://mobile.yangkeduo.com/orders.html', site: /(^|\.)(yangkeduo|pinduoduo)\.com$/i, cookie: 'PDDAccessToken', login: /\/login|passport/i, read: fromPdd },
  ...STORES,
}
export const SHOP_IDS: ShopId[] = ['jd', 'pdd', ...STORE_IDS]

type Kept = { name: string; value: string; domain: string; path: string; isSecure: boolean; isHTTPOnly: boolean }
type Login = { cookies: Kept[]; state: 'ok' | 'expired'; refused?: boolean; box?: string; own?: number }      // refused: 后台没续上, 要打开脚本用网页再试. box: 上次从 BoxJS 读到的. own: 粘贴和导入的才有, 上次续期的时间
/** 单独查到的运单号和最新物流, 按订单存 */
type Way = { t: number; no: string; nos?: string[]; company?: string; group?: Parcel['group']; status?: string; last?: string; code?: string; station?: string; time?: string; ordered?: string; eta?: string; many?: boolean; list?: string; v?: 2 }      // 没有 v 的是旧版本查的, 可能漏了时间
type Orders = { v: 3; b?: 2; t: number; items: Parcel[]; shape: string }      // v 不对的是旧版本存的, 重新查. b 不是 2 的存得不全, 早点重读
const AppStorage = Storage as unknown as { get<T>(k: string): T | null; set(k: string, v: unknown): void; remove(k: string): void }
const keyOf = (id: ShopId) => `express.${id}`          // Keychain 存登录, Storage 存订单
const WAYS_KEY = 'express.ways'
export const BILLS_KEY = 'express.bills'      // 签收了的订单信息, 没有收货人
const TTL = 30 * 60_000
const sleep = (ms: number) => new Promise<void>(ok => { setTimeout(ok, ms) })

// ── 登录信息 ────────────────────────────────────────────
const readLogin = (id: ShopId): Login | null => { const raw = Keychain.get(keyOf(id)); return raw ? JSON.parse(raw) as Login : null }
function saveLogin(id: ShopId, next: Login) {
  if (!Keychain.set(keyOf(id), JSON.stringify(next))) throw new ParcelError('net', '登录信息没能存进钥匙串')
}
export const shopState = (id: ShopId) => readLogin(id)?.state ?? 'none'
export const refused = (id: ShopId) => !!readLogin(id)?.refused

pddFresh.save = (token, sent) => {
  const old = readLogin('pdd')
  if (old?.state !== 'ok' || !old.cookies.some(c => c.name === 'PDDAccessToken' && c.value === sent)) return          // 查的途中换过登录
  saveLogin('pdd', { ...old, cookies: old.cookies.map(c => c.name === 'PDDAccessToken' ? { ...c, value: token } : c) })
  log('拼多多: 平台给了新的登录, 已存下')
}

const pddOf = (x: Login | null, name = 'PDDAccessToken') => x?.cookies.find(c => c.name === name)?.value ?? ''
const pddCookies = (token: string, uid: string, uin: string): Kept[] => Object.entries({ PDDAccessToken: token, pdd_user_id: uid, pdd_user_uin: uin }).filter(([, value]) => value).map(([name, value]) => ({ name, value, domain: '.yangkeduo.com', path: '/', isSecure: true, isHTTPOnly: true }))

// 会抓包的人: paperclip 的拼多多签到脚本记下 App 的登录, 开了每天签到的还会给它续期. at: 脚本上次续期或抓到新登录的时间
async function readBox(): Promise<{ token: string; cookies: Kept[]; at: number }> {
  const text = await fetch('https://boxjs.com/query/data/pinduoduo_cookie', { timeout: 4 } as any).then(r => r.text()).catch(() => { throw new ParcelError('net', '连不上 BoxJS，确认代理软件开着、装了 BoxJS') })
  const got = parsedText(parsedText(text)?.val)
  if (!s(got?.token)) throw new ParcelError('login', 'BoxJS 里没有拼多多的登录，先装好拼多多签到脚本，再打开一次拼多多 App')
  return { token: s(got.token), cookies: pddCookies(s(got.token), s(got.uid), s(got.uin)), at: Number(got.updatedAt) || 0 }
}
export async function importPdd() {
  const { token, cookies, at } = await readBox()
  shopLogout('pdd')
  saveLogin('pdd', { cookies, state: 'ok', box: token, own: at })
}
/** 没装签到脚本的人: 粘贴抓包来的. 整段 Cookie、整个请求都认, 接口请求里的名字是 accesstoken 和 pdduid */
export function pastePdd(text: string) {
  const find = (names: string) => text.match(new RegExp(`(?:^|[^\\w])(?:${names})["']?\\s*[=:]\\s*["']?([\\w-]+)`, 'i'))?.[1] ?? ''
  const token = find('PDDAccessToken|access_?token'), uid = find('pdd_user_id|pdduid')
  if (token.length <= 20) throw new ParcelError('login', '剪贴板里没有拼多多的登录信息，要有 PDDAccessToken 那一项')
  if (!/^\d+$/.test(uid)) throw new ParcelError('login', '还缺 pdd_user_id 那一项，把整段 Cookie 都复制过来')
  shopLogout('pdd')
  saveLogin('pdd', { cookies: pddCookies(token, uid, find('pdd_user_uin')), state: 'ok', own: 0 })
}
/** 每天续一次, 和签到脚本发的是同一个请求. 过没过期由查订单时看, 没续上也不动它 */
const PDD_APP = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 ===  iOS/27.0.1 Model/iPhone15,3 BundleID/com.xunmeng.pinduoduo AppVersion/8.37.0 AppBuild/202612201602 pversion/0'
async function keepOwn(from: Login) {
  const token = pddOf(from)
  const got = await fetch(`https://api.pinduoduo.com/api/galilei/refresh/token?pdduid=${pddOf(from, 'pdd_user_id')}`, {
    method: 'POST', timeout: 8, headers: { 'User-Agent': PDD_APP, 'Content-Type': 'application/json;charset=UTF-8', accesstoken: token }, body: JSON.stringify({ access_token: token }),
  } as any).then(async r => parsedText(await r.text()) ?? {}).catch(() => null), old = readLogin('pdd')
  if (!got) return log('拼多多续期: 没连上, 下次再续')
  if (old?.own !== from.own || pddOf(old) !== token) return          // 途中换过登录
  const fresh = s(got.access_token), ok = fresh.length > 20
  saveLogin('pdd', { ...old!, own: Date.now(), cookies: ok ? old!.cookies.map(c => c.name === 'PDDAccessToken' ? { ...c, value: fresh } : c) : old!.cookies })
  log(`拼多多续期: ${!ok ? `没续上, ${s(got.error_code) === '40001' ? '平台说登录失效了' : `代码 ${s(got.error_code) || '没有'}`}` : fresh === token ? '正常, 还是原来那个' : '换了新的'}`)
}
/** 每次查之前. 从 BoxJS 来的先看一眼脚本有没有换新登录, 只问本机的 BoxJS, 过期了的也靠它恢复. 再看要不要续期, 脚本一天内续过的不用 */
export async function syncPdd() {
  const from = readLogin('pdd')
  if (!from || (from.own === undefined && !from.box)) return          // 网页登录的不续
  if (from.box) {
    const got = await readBox().catch(() => null), old = readLogin('pdd')
    if (old?.box !== from.box) return          // 途中换过登录
    if (got && got.token !== old.box) {
      const user = (all: Kept[]) => all.find(c => c.name === 'pdd_user_id')?.value
      if (user(got.cookies) !== user(old.cookies)) shopLogout('pdd')          // App 换了账号, 以前的不留
      saveLogin('pdd', { cookies: got.cookies, state: 'ok', box: got.token, own: got.at })
      renew('pdd')
      log('拼多多: 从 BoxJS 换了新的登录')
    } else if (got && pddOf(old) === old.box && got.at > (old.own ?? 0)) saveLogin('pdd', { ...old, own: got.at })          // 手里的已经换过新的, 脚本续的是旧的, 不算
  }
  const now = readLogin('pdd')
  if (now?.state === 'ok' && Date.now() - (now.own ?? 0) > 86400_000) await keepOwn(now)
}

/** 能发给京东快递接口的 Cookie, 只要整个 jd.com 通用的 */
export const jdCookie = () => { const x = readLogin('jd'); return x?.state === 'ok' ? x.cookies.filter(c => /^\.?jd\.com$/i.test(c.domain)).map(c => `${c.name}=${c.value}`).join('; ') : '' }

export function shopLogout(id: ShopId) {
  Keychain.remove(keyOf(id))
  if (id === 'hw') Keychain.remove(HW_KEY)
  renew(id)
  // 小组件里也会走到这里, 那里删的留不住, 写空
  AppStorage.set(keyOf(id), null)
  if (id === 'jd' || id === 'pdd') AppStorage.set(HINTS[id], null)
  if (id === 'jd') { kdSigns.clear(); forgetMen() }
  for (const key of [BILLS_KEY, STEPS_KEY]) AppStorage.set(key, Object.fromEntries(Object.entries(AppStorage.get<Record<string, unknown>>(key) ?? {}).filter(([k]) => !k.startsWith(id + ':'))))
  AppStorage.set(WAYS_KEY, Object.fromEntries(Object.entries(ways()).filter(([k]) => !k.startsWith(id + ':'))))
}

// ── 打开官方网页 ────────────────────────────────────────
// 网页收到订单、物流和地图时抄一份过来. 京东有时用 <script> 取数据, 所以也包一层它的回调
const hookOf = (id: ShopId) => `(function(){
  if (window.__express) return; window.__express = 1
  // 地图的返回里没有订单号, 从请求里认出来一起带上
  function order(q){ try { q = String(q); try { q = decodeURIComponent(q) } catch (e) {} var m = q.match(/"orderId"\\s*:\\s*"?(\\d+)/) || q.match(/order(?:_id|Code)"?\\s*[:=]\\s*"?(\\d+)/); return m ? m[1] : '' } catch (e) { return '' } }
  // 排查用: 官方页面自己发了哪些参数. 只有版本这类固定的带取值, 其他只记名字
  function sent(q){ try { var b = q.slice(q.indexOf(' ') + 1), body = ''; var all = b.split('&').map(function(p){ var i = p.indexOf('='), k = p.slice(0, i), v = decodeURIComponent(p.slice(i + 1).replace(/\\+/g, ' ')); if (k === 'body') { try { body = Object.keys(JSON.parse(v)).join(' ') } catch (e) {} } return /^(client|clientVersion|build|loginType|appid|uemps|isBackground|lang|xAPI\\w+)$/.test(k) ? k + '=' + v.slice(0, 20) : k }); return (all.join(' ') + '; body: ' + body).slice(0, 1500) } catch (e) { return '' } }
  function send(t, q){ try { if (typeof t !== 'string') t = JSON.stringify(t); if (t && t.length < 3e6 && ${isStore(id) ? `/${STORES[id].urls}/.test(q)` : '/"(orderList|orders|wlStateDesc|passedBy|gPSList|gis_?[tT]race|orderMessageList|mapPointList|deliveryMan|virtualNumberInfo|dateSubmit|time_?[fF]orecast|combine_list|orderInfoItemInfoList|order_?[gG]oods)"/.test(t) || /\\/(express\\/(cabinet|mobile)|split\\/pack|binding\\/mobile|mobile\\/code\\/auth)\\/|generate_identification_code|functionId=myOrderInfo\\b/.test(q)'}) { var o = order(q), p = String(q).split(/[?# ]/)[0]; t = t.replace(/^\\s*\\{(?=\\s*")/, '{' + (o ? '"__order":"' + o + '",' : '') + (/functionId=myOrderInfo\\b/.test(q) ? '"__main":1,"__sent":' + JSON.stringify(sent(q)) + ',' : /functionId=orderTrackBusiness\\b/.test(q) ? '"__sent":' + JSON.stringify(sent(q)) + ',' : '') + '"__url":' + JSON.stringify(p) + ','); window.webkit.messageHandlers.orders.postMessage(t).catch(function(){}) } } catch (e) {} }
  var X = XMLHttpRequest.prototype, xs = X.send, xo = X.open
  X.open = function(m, u){ this.__url = u; return xo.apply(this, arguments) }
  X.send = function(b){ var q = this.__url + ' ' + b; this.addEventListener('load', function(){ try { send(this.responseType === 'json' ? this.response : !this.responseType || this.responseType === 'text' ? this.responseText : '', q) } catch (e) {} }); return xs.apply(this, arguments) }
  var f = window.fetch
  if (f) window.fetch = function(u, i){ var q = (u && u.url || u) + ' ' + (i && i.body); var p = f.apply(this, arguments); p.then(function(r){ return r.clone().text().then(function(t){ send(t, q) }) }).catch(function(){}); return p }
  var n = 0, S = HTMLScriptElement.prototype, d = Object.getOwnPropertyDescriptor(S, 'src')
  function wrap(u){ return !/order_?list|logistics_list|map_track/i.test(u) ? u : String(u).replace(/([?&]callback=)([\\w$.]+)/, function(_, k, name){
    var w = '__express' + (++n)
    window[w] = function(data){ send(data); var o = name.split('.').reduce(function(a, b){ return a && a[b] }, window); if (typeof o === 'function') return o.apply(this, arguments) }
    return k + w }) }
  Object.defineProperty(S, 'src', { configurable: true, get: d.get, set: function(v){ d.set.call(this, wrap(v)) } })
  S.setAttribute = function(k, v){ return Element.prototype.setAttribute.call(this, k, String(k).toLowerCase() === 'src' ? wrap(v) : v) }
})()`

// 拼多多的身份码页会去 pinduoduo.com 取数据, 跨站带不上登录. 换成当前网站自己的转发地址, 做法来自 handycode (MIT)
const PDD_STATION = `(function(){
  if (location.pathname.indexOf('/mdkd/') !== 0) return
  function own(u){ try { var t = new URL(String(u), location.href); return t.origin === 'https://api.pinduoduo.com' && t.pathname.indexOf('/api/') === 0 ? location.origin + '/proxy/api' + t.pathname + t.search : u } catch (e) { return u } }
  var xo = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function(m, u){ arguments[1] = own(u); return xo.apply(this, arguments) }
  var f = window.fetch; if (f) window.fetch = function(u, i){ return f.call(this, u instanceof Request ? (own(u.url) === u.url ? u : new Request(own(u.url), u)) : own(u), i) }
})()`

// 退出或换了账号后, 之前开着的网页读到的都不算
const era: Partial<Record<ShopId, number>> = {}, eras = new Map<WebViewController, number>()
export const eraOf = (id: ShopId) => era[id] ?? 0
const alive = (id: ShopId, web: WebViewController) => shopState(id) !== 'none' && eras.get(web) === eraOf(id)
export type Web = { web: WebViewController; caught: any[]; extra: any[] }
export async function open(id: ShopId): Promise<Web> {
  const { site } = SHOPS[id], caught: any[] = [], extra: any[] = [], login = readLogin(id)
  // 用隔离的网页, Cookie 不留在公共的网页存储里; 不显示在屏幕上也要继续跑
  const web = new WebViewController({ ephemeral: true, settings: { customUserAgent: UA, inactiveSchedulingPolicy: 'none' } } as any)
  web.shouldAllowRequest = async r => /^(https?|about|data|blob):/i.test(r.url)      // 不让网页跳去 App
  await (web as any).addScriptMessageHandler('orders', (text: string, info: any) => {
    if (!site.test(info?.frame?.securityOrigin?.host ?? '')) return
    try {
      const r = JSON.parse(text)
      if (isStore(id)) { const list = STORES[id].list(r); if (list) caught.push(list); else extra.push(r); return }
      const list = ordersIn(r)
      if (!list) extra.push(r)
      else if (!list.length || list.some(isFull)) caught.push(list.filter(isFull))
      else shells[id] = `只有编号的订单 ${list.length} 个, 字段: ${Object.keys(list[0] ?? {}).sort().join(' ')}`
    } catch { /* 看不懂的不要 */ }
  }, { includeFrameInfo: true })
  await (web as any).addUserScript({ source: hookOf(id), injectionTime: 'documentStart' })
  if (id === 'pdd') await (web as any).addUserScript({ source: PDD_STATION, injectionTime: 'documentStart' })
  // 过期的不放, 否则登录页会当成已经登录
  // 华为要登录时只带账号中心那边的: 里面有「信任这个浏览器」的记号, 不带的话每次都要验证码
  const lost = id === 'hw' && (login?.state !== 'ok' || login.refused), bring = lost ? login?.cookies.filter(c => SHOPS.hw.sso!.test(bare(c.domain))) : login?.state === 'ok' ? login.cookies : []
  for (const c of bring ?? []) await web.setCookie({ ...c, isSessionOnly: true })
  eras.set(web, eraOf(id))
  return { web, caught, extra }
}

// 页面要下载的东西多, 每家后台只开一个, 用完留几分钟, 大家排队用. 拼多多每次新开
type Room = { warm: Web | null; busy: boolean; stale: boolean; used: number; line: Promise<void> }
// 看订单信息的另用一个, 不和后台补物流的排队
const rooms: Record<string, Room> = {}
const roomOf = (id: string) => rooms[id] ??= { warm: null, busy: false, stale: false, used: 0, line: Promise.resolve() }
function drop(r: Room) { if (r.warm) { eras.delete(r.warm.web); r.warm.web.dispose() } r.warm = null; r.stale = false }
/** 登录变了, 下次要重新开 */
function renew(id: ShopId) { forgetDirect(id); era[id] = eraOf(id) + 1; reopen(id) }
function reopen(id: ShopId) { for (const r of [roomOf(id), roomOf(`${id}:order`)]) if (r.busy) r.stale = true; else drop(r) }

export async function visit<T>(id: ShopId, work: (web: WebViewController, caught: any[], extra: any[]) => Promise<T>, own: boolean | 'order' = id === 'pdd'): Promise<T> {
  if (own === true) {
    const w = await open(id)
    try { return await work(w.web, w.caught, w.extra) } finally { eras.delete(w.web); w.web.dispose() }
  }
  const r = roomOf(own ? `${id}:order` : id), turn = r.line
  let next = () => {}
  r.line = new Promise<void>(ok => { next = ok })
  await turn
  r.busy = true
  const mine = ++r.used
  try {
    r.warm ??= await open(id)
    r.warm.caught.length = r.warm.extra.length = 0
    return await work(r.warm.web, r.warm.caught, r.warm.extra)
  } catch (e) { r.stale = true; throw e } finally {
    r.busy = false
    if (r.stale) drop(r)
    else setTimeout(() => { if (r.used === mine) drop(r) }, (id === 'jd' ? 3 : 1) * 60_000)          // 之后又用过就由后面那次来关
    next()
  }
}

export const ordersIn = (r: any): any[] | null => [r?.body?.orderList, r?.orderList, r?.orders, r?.data?.orders].find(Array.isArray) ?? null

/** 网页还会收到只有编号、没有状态和商品的订单, 不能让它盖掉完整的 */
const isFull = (o: any) => !!(jdStatus(o) || s(o?.order_status_prompt) || jdGoods(o).length || s(o?.order_goods?.[0]?.goods_name))
const shells: Partial<Record<ShopId, string>> = {}      // 排查用

/** 存下登录. 没有专门 Cookie 可认的, 看到订单 (seen) 才算登录成功 */
async function keep(id: ShopId, web: WebViewController, seen: boolean): Promise<boolean> {
  const { site, sso, cookie } = SHOPS[id], from = (c: { domain: string }, at?: RegExp) => !!at?.test(c.domain.replace(/^\./, ''))
  const cookies = (await web.getAllCookies()).filter(c => c.value && (from(c, site) || from(c, sso)))
    .map(({ name, value, domain, path, isSecure, isHTTPOnly }) => ({ name, value, domain, path, isSecure, isHTTPOnly }))
  if (cookie ? !cookies.some(c => c.name === cookie && from(c, site)) : !seen) return false
  if (eras.has(web) && eras.get(web) !== eraOf(id)) return false          // 读 Cookie 的时候退出了
  const { box, own } = readLogin(id) ?? {}
  saveLogin(id, { cookies, state: 'ok', ...(box ? { box } : {}), ...(own !== undefined ? { own } : {}) })
  return true
}

/** 每 1/4 秒看一次, 直到 probe 有结果. 停在登录页两秒以上才算过期, 正常打开时也可能一闪而过. 能自动续上的多等几秒 */
export async function until<T>(id: ShopId, web: WebViewController, seconds: number, probe: () => Promise<T | null> | T | null): Promise<T | null> {
  for (let i = 0, atLogin = 0; i < seconds * 4; i++) {
    await sleep(250)
    const got = await probe()
    if (got) return got
    if (readLogin(id) && eras.has(web) && eras.get(web) !== eraOf(id)) return null          // 换账号了, 别把新的登录算成过期
    atLogin = SHOPS[id].login.test(web.url ?? '') ? atLogin + 1 : 0
    if (atLogin >= (SHOPS[id].sso ? 24 : 8)) {
      const old = readLogin(id)
      if (old) saveLogin(id, { ...old, state: 'expired' })
      throw new ParcelError('login', `${SHOPS[id].name}登录已过期，请重新登录`)
    }
  }
  return null
}

/** 页面上的字. 后台的网页没有尺寸, 有的页面 innerText 是空的, 这时一段段拿 */
const WORDS = `var b = document.body, all = b ? b.innerText : ''
  if (!b || all.trim()) return all
  var w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT), out = [], n
  while (n = w.nextNode()) if (n.data.trim() && !/^(SCRIPT|STYLE|NOSCRIPT)$/.test(n.parentNode.nodeName)) out.push(n.data.trim())
  return out.join('\\n')`
/** 等不到结果时看一眼停在什么页面上. 真的在要验证才让用户去官方页面, 其他的都当成没连上 */
export async function stuck(id: ShopId, web: WebViewController, what: string): Promise<ParcelError> {
  const text = String(await web.evaluateJavaScript<any>(WORDS).catch(() => '') ?? '').slice(0, 3000)
  return /verif|captcha|risk_|cfe\.m\.jd|punish/i.test((web.url ?? '').replace(/[?#].*/, '')) || /安全验证|身份验证|拖动.{0,6}滑块|滑块验证|完成拼图|点击.{0,6}验证|快速验证|操作频繁|访问频繁/.test(text)
    ? new ParcelError('verify', `${what}，要先在官方页面里验证`) : new ParcelError('net', `${what}，稍后再试`)
}

const parsedText = (v: any) => { try { return JSON.parse(String(v || 'null')) } catch { return null } }
/** 让用户在官方页面里登录或验证. show 负责把网页显示出来, 关掉才返回 */
export async function openShop(id: ShopId, show: (web: WebViewController) => Promise<void>, url?: string) {
  const was = id === 'pdd' ? pddOf(readLogin(id)) : ''
  await visit(id, async (web, caught, extra) => {
    web.loadURL(url ?? SHOPS[id].enter ?? SHOPS[id].orders)
    await show(web)
    const code = id === 'pdd' ? pddCodeIn(extra) : null
    // 码是什么时候出的不知道, 少算两分钟
    if (code) shown = { code, until: Date.now() + (code.seconds - 120) * 1000 }
    // 只是来看某一单的, 没停在登录页就行
    if (!await keep(id, web, caught.length > 0 || (!!url && !SHOPS[id].login.test(web.url ?? '')))) throw new ParcelError('login', '还没登录成功，再试一次')
    if (caught.length) store(id, caught)
    if (url) return
    const mine = readLogin(id)
    // 改用网页登录了, 不再跟着 BoxJS 换, 也不自己续. 只是去过一下验证时登录没变, 照旧
    if ((mine?.box || mine?.own !== undefined) && pddOf(mine) !== was) saveLogin(id, { cookies: mine.cookies, state: 'ok' })
    // 可能换了账号, 以前补的取件码不留; 列表标成旧的, 接着就去补全
    if (id === 'jd' || id === 'pdd') AppStorage.remove(HINTS[id])
    const now = cached(id)
    if (now) AppStorage.set(keyOf(id), { ...now, t: 0 })
  }, true)
  renew(id)
}

// ── 订单 ────────────────────────────────────────────────
const s = (v: unknown) => typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : ''
/** 还没发货的、不会有包裹的 */
const NO_PARCEL = /取消|关闭|退款|售后|待付款|等待付款|未支付|待分享|待成团|拼团中|待使用/
/** 「打包完成」「分拣完成」不是整单完成 */
const DONE = /^(订单|交易|服务)?已?完成|签收|已取|交易成功|待评价|已评价|已收货/
const AT_STATION = /待取|待自提|待提货|暂存|已投递|已放入|已存放|已到达.{0,20}(驿站|自提点|代收点|快递柜|自提柜)|凭.{0,4}(取件码|提货码|取货码|自提码)/

/** 物流文字里的取件码和驿站 */
export function pickCode(text: string): string | undefined {
  return text.match(/(?:取件码|提货码|取货码|自提码|取件密码|开箱码)(?:为|是)?[:：\s【[（(]*([A-Za-z0-9-]{3,16})(?![A-Za-z0-9-])/)?.[1]
    ?? text.match(/凭[:：\s【[（(]*([A-Za-z0-9-]{4,14})[】\]）)\s]*(?:至|到|前往|取件|领取)/)?.[1]
}
export const stationIn = (text: string) => text.match(/【([^】]{2,40}?(?:驿站|自提点|代收点|快递柜|自提柜|丰巢|门卫|超市)[^】]{0,20})】/)?.[1]
export const groupBy = (status: string, last: string): Parcel['group'] => DONE.test(status) ? 'done' : AT_STATION.test(status + last) || pickCode(last) ? 'pickup' : 'moving'
/** 到站以后又来的物流可能没写取件码, 往前找. 换了驿站或者又上过路, 以前的码就不能用了 */
export function pickIn(steps: Step[]): { code?: string; station?: string } {
  let station: string | undefined
  for (const [i, p] of steps.entries()) {
    const here = stationIn(p.text), code = pickCode(p.text)
    if (i && (groupBy(p.status, p.text) !== 'pickup' || (here && station && here !== station))) break
    station ??= here
    if (code) return { code, station }
  }
  return { station }
}
const titled = (name: string, n: number) => name + (n > 1 ? ` 等 ${n} 件` : '')

// 京东订单页有新旧两版, 京东自己决定打开哪个, 字段名不一样. 新版里还有不是京东订单的包裹, 只有 waybillFloor
const jdStatus = (o: any) => s(o?.orderStatusShow) || s(o?.orderStatusInfo?.orderStatusName) || s(o?.waybillFloor?.status)
const jdGoods = (o: any): any[] => [o?.orderMsg?.wareInfoList, o?.wareInfoList].find(x => Array.isArray(x) && x.length) ?? []
const jdProgress = (o: any): any => o?.trackProgress ?? o?.trackProgressList?.[0] ?? o?.stepFloor ?? o?.progressInfo ?? {}
const priceIn = (v: string) => { const n = v.match(/\d+(?:\.\d+)?/)?.[0]; return n && Number(n) > 0 ? `¥${n}` : undefined }
export function fromJd(o: any): Parcel | null {
  const bill = s(o?.waybillFloor?.waybillNo), id = s(o?.orderId) || bill, status = jdStatus(o)
  if (!id || NO_PARCEL.test(status)) return null
  const p = jdProgress(o), tip = s(p.tip) || s(p.messageTime), goods = jdGoods(o)
  // 提示文字里的 %%% 依次换成 variableList 里的值
  const vars = Array.isArray(o.promptInfo?.variableList) ? o.promptInfo.variableList.map(s) : []
  const prompt = s(o.promptInfo?.content).replace(/%%%/g, () => ` ${vars.shift() ?? ''} `).trim()
  const last = s(p.content) || [p.messageTitle, p.title, p.subTitle, p.message].map(s).filter(Boolean).join(' ') || prompt, all = `${last} ${prompt}`, group = groupBy(status, all)
  const no = bill || ([p, o].flatMap(x => [x.waybillNo, x.waybillCode, x.mailNo, x.trackingNo]).map(s).find(x => /^[A-Za-z0-9]{8,30}$/.test(x) && x !== id) ?? '')
  const link = !s(o.orderId) ? '' : o.orderMsg ? `https://o.m.jd.com/track?orderId=${id}&orderStatusId=${s(o.orderStatusId)}&showMap=1` : s(p.progressLink) || `https://trade.m.jd.com/order/deal_wuliu_jdm.shtml?${Object.entries({
    from: 'orderdetail', dealState: s(o.orderStatusId) || s(o.orderStatusInfo?.originOrderStatus), dealId: id, orderType: s(o.orderType), skuid: s(goods[0]?.wareId) || s(goods[0]?.skuId), shopid: s(o.shopId) || s(o.shopInfo?.shopId),
  }).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`
  return {
    no, order: `jd:${id}`, shop: 'jd', company: '京东', logo: JD_LOGO, title: titled(s(goods[0]?.wname) || s(goods[0]?.wareName) || (bill ? `尾号 ${bill.slice(-4)}` : '京东订单'), goods.length), group, status: group === 'pickup' && !AT_STATION.test(status) ? '待取件' : status || '运输中',
    pic: webImage(s(goods[0]?.imageurl) || s(goods[0]?.imageUrl)), last: last || undefined, link: link.replace(/^(http:)?\/\//, 'https://') || undefined,
    brief: s(o.orderId) && goods.length ? { shop: s(o.shopName) || s(o.shopInfo?.shopName) || undefined, pay: priceIn(s(o.shouldPay) || s(o.factPrice) || s(o.listPrice)), goods: goods.map(g => ({ name: s(g.wname) || s(g.wareName), pic: webImage(s(g.imageurl) || s(g.imageUrl)), spec: s(g.propertyExt) || undefined, num: s(g.num) || s(g.buyCount) ? `x${s(g.num) || s(g.buyCount)}` : undefined })) } : undefined,
    ordered: jdTime(s(o.dataSubmit)) || undefined,
    eta: group === 'moving' ? all.match(ETA)?.[0] : undefined,
    code: group === 'pickup' ? s(p.checkCode) || pickCode(all) : undefined, station: stationIn(all), time: tip.match(/20\d\d-\d\d-\d\d \d\d:\d\d(:\d\d)?/)?.[0],
  }
}

const second = (v: unknown) => Number(v) > 1e9 ? stamp(Number(v) * 1000) || undefined : undefined
/** 运费和优惠. 列表里有这两项, 但官方页面没显示过, 所以加起来等于实付时才用 */
function pddPrices(o: any): [string, string][] | undefined {
  const goods: any[] = Array.isArray(o.order_goods) ? o.order_goods : [], ship = Number(o.shipping_amount) || 0, off = Number(o.discount_amount) || 0, pay = Number(o.order_amount), yuan = (fen: number) => `¥${(fen / 100).toFixed(2)}`
  // 接口给的单价是分, 页面里写着的是元
  const total = [1, 100].map(k => Math.round(goods.reduce((sum, g) => sum + Number(g?.goods_price) * (Number(g?.goods_number) || 1) * k, 0))).find(t => t > 0 && t + ship - off === pay)
  return total && (ship || off) ? [['商品总价', yuan(total)], ...(ship ? [['运费', yuan(ship)] as [string, string]] : []), ...(off ? [['优惠', `-${yuan(off)}`] as [string, string]] : []), ['实付', yuan(pay)]] : undefined
}
export function fromPdd(o: any): Parcel | null {
  const id = s(o?.order_sn), status = s(o?.order_status_prompt)
  if (!id || NO_PARCEL.test(status)) return null
  const goods = Array.isArray(o.order_goods) ? o.order_goods : []
  return {
    no: s(o.tracking_number), order: `pdd:${id}`, shop: 'pdd', company: '拼多多', title: titled(s(goods[0]?.goods_name) || '拼多多订单', goods.length),
    group: groupBy(status, ''), status: status || '运输中', ordered: second(o.order_time), pic: webImage(s(goods[0]?.thumb_url)),
    brief: goods.length ? { shop: s(o.mall?.mall_name) || undefined, pay: Number(o.order_amount) > 0 ? `¥${(Number(o.order_amount) / 100).toFixed(2)}` : undefined, prices: pddPrices(o), goods: goods.map((g: any) => ({ name: s(g?.goods_name), pic: webImage(s(g?.thumb_url)), spec: s(g?.spec) || undefined, num: s(g?.goods_number) ? `x${s(g.goods_number)}` : undefined })) } : undefined,
  }
}

/** 排查用: 只有字段名、状态和图片域名, 没有单号、姓名、电话、地址 */
function shapeOf(id: ShopId, list: any[]): string {
  const keys = (o: any) => o && typeof o === 'object' ? Object.keys(o).sort().join(' ') : '没有', first = list[0] ?? {}
  const words = list.map(o => isStore(id) ? STORES[id].word(o) : jdStatus(o) || s(o.order_status_prompt)).map(x => (/\d/.test(x) && id !== 'hw') || x.length > 12 ? '(长文字)' : x)
  const goods = jdGoods(first)[0] ?? [first.order_goods, first.product, first.ordItemList, first.orderItemList, first.goods].find(Array.isArray)?.[0], pic = [goods?.imageurl, goods?.imageUrl, goods?.thumb_url, goods?.image_url, goods?.pic].map(s).find(Boolean) ?? ''
  return [`订单 ${list.length} 个`, `状态: ${[...new Set(words)].join(' | ')}`, `字段: ${keys(first)}`,
    `商品: ${keys(goods)}`, `物流: ${keys(list.map(jdProgress).find(p => Object.keys(p).length))}`, `图片: ${pic.match(/^(?:https?:)?\/\/([\w.-]+)/)?.[1] ?? (pic ? '不是网址' : '没有')}`].join('\n')
}

/** cut: 后面几页没读到, 以前存的那些先留着 */
function store(id: ShopId, caught: any[][], cut = false): void {
  const byId = new Map<string, any>()
  for (const o of caught.flat()) if (o && typeof o === 'object') byId.set(isStore(id) ? STORES[id].idOf(o) : s(o.orderId) || s(o.order_sn) || s(o.waybillFloor?.waybillNo), o)
  const list = [...byId.values()], items = list.map(SHOPS[id].read).filter((x): x is Parcel => !!x)
  const old = cut ? cached(id) : null
  if (old && old.shape !== KD_ONLY) items.push(...old.items.filter(x => ![...byId.keys()].includes(x.order!.slice(x.order!.indexOf(':') + 1))))
  AppStorage.set(keyOf(id), { v: 3, b: 2, t: Date.now(), items, shape: shapeOf(id, list) } as Orders)
}

// ── 京东快递和拼多多驿站给的取件码 ──────────────────────
/** 订单里没有取件码, 从京东快递的列表、拼多多的驿站页补. 按运单号或订单号对上 */
const KD_AT = 'express.jd.kd.t'      // 京东快递上次查到的时间
const HINTS = { jd: 'express.jd.kd', pdd: 'express.pdd.station' }
const hints = (id: 'jd' | 'pdd') => AppStorage.get<Parcel[]>(HINTS[id]) ?? []
const STATION = 'https://mobile.yangkeduo.com/mdkd/package'
let stationShape = ''        // 排查用
let stationSeen = true
/** 这次有没有读到拼多多的驿站页. 没读到时取件码会缺 */
export const stationsRead = () => stationSeen

/** 拼多多驿站页里待取的件 */
export function fromStations(r: any): Parcel[] {
  const list = holder(r, 'combine_list')?.combine_list
  return (Array.isArray(list) ? list : []).flatMap((a: any) => (Array.isArray(a?.combine_track_list) ? a.combine_track_list : []).filter((x: any) => x?.pickup_status !== 1 && x?.pickup_status !== 2).map((x: any): Parcel => ({
    no: s(x.tracking_number).toUpperCase(), order: s(x.order_sn) ? `pdd:${s(x.order_sn)}` : undefined, shop: 'pdd', company: s(x.ship_name) || '拼多多', title: s(x.package_alias_line1) || '驿站的包裹', group: 'pickup', status: '待取件',
    code: s(x.pick_code).replace(/^取件码[:：\s]*/, '') || undefined, station: s(a.station_name) || undefined, pic: webImage(s(x.pic_url)),
  }))).filter(x => x.no || x.order)
}
/** 接着在同一个网页里打开驿站页. 没绑手机号、读不到都不影响订单 */
const emptyStations = (r: any) => { const x = r?.result ?? r; return !!x && typeof x === 'object' && 'combine_list' in x && x.combine_list === null }
async function readStations(web: WebViewController, extra: any[]) {
  extra.length = 0
  web.loadURL(STATION)
  let got: any = null            // 不用 until: 这一页要求登录时, 不能把订单的登录也算成过期
  for (let i = 0; i < 40 && !got; i++) { await sleep(250); got = holder(extra, 'combine_list') ?? extra.find(emptyStations) }
  stationSeen = !!got
  if (!got) stationShape = '没读到'
  else if (alive('pdd', web)) keepStations(got)
}
function keepStations(got: any) {
  const items = fromStations(got), one = got?.combine_list?.[0]
  const keys = (o: any) => Object.keys(o ?? {}).sort().join(' ') || '没有'
  stationShape = `待取 ${items.length} 件, 有取件码 ${items.filter(x => x.code).length}, 驿站: ${keys(one)}, 每件: ${keys(one?.combine_track_list?.[0])}`
  stationSeen = true
  AppStorage.set(HINTS.pdd, items)
}

const cached = (id: ShopId) => { const x = AppStorage.get<Orders>(keyOf(id)); return x?.v === 3 ? x : null }
const problems: Partial<Record<ShopId, string>> = {}

/** 京东快递的列表一次请求就有, 先拿来显示. 它没有商品名和图, 订单页读到后换成订单的 */
const KD_ONLY = '只有京东快递的'
let kdShape = ''             // 排查用
async function quickJd(first: boolean, onEach: () => void): Promise<Parcel[]> {
  const from = eraOf('jd')
  try {
    const { items, shape } = await kdList(jdCookie())
    kdShape = shape
    if (eraOf('jd') !== from) return []
    if (shopState('jd') === 'ok') { AppStorage.set(HINTS.jd, items); AppStorage.set(KD_AT, Date.now()) }
    // 还没有订单时才先显示, 不盖掉已有的
    if (first && items.length && !cached('jd') && shopState('jd') === 'ok') { AppStorage.set(keyOf('jd'), { v: 3, t: 0, items, shape: KD_ONLY } as Orders); onEach() }
    return items
  } catch (e) { kdShape = (e as Error).message; return [] }
}

/** 问不到驿站的, 打开脚本时早点补 */
const LATE_KEY = 'express.pdd.late'
/** 只更新京东快递的列表, 取件码和到站都在里面 */
export const loadKd = async () => { if (shopState('jd') === 'ok') await quickJd(false, () => {}) }
/** 后台用: 京东快递和各家订单, 只走直连, 不打开网页 (点箭头时华为过期了的除外). 调用了才开始查.
 * since: 接着查上次没查完的, 那以后查过的不用再问 */
export function loadQuick(force = false, since = Infinity) {
  const gap = (at: number) => force && at < since ? 60_000 : TTL, kd = AppStorage.get<number>(KD_AT) ?? 0
  const one = async (id: ShopId) => {
    if (id === 'pdd') await syncPdd()
    if (id === 'hw') await wakeHw()
    if (shopState(id) !== 'ok' || refused(id) || Date.now() - shopAt(id) < gap(shopAt(id))) return
    if (!(isStore(id) ? await directOrders(id) : await directList(id as 'jd' | 'pdd', () => {}, false))) throw new ParcelError('net', `${SHOPS[id].name}这次没直接给`)
  }
  // 都查完才算完, 有一个没成就算没成
  const both = async (work: Promise<unknown>[]) => { const bad = (await Promise.allSettled(work)).find(r => r.status === 'rejected'); if (bad) throw (bad as PromiseRejectedResult).reason }
  return { jd: () => both([Date.now() - kd < gap(kd) ? Promise.resolve() : loadKd(), one('jd')]), pdd: () => one('pdd'), stores: STORE_IDS.map(id => () => one(id)) }
}

// ── 小米、华为直连 ──────────────────────────────────────
const directs: Partial<Record<ShopId, string>> = {}      // 排查用
const bare = (domain: string) => domain.replace(/^\./, '')
const slim = ({ name, value, domain, path, isSecure, isHTTPOnly }: Kept): Kept => ({ name, value, domain, path, isSecure, isHTTPOnly })
/** 把新收到的 Cookie 换进去. 对方要删的也删 (小米会写成 EXPIRED) */
function mix(old: Kept[], got: (Kept & { expiresDate?: Date | null })[]): Kept[] {
  const rest = old.filter(o => !got.some(c => c.name === o.name && bare(c.domain) === bare(o.domain) && c.path === o.path))
  return [...rest, ...got.filter(c => c.value && c.value !== 'EXPIRED' && !(c.expiresDate && new Date(c.expiresDate).getTime() < Date.now())).map(slim)]
}
/** 查的途中没退出、没换账号才存 */
function learn(id: StoreId, from: number, cookies: Kept[]) {
  const old = readLogin(id)
  if (old?.state === 'ok' && eraOf(id) === from) saveLogin(id, { ...old, cookies })
}
const passOf = () => readLogin('mi')?.cookies.find(c => c.name === 'passToken')?.value
const renewed: Partial<Record<StoreId, string>> = {}      // 排查用
/** 华为商城的登录是哪一份. 发请求前后不一样, 就是途中换过了, 旧的回应不能再存 */
const hwNow = () => readLogin('hw')?.cookies.find(c => c.name === 'euid' && SHOPS.hw.site.test(bare(c.domain)))?.value
/** 华为的防伪码二十分钟就换, 官方网页也是这样去要新的 */
async function newCsrf(from: number): Promise<boolean> {
  const cookies = readLogin('hw')?.cookies ?? [], was = hwNow(), host = 'openapi.vmall.com'
  const res = await fetch(`https://${host}/csrftoken.js`, { timeout: 10, headers: { 'User-Agent': UA, Origin: 'https://m.vmall.com', Referer: 'https://m.vmall.com/', Cookie: cookieFor(host, cookies) } } as any)
  const value = (await res.text()).match(/csrftoken\s*=\s*"([A-Za-z0-9]+)"/)?.[1]
  if (hwNow() !== was) return true
  renewed.hw = value ? '换了防伪码' : '没换到防伪码'
  const { site } = SHOPS.hw, fresh = (res.cookies ?? []).filter(c => site.test(bare(c.domain)) && c.name !== 'CSRF-TOKEN')
  if (value) learn('hw', from, [...mix(cookies, fresh).filter(c => c.name !== 'CSRF-TOKEN' || !site.test(bare(c.domain))), { name: 'CSRF-TOKEN', value, domain: '.vmall.com', path: '/', isSecure: true, isHTTPOnly: false }])
  return !!value
}
/** 小米商城的登录到期了, 走一遍官方网页的登录跳转: 商城 → 账号中心 → 商城. 账号中心还认得就会给新的 */
let renewing: Promise<boolean> | null = null, denied: { was: unknown; t: number } | null = null          // denied: 刚没续上的, 十分钟内不为每一单再问
const renewMi = (from: number) => renewing ??= walkMi(from).finally(() => { renewing = null })
async function walkMi(from: number): Promise<boolean> {
  const { site, sso, orders } = SHOPS.mi, was = passOf()
  let jar = readLogin('mi')?.cookies ?? [], at = `https://m.mi.com/v1/authorize/sso?client_id=180100031051&callback=${encodeURIComponent(orders)}`, got = false
  if (refused('mi')) return false          // 账号中心说过不认, 不反复敲
  const refuse = () => { const old = readLogin('mi'); if (old?.state === 'ok' && eraOf('mi') === from) saveLogin('mi', { ...old, refused: true }) }
  if (!was) { renewed.mi = '没有账号中心的登录, 要重新登录一次'; refuse(); return false }
  if (denied && denied.was === was && Date.now() - denied.t < 10 * 60_000) return false
  let no = false
  for (let hop = 0; hop < 6 && at && !got; hop++) {
    const host = at.match(/^https:\/\/([\w.-]+)(?=[/?#]|$)/i)?.[1] ?? ''
    if (!site.test(host) && !sso!.test(host)) break          // 只带去小米自己的网站
    let next = ''
    const res = await fetch(at, { timeout: 10, headers: { 'User-Agent': UA, Referer: orders, Cookie: cookieFor(host, jar) }, handleRedirect: async (r: { url: string }) => { next = r.url; return null } } as any)
    const fresh = (res.cookies ?? []).filter(c => site.test(bare(c.domain)) || sso!.test(bare(c.domain)))
    jar = mix(jar, fresh)
    const isKey = (c: Kept) => c.name === 'serviceToken' && site.test(bare(c.domain)), key = fresh.filter(c => isKey(c) && c.value && c.value !== 'EXPIRED').pop()
    got = !!key
    if (key) jar = [...jar.filter(c => !isKey(c)), slim(key)]          // 旧的一份不留, 不然两份一起带过去
    no = fresh.some(c => c.name === 'passToken' && c.value === 'EXPIRED')
    at = next
  }
  renewed.mi = got ? '续上了登录' : '账号中心没认, 没续上'
  // 小组件和脚本不在一起跑, 途中可能在那边换了账号
  if (passOf() !== was) return false
  denied = got ? null : { was, t: Date.now() }
  if (got) learn('mi', from, jar)
  else if (no) refuse()
  return got
}
/** 华为商城的登录几小时就没了. 照官方授权页走一遍: 问去哪登录 → 账号中心给凭证 → 换成回商城的网址 → 商城给新的 */
let walking: Promise<boolean> | null = null, walked = 0          // walked: 上次走的时间, 十分钟内不为每一单再走
const renewHw = (from: number) => walking ??= walkHw(from).finally(() => { walking = null })
async function walkHw(from: number): Promise<boolean> {
  if (refused('hw') || Date.now() - walked < 10 * 60_000) return false          // 账号中心说过不认, 不反复敲
  const { site, sso, enter } = SHOPS.hw, hostOf = (at: string) => at.match(/^https:\/\/([\w.-]+)(?::\d+)?(?=[/?#]|$)/i)?.[1] ?? '', ours = (at: string) => site.test(hostOf(at)) || sso!.test(hostOf(at))
  const was = hwNow()
  let jar = readLogin('hw')?.cookies ?? [], step = '授权页', got = false, no = false
  const ask = async (at: string, form?: string) => {
    if (!ours(at)) throw new Error('没给下一步')          // 只带去华为自己的网站
    let next = ''
    const res = await fetch(at, {
      timeout: 10, handleRedirect: async (r: { url: string }) => { next = r.url; return null },
      headers: { 'User-Agent': UA, Cookie: cookieFor(hostOf(at), jar), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded', interfaceVersion: 'v3', fromLoginAuth: 'false', Origin: `https://${hostOf(at)}` } : {}) },
      ...(form ? { method: 'POST', body: form } : {}),
    } as any)
    walked = Date.now()          // 有回应就算走过, 断网不算
    jar = mix(jar, (res.cookies ?? []).filter(c => site.test(bare(c.domain)) || sso!.test(bare(c.domain))))
    return { next, data: form ? parsedText(await res.text()) : null }
  }
  try {
    let at = s((await ask(`https://${hostOf(enter!)}/oauth2/ajax/getLoginWay`, enter!.split('?')[1])).data?.loginInteractInfo?.cas?.casLoginRedirectUrl)
    if (at) step = '账号中心'
    for (let hop = 0; hop < 4 && !/\/loginCallback\?/.test(at) && !no; hop++) {
      at = (await ask(at)).next
      no = /\/CAS\/(portal|mobile)\//.test(at)          // 要人来登录
    }
    if (!no) {
      step = '换网址'
      at = s((await ask(`https://${hostOf(at)}/oauth2/ajax/login`, at.slice(at.indexOf('?') + 1))).data?.code)
      if (!site.test(hostOf(at))) throw new Error('没给商城的网址')
      step = '回商城'
      at = (await ask(at)).next
      got = site.test(hostOf(at))
    }
  } catch (e) { step += ` ${(e as Error).message}` }
  renewed.hw = got ? '续上了登录' : no ? '账号中心没认, 要重新登录一次' : `没续上, 停在${step}`
  log(`华为商城: ${renewed.hw}`)
  // 小组件和脚本不在一起跑, 途中那边可能已经换了新的
  if (hwNow() !== was) return true
  if (got) learn('hw', from, jar)
  else if (no) {
    const old = readLogin('hw')
    if (old?.state === 'ok' && eraOf('hw') === from) { saveLogin('hw', { ...old, refused: true }); return autoHw() }
  }
  return got
}

// 账号中心的登录一两个小时就没, 只能重新登录. 用户愿意的话, 账号密码存进钥匙串, 过期了在后台打开官方登录页替他填
const HW_KEY = 'express.hw.account'
type HwAccount = { account: string; password: string; tried?: number; miss?: number; stop?: boolean }          // miss: 连着几次交了没反应, 三次就停. stop: 密码不对或要验证, 等用户自己来, 不再试
const readHw = (): HwAccount | null => parsedText(Keychain.get(HW_KEY))
const saveHw = (x: HwAccount) => { if (!Keychain.set(HW_KEY, JSON.stringify(x))) throw new ParcelError('net', '账号密码没能存进钥匙串') }
/** 改用官方网页登录的, 可能换了账号, 也可能不想存. 留着的话过期后会登回以前那个 */
export const forgetHw = () => Keychain.remove(HW_KEY)
export const hwAccount = () => { const x = readHw(); return { account: x?.account ?? '', password: x?.password ?? '' } }
/** 登录途中要验证码: 发去哪、页面怎么说、重发按钮上的字、上次填错的提示 */
export type HwCode = { to: string; say: string; again: string; bad: string }
/** 登录页的界面. 要验证码时叫 code, 用户做了什么每半秒来拿一次. 不认识的验证用 web 把官方页面给用户看, 关掉才返回 */
export type HwAsk = { code: (now: HwCode) => void; take: () => { code: string } | 'again' | 'web' | 'stop' | null; trust: () => boolean; web: (web: WebViewController, asked: boolean) => Promise<void> }
/** 按页面上的 ht 属性找东西. 名字来自官方登录页自己的脚本 */
const HW_FIND = `if (!/^id\\d*\\.cloud\\.huawei\\.com$/.test(location.hostname) || location.protocol !== 'https:') return ''
  var q = function (h) { return document.querySelector('[ht="' + h + '"]') }
  var shown = function (e) { if (!e) return false; for (; e && e.nodeType === 1; e = e.parentElement) if (getComputedStyle(e).display === 'none') return false; return true }
  var say = function (e) { return e ? (e.innerText || e.textContent || '').replace(/\\s+/g, ' ').trim() : '' }
  var put = function (e, v) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })) }
  var tap = function (h) { var e = q(h); if (e) (e.querySelector('.hwid-btn') || e).click() }
  `
const hwCode = (code: string) => `${HW_FIND}var one = q('input_authentication_authcode'), v = ${JSON.stringify(code)}
  // 六个格子的那种会去掉和上次一样的数字, 先清空再填
  var six = function (v) { for (var i = 0; i < 6; i++) { var e = q('input_code_' + (i + 1)); if (e) put(e, v[i] || '') } }
  if (shown(one)) put(one, v); else { six(''); setTimeout(function () { six(v) }, 150) }
  setTimeout(function () { tap('click_dialog_rightbtn') }, 500); return ''`
const hwTap = (name: string) => `${HW_FIND}tap(${JSON.stringify(name)}); return ''`
/** 在官方登录页里跑. 没点过登录就填好点一下, 点过就看页面怎么说 */
const typeIn = (x: HwAccount, sent: boolean) => `${HW_FIND}if (${sent}) {
    var bad = [].slice.call(document.querySelectorAll('.hwid-input-msg-error, .hwid-errorDiv')).filter(shown).map(function (e) { return (e.textContent || '').trim() }).filter(Boolean)[0] || ''
    if (shown(q('click_login_trustBrowser_trust'))) return 'trust'
    if (shown(q('text_common_simpleDialog_dialog'))) return 'verify'
    if (shown(q('input_authentication_authcode')) || shown(q('input_code_1'))) return 'code:' + JSON.stringify({ to: say(document.querySelector('#accountDiv')).slice(0, 40), say: say(q('text_common_baseDialog_description')).slice(0, 90), again: say(q('click_authentication_getAuthcode')).slice(0, 20), bad: bad })
    if (bad) return 'bad:' + bad
    return ['input_pwdlogin_imgCode', 'text_common_baseDialog_dialog'].some(function (h) { return shown(q(h)) }) ? 'verify' : ''
  }
  var a = q('input_pwdlogin_account'), p = q('input_enter_password1'), go = q('click_pwdlogin_submitLogin')
  if (!shown(a) || !shown(p)) { var to = q('click_smslogin_changeToPwd'); if (to) to.click(); return '' }
  put(a, ${JSON.stringify(x.account)}); put(p, ${JSON.stringify(x.password)})
  var b = go && (go.querySelector('.hwid-btn') || go)
  if (!b || /hwid-disabled/.test(b.className)) return ''
  b.click(); return 'sent'`
/** 后台登录没有 ui, 要验证就算没成. 点了登录时叫 went. 返回有没有真的填过密码 */
async function typeHw(x: HwAccount, ui?: HwAsk, went?: () => void): Promise<boolean> {
  const from = eraOf('hw')
  return visit('hw', async web => {
    const host = () => (web.url ?? '').match(/^https:\/\/([\w.-]+)/)?.[1] ?? ''
    const inside = async () => SHOPS.hw.site.test(host()) && (await web.getAllCookies()).some(c => c.name === 'euid' && c.value && SHOPS.hw.site.test(bare(c.domain)))
    web.loadURL(SHOPS.hw.enter!)
    const run = (js: string) => web.evaluateJavaScript<any>(js).then(r => String(r ?? ''), () => '')
    let sent = 0, last = 0, typed = -9, ok = false, ask = false, asked = false, trusted = false          // last: 最近一次有动静. 填验证码时不催, 平时半分钟没动静就算没成
    for (let i = 1, at = ''; i <= 1200 && i <= last + 60 && !ok && !ask; i++) {
      await sleep(500)
      if (ok = await inside()) break
      const act = ui?.take()
      if (act === 'stop') throw new ParcelError('login', '没登录完')
      if (act === 'web') { ask = asked = true; break }
      if (act) { await run(act === 'again' ? hwTap('click_authentication_getAuthcode') : hwCode(act.code)); last = i; if (act !== 'again') typed = i; continue }
      const got = await run(typeIn(x, sent > 0)), now = got.split(':')[0]
      if (now !== at && now) log(`华为商城登录: ${at = now}`)
      if (got === 'sent') { sent = last = i; went?.() }
      else if (ui && now === 'code') { const c = parsedText(got.slice(5)) as HwCode; ui.code(i > typed + 2 ? c : { ...c, bad: '' }); last = i }          // 刚填完时可能还是上一次的提示
      else if (ui && got === 'trust') { if (!trusted) await run(hwTap(`click_login_trustBrowser_${ui.trust() ? 'trust' : 'dontTrust'}`)); trusted = true; last = i }
      // 刚点完时可能还留着旧的提示
      else if (now === 'bad' && i > sent + 2) throw new ParcelError('login', got.slice(4, 80))
      else ask = got === 'verify' || now === 'code' || got === 'trust'
    }
    if (!ok && ui) { log('华为商城登录: 打开官方页面'); await ui.web(web, asked); ok = await inside() }
    if (!ok) throw ui ? new ParcelError('login', '还没登录成功，再试一次') : ask ? new ParcelError('verify', '华为要验证') : new ParcelError('net', sent ? '登录后没反应' : '登录页没打开')
    if (eraOf('hw') !== from) throw new ParcelError('login', '已经退出了')
    if (!await keep('hw', web, true)) throw new ParcelError('login', '已经退出了')
    return sent > 0
  }, true)
}
/** 用户自己点的登录. 登录成了才存密码 */
export async function loginHw(account: string, password: string, ui: HwAsk) {
  // 还登录着时直接就进去了, 没核对过的密码不存
  if (await typeHw({ account, password }, ui)) saveHw({ account, password })
  const now = cached('hw')
  if (now) AppStorage.set(keyOf('hw'), { ...now, t: 0 })
  renew('hw')
}
let typing: Promise<boolean> | null = null
const autoHw = () => typing ??= autoTypeHw().catch(e => { console.error(e); return false }).finally(() => { typing = null })
async function autoTypeHw(): Promise<boolean> {
  const x = readHw()
  // 小组件里开不了网页. 点小组件上的箭头是在 App 的进程里跑 (app_intents), 可以开
  if (!x || !/^(index|home_screen|app_intents)$/.test(Script.env ?? '')) return false
  const tired = (x.miss ?? 0) > 2
  if (x.stop || tired || Date.now() - (x.tried ?? 0) < 10 * 60_000) { log(`华为商城: 没用存着的密码登录, ${x.stop ? '上次密码不对或要验证' : tired ? '连着三次没反应' : '十分钟内试过'}`); return false }
  log('华为商城: 开始用存着的密码登录')
  // 点了登录才记时间. 还没点脚本就被关掉的不算, 下次打开接着试. 途中用户自己登录好了就不动他新存的
  const from = eraOf('hw'), done = (miss = x.miss, stop?: boolean) => { if (eraOf('hw') === from && readHw()?.password === x.password) saveHw({ ...x, tried: Date.now(), miss, stop }) }
  let went = false
  try { await typeHw(x, undefined, () => { went = true; done() }) } catch (e) {
    const { kind, message } = e as ParcelError
    log(`华为商城: 用存着的密码没登录成, ${message}`)
    done((x.miss ?? 0) + (went ? 1 : 0), kind === 'login' || kind === 'verify')
    return false
  }
  done(0)
  reopen('hw')
  log('华为商城: 用存着的密码登录好了')
  return true
}
/** 以前就过期了的, 打开脚本时先试着登录 */
export const wakeHw = async () => { if (refused('hw') || shopState('hw') === 'expired') await autoHw() }
/** 和官方网页发一样的请求, 只带那个网址自己的 Cookie. 返回里补上网址, 和从网页抄到的一样读 */
async function postStore(id: StoreId, q: Ask, from: number): Promise<any> {
  const { site, orders } = SHOPS[id], cookies = readLogin(id)?.cookies ?? [], was = hwNow(), origin = orders.match(/^https:\/\/[^/]+/)![0]
  const csrf = id === 'hw' ? cookies.find(c => c.name === 'CSRF-TOKEN' && site.test(bare(c.domain)))?.value : undefined
  const res = await fetch(q.url, {
    method: 'POST', timeout: 15,
    headers: {
      'User-Agent': UA, Origin: origin, Referer: `${origin}/`, 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': q.form ? 'application/x-www-form-urlencoded' : 'application/json;charset=UTF-8', ...q.headers, ...(csrf ? { CsrfToken: csrf } : {}),
      Cookie: cookieFor(q.url.split('/')[2], cookies),
    },
    body: q.form ? Object.entries(q.body).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&') : JSON.stringify(q.body),
  } as any)
  // 接口顺便给的新登录也要存, 不然旧的到期就断了
  const fresh = (res.cookies ?? []).filter(c => site.test(bare(c.domain)))
  if (fresh.length && (id !== 'hw' || hwNow() === was)) learn(id, from, mix(readLogin(id)?.cookies ?? [], fresh))
  return { ...parsedText(await res.text()), __url: q.url }
}
/** 说登录或防伪码到期了, 就先续上再问一次 */
async function askStore(id: StoreId, q: Ask): Promise<any> {
  const from = eraOf(id), was = hwNow()
  let r = await postStore(id, q, from)
  if (id === 'mi') return s(r.code) === '10001002' && await renewMi(from) ? postStore(id, q, from) : r
  if (s(r.resultCode) === '200916' && hwNow() !== was) r = await postStore(id, q, from)          // 等的时候别的查询已经续上了
  // 防伪码和登录可能一起到期, 换了登录又要新的防伪码
  for (let n = 0, last = ''; n < 3; n++) {
    const code = s(r.resultCode)
    if (code === last) break          // 换了还是同一个原因
    last = code
    if (!(code === '200917' ? await newCsrf(from) : code === '200916' && await renewHw(from))) break
    r = await postStore(id, q, from)
  }
  return r
}
/** 小组件不用再往后翻了 */
function gotAll(id: ShopId, seen: Set<string>): boolean {
  const old = cached(id)
  return old?.shape !== KD_ONLY && enough(old?.items, x => seen.has(x.order!.slice(x.order!.indexOf(':') + 1)))
}
/** 问不到, 或者一单都没有时返回 false, 再打开官方网页看 */
async function directOrders(id: StoreId): Promise<boolean> {
  const { direct, list, idOf } = STORES[id], pages: any[][] = [], seen = new Set<string>()
  const from = eraOf(id)
  let cut = false
  if (!direct) return false
  try {
    for (let n = 1; n <= 3; n++) {
      if (n > 1) await sleep(500)
      const r = await askStore(id, direct.list(n)), got = list(r)
      // 真的一单都没有. 以前有过的不信, 打开网页再看一眼
      if (n === 1 && got && !got.length && !cached(id)?.items.length) break
      if (n === 1 && !got?.length) { directs[id] = `没直连成: ${(s(r.description) || s(r.info) || s(r.resultCode) || '没有订单').replace(/\d/g, '0').slice(0, 40)}`; return false }
      const fresh = (got ?? []).filter(o => !seen.has(idOf(o)))
      if (!fresh.length) break
      fresh.forEach(o => seen.add(idOf(o)))
      pages.push(fresh)
      if (gotAll(id, seen)) { cut = true; break }
    }
  } catch (e) { cut = true; if (!pages.length) { directs[id] = `没直连成: ${(e as Error).message}`; return false } }
  if (shopState(id) === 'ok' && eraOf(id) === from) {
    store(id, pages, cut); directs[id] = '直连'
    if (refused(id)) saveLogin(id, { ...readLogin(id)!, refused: undefined })          // 又查得到了, 后台接着查
  }
  return true
}
async function directStore(id: StoreId, order: string): Promise<PageRead | null> {
  const { direct, trace } = STORES[id]
  if (!direct?.one) return null
  const r = await askStore(id, direct.one(order)).catch(() => null), got = r && trace([r])
  if (!got?.nos.length) return null
  reads[id] = `直连, 运单号 ${got.nos.length} 个, 物流 ${got.steps.length} 条`
  const eta = etaIn(r, got.steps)
  if (!eta) noEta(SHOPS[id].name, r)
  return { no: got.nos[0], nos: got.nos, steps: got.steps, company: got.company, more: kept({ eta }) }
}

// ── 京东、拼多多直连 ────────────────────────────────────
const snake = (x: any): any => Array.isArray(x) ? x.map(snake) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`), snake(v)])) : x
/** 拼多多的订单. 接口和页面里的写法不一样, 统一成接口的. 页面画好后 orderAmount 是元, orderAmountCent 才是分. type 2 是几单合在一起付的 */
export function pddOrders(r: any): any[] {
  const a = holder(r, 'orders')?.orders, list = (Array.isArray(a) ? a : []).flatMap(o => Number(o?.type) === 2 && Array.isArray(o.orders) ? o.orders : [o])
  return list.map(o => { if (o?.order_sn) return o; const x = snake(o); return { ...x, order_amount: x?.order_amount_cent } }).filter(o => s(o.order_sn) && s(o.order_status_prompt))
}
const cookiesOf = (id: ShopId) => readLogin(id)?.cookies ?? []
/** 直接问订单. 问不到时返回 false, 再打开官方网页看 */
async function directList(id: 'jd' | 'pdd', onEach: () => void, open = true): Promise<boolean> {
  const from = eraOf(id), cookies = cookiesOf(id), good = () => shopState(id) === 'ok' && eraOf(id) === from, pages: any[][] = [], seen = new Set<string>()
  const key = (o: any) => s(o.orderId) || s(o.order_sn) || s(o.waybillFloor?.waybillNo)
  let offset = '', none = false, cut = false
  for (let n = 1; n <= 3; n++) {
    if (n > 1) await sleep(500)
    let list: any[] = []
    // 后面几页没读到时, 先用已经读到的
    const later = (e: unknown) => { if (n === 1) throw e; return null }
    let r: any
    if (id === 'jd') {
      r = await jdPage(cookies, n).catch(later)
      list = (ordersIn(r) ?? []).filter(isFull)
      if (n === 1) none = Array.isArray(holder(r, 'orderList')?.orderList) && !holder(r, 'orderList').orderList.length
    } else {
      const has = (r: any) => pddOrders(r).length > 0
      // 整个网页很大, 小组件内存小, 先问接口, 不给再读网页
      const small = Script.env === 'widget', page = () => pddPage(cookies, '/orders.html', has)
      r = (n === 1 && !small && await page()) || await pddAsk(cookies, 'aristotle/order_list_v4', { type: 'all', page: n, size: 20, origin_host_name: 'mobile.yangkeduo.com', scene: 'order_list_h5', ...(offset ? { offset } : {}) }, r => Array.isArray(r.orders)).catch(later) || (n === 1 && small && await page())
      list = pddOrders(r)
      if (n === 1) none = Array.isArray(r?.orders) && !r.orders.length
      offset = s(list[list.length - 1]?.offset) || s(list[list.length - 1]?.order_sn)
    }
    if (n > 1 && !r) cut = true
    const fresh = list.filter(o => !seen.has(key(o)))
    if (!fresh.length) break
    fresh.forEach(o => seen.add(key(o)))
    pages.push(fresh)
    if (gotAll(id, seen)) { cut = true; break }
  }
  if (!good()) return true          // 查的途中退出了
  // 真的一单都没有. 以前有过的不信, 打开网页再看一眼
  if (!pages.length && (!none || cached(id)?.items.length)) return false
  store(id, pages, cut)
  if (id === 'pdd') {
    onEach()
    const got = await directStations(cookies).catch(() => { stationSeen = false; stationShape = '没连上'; return null })
    if (got === false && open) await visit('pdd', (web, _, extra) => readStations(web, extra))
    AppStorage.set(LATE_KEY, !got && !open)
  }
  return true
}
const stationsOf = (r: any) => holder(r, 'combine_list') ?? holder([r], 'packageInfo')?.packageInfo ?? null
/** 驿站里待取的件 */
async function directStations(cookies: Kept[]): Promise<boolean> {
  const from = eraOf('pdd'), has = (r: any) => !!holder(r, 'combine_list') || emptyStations(r) || emptyStations(stationsOf(r))
  const r = await pddPage(cookies, '/mdkd/package', has) ?? await pddAsk(cookies, 'express_trackbox/station/package', {}, has)
  if (!r) return false
  if (shopState('pdd') === 'ok' && eraOf('pdd') === from) keepStations(holder(r, 'combine_list') ?? {})
  return true
}
const lines = new Map<string, Track>()
/** 直接问一单的物流. 问不到时是 null */
async function directTrace(x: Parcel, map: boolean): Promise<PageRead | null> {
  const id = x.order!.slice(x.order!.indexOf(':') + 1), cookies = cookiesOf(x.shop as ShopId)
  if (shopState(x.shop as ShopId) !== 'ok') return null
  if (x.shop === 'jd') {
    if (!/^\d+$/.test(id)) return null
    const [r, line] = await Promise.all([jdTrack(cookies, id), map ? jdMap(cookies, id).catch(() => null) : null])
    // 物流没给时, 已经拿到的路线留着, 不用在网页里再等一次
    if (!r) { const track = trackIn(line); if (track) lines.set(id, track); return null }
    const all = [r, line].filter(Boolean), steps = jdSteps(all)
    if (!steps.length && (!r.others || holder(r, 'orderInfoItemInfoList'))) return null
    // 一单分几个包裹时, 别的包裹到哪了要一个个问. 第一个就是刚读到的
    const packs = holder(r, 'packages')?.packages
    if (map && Array.isArray(packs) && packs.length > 1) for (const [i, p] of packs.slice(0, 6).entries()) {
      if (i) await sleep(1000)          // 一个个慢慢问, 被拒了 direct.ts 会先停住
      const one = i && s(p?.code) ? jdSteps(await jdPack(cookies, id, s(p.code), s(p.virtual3cChildOrderId)).catch(() => null)) : i ? [] : steps
      if (p && one[0]) p.__steps = one
      if (p && one[0]) p.__last = `${one[0].time.slice(5, 16)} ${one[0].text}`
    }
    return jdRead(all, steps, '', map)
  }
  const r = await pddPage(cookies, `/goods_express.html?order_sn=${encodeURIComponent(id)}`, r => !!holder(r, 'shipping')?.shipping)
  if (!r) return null
  const ship = holder(r, 'shipping').shipping, own = s(ship?.trackingNumber) || s(ship?.tracking_number), jump = s(holder(r, 'packageInfoJumpUrl')?.packageInfoJumpUrl)
  // 一单分几个包裹的清单要另外问, 问不到就先看这一个
  if (jump) {
    const q = Object.fromEntries((jump.split('?')[1] ?? '').split('&').map(p => p.split('=').map(decodeURIComponent)))
    const packs = await pddAsk(cookies, 'express/split/pack', { order_sn: id, tracking_number: q.tracking_number || own, shipping_id: q.shipping_id, jump_type: q.jump_type, partial_shipment_period: q.partial_shipment_period }, r => Array.isArray(r?.result?.list), true).catch(() => null)
    if (packs) return pddRead([r, { ...packs, __url: 'api/express/split/pack' }], pddSteps(r), own, map)
  }
  return pddRead([r], pddSteps(r), own, map)
}
/** 拼多多页面里写着的时间线, 最新的在前 */
export function pddSteps(r: any): Step[] {
  const list = holder(r, 'shipping')?.shipping?.traces
  return (Array.isArray(list) ? list : []).map((x: any): Step => { const text = s(x?.info) || s(x?.desc); return { time: s(x?.time).replace(/\s+/, ' ') || stamp(s(x?.timestamp).padEnd(13, '0')), status: s(x?.realStatus) || s(x?.statusDesc) || s(x?.status_desc) || s(x?.status), text, province: '', city: '', tel: telIn(text) } }).filter(x => x.text && x.time)
}
/** 直接问订单详情. ok 看够不够全, 不够就不算 */
export async function directDetail<T>(x: Parcel, read: (r: any) => T | null): Promise<T | null> {
  const id = x.order!.slice(x.order!.indexOf(':') + 1), cookies = cookiesOf(x.shop as ShopId)
  if (shopState(x.shop as ShopId) !== 'ok') return null
  const r = x.shop === 'jd' ? await jdDetail(cookies, id) : x.shop === 'pdd' ? await pddPage(cookies, `/order.html?order_sn=${encodeURIComponent(id)}`, r => !!read(r)) : null
  const got = r ? read(r) : null
  orderShape = r ? `直连, ${got ? '够了' : '不全'}, 楼层: ${namesIn(r) || '没有'}`  + (namesIn(r) ? '' : `, 外层: ${Object.keys(r).join(' ')}, 里面: ${Object.keys(r.data && typeof r.data === 'object' ? r.data : {}).join(' ') || typeof r.data}, floors: ${Array.isArray(r.data?.floors) ? `${r.data.floors.length} 个` : typeof r.data?.floors}`) : '直连没给'
  return got
}
/** 拼多多绑定的号码. 问不到时是 null */
export async function pddPhones(): Promise<{ phone: string; name: string; common: boolean; shared: boolean }[] | null> {
  if (shopState('pdd') !== 'ok') return null
  const cookies = cookiesOf('pdd'), page = (await pddPage(cookies, '/mdkd/cellPhoneList', r => r.cellPhoneList?.fetchListSuccess === true))?.cellPhoneList
  const list = page?.mobileList ?? (await pddAsk(cookies, 'apoc/express/detail', {}, r => r.success === true && Array.isArray(r.new_binding_list)))?.new_binding_list
  if (!Array.isArray(list)) return null
  // 还被别的拼多多账号绑着的那个
  const other = page?.bindedMobileInfo ?? (list.length ? await pddAsk(cookies, 'apoc/express/detail/find/bind', { scene: '2' }, r => r.success !== false && !r.error_code).catch(() => null) : null)
  return list.map((x: any) => ({ phone: s(x?.mock_mobile), name: s(x?.alias), common: !!x?.commonly_used, shared: !!other?.capp_user_info_list?.length && s(other.mobile_id) === s(x?.mobile_id) })).filter(x => x.phone)
}
type PddCode = { code: string; seconds: number; phone?: string }
const codeOf = (r: any): PddCode => ({ code: s(r.identification_code), seconds: Math.max(60, (Number(r.expire_mills) || 600_000) / 1000), phone: maskPhone(JSON.stringify(r.mobile_info ?? '')) })
/** 官方身份码网页自己要到的码. 直接问常被拒 (网页带了风控签名), 所以听它的 */
export const pddCodeIn = (extra: any[]): PddCode | null => { const r = extra.filter(x => /generate_identification_code/.test(String(x?.__url)) && s(x?.result?.identification_code)).pop(); return r ? codeOf(r.result) : null }
/** 用户刚在官方网页里看到的码, 回来接着显示. 只用一次, 再要就换新的 */
let shown: { code: PddCode; until: number } | null = null
/** 拼多多的身份码. 和官方页面一样先看绑没绑手机号, 没绑的不出码 */
export async function pddCode(): Promise<PddCode | null> {
  const last = shown, left = last ? (last.until - Date.now()) / 1000 : 0
  shown = null
  if (last && left > 30 && shopState('pdd') === 'ok') return { ...last.code, seconds: left }
  if (shopState('pdd') === 'ok') {
    const bind = await pddAsk(cookiesOf('pdd'), 'apoc/binding/mobile/dsd/fast/bind/c/mobile/pre/check', {}, r => 'has_binding_express_mobile' in r)
    if (bind && !bind.has_binding_express_mobile) throw new ParcelError('net', '拼多多要先绑定收快递的手机号，才有身份码')
  }
  const r = shopState('pdd') === 'ok' ? (await pddAsk(cookiesOf('pdd'), 'express_trackbox/generate_identification_code', { entry_source: 'APP' }, r => !!s(r?.result?.identification_code)))?.result : null
  return r ? codeOf(r) : null
}

const SCROLL = `window.scrollTo(0, document.documentElement.scrollHeight)
  document.querySelectorAll('div,taro-scroll-view-core').forEach(function(e){ if (e.scrollHeight > e.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(e).overflowY)) e.scrollTop = e.scrollHeight })
  return 1`

/** 半小时内用上次的; 用户下拉也至少隔 1 分钟. 先拿到一部分时会叫 onEach */
export async function loadOrders(id: ShopId, force = false, onEach: () => void = () => {}): Promise<void> {
  const old = cached(id)
  // 以前存的没有店铺和价格, 早点重读一次. 后台没续上登录的也早点试, 续得上还是要重新登录, 当场有结果
  const thin = (id === 'jd' || id === 'pdd') && !!old?.items.length && old.b !== 2 && !problems[id]
  if (old && Date.now() - old.t < (force || thin || refused(id) || (id === 'pdd' && AppStorage.get(LATE_KEY)) ? 60_000 : TTL)) return
  delete problems[id]
  if (isStore(id) && shopState(id) === 'ok' && await directOrders(id)) return onEach()
  let quick: Parcel[] | null = id === 'jd' ? null : []
  const asked = id === 'jd' ? quickJd(!old, onEach).then(items => { quick = items }) : undefined
  if ((id === 'jd' || id === 'pdd') && shopState(id) === 'ok' && await directList(id, onEach)) {
    await asked
    // 商城里没有订单, 京东快递里可能有别人寄来的
    if (id === 'jd' && quick?.length && !cached(id)?.items.length && shopState(id) === 'ok') AppStorage.set(keyOf(id), { v: 3, t: Date.now(), items: quick, shape: KD_ONLY } as Orders)
    return onEach()
  }
  await visit(id, async (web, caught, extra) => {
    web.loadURL(SHOPS[id].orders)
    const from = Date.now()
    // 京东快递有结果时, 订单页等 12 秒就够了
    const got = await until(id, web, 25, () => caught.length || (quick?.length && Date.now() - from > 12_000 ? -1 : null))
    if (!alive(id, web)) return          // 查的途中退出了
    if (!got || got < 0) {
      const why = got ? null : await stuck(id, web, `${SHOPS[id].name}没返回订单`)
      problems[id] = `没等到订单, 停在 ${place(web.url ?? '')}`
      await asked
      if (!quick?.length) throw why ?? new ParcelError('net', `${SHOPS[id].name}没返回订单，稍后再试`)
      // 有以前的订单就留着, 没有时显示京东快递的
      const kept = old?.items.length && old.shape !== KD_ONLY ? old : { items: quick, shape: KD_ONLY }
      if (alive(id, web)) AppStorage.set(keyOf(id), { ...kept, v: 3, t: Date.now() } as Orders)
      return
    }
    store(id, caught)
    onEach()
    // 往下翻两页, 没有新的就算了
    for (let i = 0; i < 2; i++) {
      const n = caught.length
      await web.evaluateJavaScript(SCROLL).catch(() => null)
      for (let k = 0; k < 8 && caught.length === n; k++) await sleep(250)
      if (caught.length === n) break
    }
    if (!alive(id, web)) return
    await keep(id, web, true)
    store(id, caught)
    if (id === 'pdd') { onEach(); await readStations(web, extra); AppStorage.set(LATE_KEY, false) }
  })
}

// ── 物流 ────────────────────────────────────────────────
const ways = () => {
  const all = AppStorage.get<Record<string, Way>>(WAYS_KEY) ?? {}
  // 2.17.5 以前会把收货地址当成最新物流存下来, 清掉
  if (!Object.values(all).some(w => ADDRESS.test(w.last ?? ''))) return all
  const clean = Object.fromEntries(Object.entries(all).map(([k, w]) => [k, ADDRESS.test(w.last ?? '') ? { ...w, last: undefined, t: 0 } : w]))
  AppStorage.set(WAYS_KEY, clean)
  return clean
}

function joined(): Parcel[] {
  const all = ordered(), out: Parcel[] = all.map(x => {
    if (x.group === 'done' || (x.shop !== 'jd' && x.shop !== 'pdd')) return x
    const h = hints(x.shop).find(h => h.group === 'pickup' && ((h.no && h.no === x.no) || (h.order && h.order === x.order)))
    // 原来在路上的, 时间是上一条物流的, 不能当成到站时间
    return h ? { ...x, no: x.no || h.no, group: 'pickup', status: h.status, code: h.code ?? x.code, station: h.station ?? x.station, address: h.address ?? x.address, tel: h.tel ?? x.tel, time: x.group === 'pickup' ? x.time : h.time } : x
  })
  // 驿站里有、订单里没有的 (家人的) 也列出来
  for (const h of hints('pdd')) if (!all.some(x => (h.no && x.no === h.no) || (h.order && x.order === h.order))) out.push(h)
  // 京东快递里不是京东订单的件也一样. 等订单的运单号都问过了再列, 不然同一件会出现两次
  // 没发货时问的不算: 那时还没有运单号. 列表是半小时前读的, 可能已经发货了
  const asked = ways(), jd = all.filter(x => x.shop === 'jd'), recent = Date.now() - (cached('jd')?.t ?? 0) < TTL
  const sure = jd.every(x => { const w = asked[wayKey(x)]; return x.group === 'done' || x.no || (w && (UNSENT.test(x.status) ? recent : !UNSENT.test(w.status ?? ''))) })
  // 签收了的, 可能就是一单还没有运单号的. 那天签收的, 或者还没问过的, 有这种单就先不列
  const maybe = (h: Parcel) => jd.some(x => x.group === 'done' && !x.no && (x.time ? x.time.slice(0, 10) === h.time?.slice(0, 10) : !asked[wayKey(x)]))
  for (const h of hints('jd')) if ((h.group === 'pickup' || (sure && (h.group !== 'done' || !maybe(h)))) && !jd.some(x => x.no === h.no || x.nos?.includes(h.no) || x.order === h.order)) out.push(h)
  return out
}
/** 单独查到的按这个存. 一单分几个包裹时每个包裹各存各的 */
const wayKey = (x: Parcel) => ownKey(x)
/** 订单加上单独查到的运单号和物流. 一单分几个包裹时, 每个包裹一条 */
function ordered(): Parcel[] {
  const known = ways()
  return SHOP_IDS.flatMap(id => { const got = cached(id); return (got?.items ?? []).map(x => ({ x, t: got!.t })) }).flatMap(({ x, t }) => {
    const nos = known[wayKey(x)]?.nos ?? []
    return [x, ...nos.slice(1).map((no): Parcel => ({ ...x, no, nos, part: true, code: undefined, station: undefined, last: undefined, eta: undefined, time: undefined, ...(x.group === 'done' ? {} : { group: 'moving', status: '运输中' }) }))].map(x => ({ x, t }))
  }).map(({ x, t }) => {
    const w = known[wayKey(x)]
    if (!w) return x
    // 订单是后来读的, 而且说已经到站了, 就不用以前查的物流
    if (t > w.t && x.group === 'pickup' && w.group === 'moving') return { ...x, no: x.no || w.no, nos: w.nos, ordered: w.ordered ?? x.ordered }
    // 以前查的是没发货, 后来读的订单说已经发了, 也用订单的
    if (t > w.t && x.group !== 'done' && UNSENT.test(w.status ?? '') && !UNSENT.test(x.status)) return { ...x, no: x.no || w.no, nos: w.nos, ordered: w.ordered ?? x.ordered }
    // 订单后来又读过, 而且最新一条比单独查的还新, 用订单的. 没写时间的, 看单独查过以后列表里的字变了没有
    if (t > w.t && x.group !== 'done' && w.group !== 'done' && !(w.group === 'pickup' && x.group === 'moving') && x.last && (x.time && w.time ? x.time > w.time : w.list !== undefined ? x.last !== w.list : (!w.time || UNSENT.test(w.status ?? '')) && x.last !== w.last)) return { ...x, code: x.code ?? (x.group === 'pickup' ? w.code : undefined), no: x.no || w.no, nos: w.nos, company: w.company || x.company, ordered: w.ordered ?? x.ordered, eta: x.eta ?? (x.group === 'moving' ? w.eta : undefined), station: x.station ?? w.station }
    // 2.22.0 以前会把「打包完成」当成签收存下来
    const group = x.group === 'done' ? 'done' : w.group === 'done' && UNSENT.test(w.status ?? '') ? 'moving' : w.group ?? x.group
    // 有新物流才换掉订单里的状态
    return { ...x, no: x.no || w.no, nos: w.nos, company: w.company || x.company, group, time: x.time || (group !== 'done' || w.group === 'done' ? w.time : undefined) || undefined,          // 在路上时查的时间不是签收时间
      ordered: w.ordered ?? x.ordered, ...(w.status && x.group !== 'done' ? { status: w.status, last: w.last, time: w.time } : {}), eta: group === 'moving' ? (t > w.t && x.eta) || (w.eta ?? x.eta) : undefined, station: w.station ?? x.station, code: group === 'pickup' ? w.code ?? x.code : undefined }
  })
}
/** 订单加上单独查到的运单号和物流. 除了京东, 签收了又没有运单号的不列, 分不清和菜鸟、顺丰里的是不是同一件 */
const listed = (x: Parcel) => x.shop === 'jd' || x.group !== 'done' || !!x.no
export const shopParcels = () => joined().filter(listed)
/** 签收了、还没补到运单号的有几件 */
export const hiddenDone = () => joined().filter(x => !listed(x)).length

const TIME = /20\d\d-\d\d-\d\d\s+\d\d:\d\d(:\d\d)?/
const NOISE = /^(复制|展开|收起|展开详细信息|订单跟踪|联系客服|打赏.*|拨打电话|顶部|仓库|[签派运揽]|已下单|已发货|已出库|运输中|已签收|等待收货|配送站|\d+)$|订单编号|运单号|国内承运人|联系电话|收货地址|¥/
const ENDS = /即将恢复|本店已拼|全店总售|精选推荐|猜你喜欢|券后/
/** 物流页的文字变成时间线. 京东是说明在上、时间在下; 拼多多是「状态+时间」在上、说明在下 */
export function stepsIn(text: string, id: ShopId): Step[] {
  const lines = text.split(/\r?\n/).map(x => x.trim()).filter(Boolean), steps: Step[] = []
  let words: string[] = [], head: Step | null = null
  for (const line of lines) {
    const time = line.length <= 40 ? line.match(TIME)?.[0] : undefined
    if (id === 'pdd') {
      if (time) { head = { time, status: line.slice(0, line.indexOf(time)).trim(), text: '', province: '', city: '' }; steps.push(head) }
      else if (ENDS.test(line)) { if (steps.length) break } else if (head && !NOISE.test(line)) head.text += line
    } else if (time) {
      if (words.length) steps.push({ time, status: '', text: words.join(' '), province: '', city: '' })
      words = []
    } else if (!NOISE.test(line) && (words.length || /[【[]|快件|包裹|派件|揽收|签收|发往|到达|转运|投递|取件|出库|配送|物流|运输|订单/.test(line))) words.push(line)
  }
  return steps.map(x => ({ ...x, time: x.time.replace(/\s+/, ' '), text: x.text || x.status })).filter(x => x.text).sort((a, b) => a.time < b.time ? 1 : a.time > b.time ? -1 : 0)
}

const TAP = `var best = null; document.querySelectorAll('div,span,button,a').forEach(function(e){
  var t = (e.innerText || e.textContent || '').trim(), r = e.getBoundingClientRect()
  if (/^(查看物流|查物流|物流详情|物流信息)$/.test(t) && r.height > 0 && (!best || r.height < best.getBoundingClientRect().height)) best = e })
  if (best) best.click(); return !!best`

const PACKS = `var best = null; document.querySelectorAll('div,span,p,a').forEach(function(e){
  var t = (e.innerText || e.textContent || '').trim(), r = e.getBoundingClientRect()
  if (t.length < 30 && /[0-9一二三四五六七八九十]+\\s*个包裹|(查看|全部|更多).{0,4}包裹/.test(t) && r.height > 0 && (!best || r.height < best.getBoundingClientRect().height)) best = e })
  if (best) best.click(); return !!best`

/** 往里找第一个有这个字段的对象 */
export function holder(o: any, key: string, depth = 6): any {
  if (!o || typeof o !== 'object' || !depth) return null
  if (!Array.isArray(o) && o[key] != null) return o
  for (const v of Object.values(o)) { const got = holder(v, key, depth - 1); if (got) return got }
  return null
}
const points = (list: any): Point[] => {
  const all = (Array.isArray(list) ? list : []).map((p: any) => ({ latitude: Number(p?.latitude), longitude: Number(p?.longitude) })).filter(p => p.latitude && p.longitude)
  const step = Math.ceil(all.length / 300)            // 点太多画起来慢, 首尾一定留着
  return all.filter((_, i) => i % step === 0 || i === all.length - 1)
}
const parsed = (v: any) => { if (typeof v !== 'string') return v; try { return JSON.parse(v) } catch { return null } }
/** 拼多多地图用的路线, GeoJSON. 走过的是 ACTUAL, 预计的是 FORECAST, locationType 2 是包裹现在的位置 */
function pddTrack(g: any): Track | undefined {
  const list = (v: any): any[] => { const f = parsed(v)?.features; return Array.isArray(f) ? f : [] }
  const prop = (f: any, a: string, b: string) => f?.properties?.[a] ?? f?.properties?.[b]
  const spots = (c: any) => points((Array.isArray(c) ? c : []).map((p: any) => ({ longitude: p?.[0], latitude: p?.[1] })))
  const line = (kind: string) => spots(list(g.traces).filter(f => prop(f, 'traceType', 'trace_type') === kind)
    .flatMap(f => f.geometry?.type === 'LineString' ? f.geometry.coordinates : f.geometry?.type === 'MultiLineString' ? f.geometry.coordinates.flat() : []))
  const car = list(g.carLocation ?? g.car_location).find(f => prop(f, 'locationType', 'location_type') === 2)
  const path = line('ACTUAL'), here = spots([car?.geometry?.coordinates])[0] ?? path[path.length - 1]
  return here && path.length > 1 ? { path, ahead: line('FORECAST'), here, live: false } : undefined
}
/** 官方地图用的路线. 京东有 gPSList 时是车或快递员现在的位置 */
export function trackIn(r: any): Track | undefined {
  const g = holder(r, 'gisTrace')?.gisTrace ?? holder(r, 'gis_trace')?.gis_trace
  if (g) return pddTrack(parsed(g) ?? {})
  const k = holder(r, 'addressNodes') ?? holder(r, 'hasPassTrackers') ?? holder(r, 'currentPoint')
  if (k) {                                              // 京东快递的
    // 路上常常只有没走的那条, 走过的才一个点. trackerDtos 是全程, 两条都没有时才用, 和官网一样
    const gone = points(k.hasPassTrackers), ahead = points(k.doNotPassTrackers), path = gone.length || ahead.length ? gone : points(k.trackerDtos), man = points([k.delieryManPoint])[0]
    const now = man ?? points(k.dynamicTracker?.dynamicRoutes).pop() ?? points([k.currentPoint])[0] ?? path[path.length - 1] ?? ahead[0]
    return now && (man || path.length > 1 || ahead.length > 1) ? { path, ahead, here: now, live: !!man, ...(!man && path.length < 2 ? { note: '京东给的路线，车是最近一次记录的位置' } : {}) } : undefined
  }
  const n = holder(r, 'mapPointList')
  if (n) {                                              // 京东新版物流页的. 2 和 6 是包裹现在的位置
    const at = (list: any) => points((Array.isArray(list) ? list : []).map((p: any) => ({ latitude: p?.laty, longitude: p?.lngx })))
    const path = at(n.mapLineList), here = at(n.mapPointList.filter((p: any) => p?.mapPointType === 2 || p?.mapPointType === 6))[0] ?? path[path.length - 1]
    return here && path.length > 1 ? { path, ahead: at(n.dottedMapLineList), here, live: false } : undefined
  }
  const m = holder(r, 'passedBy') ?? holder(r, 'realTimeTrack') ?? holder(r, 'dispatching')
  if (!m) return undefined
  const path = points(m.passedBy), ahead = [...points(m.toGo), ...points(m.dispatching)], gps = points(m.realTimeTrack?.gPSList)[0], here = gps ?? path[path.length - 1]
  if (!here || (!gps && path.length < 2)) return undefined
  const left = Number(m.realTimeTrack?.distance)
  return { path, ahead, here, live: !!gps, distance: gps && left > 0 ? `距离收货地址还有 ${left} km` : undefined }
}

/** 京东的时间有好几种写法, 统一成「2026-12-23 10:00:00」. 认不出就是空的 */
export function jdTime(v: string, now = new Date()): string {
  if (/^\d{10}(\d{3})?$/.test(v)) return stamp(v.padEnd(13, '0'))
  const two = (n: number | string) => String(n).padStart(2, '0'), clock = v.match(/(\d{1,2}):(\d\d)(?::(\d\d))?/)
  const day = v.match(/(?:(20\d\d)\s*[-/.年]\s*)?(\d{1,2})\s*[-/.月]\s*(\d{1,2})/), ago = ['今天', '昨天', '前天'].findIndex(w => v.includes(w))
  if (!day && ago < 0) return ''
  const d = day ? new Date(Number(day[1] ?? now.getFullYear()), Number(day[2]) - 1, Number(day[3])) : new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago)
  if (day && !day[1] && d > now) d.setFullYear(d.getFullYear() - 1)          // 没写年份又比今天晚, 是去年的
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(clock?.[1] ?? 0)}:${clock?.[2] ?? '00'}:${clock?.[3] ?? '00'}`
}

/** 网页给的图片可能是地址, 也可能包在对象里 */
const picsIn = (v: any): string[] | undefined => {
  const all = (Array.isArray(v) ? v : []).map(p => webImage(s(p) || s(p?.url) || s(p?.imageUrl))).filter((p): p is string => !!p)
  return all.length ? all : undefined
}
const isTel = (v: string) => /^[\d,-]{8,20}$/.test(v)
const kept = (x: More): More => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined))
/** 拼多多一单拆成的几个包裹 */
const packsIn = (r: any): any[] => { const x = (Array.isArray(r) ? r : [r]).find((p: any) => /split\/pack$/.test(s(p?.__url)))?.result?.list; return Array.isArray(x) ? x : [] }
/** 官方物流页上另外写着的: 快递员、取件点、预计送达、签收码、包裹清单 */
export function moreIn(id: ShopId, r: any): More {
  if (id === 'jd') {
    const man = holder(r, 'deliveryMan')?.deliveryMan, eta = s(holder(r, 'traceStatusFloor')?.traceStatusFloor?.promiseTime), tel = s(man?.phone)
    const stars = Number(man?.courierStarLevel), v = holder(r, 'virtualNumberInfo')?.virtualNumberInfo, site = holder(r, 'selfPickSiteAddress')?.selfPickSiteAddress, latitude = Number(v?.addressLatitude), longitude = Number(v?.addressLongitude)
    const spot: SpotInfo = { name: s(v?.stationName) || s(site?.title) || undefined, hours: s(v?.timeTip) || undefined, text: [s(v?.tip), s(v?.content)].filter(Boolean).join('\n') || undefined, tel: isTel(s(v?.phoneNumber)) ? s(v.phoneNumber) : undefined, address: s(v?.addressName) || s(site?.subTitle) || undefined, at: latitude && longitude ? { latitude, longitude } : undefined }
    const list = holder(r, 'packages')?.packages, packages = (Array.isArray(list) ? list : []).map((p: any): Pack => ({ name: s(p?.name), status: s(p?.statusDesc) || undefined, text: s(p?.__last) || undefined, pic: webImage(s(p?.productImage)), steps: p?.__steps })).filter(p => p.name || p.status)
    return kept({ courier: s(man?.title) || undefined, tel: isTel(tel) ? tel : undefined, face: webImage(s(man?.icon)), stars: stars >= 1 && stars <= 5 ? stars : undefined, eta: eta.length < 40 ? eta || undefined : undefined, guess: guessIn(r),
      spot: Object.values(spot).some(Boolean) ? spot : undefined, packages: packages.length > 1 ? packages : undefined })
  }
  if (id !== 'pdd') return {}
  const f = holder(r, 'timeForecast')?.timeForecast ?? holder(r, 'time_forecast')?.time_forecast, c = holder(r, 'signCodeInfo')?.signCodeInfo ?? holder(r, 'sign_code_info')?.sign_code_info, eta = s(f?.timeForecastDesc) || s(f?.time_forecast_desc)
  const man = holder(r, 'postmanInfo')?.postmanInfo ?? holder(r, 'postman_info')?.postman_info, tel = s(man?.phone)
  const packages = packsIn(r).map((p: any): Pack => ({ name: [s(p?.shipping_name), s(p?.tracking_number)].filter(Boolean).join(' '), status: [s(p?.status_type_desc), s(p?.time_forecast_desc)].filter(Boolean).join(' · ') || undefined, text: s(p?.track_desc) || undefined, pic: webImage(s(p?.pic_url)), no: s(p?.tracking_number) || undefined })).filter(p => p.name)
  return kept({ courier: s(man?.name) || undefined, tel: isTel(tel) ? tel : undefined, eta: eta && eta.length < 40 ? eta : undefined, sign: s(c?.signCode) || s(c?.sign_code) || undefined, signPic: webImage(s(c?.picUrl), s(c?.pic_url)), packages: packages.length > 1 ? packages : undefined })
}
/** 京东按以往送达时间算的, 「79%概率09:00-11:00送达」, 写在收货地址那条上. 字段可能是文字也可能是对象 */
const guessIn = (r: any) => { const list = holder(r, 'orderMessageList')?.orderMessageList, v = (Array.isArray(list) ? list : []).map((x: any) => x?.timePrediction).find(Boolean); return [v, ...Object.values(v && typeof v === 'object' ? v : {})].map(s).find(t => /送达/.test(t) && t.length < 60) }
/** 京东把收货地址放在时间线第一条, 那不是物流 */
const ADDRESS = /^收货地址[:：]/
/** 京东新版物流页收到的时间线, 最新的在前 */
export function jdSteps(r: any): Step[] {
  const list = holder(r, 'orderMessageList')?.orderMessageList
  return (Array.isArray(list) ? list : []).map((x: any) => ({ time: jdTime(s(x?.crateTime)), status: s(x?.trackNodeState), text: s(x?.message) || s(x?.trackNodeState), province: '', city: '', tel: telIn(s(x?.message)), pics: picsIn(x?.operatePicGuide?.photos) })).filter(x => x.text && !ADDRESS.test(x.text))
}

type PageRead = { no: string; nos?: string[]; steps: Step[]; company?: string; track?: Track; code?: string; station?: string; ordered?: string; more?: More }
let jdShape = ''             // 排查用
let hops = true              // 就地换单不灵时就不再试
const NEW_JD = /^https:\/\/o\.m\.jd\.com\//
/** 在 web 里打开官方的物流页, 读出运单号、时间线和地图 */
async function readIn(web: WebViewController, extra: any[], x: Parcel, map: boolean): Promise<PageRead> {
  const id = x.shop as ShopId, run = (code: string) => web.evaluateJavaScript<any>(code).catch(() => null)       // 正在跳转时会出错, 下一轮再看
  // 接着读下一单时, 上一单的可能才到, 按订单号认
  const mine = () => extra.filter(r => { const o = s(r?.__order) || s(r?.others?.orderId); return !o || o === x.order!.slice(3) })
  const page = map ? pageOf(x) : pageOf(x).replace('&showMap=1', '&showMap=0')
  // 物流页回了话但没有动态, 是充值、到店这类本来就没有物流的
  const none = () => mine().some(r => r?.others && !holder(r, 'orderInfoItemInfoList') && !jdSteps(r).length), ready = () => { const got = jdSteps(mine()); return got.length || none() ? got : null }
  extra.length = 0
  let no = '', steps: Step[] | null = null
  // 已经在京东新版页面里时就地换单, 和它自己前进后退一样, 不用整页重开
  if (hops && NEW_JD.test(page) && NEW_JD.test(web.url ?? '') && !/\/detail/.test(web.url!)) {
    await run(`history.pushState(null, '', ${JSON.stringify(page)}); window.dispatchEvent(new PopStateEvent('popstate', { state: null })); return 1`)
    steps = await until(id, web, 5, ready)
    if (!steps) hops = false
  }
  if (!steps) web.loadURL(page)
  steps ??= await until(id, web, map ? 20 : 12, async () => {
    const url = web.url ?? ''
    no = url.match(/[?&]tracking_number=([A-Za-z0-9]{8,30})/)?.[1] ?? no
    if (id === 'pdd' && /\/order\.html/.test(url)) { await run(TAP); return null }
    if (id === 'jd') {
      const got = ready()
      if (got) return got
      if (!url.includes(x.order!.slice(3))) return null          // 还停在上一单
    }
    const text = String(await run(WORDS) ?? '')
    no ||= text.match(/(?:运单号|快递单号|物流单号)[:：\s]*([A-Za-z0-9]{8,30})/)?.[1] ?? ''
    // 新版的文字没有固定格式, 只用它收到的数据
    const found = NEW_JD.test(page) ? [] : stepsIn(text, id)
    return found.length || (id === 'pdd' && no) ? found : null
  })
  if (!steps?.length) return id === 'jd' ? jdRead(mine(), [], no, false) : { no, steps: [] }
  // 地图比文字晚一点到. 已签收的一般没有, 不等
  for (let i = 0; map && i < 10 && x.group !== 'done' && !mine().some(trackIn); i++) await sleep(250)
  // 拼多多一单拆成几个包裹时, 清单要点一下才有
  if (id === 'pdd' && holder(mine(), 'packageInfoJumpUrl')) {
    await run(PACKS)
    for (let i = 0; i < 12 && !packsIn(extra).length; i++) await sleep(250)
  }
  return id === 'pdd' ? pddRead(mine(), steps, no, map) : jdRead(mine(), steps, no, map)
}
const routeIn = (id: ShopId, all: any[], map: boolean) => { if (map) maps[id] = all.some(trackIn) ? '有' : all.length ? '收到了数据, 没有路线' : '没收到'; return map ? all.map(trackIn).find(Boolean) : undefined }
function pddRead(all: any[], steps: Step[], no: string, map: boolean): PageRead {
  const mine = () => all, track = routeIn('pdd', all, map), more = moreIn('pdd', all)
  const box = mine().find(r => String(r?.__url).includes('/express/cabinet/'))
  const nos = [...new Set([no, ...packsIn(mine()).map((p: any) => s(p?.tracking_number))])].filter(v => /^[A-Za-z0-9]{8,30}$/.test(v))
  const ship = holder(all, 'shipping')?.shipping
  return { no, nos: nos.length > 1 ? nos : undefined, steps, track, more, company: s(ship?.shippingName) || s(ship?.shipping_name) || undefined, code: s(box?.result?.code) || s(holder(all, 'cabinetData')?.cabinetData?.code) || undefined }
}
function jdRead(all: any[], steps: Step[], no: string, map: boolean): PageRead {
  const keys = (o: any) => Object.keys(o ?? {}).sort().join(' ') || '没有', one = holder(all, 'orderMessageList')?.orderMessageList?.find((x: any) => !ADDRESS.test(s(x?.message))), guess = holder(all, 'timePrediction')?.timePrediction
  jdShape = `收到 ${all.length} 份, 外层: ${keys(all[0])}, 动态: ${keys(one)}, 时间: ${s(one?.crateTime).replace(/\d/g, '0') || '没有'}, 送达概率: ${typeof guess === 'object' ? keys(guess) : guess ? '文字' : '没有'}, 承运: ${keys(holder(all, 'carrierInfos')?.carrierInfos?.[0])}`
  const sent = s(all.find(r => r?.__sent)?.__sent)
  if (sent) jdShape += `, 官方发的: ${sent}`
  const mine = () => all, ordered = jdTime(s(holder(all, 'dateSubmit')?.dateSubmit)) || undefined
  const own = (key: string) => s(holder(mine(), key)?.[key]), carrier = holder(mine(), 'carrierInfos')?.carrierInfos?.[0], bill = s(carrier?.waybillNumber) || own('carriageId')
  if (/^[A-Za-z0-9]{8,30}$/.test(bill)) no = bill
  // 刚发货时可能只有运单号, 还没有物流
  if (!steps.length) return { no, steps, ordered }
  const track = routeIn('jd', all, map), more = moreIn('jd', all)
  // 预计送达没单独给时, 物流文字里有写
  more.eta ??= steps.map(p => p.text.match(ETA)?.[0]).find(Boolean)
  // 新版把取件码叫 virtualNumber
  const spot = holder(mine(), 'virtualNumberInfo')?.virtualNumberInfo, number = s(spot?.virtualNumber)
  return { no, steps, company: (bill && s(carrier?.carrierName)) || undefined, track, code: own('pickCode') || (/^[\w-]{2,14}$/.test(number) ? number : undefined), station: own('idPickSiteAddress') || s(spot?.stationName) || undefined, ordered, more }
}
/** 京东还没发货的. 物流直连常被拒, 用户定了直接读官方网页; 也还没有路线, 不等地图. 进了仓库的直连给, 照常问 */
const early = (x: Parcel) => x.shop === 'jd' && unsent(x) && !/商品出库|打包/.test(x.status)
/** 还没发货的. 拼多多这时没有物流可查; 小米、华为可能已经有运单号, 照常查 */
const unsent = (x: Parcel) => !x.no && UNSENT.test(x.status)
const readPage = async (x: Parcel, map: boolean, open: boolean): Promise<PageRead> => (isStore(x.shop) ? await directStore(x.shop, x.order!.slice(3)) : early(x) ? null : await directTrace(x, map))
  // 签收了的在后台补单号和时间时, 直接问不到就算了, 不为它开网页
  ?? (!map && x.group === 'done' && (x.shop === 'pdd' || (x.shop === 'jd' && x.ordered)) ? { no: '', steps: [] } : open ? await readPageWeb(x, map) : await Promise.reject(new ParcelError('net', `${SHOPS[x.shop as ShopId].name}这次没直接给`)))
async function readPageWeb(x: Parcel, map: boolean): Promise<PageRead> {
  const id = x.order!.slice(3), track = x.shop === 'jd' ? lines.get(id) : undefined
  lines.delete(id)
  if (!track) return readWeb(x, map)
  if (map) maps.jd = '有'
  return { ...await readWeb(x, false), track }
}
const readWeb = (x: Parcel, map: boolean) => visit(x.shop as ShopId, (web, _, extra) => isStore(x.shop) ? readStore(x.shop, web, extra, x) : readIn(web, extra, x, map))

/** 小米、华为的一单: 运单号, 有的还有物流 */
async function readStore(id: StoreId, web: WebViewController, extra: any[], x: Parcel): Promise<PageRead> {
  const code = x.order!.slice(3)
  extra.length = 0
  web.loadURL(pageOf(x))
  const got = await until(id, web, 15, () => STORES[id].trace(extra.filter(r => !r?.__order || r.__order === code)))
  reads[id] = got ? `运单号 ${got.nos.length} 个, 物流 ${got.steps.length} 条` : `没读到, 收到 ${extra.length} 份, 停在 ${(web.url ?? '').replace(/[?#].*/, '').replace(/[\w.-]*(@|%40)[\w.-]*|\d{5,}/g, '…')}`
  if (!got) throw new ParcelError('net', `${SHOPS[id].name}没返回这一单，稍后再试`)
  return { no: got.nos[0] ?? '', nos: got.nos, steps: got.steps, company: got.company }
}
const reads: Partial<Record<ShopId, string>> = {}      // 排查用

/** 这件在官方网页里的物流页 */
export const pageOf = (x: Parcel) => isStore(x.shop) ? STORES[x.shop].page(x.order!.slice(3)) : x.shop === 'pdd' ? `https://mobile.yangkeduo.com/order.html?order_sn=${encodeURIComponent(x.order!.slice(4))}`
  : /^https:\/\/([\w-]+\.)*jd\.com\//i.test(x.link ?? '') ? x.link! : SHOPS.jd.orders

/** 这一单在官方网页里的订单详情 */
export const orderPage = (x: Parcel) => { const id = encodeURIComponent(x.order!.slice(x.order!.indexOf(':') + 1)); return x.shop === 'jd' ? `https://o.m.jd.com/detail?orderId=${id}` : x.shop === 'hw' ? `https://m.vmall.com/bpreact/order/detail?orderCode=${id}` : pageOf(x) }
export const directOrder = (id: StoreId, code: string) => askStore(id, STORES[id].direct.one!(code))

/** 排查用: 楼层名和里面的字段名, 没有内容 */
function namesIn(m: any): string {
  const one = (f: any): string => { const id = s(f?.mId) || s(f?.floor_code) || '无名', data = f?.vo ?? f?.data; return `${id}(${Object.keys(data && typeof data === 'object' ? data : {}).slice(0, 14).map(k => /^(address|delivery)Info$/.test(k) && data[k] ? `${k}{${Object.keys(data[k]).join(' ')}}` : k).join(' ')})${Array.isArray(f?.subs) ? `[${f.subs.map(one).join(' ')}]` : ''}` }
  return [m?.floors, m?.data?.floors].filter(Array.isArray).flat().map(one).join(' ').replace(/\d{3,}/g, '0').slice(0, 3000)
}
/** 在后台打开官方的订单详情. read 看收到的数据和页面上的字, 够了就返回; 一直不够时用 last 只看字 */
export const readOrder = <T,>(x: Parcel, read: (all: any[], text: string) => T | null, last: (text: string) => T | null, stay?: (text: string) => void): Promise<T> => visit(x.shop as ShopId, async (web, _, extra) => {
  const id = x.shop as ShopId, code = x.order!.slice(x.order!.indexOf(':') + 1), run = (js: string) => web.evaluateJavaScript<any>(js).catch(() => null)
  extra.length = 0
  let text = '', bad = 0
  const from = Date.now(), jd = id === 'jd', own = () => extra.filter(r => !r?.__order || r.__order === code), main = () => own().find(r => r?.__main)
  const note = (how: string) => { const all = own(), m = main() ?? all[0]; orderShape = `${how}, ${((Date.now() - from) / 1000).toFixed(1)} 秒, 收到 ${extra.length} 份, 这一单的 ${all.length} 份, 代码 ${s(m?.code) || '没有'}, 官方发的: ${s(m?.__sent)}, 外层: ${Object.keys(m ?? {}).sort().join(' ') || '没有'}, 楼层: ${namesIn(m) || '没有'}, 停在 ${place(web.url ?? '')}` }
  // 京东的页面已经开着时就地换单, 不用整页重开
  const hop = jd && NEW_JD.test(web.url ?? ''), page = orderPage(x)
  // 只看页面上的字时, 刚好停在这一单就不用换
  const here = hop && !!stay && !!web.url?.includes(code), before = hop && !here ? s(await run(WORDS)) : null
  const probe = async (): Promise<T | null> => {
    text = s(await run(WORDS))
    if (text === before) text = ''          // 还是上一单的
    // 拼多多有时直接把数据写在页面里
    const got = read(id === 'pdd' ? [...own(), parsedText(await run('return window.rawData ? JSON.stringify(window.rawData) : ""'))] : own(), text)
    // 京东明说不给的, 等它自己重试一会儿就算了, 不用等到最后
    const m = got ? null : main()
    if (m && s(m.code) && s(m.code) !== '0' && ++bad > 12) { note('京东没给'); throw await stuck(id, web, `京东没返回这一单（${s(m.code)}）`) }
    return got
  }
  if (hop && !here) await run(`history.pushState(null, '', ${JSON.stringify(page)}); window.dispatchEvent(new PopStateEvent('popstate', { state: null })); return 1`)
  let got: T | null = hop ? await until<T>(id, web, 5, probe) : null
  if (!got) { web.loadURL(page); got = await until<T>(id, web, jd ? 25 : 15, probe) ?? last(text) }
  stay ? stay(text) : note(got ? '读到了' : '没读到')
  if (!got) throw await stuck(id, web, `${SHOPS[id].name}没返回这一单`)
  return got
}, x.shop === 'jd' ? 'order' : x.shop === 'pdd')
export let orderShape = ''             // 排查用

const traces = new Map<string, { t: number; data: Trace; map: boolean; asked?: boolean }>()
const maps: Partial<Record<ShopId, string>> = {}      // 排查用: 上次打开物流页有没有拿到地图

export const hide = (text: string) => text.replace(/(1[3-9]\d)\d{4}(\d{4})(?!\d)/g, '$1****$2')
/** 存着的全部物流. 有几百 KB, 一次看好几件的先读出来再传给 seenTrace */
export const savedSteps = () => AppStorage.get<Record<string, Trace>>(STEPS_KEY) ?? {}
/** 刚查过的先拿来显示, 地图可能还没有 */
export function seenTrace(x: Parcel, saved?: Record<string, Trace>): Trace | null {
  const old: (Trace & { last?: string }) | undefined = traces.get(wayKey(x))?.data ?? (saved ?? savedSteps())[wayKey(x)], top = old?.steps[0]
  // 列表后来又更新过, 最新一条放最前面. 列表没写时间的, 看是不是还是存的时候那条
  if (old && top && x.last && !old.steps.some(p => p.text === x.last || p.text === hide(x.last!)) && (x.time && top.time ? x.time > top.time : old.last !== x.last)) return { ...old, group: x.group, status: x.status, steps: [{ time: x.time ?? '', status: x.status, text: x.last, province: '', city: '' }, ...old.steps] }
  return old
  // 从来没点开过的, 先放列表里的最新一条
  ?? (x.last && x.time ? { company: x.company, group: x.group, status: x.status, steps: [{ time: x.time, status: x.status, text: x.last, province: '', city: '' }] } : null)
}
/** 单独查到的物流可能比列表里的旧: 菜鸟和平台自己的, 有时这边快有时那边快. 列表里更新的几条接在最上面 */
export function catchUp(t: Trace, x?: Parcel): Trace {
  const top = t.steps[0]?.time.slice(0, 16), all: Step[] = x?.steps?.length ? x.steps : x?.last && x.time ? [{ time: x.time, status: x.status, text: x.last, province: '', city: '' }] : []
  const more = x && top && t.group !== 'done' ? all.filter(p => p.time.slice(0, 16) > top && !t.steps.some(q => hide(q.text) === hide(p.text))) : []
  return more.length ? { ...t, group: x!.group, status: x!.status, steps: [...more, ...t.steps] } : t
}
/** 只存文字, 电话打码. 地图、照片、快递员不存 */
function keepSteps(key: string, d: Trace, last?: string) {
  const { [key]: _, ...others } = AppStorage.get<Record<string, Trace>>(STEPS_KEY) ?? {}
  const own = { last, company: d.company, group: d.group, status: d.status, eta: d.group === 'done' ? undefined : d.eta, steps: d.steps.slice(0, 40).map(p => ({ time: p.time, status: p.status, text: hide(p.text), province: p.province, city: p.city })) }
  AppStorage.set(STEPS_KEY, Object.fromEntries([[key, own], ...Object.entries(others)].slice(0, 60)))
}
/** 列表又变了, 拿到的却还是刚才问的那份. 存了会当成已经查过, 等下次再问 */
function behind(x: Parcel, t: Trace): boolean {
  const old = savedSteps()[wayKey(x)] as (Trace & { last?: string }) | undefined
  return !!old?.steps[0] && old.last !== x.last && t.steps[0].time <= old.steps[0].time && !t.steps.some(p => hide(p.text) === hide(x.last ?? ''))
}
/** 菜鸟列表里的件, 点开时、替别家问时查到的也存下, 主页跟着变 */
export function keepOpened(no: string, t: Trace): boolean {
  const x = cachedParcels()?.items.find(p => p.no === no && p.group === 'moving')
  if (!x || !t.steps.length || behind(x, t)) return false
  keepSteps(wayKey(x), { ...t, eta: undefined }, x.last)
  return true
}

/** 淘宝和菜鸟的列表里只有最新一条. 在路上的一件件补全部物流, 最新一条变了才再查, 一次最多 6 件 */
export async function fillSteps(onEach: () => void): Promise<void> {
  const known = AppStorage.get<Record<string, { last?: string }>>(STEPS_KEY) ?? {}
  const due = (cachedParcels()?.items ?? []).filter(x => x.group === 'moving' && isNo(x.no) && x.last && known[wayKey(x)]?.last !== x.last).slice(0, 6)
  for (const [i, x] of due.entries()) {
    if (i) await sleep(1200)
    const t = await loadTrace(x.no)
    if (t.steps.length && !behind(x, t)) { keepSteps(wayKey(x), { ...t, eta: undefined }, x.last); onEach() }          // 最新一条没变就不会再查, 存着的预计送达会过时, 不存
  }
}

/** 有京东运单号时直接问京东快递, 不用开网页 */
export async function kdTrace(x: Parcel, no: string, map: boolean): Promise<Trace | null> {
  const cookie = jdCookie()
  if (!cookie || !/^JD/i.test(no)) return null
  const [steps, r] = await Promise.all([kdSteps(cookie, no).catch(() => []), map ? kdMap(cookie, no, x.group === 'moving').catch(() => null) : null])
  if (!steps.length) return null
  let track = trackIn(r)
  if (map) {
    // 只记数量和距离, 不记位置
    const k = r?.content, n = (v: any) => points(v).length, km = (a: Point, b: Point) => Math.round(Math.hypot(a.latitude - b.latitude, (a.longitude - b.longitude) * Math.cos(b.latitude * Math.PI / 180)) * 111)
    maps.jd = !k ? `京东快递没给, 字段: ${Object.keys(r ?? {}).join(' ')}` : `京东快递${track ? '有' : '没有'}路线: 走过 ${n(k.hasPassTrackers)}, 没走 ${n(k.doNotPassTrackers)}, 全程 ${n(k.trackerDtos)}, 两头 ${n(k.addressNodes)}, 途经 ${n(k.midNodes)}, 现在 ${n([k.currentPoint])}, 车 ${n(k.dynamicTracker?.dynamicRoutes)}, 快递员 ${n([k.delieryManPoint])}, 状态 ${s(k.waybillState)}${track?.ahead.length ? `, 没走的离车 ${km(track.ahead[0], track.here)} 到 ${km(track.ahead[track.ahead.length - 1], track.here)} 公里` : ''}`
    log(maps.jd)
  }
  // 签收了的, 没走的那条其实也走完了
  if (track && !track.live && track.path.length < 2 && (x.group === 'done' || groupBy(steps[0].status, steps[0].text) === 'done')) track = { path: track.ahead, ahead: [], here: track.ahead[track.ahead.length - 1], live: false }
  return { company: '京东快递', group: x.group, status: x.group === 'done' ? x.status : steps[0].status || x.status, steps, track, sign: kdSigns.get(no), eta: hints('jd').find(h => h.no === no.toUpperCase())?.eta }
}

const running = new Map<string, Promise<unknown>>()
/** 一单分几个包裹时, 第一个签收了不等于整单签收. 整单以订单列表为准 */
const whole = (x: Parcel, many: boolean, packs: Pack[] | undefined, group: Parcel['group']) => many && group === 'done' && x.group !== 'done' && !packs?.every(p => groupBy(p.status ?? '', '') === 'done')
/** 同一单正在问时等它问完, 不重复问. open 为 false 时不打开网页, 小组件里开不了 */
export async function shopTrace(x: Parcel, force = false, map = true, open = true): Promise<Trace> {
  const key = wayKey(x)
  while (running.has(key)) await running.get(key)
  const asking = askTrace(x, force, map, open)
  running.set(key, asking.catch(() => null))
  try { return await asking } finally { running.delete(key) }
}
/** 官方商城有运单号时先问菜鸟, 没有时读它的订单页. 京东先问京东快递, 再读官方物流页, 不行再问菜鸟. 拼多多先问菜鸟, 没签收又要看地图 (map) 时再开官方页 */
async function askTrace(x: Parcel, force: boolean, map: boolean, open: boolean): Promise<Trace> {
  const key = wayKey(x), from = eraOf(x.shop as ShopId)
  if (early(x)) map = false
  const hit = traces.get(key), fresh = !!hit && Date.now() - hit.t < (force || hit.data.track?.live ? 60_000 : x.group === 'done' ? 15 * 60_000 : 2 * 60_000)
  if (fresh && (hit.map || !map)) return hit.data
  // 后台刚问过京东物流的只补路线. 物流再问一遍会被拒. 分成几个包裹的还要问每个包裹, 不能省
  if (fresh && x.shop === 'jd' && hit.asked && !hit.data.packages && /^jd:\d+$/.test(x.order ?? '')) {
    const r = await jdMap(cookiesOf('jd'), x.order!.slice(3)).catch(() => null), track = routeIn('jd', r ? [r] : [], true)
    hit.map = true
    if (track) hit.data = { ...hit.data, track }
    return hit.data
  }
  // 下拉时还是问一次, 可能刚发货
  if (x.shop === 'pdd' && unsent(x) && !force) return { company: x.company, group: x.group, status: x.status, steps: [] }
  const ask = async (no: string) => { if (!no) return null; try { const t = await loadTrace(no, force); keepOpened(no, t); return t.steps.length ? t : null } catch { return null } }
  let no = x.no, trace: Trace | null = null, page: PageRead | undefined
  if (x.shop === 'jd') {
    trace = await kdTrace(x, no, map)
    // 别家快递送的, 不看地图时先问菜鸟, 省得开网页. 取件码菜鸟没写的还是要读京东
    if (!trace && (!map || x.group === 'done')) { trace = await ask(no); if (trace?.group === 'pickup' && !pickCode(trace.steps[0].text)) trace = null }
    if (!trace && x.link && !x.part) {
      try { page = await readPage(x, map, open) } catch (e) { trace = await ask(no); if (!trace) throw e }
      no = page?.no || no
    }
    if (!trace && !page?.steps.length) trace = (no !== x.no ? await kdTrace(x, no, map) : null) ?? await ask(no)
  } else {
    trace = await ask(no)
    // 驿站里没有订单号的、一单里其他的包裹, 没有自己的页面
    if (x.order && !x.part && (!trace || (map && x.shop === 'pdd' && trace.group !== 'done'))) {
      try { page = await readPage(x, map, open) } catch (e) { if (!trace) throw e }      // 只差地图时, 有物流就够了
      if (!trace && page?.no && page.no !== no) { no = page.no; if (!page.steps.length) trace = await ask(no) }
    } else if (x.order && !x.part && map && x.shop === 'pdd') page = await directTrace(x, map).catch(() => null) ?? undefined          // 签收了的也有路线, 直接问得到才要
    if (trace && page) trace = { ...trace, track: page.track }
  }
  trace ??= { company: page?.company || x.company, group: x.group, status: (x.group !== 'done' && page?.steps[0]?.status) || x.status, steps: page?.steps ?? [], track: page?.track }
  trace = { ...trace, ...page?.more }
  const first = trace.steps[0], text = first?.text ?? ''
  // 还没签收的再看一眼最新物流, 可能已经放在驿站了
  let group = trace.group === 'moving' && first ? groupBy(first.status || trace.status, text) : trace.group
  if (eraOf(x.shop as ShopId) !== from) return { ...trace, group }          // 查的途中退出或换了账号, 不存
  const known = ways(), many = x.shop === 'jd' && (!!trace.packages || !!known[key]?.many)
  if (whole(x, many, trace.packages, group)) { group = 'moving'; trace = { ...trace, status: '部分包裹已签收' } }
  // 这次没读到物流时, 留着现在显示的. 不能把以前查的「待发货」又当成刚查到的
  const now = first ? undefined : ordered().find(o => wayKey(o) === key), up = now?.group === 'pickup' && known[key]?.group === 'moving'          // 只有列表说到站了. 不算查过, 列表再变时才跟得上
  const stay = known[key]?.status && now && now.group !== 'done' && !up ? { group: now.group, status: now.status, last: now.last, time: now.time } : {}
  // 后台没拿到京东的取件码, 不算查过, 打开脚本时再补
  const noCode = !open && x.shop === 'jd' && group === 'pickup' && !page?.code && !pickCode(text) && !known[key]?.code
  known[key] = { ...(first ? {} : { ...known[key], ...stay }), list: cached(x.shop as ShopId)?.items.find(o => wayKey(o) === key)?.last ?? '', t: noCode ? 0 : up ? known[key].t : Date.now(), no: no || known[key]?.no || '', nos: page?.nos?.length ? page.nos : known[key]?.nos, ...(page?.company ? { company: page.company } : {}), ...(first ? { company: trace.company, group, status: trace.status, last: text, code: page?.code ?? pickCode(text) ?? known[key]?.code, station: page?.station ?? stationIn(text) ?? known[key]?.station, time: trace.steps.find(p => p.time)?.time, eta: trace.eta } : {}), ordered: page?.ordered ?? known[key]?.ordered, ...(many ? { many } : {}), v: 2 }
  AppStorage.set(WAYS_KEY, known)
  const live = new Set(joined().map(wayKey))          // 新知道的包裹也要算进来, 所以先存再清
  AppStorage.set(WAYS_KEY, Object.fromEntries(Object.entries(known).filter(([k]) => live.has(k))))
  const data = { ...trace, group }
  if (data.steps.length) { traces.set(key, { t: Date.now(), data, map, asked: !!page }); keepSteps(key, data) }
  return data
}

/** 京东运单的快递员, 不用开网页 */
export const jdMan = async (no: string): Promise<More | null> => { const cookie = jdCookie(); return cookie && /^JD/i.test(no) ? kdMan(cookie, no.toUpperCase()) : null }

/** 直接问京东快递的物流里没有取件点、预计送达这些, 要另外读官方物流页. 时间线先显示, 这个后到 */
export async function jdMore(x: Parcel): Promise<(More & { steps?: Step[]; track?: Track; group?: Trace['group']; status?: string }) | null> {
  const hit = traces.get(wayKey(x))
  if (!hit || !x.link || x.part || hit.asked) return null
  hit.asked = true
  const from = eraOf('jd'), id = x.order!.slice(3)
  // 能直接问到最好, 分开的几个包裹也在里面. 签收了的问不到就算了, 不为它开网页
  const page = await directTrace(x, true).catch(() => null) ?? (x.group === 'done' ? null : await readPageWeb(x, false).catch(() => null))
  if (eraOf('jd') !== from) return null
  // 物流没问到, 路线可能已经有了
  // 京东快递的只有没走的那条时, 订单里的更全, 还可能有快递员的位置
  const track = page?.track ?? lines.get(id), old = hit.data.track, road = track && (!old || (!old.live && old.path.length < 2)) ? { track } : {}
  lines.delete(id)
  if (!page) { hit.asked = false; hit.data = { ...hit.data, ...road }; return track ? road : null }          // 下次打开再试
  const part = whole(x, !!page.more?.packages, page.more?.packages, hit.data.group) ? { group: 'moving' as const, status: '部分包裹已签收' } : {}
  // 京东快递的从揽收开始, 京东订单里还有下单和仓库的. 一样新又更全时换成它
  const full = hit.data.group === 'moving' && page.steps.length > hit.data.steps.length && page.steps[0].time >= hit.data.steps[0].time ? { steps: page.steps } : {}
  const more = { ...page.more, ...road, ...part, ...full }, top = full.steps?.[0] && groupBy(full.steps[0].status, full.steps[0].text) === 'moving' ? full.steps[0] : undefined
  hit.data = { ...hit.data, ...more }
  const known = ways(), w = known[wayKey(x)]
  if (w) AppStorage.set(WAYS_KEY, { ...known, [wayKey(x)]: { ...w, ...part, ...(page.more?.packages ? { many: true } : {}), ...(top ? { last: top.text, time: top.time } : {}), eta: more.eta ?? w.eta, code: page.code ?? w.code, station: page.station ?? w.station } })
  return more
}

/** 京东快递拍的签收照片 */
export const jdPhoto = async (no: string): Promise<string | undefined> => { const cookie = jdCookie(); return cookie && /^JD/i.test(no) ? kdPhoto(cookie, no.toUpperCase()) : undefined }

/** 上次查时还在路上, 签收后要再查一次才有签收时间 */
const late = (w?: Way) => !!w?.group && w.group !== 'done'
/** 后台上次问每一单的时间, 没问到的也记, 免得它们一直排在前面. 只给后台用, 不影响打开脚本时补查 */
const TRIED_KEY = 'express.tried'
const triedAt = (x: Parcel) => AppStorage.get<Record<string, number>>(TRIED_KEY)?.[wayKey(x)] ?? 0
const tryNow = (x: Parcel) => AppStorage.set(TRIED_KEY, { ...Object.fromEntries(Object.entries(AppStorage.get<Record<string, number>>(TRIED_KEY) ?? {}).filter(([, t]) => Date.now() - t < 86400_000)), [wayKey(x)]: Date.now() })
/** 拼多多的列表里没有运单号和物流, 在路上的一件件补. 一次最多 4 件.
 *  后台用时 open 为 false: 只补还没签收的, 不打开网页, 一单问不到就问下一单 */
export async function fillWays(onEach: () => void, open = true, ttl = TTL): Promise<void> {
  if (shopState('pdd') !== 'ok') return
  const known = ways(), age = (x: Parcel) => Math.max(known[wayKey(x)]?.t ?? 0, open ? 0 : triedAt(x))
  // 签收了又没有运单号的也补, 有了单号才列得出来
  const due = joined().filter(x => x.shop === 'pdd' && !unsent(x) && (x.group === 'done' ? open && ((!x.no && Date.now() - age(x) > 86400_000) || (!x.time && late(known[wayKey(x)]) && Date.now() - age(x) > TTL)) : Date.now() - age(x) > ttl)).sort((a, b) => Number(a.group === 'done') - Number(b.group === 'done') || age(a) - age(b)).slice(0, 4)
  for (const [i, x] of due.entries()) {
    if (i) await sleep(1200)
    if (shopState('pdd') !== 'ok') return
    if (!open) tryNow(x)
    try { await shopTrace(x, false, false, open) } catch (e) { if (open) throw e }
    onEach()
  }
}

/** 官方商城的列表里没有运单号, 一单单补. covered 是顺丰里已经有的, 状态看顺丰的就行. 一家一次最多 6 单, 读不出就先停 */
export async function fillStores(ids: StoreId[], covered: Set<string>, onEach: () => void, onError: (id: ShopId, e: unknown) => void, open = true, ttl = TTL): Promise<void> {
  for (const id of ids) {
    const known = ways(), age = (x: Parcel) => Date.now() - Math.max(known[wayKey(x)]?.t ?? 0, open ? 0 : triedAt(x))
    const due = joined().filter(x => x.shop === id && (open || x.group !== 'done') && (x.no ? (x.group !== 'done' || (!x.time && late(known[wayKey(x)]))) && !covered.has(x.no) && age(x) > ttl : age(x) > (x.group === 'done' ? 86400_000 : ttl)))
      .sort((a, b) => Number(a.group === 'done') - Number(b.group === 'done') || age(b) - age(a)).slice(0, 6)
    for (const [i, x] of due.entries()) {
      if (i) await sleep(800)
      if (shopState(id) !== 'ok' || (!open && refused(id))) break
      if (!open) tryNow(x)
      try { await shopTrace(x, false, false, open) } catch (e) {
        if (!open) continue
        if (shopState(id) === 'expired') { onError(id, e); break }
        // 这一单读不出时记下来, 下次先补别的
        const now = ways(), w = now[wayKey(x)]
        AppStorage.set(WAYS_KEY, { ...now, [wayKey(x)]: { ...w, t: Date.now(), no: w?.no ?? x.no } })
        break
      }
      onEach()
    }
  }
}

let filling = false
/** 京东的列表里没有物流和时间, 一单单补. 每单单独排队, 用户点开的不用等全部补完. 在路上的先补, 已签收的补到时间就不再查. 一次最多 5 单, 隔 6 秒一单, 问得太急京东会停掉物流接口 */
export async function fillJd(onEach: () => void, open = true, ttl = TTL): Promise<void> {
  if (filling || shopState('jd') !== 'ok') return
  const known = ways(), now = Date.now(), age = (x: Parcel) => now - Math.max(known[wayKey(x)]?.v ? known[wayKey(x)].t : 0, open ? 0 : triedAt(x))
  const due = shopParcels().filter(x => x.shop === 'jd' && (open || (x.group !== 'done' && !early(x))) && (x.group === 'done' ? !x.time && age(x) > (late(known[wayKey(x)]) ? TTL : 86400_000) : age(x) > ttl))
    .sort((a, b) => Number(a.group === 'done') - Number(b.group === 'done') || age(b) - age(a)).slice(0, 5)
  if (!due.length) return
  filling = true
  try {
    let missed = 0
    for (const [i, x] of due.entries()) {
      if (i) await sleep(!open && /^JD/i.test(x.no) ? 1200 : 6000)          // 有京东运单号的问京东快递, 不用等那么久
      if (shopState('jd') !== 'ok') return
      if (!open) tryNow(x)
      const t = await shopTrace(x, false, false, open).catch(e => { if (open) throw e; return null })
      if (t?.steps.length || ways()[wayKey(x)]?.ordered) { missed = 0; onEach() } else if (++missed === 2) return          // 连着两单都没有, 多半是网页又变了
    }
  } finally { filling = false }
}

/** 上次读到订单列表的时间 */
export const shopAt = (id: ShopId) => cached(id)?.t ?? 0
export const shopReport = () => SHOP_IDS.filter(id => shopState(id) !== 'none').map(id => {
  const w = Object.entries(ways()).filter(([k]) => k.startsWith(id + ':')).map(([, v]) => v)
  return [`【${SHOPS[id].name}】`, id === 'jd' && kdManReport(), (id === 'jd' || id === 'pdd') && directReport(id), cached(id)?.shape ?? '还没有查到过订单', `单独查过 ${w.length} 件, 有运单号 ${w.filter(x => x.no).length}, 有物流 ${w.filter(x => x.status).length}, 有时间 ${w.filter(x => x.time).length}, 只有下单时间 ${w.filter(x => !x.time && x.ordered).length}`, isStore(id) && renewed[id] && `续登录: ${renewed[id]}`, maps[id] && `官方地图: ${maps[id]}`, directs[id] && `订单列表: ${directs[id]}`, reads[id] && `订单页: ${reads[id]}`, id === 'jd' && jdShape && `物流页: ${jdShape}`, id === 'jd' && kdShape && `京东快递: ${kdShape}`, id === 'pdd' && stationShape && `驿站: ${stationShape}`, shells[id], problems[id]].filter(Boolean).join('\n')
}).join('\n\n')

/** 单独开一个不显示的官方页面, 用完由调用的人关掉 */
export async function openHidden(id: ShopId, url: string): Promise<Web> {
  const room = await open(id)
  room.web.loadURL(url)
  return room
}
