// 顺丰: 官网「运单查询」里我收的件. 和网页用同一个接口, 带登录 Cookie. 只有查物流的要签名
// - 用户在顺丰官方页面里登录, 滑块和验证码都自己完成
// - 登录 Cookie 只存 Keychain, 只发给 www.sf-express.com
import { Script, fetch } from 'scripting'
import { hide, log, place } from './log'
import { cityIn, cityNamed } from './route'
import { groupBy, pickIn } from './shops'
import { ParcelError, UA, enough, loadTrace, md5, stamp, telIn } from './taobao'
import type { Lock, More, Parcel, Point, Step, Trace, Track } from './taobao'

const SITE = 'https://www.sf-express.com'
const API = `${SITE}/sf-service-core-web/service`
const KEY = 'express.sf'              // Keychain 存登录, Storage 存运单
const TTL = 10 * 60_000
const AppStorage = Storage as unknown as { get<T>(k: string): T | null; set(k: string, v: unknown): void; remove(k: string): void }
type Jar = Record<string, string>
type Login = { jar: Jar; state: 'ok' | 'expired'; since?: number; till?: number; tried?: number }          // 哪天登录的、自动登录的凭证哪天到期, 排查用; 上次去官网续的时间
type Bills = { t: number; items: Parcel[]; shape: string }

const readLogin = (): Login | null => { const raw = Keychain.get(KEY); return raw ? JSON.parse(raw) as Login : null }
const saveLogin = (x: Login) => { if (!Keychain.set(KEY, JSON.stringify(x))) throw new ParcelError('net', '登录信息没能存进钥匙串') }
export const sfState = () => readLogin()?.state ?? 'none'
let gen = 0          // 换了账号, 旧的结果不再存
export function sfLogout() { gen++; men.clear(); raws.clear(); details.clear(); tracks.clear(); Keychain.remove(KEY); AppStorage.remove(KEY) }

const tillOf = (all: { name: string; expiresDate?: Date | null }[]) => { const end = all.find(c => c.name === KEEP)?.expiresDate; return end ? new Date(end).getTime() : undefined }
/** 顺丰续的 Cookie 直接收进 jar. 接口自己也会用自动登录的凭证, 用一次可能就换一个, 换了马上存, 小组件随时会被系统停掉 */
async function call(jar: Jar, path: string, body?: unknown, query = '', extra: Jar = {}): Promise<any> {
  const kept = jar[KEEP]
  const res = await fetch(`${API}/${path}?lang=sc&region=cn&translate=sc${query}`, {
    method: body ? 'POST' : 'GET', timeout: 20,
    headers: { 'User-Agent': UA, Referer: `${SITE}/chn/sc/waybill/list`, Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...(body ? { 'Content-Type': 'application/json' } : {}), ...extra },
    ...(body ? { body: JSON.stringify(body) } : {}),
  } as any)
  for (const c of res.cookies) if (c.value) jar[c.name] = c.value
    else if (c.name === KEEP) log('顺丰: 自动登录的凭证被收回了')
  if (jar[KEEP] !== kept) {
    log('顺丰: 自动登录的凭证换新了')
    const now = readLogin()
    if (kept && now?.jar[KEEP] === kept) saveLogin({ ...now, jar: { ...now.jar, ...jar }, till: tillOf(res.cookies) })
  }
  let r: any
  try { r = JSON.parse(await res.text()) } catch { log(`顺丰 ${path.replace(/SF[\w,]+/gi, '*')}: 看不懂, ${res.status}`); throw new ParcelError('net', '顺丰返回的内容看不懂，稍后再试') }
  log(`顺丰 ${path.replace(/SF[\w,]+/gi, '*')}: ${r.code === 0 ? '有' : `${r.code} ${r.message ?? ''}`}`)
  if (r.code === 121) throw new ParcelError('login', '顺丰登录已过期，请重新登录')
  if (r.code !== 0 || !r.result) throw new ParcelError('net', `顺丰没返回结果：${r.message || r.code}`)
  return r.result
}

// ── 解析 ────────────────────────────────────────────────
const s = (v: unknown) => typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : ''
// 官网的运单状态. 待寄出、已作废、已取消的不列
const STATUS: Record<string, string> = { 2: '运送中', 3: '派送中', 4: '已签收', 8: '已退回', 9: '已转寄', 10: '已取件', 11: '待取件', 12: '异常', 13: '待派送' }

