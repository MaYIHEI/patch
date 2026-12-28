// 顺丰: 官网「运单查询」里我收的件. 和网页用同一个接口, 不用签名, 带登录 Cookie 就行
// - 用户在顺丰官方页面里登录, 滑块和验证码都自己完成
// - 登录 Cookie 只存 Keychain, 只发给 www.sf-express.com
import { Script, fetch } from 'scripting'
import { log, place } from './log'
import { cityIn, cityNamed, locate } from './route'
import { groupBy, pickCode, stationIn } from './shops'
import { ParcelError, UA, enough, loadTrace, stamp, telIn } from './taobao'
import type { More, Parcel, Point, Step, Trace, Track } from './taobao'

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
export function sfLogout() { gen++; men.clear(); raws.clear(); Keychain.remove(KEY); AppStorage.remove(KEY) }

const tillOf = (all: { name: string; expiresDate?: Date | null }[]) => { const end = all.find(c => c.name === KEEP)?.expiresDate; return end ? new Date(end).getTime() : undefined }
/** 顺丰续的 Cookie 直接收进 jar. 接口自己也会用自动登录的凭证, 用一次可能就换一个, 换了马上存, 小组件随时会被系统停掉 */
async function call(jar: Jar, path: string, body?: unknown, query = ''): Promise<any> {
  const kept = jar[KEEP]
  const res = await fetch(`${API}/${path}?lang=sc&region=cn&translate=sc${query}`, {
    method: body ? 'POST' : 'GET', timeout: 20,
    headers: { 'User-Agent': UA, Referer: `${SITE}/chn/sc/waybill/list`, Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...(body ? { 'Content-Type': 'application/json' } : {}) },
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
  try { r = JSON.parse(await res.text()) } catch { throw new ParcelError('net', '顺丰返回的内容看不懂，稍后再试') }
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
    ...(group === 'moving' ? { steps: steps.slice(0, 20), ends: { from: cityNamed(s(o.originOld) || s(o.origin)).replace(/市$/, '') || undefined, to: cityNamed(s(o.destinationOld) || s(o.destination)).replace(/市$/, '') || undefined } } : {}),
    code: group === 'pickup' ? pickCode(last) : undefined, station: group === 'pickup' ? stationIn(last) : undefined,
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

/** 一次能问多个运单号 */
async function routesOf(jar: Jar, nos: string[]): Promise<Map<string, Step[]>> {
  const r = await call(jar, `waybillRoute/${nos.join(',')}/routes`)
  return new Map((Array.isArray(r.routes) ? r.routes : []).map((x: any) => [s(x?.id).toUpperCase(), withEnds(x)] as [string, Step[]]))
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
  let note = '不用查', failed = false
  const routes = going.length ? await Promise.all(Array.from({ length: Math.ceil(going.length / 20) }, (_, i) => routesOf(jar, going.slice(i * 20, i * 20 + 20)))).then(all => new Map(all.flatMap(m => [...m]))).then(m => { note = `问 ${going.length} 件, 有 ${m.size} 件`; return m }, e => { failed = true; note = (e as Error).message; return new Map<string, Step[]>() }) : new Map<string, Step[]>()
  for (const o of list) raws.set(s(o?.waybillno).toUpperCase(), o)
  const items = list.map(o => fromSf(o, routes.get(s(o?.waybillno).toUpperCase()))).filter((x): x is Parcel => !!x)
    .map(x => {
      const old = failed && x.group !== 'done' ? sfParcels().find(y => y.no === x.no) : undefined
      // 物流没问到, 用上次的. 列表里的状态是新的, 要跟上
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
  let bills: Bills
  try { bills = await read(jar) } catch (e) { throw e instanceof ParcelError && e.kind === 'login' ? new ParcelError('login', '还没登录成功，再试一次') : e }
  gen++
  saveLogin({ jar, state: 'ok', since: Date.now(), till })
  log(`顺丰: 登录好了, 自动登录的凭证${jar[KEEP] ? '有' : '没有'}`)
  AppStorage.set(KEY, bills)
}

export const sfAt = () => AppStorage.get<Bills>(KEY)?.t ?? 0
export const sfParcels = () => AppStorage.get<Bills>(KEY)?.items ?? []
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
export const sfBill = async (no: string): Promise<any> => ({ ...raws.get(no), ...await withLogin(jar => call(jar, `waybill/${no}/detail`)) })

// ── 派件员 ──────────────────────────────────────────────
const men = new Map<string, More>()
let manShape = ''          // 排查用, 只有字段名
/** 送这件的派件员, 签收以后也有. 官网先从运单里取工号, 再用工号查人 */
export async function sfMan(no: string): Promise<More> {
  const old = men.get(no)
  if (old) return old
  return withLogin(async jar => {
    const emp = s((await call(jar, `waybill/${no}/detail`)).deliverEmpCode)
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
/** 官网地图用百度的坐标, 苹果地图用国测局的 */
export function fromBaidu(lng: number, lat: number): Point {
  const k = Math.PI * 3000 / 180, x = lng - 0.0065, y = lat - 0.006, z = Math.sqrt(x * x + y * y) - 0.00002 * Math.sin(y * k), a = Math.atan2(y, x) - 0.000003 * Math.cos(x * k)
  return { longitude: z * Math.cos(a), latitude: z * Math.sin(a) }
}
/** 顺丰官网运单地图的两个接口, 由官网自己的代码签名和发送: 每个网点的坐标, 和走过的路线、车现在的位置 */
const askMap = (no: string, zones: string[], time: number, end?: Point) => `
  if (window.__sfmap !== undefined) return window.__sfmap
  var name = Object.keys(window).find(function(k){ return /webpackJsonp/i.test(k) }), need, api
  if (!name) return ''
  window[name].push([['express'], { express: function(m, e, r){ need = r } }, [['express']]])
  if (!need) return ''
  Object.keys(need.c).some(function(id){ var e = need.c[id].exports; return e && typeof e === 'object' && Object.keys(e).some(function(k){ try { if (e[k] && e[k].queryRPDetail && e[k].getGeneralNetworkStore) api = e[k] } catch (x) {} return api }) })
  if (!api) return ''
  window.__sfmap = ''
  ;(async function(){
    var zones = ${JSON.stringify(zones)}, end = ${JSON.stringify(end ?? null)}, r = await api.getGeneralNetworkStore(zones.join(',')), spots = r && r.result || [], at = function(z){ return spots.find(function(s){ return s.geometryCode === z }) }, a = at(zones[0]), b = at(zones[zones.length - 1]), to = end || b, way = null
    if (a && to) way = await api.queryRPDetail({ waybillNo: ${JSON.stringify(no)}, originX: a.longitude, originY: a.latitude, destX: to.longitude, destY: to.latitude, opt: 1, coordinateType: 2, barScanX: b ? b.longitude : null, barScanY: b ? b.latitude : null, barScanTm: ${time || null}, barScanDeptCode: zones[zones.length - 1], count: 500 })
    return { code: r && r.code, spots: spots, wayCode: way && way.code, coords: way && way.result && way.result.coords, car: way && way.result && way.result.carPosition }
  })().catch(function(e){ return { error: String(e) } }).then(function(x){ window.__sfmap = JSON.stringify(x) })
  return ''`

/** coords 是整条路线, car 是车现在的位置. 没有路线时按顺序连顺丰的网点, 和官网一样 */
export function sfTrackOf(r: any, zones: string[], done: boolean): Track | undefined {
  const num = (v: any) => Number(v) || 0
  const line = (Array.isArray(r?.coords) ? r.coords : []).map((p: any) => [num(p?.[0]), num(p?.[1])]).filter((p: number[]) => p[0] && p[1]), car = [num(r?.car?.[1]), num(r?.car?.[0])]
  if (line.length > 1 && (done || (car[0] && car[1]))) {
    const all: Point[] = line.map((p: number[]) => fromBaidu(p[0], p[1]))
    if (done) return { path: all, ahead: [], here: all[all.length - 1], live: false, note: '顺丰给出的路线' }
    // 车的位置一般就是路线上的一个点, 对不上时用最近的
    const far = (p: number[]) => (p[0] - car[0]) ** 2 + (p[1] - car[1]) ** 2, cut = line.reduce((best: number, p: number[], i: number) => far(p) < far(line[best]) ? i : best, 0), here = fromBaidu(car[0], car[1])
    return { path: [...all.slice(0, cut + 1), here], ahead: [here, ...all.slice(cut + 1)], here, live: false, note: '顺丰给出的路线和车辆位置 · 下拉更新' }
  }
  const spots: any[] = Array.isArray(r?.spots) ? r.spots : [], path: Point[] = zones.map(z => spots.find(s => s?.geometryCode === z)).map(s => ({ latitude: num(s?.latitude), longitude: num(s?.longitude) })).filter(p => p.latitude && p.longitude)
  return path.length ? { path, ahead: [], here: path[path.length - 1], live: false, note: '按经过的顺丰网点连线' } : undefined
}

const tracks = new Map<string, { t: number; data?: Track }>()
let mapNote = ''           // 排查用
/** 顺丰官网的路线. 只有我收的件才给. 要在后台打开官网, 所以物流先显示, 地图后到 */
export async function sfTrack(no: string, done: boolean, force = false): Promise<Track | undefined> {
  const hit = tracks.get(no)
  if (hit && Date.now() - hit.t < (force ? 60_000 : 15 * 60_000)) return hit.data
  const data = await withLogin(async jar => {
    const bill = (await call(jar, `waybillRoute/${no}/routes`)).routes?.[0], routes: any[] = [...(Array.isArray(bill?.routes) ? bill.routes : [])].sort((a, b) => stamp(a?.scanDateTime) < stamp(b?.scanDateTime) ? -1 : 1)
    const zones = routes.map(x => s(x?.zoneCode)).filter((z, i, all) => z && z !== all[i - 1])
    if (!zones.length) { mapNote = '物流里没有网点编号'; return undefined }
    const city = cityNamed(s(bill.destinationOld) || s(bill.destination)), end = done || !city ? undefined : (await locate([{ name: city, address: city }]))[0]
    const time = Math.floor(new Date(stamp(routes[routes.length - 1].scanDateTime).replace(/-/g, '/')).getTime() / 1000)
    const web = officialPage()
    try {
      await seed(web, jar)
      web.loadURL(`${SITE}/chn/sc/waybill/list`)
      let text = ''
      for (let i = 0; i < 60 && !text; i++) { await new Promise<void>(ok => { setTimeout(ok, 300) }); text = s(await web.evaluateJavaScript<any>(askMap(no, zones, time, end && { latitude: end.latitude, longitude: end.longitude })).catch(() => '')) }
      const r = text ? JSON.parse(text) : null, track = sfTrackOf(r, zones, done)
      mapNote = r ? `网点 ${zones.length} 个, 有坐标 ${r.spots?.length ?? 0} (${r.code}), 路线 ${r.coords?.length ?? 0} 点 (${r.wayCode}), 车 ${r.car ? '有' : '没有'}${r.error ? `, ${String(r.error).slice(0, 60)}` : ''}` : '官网没回应'
      return track
    } finally { web.dispose() }
  })
  if (data || mapNote !== '官网没回应') tracks.set(no, { t: Date.now(), data })          // 没回应的下次再试
  return data
}

/** 自己加的顺丰单号, 问顺丰. 没登录、问不到时是 null */
export async function sfOwn(no: string): Promise<Trace | null> {
  if (!/^SF/i.test(no) || sfState() !== 'ok') return null
  const steps = await withLogin(jar => routesOf(jar, [no])).then(m => m.get(no.toUpperCase()) ?? [], () => [] as Step[])
  return steps.length ? { company: '顺丰速运', group: 'moving', status: steps[0].status, steps } : null
}

const note = (from: string, steps: Step[]) => { seen = `路线: ${from}给了 ${steps.length} 条, 认出城市 ${steps.filter(x => x.city || cityIn(x.text)).length} 条` }
/** 先问菜鸟 (带城市, 能画路线), 问不到再问顺丰 */
export async function sfTrace(x: Parcel, force = false): Promise<Trace> {
  try { const t = await loadTrace(x.no, force); if (t.steps.length) { note('菜鸟', t.steps); return t } } catch { /* 再问顺丰 */ }
  const steps = (await withLogin(jar => routesOf(jar, [x.no]))).get(x.no) ?? []
  note('顺丰', steps)
  return { company: x.company, group: x.group, status: x.status, steps }
}
