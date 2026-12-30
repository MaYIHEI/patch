// 把淘宝、京东、拼多多、官方商城、抖音、顺丰、丰巢的包裹、关注的单号、短信取件码合成一份, 同一件只留一条
import { ParcelError, UNSENT, cachedParcels, loadTrace, loginState, parcelsWithGoods, tidy } from './taobao'
import type { Parcel, Trace } from './taobao'
import { dyAt, dyParcels, dyState } from './douyin'
import { fcAt, fcParcels, fcState } from './fengchao'
import { sfAt, sfOwn, sfParcels, sfState } from './sf'
import { Shared } from './shared'
import { SHOP_IDS, catchUp, groupBy, hide, kdTrace, pickCode, pickIn, refused, savedSteps, seenTrace, shopAt, shopParcels, shopState, stationIn } from './shops'
import { personOf } from './people'
import { stationName } from './stations'
import type { PickupInfo } from './types'

const BOOK_KEY = 'express.book'
const FOLLOW_TTL = 10 * 60_000
const PICKED_KEEP = 30 * 86400_000
const AppStorage = Storage as unknown as { get<T>(k: string): T | null; set(k: string, v: unknown): void }

/** 记备注、已取用的编号. 有的平台后来才知道运单号, 所以先用它自己的编号 */
export const keyOf = (x: Parcel & { key?: string }) => x.key ?? ownKey(x)
export const ownKey = (x: Parcel) => x.order ? x.part ? `${x.order}/${x.no}` : x.order : x.no

/** 按上面的编号记的: 备注、关注、自己标的已取 */
type Mark = { code?: string; typed?: { code: string; t: number }; note?: string; follow?: boolean; picked?: number; seen?: Parcel; t?: number; tail?: string }          // tail: 别人的顺丰件要用的手机号后四位
type Book = Record<string, Mark>
export type Item = Parcel & { from: 'account' | 'follow' | 'sms'; note?: string; picked?: boolean; pickedAt?: number; sms?: string; key?: string; sources?: string[]; who?: string }
// keys 是这件用过的全部编号, 合并以后也认得出原来的备注; sms 是短信里写的; who 是家人的名字, 放在件上, 起了名字列表才会跟着重画

// 一次要给每件都看一眼, 三百毫秒内不重读
let held: { all: Book; t: number } | null = null
const book = () => (held && Math.abs(Date.now() - held.t) < 300 ? held : held = { all: Shared.get<Book>(BOOK_KEY) ?? {}, t: Date.now() }).all
export const markOf = (no: string): Mark => book()[no] ?? {}
export function setMark(no: string, change: Partial<Mark>) {
  const all = Shared.get<Book>(BOOK_KEY) ?? {}
  all[no] = { ...all[no], ...change }
  held = null
  Shared.set(BOOK_KEY, Object.fromEntries(Object.entries(all).filter(([, m]) => m.follow || m.note || (m.typed && Date.now() - m.typed.t < PICKED_KEEP) || (m.picked && Date.now() - m.picked < PICKED_KEEP))))
}

/** 接口给的时间有「2026-12-20 10:00:00」和毫秒两种 */
export function timeMs(s?: string | null): number | undefined {
  if (!s) return undefined
  const t = /^\d{13}$/.test(s) ? Number(s) : new Date(/^\d{4}-\d{1,2}-\d{1,2} /.test(s) ? s.replace(/-/g, '/') : s).getTime()
  return Number.isFinite(t) ? t : undefined
}

export const same = (a?: string, b?: string) => !!a && !!b && a.toUpperCase() === b.toUpperCase()
const differ = (a?: string, b?: string) => !!a && !!b && !same(a, b)
const near = (a?: string, b?: string | null) => !!a && !!b && (a.includes(b) || b.includes(a))

/** 顺丰不一定给出驿站, 没有时看对方写没写顺丰 */
const isSf = (x: Parcel, text: string) => x.shop === 'sf' && !x.station && text.includes('顺丰')
const matches = (x: Parcel, s: PickupInfo) => near(x.station, s.courier) || isSf(x, `${s.courier}${s.snippet}`)