const LOGO = 'https://img.alicdn.com/imgextra/i4/6000000002393/O1CN011TY2QUOdnU7UPBc_!!6000000002393-2-urc.png'
export function fromSf(o: any, steps: Step[] = []): Parcel | null {
  const no = s(o?.waybillno).toUpperCase(), status = STATUS[s(o?.waybillStatus)]
  if (!no || !status) return null
  const last = steps[0]?.text ?? '', group = status === '已退回' ? 'done' : groupBy(status, last), eta = stamp(o.expectedDeliveryTime) || stamp(o.pisDeliveryTm)
  return {
    no, shop: 'sf', company: '顺丰速运', logo: LOGO, title: `顺丰 尾号 ${no.slice(-4)}`, group, status: group === 'pickup' ? '待取件' : status, last: last || undefined,
    eta: group === 'moving' && eta ? `预计 ${eta.slice(5, 16)} 送达` : undefined, time: (group === 'done' && stamp(o.endTime)) || steps[0]?.time || undefined,
    ...(group === 'moving' ? { steps: steps.slice(0, 20), ends: { from: cityNamed(s(o.originateCityName)).replace(/市$/, '') || undefined, to: cityNamed(s(o.destinationCityName)).replace(/市$/, '') || undefined } } : {}),
    ...(group === 'pickup' ? pickIn(steps) : {}),
  }
}

export const sfSteps = (routes: any): Step[] => (Array.isArray(routes) ? routes : [])
  .map((x: any) => ({ time: stamp(x.scanDateTime), status: s(x.cxPackageMessage), text: s(x.remark).replace(/<[^>]+>/g, ''), province: '', city: '', tel: telIn(s(x.remark)) }))
  .filter(x => x.text).sort((a, b) => a.time < b.time ? 1 : a.time > b.time ? -1 : 0)

/** 物流文字里没写城市时, 第一条用始发地, 签收那条用目的地 */
function withEnds(x: any): Step[] {
  const steps = sfSteps(x?.routes), end = steps.length - 1
  return steps.map((p, i) => ({ ...p, city: cityIn(p.text) || (i === end ? cityNamed(s(x.originOld) || s(x.origin)) : i === 0 && /签收/.test(p.status + p.text) ? cityNamed(s(x.destinationOld) || s(x.destination)) : '') }))
}

// 官网网页给查物流用的编号和密钥, 写在它公开的 js 里, 谁打开都一样, 和用户的账号无关
const WEB_ID = 'ac27f472f1a74e409d1c53d12da115bb', WEB_KEY = '7c9cac59a55b499dac6f2e2a6d1accb1'
/** 官网的签名: 各项按名字排好连起来, 取 MD5 */
function signed(body: unknown): Jar {
  const nonce = Math.random().toString(36).slice(2, 8).padEnd(6, '0'), timestamp = String(Date.now())
  return { appId: WEB_ID, nonce, timestamp, sign: md5(`appId=${WEB_ID}&appSecret=${WEB_KEY}&body=${JSON.stringify(body)}&nonce=${nonce}&timestamp=${timestamp}`) }
}
/** 一次能问多个运单号. 要滑块验证的当作问不到, 不去过验证. 不是自己名下的要带上收件人或寄件人手机号后四位 (tail), 和官网一样 */
async function routesOf(jar: Jar, nos: string[], tail = ''): Promise<{ routes: Map<string, Step[]>; lock?: Lock }> {
  const body = { waybillNos: nos, language: 'zh_CN', mediaCode: 'PC.OWF', ...(tail ? { mobileLastFourDigits: tail } : {}) }, r = await call(jar, 'waybillRoute/search', body, '', signed(body)), list: any[] = Array.isArray(r.waybillRoutes) ? r.waybillRoutes : [], many = (k: string) => r[k]?.length ?? 0
  log(`顺丰物流: 问 ${nos.length} 件, 给了 ${list.length} 件, 查不到 ${many('invalidWaybillNos')}, 要验证手机号 ${many('unauthorizedWaybillNos')}, 查得太多 ${many('restrictedWaybillNos')}${tail ? ', 带了后四位' : ''}`)
  return { routes: new Map(list.map((x: any) => [s(x?.id).toUpperCase(), withEnds(x)] as [string, Step[]])), lock: many('restrictedWaybillNos') ? 'busy' : many('unauthorizedWaybillNos') ? tail ? 'wrong' : 'need' : undefined }
}

async function read(jar: Jar): Promise<Bills> {
  const ask = (pageNo: number) => call(jar, 'waybillList/getPaginatedWaybillList', { pageNo, pageSize: 20, condition: { dataType: 1, supportWaybillStatusNew: true } })
  const r = await ask(1), list: any[] = Array.isArray(r.data) ? [...r.data] : [], numbers = new Set(list.map(o => s(o?.waybillno)))
  const was = AppStorage.get<Bills>(KEY)?.items ?? [], seen = (x: Parcel) => list.some(o => s(o?.waybillno).toUpperCase() === x.no)
  let rest: Parcel[] = []
  // 最多 3 页. 后面的页读不到不影响前面的
  for (let n = 2; n <= Math.min(3, Number(r.totalPage) || 1); n++) {
    if (enough(was, seen)) { rest = was.filter(x => !seen(x)); break }
    await new Promise<void>(ok => { setTimeout(ok, 500) })
    const more = await ask(n).then(x => x.data).catch(() => null)
    if (!Array.isArray(more) || !more.length) break
    for (const o of more) if (!numbers.has(s(o?.waybillno))) { numbers.add(s(o?.waybillno)); list.push(o) }
  }
  // 列表里没有最新物流, 还没签收的一起再问一次. 问不到不影响列表
  const going = list.map(o => fromSf(o)).filter((x): x is Parcel => !!x && x.group !== 'done').map(x => x.no)
  let note = '不用查'
  const routes = going.length ? await Promise.all(Array.from({ length: Math.ceil(going.length / 20) }, (_, i) => routesOf(jar, going.slice(i * 20, i * 20 + 20)))).then(all => new Map(all.flatMap(m => [...m.routes]))).then(m => { note = `问 ${going.length} 件, 有 ${m.size} 件`; return m }, e => { note = (e as Error).message; return new Map<string, Step[]>() }) : new Map<string, Step[]>()
  for (const o of list) raws.set(s(o?.waybillno).toUpperCase(), o)
  const items = list.map(o => fromSf(o, routes.get(s(o?.waybillno).toUpperCase()))).filter((x): x is Parcel => !!x)
    .map(x => {
      const old = x.group !== 'done' && !routes.get(x.no)?.length ? was.find(y => y.no === x.no) : undefined
      // 物流没问到, 或者说查得太多没给这一件, 用上次的. 列表里的状态是新的, 要跟上
      return !old ? x : old.group === 'pickup' ? old : { ...old, group: x.group, status: x.status, eta: x.eta }
    })
  // 排查用: 只有字段名和状态编号
  const shape = [`运单 ${list.length} 个, 列出 ${items.length} 个`, `外层: ${Object.keys(r).join(' ')}`, `状态: ${[...new Set(list.map(o => s(o?.waybillStatus)))].join(' ')}`,
    `字段: ${Object.keys(list[0] ?? {}).sort().join(' ') || '没有'}`, `时间: ${s(list[0]?.expectedDeliveryTime).replace(/\d/g, '0') || '没有'}`, `物流: ${note}`].join('\n')
  return { t: Date.now(), items: [...items, ...rest], shape }
}

// ── 登录和更新 ──────────────────────────────────────────
const ours = (domain: string) => /^\.?(www\.)?sf-express\.com$/i.test(domain)
const officialPage = () => {
  const web = new WebViewController({ ephemeral: true, settings: { customUserAgent: UA, inactiveSchedulingPolicy: 'none' } } as any)          // 不显示时也要继续跑
  web.shouldAllowRequest = async r => /^(https?|about|data|blob):/i.test(r.url)
  return web
}
/** 用户在官方页面里登录, show 关掉才返回. 真能查到运单才算登录成功 */
export async function openSf(show: (web: WebViewController) => Promise<void>) {
  const web = officialPage()
  let jar: Jar, till: number | undefined
  try {
    web.loadURL(`${SITE}/mobile/cn/sc/login`)
    await show(web)
    const all = (await web.getAllCookies()).filter(c => c.value && ours(c.domain))
    jar = Object.fromEntries(all.map(c => [c.name, c.value]))
    till = tillOf(all)
  } finally { web.dispose() }
  let bills: Bills | undefined
  // 官网已经登录好, 只是没连上的, 登录留着, 不用再收一次短信
  try { bills = await read(jar) } catch (e) { if (e instanceof ParcelError && e.kind === 'login') throw new ParcelError('login', '还没登录成功，再试一次'); if (!jar.loginUser) throw e }
  gen++
  saveLogin({ jar, state: 'ok', since: Date.now(), till })
  log(`顺丰: 登录好了, 自动登录的凭证${jar[KEEP] ? '有' : '没有'}`)
  bills ? AppStorage.set(KEY, bills) : AppStorage.remove(KEY)
}