// 平台里的取件码用过以后, 短信里那条也不用再列. 签收后平台不再给取件码, 所以要自己记
const CODES_KEY = 'express.codes'
type Codes = Record<string, { code: string; t: number }>
const codes = () => AppStorage.get<Codes>(CODES_KEY) ?? {}
export function learnCodes(items: Item[]) {
  const old = codes(), next: Codes = { ...old }
  for (const x of items) if (x.from === 'account' && x.group === 'pickup' && x.code && ownKey(x)) next[ownKey(x)] = { code: x.code, t: Date.now() }
  AppStorage.set(CODES_KEY, Object.fromEntries(Object.entries(next).filter(([, c]) => Date.now() - c.t < PICKED_KEEP)))
}
/** 「已签收」有时只是放到了驿站或柜子里, 这时听还在待取的那边 */
const left = (x: Parcel) => /代收|驿站|自提|柜/.test(x.status + (x.last ?? ''))
const add = (x: Item, y: Parcel) => { x.keys = [...new Set([...x.keys ?? [ownKey(x), x.no], ownKey(y), y.shop === 'jd' ? `jd:${y.no}` : ''])].filter(Boolean); x.sources = [...new Set([...x.sources ?? [x.shop ?? 'taobao'], y.shop ?? 'taobao'])] }