export const sfAt = () => AppStorage.get<Bills>(KEY)?.t ?? 0
export const sfParcels = () => AppStorage.get<Bills>(KEY)?.items ?? []
/** 点开时查到更新的物流, 存回列表, 主页和小组件才跟着变. 签收听列表的 */
export function sfKeep(no: string, steps: Step[]): boolean {
  const was = AppStorage.get<Bills>(KEY), x = was?.items.find(p => p.no === no && p.group === 'moving'), top = steps[0]
  if (!was || !x || !top || top.time <= (x.time ?? '')) return false
  const group = groupBy(top.status || x.status, top.text)
  if (group === 'done') return false
  const at = group === 'pickup' ? { group: 'pickup' as const, status: '待取件', eta: undefined, ...pickIn(steps) } : {}
  AppStorage.set(KEY, { ...was, items: was.items.map(p => p === x ? { ...x, last: top.text, time: top.time, steps: steps.slice(0, 20), ...at } : p) })
  return true
}
/** 顺丰自己会更新的单号, 别家不用再问. 登录过期了就都不算, 存着的已经旧了 */
export const sfCovers = () => new Set(sfState() === 'ok' ? sfParcels().map(x => x.no) : [])
const keptNote = () => { const x = readLogin(); return x ? `登录: ${x.since ? `${Math.floor((Date.now() - x.since) / 86400_000)} 天前` : '3.7.6 之前'}, 自动登录的凭证${x.jar[KEEP] ? `有${x.till ? `, 到 ${new Date(x.till).toLocaleString('zh-CN')} 为止` : ''}` : '没有'}` : '' }
let seen = ''              // 排查用: 上次打开的那件认出了几个城市
export const sfReport = () => sfState() === 'none' ? '' : ['【顺丰】', keptNote(), AppStorage.get<Bills>(KEY)?.shape ?? '还没有查到过', seen, mapNote && `官方地图: ${mapNote}`, manShape && `派件员: ${manShape}`].filter(Boolean).join('\n')

const seed = async (web: WebViewController, jar: Jar) => { for (const [name, value] of Object.entries(jar)) await web.setCookie({ name, value, domain: 'www.sf-express.com', path: '/', isSecure: true, isHTTPOnly: false, isSessionOnly: true }) }
/** 官网登录时发的「下次自动登录」凭证. 登录过期后, 官网的页面一打开就自己拿它换新的 */
const KEEP = 'remember-me'
let renewing: Promise<boolean> | null = null
/** 在后台打开官网让它自己续, 十分钟最多一次, 重开脚本也算. 小组件里开不了网页, 等打开软件时再续 */
const renew = () => renewing ??= comeBack().catch(e => { log(`顺丰续登: ${(e as Error).message}`); return false }).finally(() => { renewing = null })
async function comeBack(): Promise<boolean> {
  const login = readLogin()
  if (!login?.jar[KEEP] || !/^(index|home_screen)$/.test(Script.env ?? '') || Date.now() - (login.tried ?? 0) < 10 * 60_000) return false
  login.tried = Date.now()
  saveLogin(login)
  const web = officialPage(), { loginUser, ...old } = login.jar          // 官网续好了会重新写 loginUser, 先不带旧的
  try {
    await seed(web, old)
    web.loadURL(`${SITE}/chn/sc/user-center`)
    for (let i = 0; i < 50; i++) {
      await new Promise<void>(ok => { setTimeout(ok, 300) })
      const all = (await web.getAllCookies()).filter(c => c.value && ours(c.domain)), now: Jar = Object.fromEntries(all.map(c => [c.name, c.value]))
      if (!now.loginUser && (now[KEEP] || !all.length)) continue          // 一个都没读到的不算官网删的
      if (JSON.stringify(readLogin()?.jar) !== JSON.stringify(login.jar)) return sfState() === 'ok'          // 途中退出或换了账号
      if (!now.loginUser) {          // 试过不行, 官网会删掉凭证. 我们也不留, 不再拿它去试
        log(`顺丰续登: 官网不认这个凭证, ${((i + 1) * 0.3).toFixed(1)} 秒`)
        const { [KEEP]: _, ...rest } = login.jar
        saveLogin({ ...login, jar: rest, state: 'expired' })
        return false
      }
      saveLogin({ ...login, jar: { ...old, ...now }, state: 'ok', till: tillOf(all) })
      log('顺丰续登: 成功')
      return true
    }
    log(`顺丰续登: 等了 15 秒官网没动静, 停在 ${web.url ? place(web.url) : '没有网页'}`)
    return false
  } finally { web.dispose() }
}