export function allItems(sms: PickupInfo[]): Item[] {
  const all = book()
  const items: Item[] = parcelsWithGoods().map(x => ({ ...x, from: 'account' }))
  // 菜鸟按手机号收集, 京东和拼多多寄来的里面也可能有, 京东和拼多多也会发顺丰. 同一件只留一条, 缺的互相补
  const shops = [...shopParcels(), ...dyParcels()]
  // 淘宝、顺丰登录过期后, 存着的状态不会再变, 不能盖住别家的. 到站了的, 说不清谁新就还算到站
  const stale = new Set(loginState() === 'ok' ? [] : items), renew = (twin: Item, x: Parcel) => { if ((stale.has(twin) || (twin.shop === 'sf' && sfState() !== 'ok')) && twin.group !== 'done' && !(twin.group === 'pickup' && (x.group === 'moving' ? !(timeMs(x.time) && timeMs(twin.time)) : x.group === 'done' && left(x))) && x.last && !(timeMs(x.time)! < timeMs(twin.time)!)) Object.assign(twin, { group: x.group, status: x.status, last: x.last, time: x.time, eta: x.eta, code: x.code ?? twin.code, station: x.station ?? twin.station }) }
  for (const x of [...shops, ...sfParcels()]) {
    const twin = x.no ? items.find(y => same(y.no, x.no)) : undefined
    if (twin) add(twin, x)
    if (!twin) items.push({ ...x, from: 'account' })
    else if (x.shop === 'sf' && sfState() === 'ok') { if (twin.group !== 'done' && !(twin.group === 'pickup' && (x.group === 'done' ? left(x) : x.group === 'moving' && !(timeMs(x.time)! > timeMs(twin.time)!)))) Object.assign(twin, { group: x.group, status: x.status, last: x.last ?? twin.last, code: x.code ?? twin.code, station: x.station ?? twin.station, eta: x.group === 'moving' ? x.eta ?? twin.eta : undefined, time: x.time ?? twin.time, steps: x.steps, ends: x.ends }) }     // 顺丰自己的状态最准. 没给物流的、物流比别家旧的说不清, 别家说到站了就算到站
    else {
      if (!twin.pic && x.pic) Object.assign(twin, { pic: x.pic, title: x.title })
      if (x.shop !== 'sf') renew(twin, x)
      // 哪边先知道到站了就听哪边的, 取件码互相补
      if (twin.group === 'moving' && x.group === 'pickup') Object.assign(twin, { group: 'pickup', status: x.status, eta: undefined, last: x.last ?? twin.last, time: x.time ?? twin.time })
      if (twin.group !== 'done' && x.group === 'done' && !(twin.group === 'pickup' && left(x))) Object.assign(twin, { group: 'done', status: x.status, eta: undefined, oldCode: twin.code, code: undefined, time: x.time ?? twin.time })
      if (twin.group === 'pickup') { twin.code ??= x.code; twin.station ??= x.station }
      else if (twin.group === 'moving') twin.eta ??= x.eta
    }
  }
  // 一单分几个包裹时, 其余的也用这一单的商品名和图
  for (const x of shops) for (const y of items) if (x.pic && !y.pic && x.nos?.some(no => same(no, y.no))) Object.assign(y, { pic: x.pic, title: x.title })
  for (const x of fcParcels()) {
    const at = items.filter(y => y.group === 'pickup' && y.shop !== 'fc'), lone = at.filter(y => !y.code && !differ(y.no, x.no) && (near(y.station, x.station) || isSf(y, x.company)))
    const twin = at.find(y => same(y.no, x.no) || same(y.code, x.code)) ?? items.find(y => y.group === 'moving' && same(y.no, x.no)) ?? (lone.length === 1 ? lone[0] : undefined)
    if (twin) add(twin, x)
    if (twin) Object.assign(twin, { code: twin.code ?? x.code, box: x.box, station: twin.station ?? x.station, time: twin.time ?? x.time, to: twin.to ?? x.to, ...(twin.group === 'moving' ? { group: 'pickup', status: x.status, station: x.station, time: x.time, eta: undefined } : {}) })
    else items.push({ ...x, from: 'account' })
  }
  const known = new Set(items.map(x => x.no))
  for (const [no, m] of Object.entries(all)) {
    if (m.follow && m.seen) items.filter(x => x.no === no).forEach(x => renew(x, m.seen!))
    if (m.follow && !known.has(no)) items.push({ ...(m.seen ?? { company: '快递', title: `尾号 ${no.slice(-4)}`, group: 'moving', status: '还没查到' }), no, from: 'follow' })
  }
  // 菜鸟列表里还在路上的: 单独查过的、抖音和商城那边的, 哪边新用哪边. 点进去也是这样, 两处才会一样
  const open = items.filter(x => x.from === 'account' && !x.shop && x.group === 'moving' && !x.steps), saved = open.length ? savedSteps() : {}
  for (const x of open) {
    const y = shops.find(p => p.group === 'moving' && same(p.no, x.no)), way = y && { ...y, steps: y.steps ?? seenTrace(y, saved)?.steps }, seen = seenTrace(x, saved)
    // 菜鸟列表那条没写时间, 还没单独问到时分不出先后. 另一边的物流里也有这条, 就是另一边新
    const t = way?.steps && !seen?.steps[0]?.time && way.steps.some(p => hide(p.text) === hide(x.last ?? '')) ? { group: way.group, status: way.status, steps: way.steps } : seen && catchUp(seen, way), top = t?.steps[0]
    if (!top) continue
    // 状态和字要一起换. 代收点收下的不算签收, 等列表说
    const group = t.group === 'moving' ? groupBy(top.status || t.status, top.text) : t.group, status = (hide(top.text) !== hide(x.last ?? '') && t.status) || x.status
    if (group === 'done' && left({ ...x, status: t.status, last: top.text })) continue
    Object.assign(x, { group, status: group === 'moving' ? status : group === 'pickup' ? '待取件' : t.group === 'done' ? t.status : '已签收', last: top.text, time: top.time || undefined, steps: t.steps, ...(group === 'moving' ? {} : { eta: undefined }), ...(group === 'pickup' ? { code: pickCode(top.text), station: x.station ?? stationIn(top.text) } : {}) })
  }

  // 平台没给取件码、自己填的. 先填上, 短信里同一个码的才会归到这件
  for (const x of items) if (x.group === 'pickup' && !x.code) x.code = [ownKey(x), ...x.keys ?? [], x.no].map(k => all[k]?.typed?.code).find(Boolean)
  // 平台里签收了的, 或者丰巢里已经没有的, 它们用过的取件码
  const here = new Set(items.filter(x => x.group === 'pickup').flatMap(x => [ownKey(x), ...x.keys ?? []])), ended = new Set(items.filter(x => x.group === 'done').flatMap(x => [ownKey(x), ...x.keys ?? []]))
  const used = Object.entries(codes()).filter(([k]) => ended.has(k) || (k.startsWith('fc:') && !here.has(k) && fcState() === 'ok')).map(([, c]) => c)
  const extra: Item[] = [], rest: PickupInfo[] = []
  const texted = (s: PickupInfo): Item => ({
    no: '', company: '短信', title: s.courier || '快递包裹', group: 'pickup', status: '待取', code: s.code,
    station: s.courier || undefined, last: s.snippet || undefined, time: s.date || s.importedAt || undefined, from: 'sms',
  })
  for (const s of sms) {
    if (s.picked) {
      // 自己取走的也列在「已签收」. 平台里有同一件的, 只留平台那条
      if (s.pickedAt && !items.some(x => same(x.code, s.code) || same(x.oldCode, s.code) || [ownKey(x), ...x.keys ?? [], x.no].some(k => Math.abs((all[k]?.picked ?? 0) - s.pickedAt!) < 60_000 && same(all[k].code, s.code))) && !used.some(c => same(c.code, s.code))) extra.push({ ...texted(s), group: 'done', status: '已取', picked: true, pickedAt: s.pickedAt })
      continue
    }
    const known = items.find(x => x.group === 'pickup' && same(x.code, s.code))
    if (known) { known.sms = s.snippet || undefined; continue }
    // 取件码会重复用, 收到短信之后才签收的才是同一件
    const at = timeMs(s.date || s.importedAt)
    if (items.some(x => x.group === 'done' && same(x.oldCode, s.code) && at && (timeMs(x.time) ?? 0) >= at)) continue
    if (at && used.some(c => same(c.code, s.code) && c.t >= at)) continue
    rest.push(s)
  }
  const took = (x: Item) => [ownKey(x), ...x.keys ?? [], x.no].some(k => all[k]?.picked)
  for (const s of rest) {
    // 淘宝没给取件码的那件: 同一个驿站只有一件、一条短信时才敢对上. 已经标了取走的不对, 不然这条短信跟着不见
    const lone = items.filter(x => x.group === 'pickup' && !x.code && !took(x) && matches(x, s))
    if (lone.length === 1 && rest.filter(y => matches(lone[0], y)).length === 1) { lone[0].code = s.code; lone[0].sms = s.snippet || undefined; continue }
    extra.push(texted(s))
  }
  return [...items, ...extra].map(x => {
    // 换过编号的, 用记着东西的那个
    const key = [ownKey(x), ...x.keys ?? [], x.no, x.shop === 'jd' && x.no ? `jd:${x.no}` : ''].find(k => k && all[k]) || ownKey(x), m: Mark = all[key] ?? {}
    x = { ...x, key, who: personOf(x.to), title: tidy(x.title), goods: x.goods?.map(g => ({ ...g, name: tidy(g.name) })), brief: x.brief && { ...x.brief, goods: x.brief.goods.map(g => ({ ...g, name: tidy(g.name) })) } }
    return m.picked && x.group !== 'done' ? { ...x, code: x.code ?? m.code, note: m.note, picked: true, pickedAt: m.picked, group: 'done', status: x.group === 'pickup' ? '已取' : '已收到' } : { ...x, note: m.note }
  })
}

export function pickByCode(code: string, picked: boolean, items: Item[]) {
  for (const x of items) {
    if (keyOf(x) && same(x.code, code) && (picked ? x.group === 'pickup' : x.picked)) setMark(keyOf(x), { picked: picked ? Date.now() : undefined, code: picked ? code : undefined })
  }
}

/** 小组件用的样子. 备注和商品名不放进来, 首页卡的内容别的脚本也能读 */
export const asPickup = (x: Item): PickupInfo => {
  const t = timeMs(x.time)
  return {
    code: x.code ?? '', courier: x.station ? stationName(x.station) : x.company, snippet: x.from === 'sms' ? x.last ?? '' : x.station ? x.company : '',
    date: t ? new Date(t).toISOString() : null,
  }
}

export const fromTrace = (no: string, t: Trace): Parcel => ({
  no, company: t.company, title: `尾号 ${no.slice(-4)}`, group: t.group, status: t.status || '还没有物流', last: t.steps[0]?.text, time: t.steps[0]?.time, ...(t.group === 'pickup' ? pickIn(t.steps) : {}),
})

export function follow(no: string, t: Trace, tail?: string) {
  setMark(no, { follow: true, seen: fromTrace(no, t), t: Date.now(), ...(tail ? { tail } : {}) })
}

/** 只有单号时查物流: 京东的先问京东快递, 顺丰的先问顺丰, 没有再问菜鸟. 其他的问菜鸟 */
export async function noTrace(no: string, force = false, tail = markOf(no).tail): Promise<Trace> {
  const x: Parcel = { no, company: '', title: '', group: 'moving', status: '' }
  const own = await kdTrace(x, no, false) ?? await sfOwn(no, tail), lock = typeof own === 'string' ? own : undefined
  // 顺丰不给的, 自己淘宝买的菜鸟可能有
  const got = own && typeof own !== 'string' ? own : await loadTrace(no, force).catch(e => { if (lock) return null; throw e })
  const t: Trace = got && (!lock || got.steps.length) ? got : { company: '顺丰速运', group: 'moving', status: '', steps: [], lock }, last = t.steps[0]
  return t.group === 'moving' && last ? { ...t, group: groupBy(last.status || t.status, last.text), status: t.status || last.status } : t
}