/** 用存着的登录办事. 过期了先续, 续不上才记下来; 续了 Cookie 就存回去 */
async function withLogin<T>(work: (jar: Jar) => Promise<T>, again = false): Promise<T> {
  const login = readLogin()
  if (login?.state !== 'ok') throw new ParcelError('login', '顺丰登录已过期，请重新登录')
  const jar = { ...login.jar }, was = JSON.stringify(login.jar), same = () => sfState() === 'ok' && JSON.stringify(readLogin()?.jar) === was          // 查的途中可能退出或换了账号
  try {
    const out = await work(jar)
    if (same()) saveLogin({ ...login, jar, state: 'ok' })
    return out
  } catch (e) {
    if (e instanceof ParcelError && e.kind === 'login') {
      // 同时在查的另一个可能已经续好了
      if (!again && (same() ? await renew() : sfState() === 'ok')) return withLogin(work, true)
      if (same()) saveLogin({ ...readLogin()!, state: 'expired' })
    }
    throw e
  }
}

export async function loadBills(force = false): Promise<void> {
  const old = AppStorage.get<Bills>(KEY)
  if (sfState() === 'expired') await renew()          // 小组件里过期的, 打开软件时续
  if (sfState() !== 'ok' || (old && Date.now() - old.t < (force ? 60_000 : TTL))) return
  const from = gen, bills = await withLogin(read)
  if (gen === from && sfState() === 'ok') AppStorage.set(KEY, bills)          // 小组件查到一半时, 软件里可能退出了
}

/** 一个运单的寄件人、收件人和费用, 官网运单页用的接口. 有个人信息, 只放内存 */
const raws = new Map<string, any>()
export const sfBill = async (no: string): Promise<any> => ({ ...raws.get(no), ...await withLogin(jar => detailOf(jar, no)) })
/** 订单信息、派件员和路线都要用, 点开一件时一起来问, 一分钟内只问一次 */
const details = new Map<string, { t: number; ask: Promise<any> }>()
function detailOf(jar: Jar, no: string): Promise<any> {
  const hit = details.get(no)
  if (hit && Date.now() - hit.t < 60_000) return hit.ask
  const ask = call(jar, `waybill/${no}/detail`)
  details.set(no, { t: Date.now(), ask })
  ask.catch(() => { details.delete(no) })
  return ask
}