/** 更新关注的单号. 已签收的和账号里已经有的不查; 一件查不到不影响别的. direct: 只查京东和顺丰的, false 是只查其他的 */
export async function refreshFollowed(force = false, direct?: boolean) {
  const known = new Set(loginState() === 'ok' ? (cachedParcels()?.items ?? []).map(x => x.no) : [])
  const due = Object.entries(book()).filter(([no, m]) => m.follow && (direct === undefined || /^(JD|SF)/i.test(no) === direct) && !known.has(no) && m.seen?.group !== 'done' && Date.now() - (m.t ?? 0) > (force ? 60_000 : FOLLOW_TTL)).sort((a, b) => (a[1].t ?? 0) - (b[1].t ?? 0))
  let failed: unknown
  for (const [i, [no]] of due.entries()) {
    if (i) await new Promise<void>(ok => { setTimeout(ok, 1200) })
    try {
      const t = await noTrace(no, force)
      // 这次什么都没有时, 以前查到的留着
      if (markOf(no).follow) setMark(no, { ...(t.steps.length || !markOf(no).seen?.last ? { seen: fromTrace(no, t) } : {}), t: Date.now() })
    } catch (e) {
      if (e instanceof ParcelError && e.kind !== 'net' && e.kind !== 'login') throw e          // 菜鸟没登录, 京东和顺丰的照查
      failed = e
    }
  }
  if (failed) throw failed
}

function times(): [string, number, Parcel[]][] {
  const tb = cachedParcels(), shops = shopParcels(), mine = Object.values(book()).filter(m => m.follow)
  return [
    [loginState(), tb?.t ?? 0, tb?.items ?? []], [dyState(), dyAt(), dyParcels()], [sfState(), sfAt(), sfParcels()], [fcState(), fcAt(), fcParcels()],
    ...SHOP_IDS.map((id): [string, number, Parcel[]] => [refused(id) ? 'expired' : shopState(id), shopAt(id), shops.filter(x => x.shop === id)]),
    ['ok', Math.max(0, ...mine.map(m => m.t ?? 0)), mine.flatMap(m => m.seen ?? [])],
  ]
}
/** 最近一次有哪家查成的时间 */
export const newestAt = () => Math.max(...times().map(x => x[1]))
/** 显示的更新时间. 还有包裹没签收的几家里, 最久没查成的那家的. 登录过期的另外有提示, 不算 */
export function readAt(): number | undefined {
  const all = times()
  const due = all.filter(([state, t, items]) => state === 'ok' && t && items.some(x => x.group !== 'done')).map(x => x[1])
  return (due.length ? Math.min(...due) : Math.max(...all.map(x => x[1]))) || undefined
}

export const resetMarks = () => { held = null; Shared.set(BOOK_KEY, {}) }

const DAY = 86400_000
/** 到站多久了. 一天半提醒, 三天算急 */
export function stay(x: Item): { text: string; color: 'secondaryLabel' | 'systemOrange' | 'systemRed'; days: number } | null {
  const t = timeMs(x.time)
  if (x.group !== 'pickup' || !t || t > Date.now()) return null
  const age = Date.now() - t, days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / DAY)
  return { days, text: days ? `到站 ${days} 天` : '今天到站', color: age > 3 * DAY ? 'systemRed' : age > 1.5 * DAY ? 'systemOrange' : 'secondaryLabel' }
}

/** 走到第几步: 1 待发货 2 已发货 3 运输中 4 派送中 5 到了 */
export const STAGES = ['待发货', '已发货', '运输中', '派送中', '已送达']
export function stage(x: { group: Item['group']; status: string; last?: string }): number {
  if (x.group !== 'moving') return 5
  // 还在仓库里时, 京东快递写的是「待揽件」
  if (/^待揽/.test(x.status) && /打包|拣货|打印|仓库/.test(x.last ?? '')) return 1
  // 刚出库的几分钟里, 状态可能还写着仓库处理, 说明里已经写了出库
  if (UNSENT.test(x.status)) return /已经?(出库|发出|发货|揽收|揽件|离开)|(出库|揽收)完成/.test(x.last ?? '') ? 2 : 1
  // 平台给的状态最准, 看不出来再看最新物流. 「配送中心」「派送网点」是地方, 不是在派送
  const at = (t: string) => { const v = t.replace(/(配送|派送|派件)(中心|站|点|网点|部|范围)|等待(配送|派送)/g, ''); return /派送|派件|配送/.test(v) ? 4 : /运输|在途|转运|中转|到达|发往|部分包裹/.test(v) ? 3 : 0 }
  return at(x.status) || at(x.last ?? '') || 2
}

/** 待取的按驿站归在一起, 件数多的在前 */
export function byStation(items: Item[]): { name: string; id?: string; hours?: string; items: Item[] }[] {
  const out: ReturnType<typeof byStation> = []
  for (const x of items) {
    const name = x.station ? stationName(x.station) : x.company, at = out.find(s => s.name === name)
    if (at) { at.items.push(x); at.hours ??= x.hours } else out.push({ name, id: x.station, hours: x.hours, items: [x] })
  }
  return out.sort((a, b) => b.items.length - a.items.length)
}