// ── 派件员 ──────────────────────────────────────────────
const men = new Map<string, More>()
let manShape = ''          // 排查用, 只有字段名
/** 送这件的派件员, 签收以后也有. 官网先从运单里取工号, 再用工号查人 */
export async function sfMan(no: string): Promise<More> {
  const old = men.get(no)
  if (old) return old
  return withLogin(async jar => {
    const emp = s((await detailOf(jar, no)).deliverEmpCode)
    if (!emp) { manShape = '运单里没有工号'; return {} }
    const r = await call(jar, 'general/emp/query', undefined, `&courierNo=${encodeURIComponent(emp)}&bno=${no}`), stars = Math.round(Number(r.grade)), tel = s(r.telPhone)
    const pic = s(r.image)
    manShape = `${Object.keys(r).sort().join(' ')}; 照片: ${/^https?:\/\//.test(pic) ? '网址' : pic.length > 200 ? '图片数据' : pic ? '认不出' : '空的'}`
    const face = Object.entries(r).find(([k, v]) => /photo|avatar|head|portrait/i.test(k) && /^https?:\/\//.test(s(v)))?.[1] ?? (/^https?:\/\//.test(pic) ? pic.replace(/^http:/, 'https:') : pic.length > 200 ? `data:${pic.replace(/^data:[^,]*,/, '')}` : '')
    const man: More = Object.fromEntries(Object.entries({ courier: s(r.empName) || undefined, tel: /^[\d,-]{8,20}$/.test(tel) ? tel : undefined, face: s(face) || undefined, stars: stars >= 1 && stars <= 5 ? stars : undefined }).filter(([, v]) => v !== undefined))
    men.set(no, man)
    return man
  })
}

// ── 路线 ────────────────────────────────────────────────
type Place = { city: string; address: string }
/** 顺丰官网运单地图用的接口, 都由官网自己的代码签名和发送, 做法和官网运单详情页一样:
 * 先问经过哪些网点 (让页面自己问, 和下面几样在一起). 起点终点先用运单上的地址查坐标, 查不到用头尾两个网点, 再问路线和车现在的位置.
 * 坐过飞机的 (105、88 是起飞) 和退回的, 官网也不画公路, 只连网点.
 * 路线是顺丰按「起点 → 最后扫描的网点 → 终点」给的公路, 2026-12-29 用编造的单号问也有, 所以不能说成一定走过 */
const askMap = (no: string, back: boolean, from: Place, to: Place) => `
  if (window.__sfmap !== undefined) return window.__sfmap
  var name = Object.keys(window).find(function(k){ return /webpackJsonp/i.test(k) }), need = window.__sfneed, api
  if (!name) return ''
  // 同一个编号只会执行一次, 所以拿到的要留着. 官网的脚本一个个来, 第一次问时接口可能还没到
  if (!need) window[name].push([['express'], { express: function(m, e, r){ need = window.__sfneed = r } }, [['express']]])
  if (!need) return ''
  Object.keys(need.c).some(function(id){ var e = need.c[id].exports; return e && typeof e === 'object' && Object.keys(e).some(function(k){ try { if (e[k] && e[k].queryRPDetail && e[k].queryRoutesSearch && e[k].getGeneralNetworkStore) api = e[k] } catch (x) {} return api }) })
  if (!api) return ''
  // 查地址坐标的那段来得晚一点, 等三秒还没有就不用它
  var geoId = Object.keys(need.m).find(function(id){ return String(need.m[id]).indexOf('/geo/api') > 0 }), geo
  if (!geoId && (window.__sfwait = (window.__sfwait || 0) + 1) < 10) return ''
  if (geoId) { var all = need(geoId); geo = Object.keys(all).map(function(k){ return all[k] }).find(function(f){ return typeof f === 'function' && /match_level/.test(String(f)) }) }
  window.__sfmap = ''
  ;(async function(){
    var found = await api.queryRoutesSearch({ waybillNos: [${JSON.stringify(no)}] }), all = found && found.result || {}, when = function(x){ var t = String(x.scanDateTime); return /^\\d{13}$/.test(t) ? Number(t) : new Date(t.replace(/-/g, '/')).getTime() }
    var routes = ((all.waybillRoutes || [])[0] || {}).routes || [], many = function(k){ return (all[k] || []).length }
    routes = routes.slice().sort(function(a, b){ return when(a) - when(b) })
    var zones = routes.map(function(x){ return x.zoneCode }).filter(function(z, i, list){ return z && z !== list[i - 1] }), road = !${back} && !routes.some(function(x){ return /^(105|88)$/.test(x.opCode) })
    if (!zones.length) return { zones: zones, why: (found && found.code) + ' ' + (found && found.message || '') + ', 物流 ' + routes.length + ' 条, 查不到 ' + many('invalidWaybillNos') + ', 要验证手机号 ' + many('unauthorizedWaybillNos') + ', 查得太多 ' + many('restrictedWaybillNos') }
    var time = Math.floor(when(routes[routes.length - 1]) / 1000), find = function(p){ return road && geo && p.address ? geo(p).then(function(g){ return g && g.lng && g.lat ? { longitude: g.lng, latitude: g.lat } : null }, function(){ return null }) : null }
    var got = await Promise.all([api.getGeneralNetworkStore(zones.join(',')), find(${JSON.stringify(from)}), find(${JSON.stringify(to)})]), r = got[0], spots = r && r.result || [], at = function(z){ return spots.find(function(s){ return s.geometryCode === z }) }
    var b = at(zones[zones.length - 1]), start = got[1] || at(zones[0]), end = got[2] || b, way = null
    if (road && start && end) way = await api.queryRPDetail({ waybillNo: ${JSON.stringify(no)}, originX: start.longitude, originY: start.latitude, destX: end.longitude, destY: end.latitude, opt: 1, coordinateType: 2, barScanX: b ? b.longitude : null, barScanY: b ? b.latitude : null, barScanTm: time || null, barScanDeptCode: zones[zones.length - 1], count: 500 })
    return { zones: zones, road: road, code: r && r.code, spots: spots, start: start, end: end, known: [!!got[1], !!got[2]], wayCode: way && way.code, coords: way && way.result && way.result.coords, car: way && way.result && way.result.carPosition, src: way && way.result && way.result.src }
  })().catch(function(e){ return { error: String(e) } }).then(function(x){ window.__sfmap = JSON.stringify(x) })
  return ''`

const num = (v: any) => Number(v) || 0
/** 路线、网点和地址查到的都是国测局坐标, 和苹果地图一样, 不用换 */
const spotOf = (p: any): Point[] => num(p?.latitude) && num(p?.longitude) ? [{ latitude: num(p.latitude), longitude: num(p.longitude) }] : []
const lineOf = (r: any): Point[] => (Array.isArray(r?.coords) ? r.coords : []).flatMap((p: any) => spotOf({ longitude: p?.[0], latitude: p?.[1] }))
/** 一个点离这条线多少米 */
export function metersTo(line: Point[], q: Point): number {
  const k = Math.cos(q.latitude * Math.PI / 180), at = line.map(p => [(p.longitude - q.longitude) * k * 111_000, (p.latitude - q.latitude) * 111_000])
  return Math.round(Math.min(...at.map(([x, y], i) => {
    const [a, b] = at[i - 1] ?? [x, y], dx = x - a, dy = y - b, t = Math.max(0, Math.min(1, -(a * dx + b * dy) / (dx * dx + dy * dy || 1)))
    return Math.hypot(a + t * dx, b + t * dy)
  })))
}
/** coords 是整条路线, car 是车现在的位置, 纬度在前. 头尾接上起点终点. 没有路线时按顺序连顺丰的网点, 和官网一样 */
export function sfTrackOf(r: any, zones: string[], done: boolean): Track | undefined {
  const line = lineOf(r), here = spotOf({ latitude: r?.car?.[0], longitude: r?.car?.[1] })[0], start = spotOf(r?.start), end = spotOf(r?.end)
  if (line.length > 1 && done) { const path = [...start, ...line, ...end]; return { path, ahead: [], here: path[path.length - 1], live: false, note: '顺丰给出的路线' } }
  if (line.length > 1 && here) {
    // 车的位置一般就是路线上的一个点, 对不上时用最近的
    const far = (p: Point) => (p.longitude - here.longitude) ** 2 + (p.latitude - here.latitude) ** 2, cut = line.reduce((best, p, i) => far(p) < far(line[best]) ? i : best, 0)
    return { path: [...start, ...line.slice(0, cut + 1), here], ahead: [here, ...line.slice(cut + 1), ...end], here, live: false, note: '顺丰给出的路线和车辆位置 · 下拉更新' }
  }
  const spots: any[] = Array.isArray(r?.spots) ? r.spots : [], path = zones.flatMap(z => spotOf(spots.find(s => s?.geometryCode === z)))
  return path.length ? { path, ahead: [], here: path[path.length - 1], live: false, note: '按经过的顺丰网点连线' } : undefined
}
/** 排查用: 坐标对不对 (路线该从起点开始), 是不是真走过的路 (经过的网点该在路线上) */
function checkLine(r: any, zones: string[]): string {
  const line = lineOf(r), start = spotOf(r?.start)[0]
  if (!line.length || !start) return ''
  const spots = [...new Set(zones)].flatMap(z => spotOf((Array.isArray(r.spots) ? r.spots : []).find((x: any) => x?.geometryCode === z)))
  return `, 离起点 ${metersTo(line, start)} 米, 经过的网点 ${spots.length} 个里 ${spots.filter(p => metersTo(line, p) < 3000).length} 个在路线 3 公里内, 来源 ${s(r.src) || '没写'}`
}

const tracks = new Map<string, { t: number; data?: Track }>()
let mapNote = ''           // 排查用
/** 顺丰官网的路线. 只有我收的件才给. 要在后台打开官网, 所以物流先显示, 地图后到 */
export async function sfTrack(no: string, done: boolean, force = false): Promise<Track | undefined> {
  const hit = tracks.get(no)
  if (hit && Date.now() - hit.t < (force ? 60_000 : 15 * 60_000)) return hit.data
  const data = await withLogin(async jar => {
    const bill = await detailOf(jar, no).catch(e => { if (e instanceof ParcelError && e.kind === 'login') throw e; return {} })
    const web = officialPage(), since = Date.now(), script = askMap(no, sfParcels().find(x => x.no === no)?.status === '已退回', { city: s(bill.sourceCityName), address: s(bill.consignorAddr) }, { city: s(bill.destCityName), address: s(bill.addresseeAddr) })
    try {
      await seed(web, jar)
      web.loadURL(`${SITE}/chn/sc/waybill/list`)
      let text = ''
      for (let i = 0; i < 60 && !text; i++) { await new Promise<void>(ok => { setTimeout(ok, 300) }); text = s(await web.evaluateJavaScript<any>(script).catch(() => '')) }
      const r = text ? JSON.parse(text) : null, zones: string[] = r?.zones ?? [], track = sfTrackOf(r, zones, done)
      mapNote = `${r?.why ? `官网没给网点 (${hide(r.why)})` : r ? `网点 ${zones.length} 个, 有坐标 ${r.spots?.length ?? 0} (${r.code}), ${r.road ? `起点用${r.known?.[0] ? '地址' : '网点'}, 终点用${r.known?.[1] ? '地址' : '网点'}, 路线 ${r.coords?.length ?? 0} 点 (${r.wayCode}), 车 ${r.car?.[0] ? '有' : '没有'}${checkLine(r, zones)}` : '坐过飞机或退回的, 不问路线'}${r.error ? `, ${hide(String(r.error)).slice(0, 60)}` : ''}` : '官网没回应'}, ${((Date.now() - since) / 1000).toFixed(1)} 秒`
      log(`顺丰路线: ${mapNote}`)
      return track
    } finally { web.dispose() }
  }).catch(e => { log(`顺丰路线: 没问成, ${(e as Error).message}`); throw e })
  if (data || !mapNote.startsWith('官网没回应')) tracks.set(no, { t: Date.now(), data })          // 没回应的下次再试
  return data
}

/** 自己加的顺丰单号, 问顺丰. 不给物流的说明为什么, 问不到时是 null */
export async function sfOwn(no: string, tail = ''): Promise<Trace | Lock | null> {
  if (!/^SF/i.test(no)) return null
  if (sfState() !== 'ok') return 'login'
  try {
    const { routes, lock } = await withLogin(jar => routesOf(jar, [no], tail)), steps = routes.get(no.toUpperCase()) ?? []
    return steps.length ? { company: '顺丰速运', group: 'moving', status: steps[0].status, steps } : lock ?? null
  } catch (e) { return e instanceof ParcelError && e.kind === 'login' ? 'login' : null }
}

const note = (from: string, steps: Step[]) => { seen = `路线: ${from}给了 ${steps.length} 条, 认出城市 ${steps.filter(x => x.city || cityIn(x.text)).length} 条` }
/** 先问菜鸟 (带城市, 能画路线), 问不到再问顺丰 */
export async function sfTrace(x: Parcel, force = false): Promise<Trace> {
  try { const t = await loadTrace(x.no, force); if (t.steps.length) { note('菜鸟', t.steps); return t } } catch { /* 再问顺丰 */ }
  const steps = (await withLogin(jar => routesOf(jar, [x.no]))).routes.get(x.no) ?? []
  note('顺丰', steps)
  return { company: x.company, group: x.group, status: x.status, steps }
}
