// 三页共用的包裹: 从各平台读、出错、正在读都在这里, 变了就叫各页重画
import { useEffect, useState } from 'scripting'
import { looked } from './background'
import { getHomePickupsFromStore, outdated, refreshWidgetDataCacheFromStore } from './dataStore'
import { dyAt, dyState, fillDy, loadDy } from './douyin'
import { fcAt, fcState, loadBoxes } from './fengchao'
import { loadUnsent } from './order'
import { log } from './log'
import { keepMap, keepShot, mapOf } from './map'
import { allItems, readAt, refreshFollowed } from './parcels'
import type { Item } from './parcels'
import { settings } from './remind'
import { loadBills, sfAt, sfCovers, sfState } from './sf'
import { STORE_IDS } from './stores'
import { SHOP_IDS, fillJd, fillSteps, fillStores, fillWays, loadOrders, shopAt, shopState, syncPdd, wakeHw } from './shops'
import type { ShopId } from './shops'
import { ParcelError, cachedParcels, fillGoods, loadParcels, loginState } from './taobao'
import { keepPics, lackPics } from './tiles'
import { safeRefreshWidget } from './utils'
import { drawnAt, loadWidgetData, redrawing } from './widgetData'

export type Source = 'taobao' | 'dy' | 'sf' | 'fc' | ShopId
export const SOURCES: Source[] = ['taobao', 'jd', 'pdd', 'dy', 'sf', 'fc', ...SHOP_IDS.filter(id => id !== 'jd' && id !== 'pdd')]
export const stateOf = (from: Source) => from === 'taobao' ? loginState() : from === 'dy' ? dyState() : from === 'sf' ? sfState() : from === 'fc' ? fcState() : shopState(from)
export const timeOf = (from: Source) => from === 'taobao' ? cachedParcels()?.t ?? 0 : from === 'dy' ? dyAt() : from === 'sf' ? sfAt() : from === 'fc' ? fcAt() : shopAt(from)

export const toError = (e: unknown) => e instanceof ParcelError ? e : new ParcelError('net', (e as Error)?.message || '没连上网络')

type Feed = { items: Item[]; errors: Partial<Record<Source, ParcelError>>; loading: boolean; asking: Source[]; ready: boolean }       // asking: 正在读的几家; ready: 存着的已经读出来了
let feed: Feed = { items: [], errors: {}, loading: false, asking: [], ready: false }
const listeners = new Set<() => void>()
const set = (next: Partial<Feed>) => { feed = { ...feed, ...next }; listeners.forEach(f => f()) }
export function useFeed(): Feed {
  const [, redraw] = useState(0)
  useEffect(() => { const f = () => redraw(n => n + 1); listeners.add(f); return () => { listeners.delete(f) } }, [])
  return feed
}

/** 重读存着的. show 包一层动画用 */
export const reread = (show: (work: () => void) => void = work => work()) => getHomePickupsFromStore().then(sms => { const items = allItems(sms); show(() => set({ items, ready: true })) })
// 首页和单独打开的脚本各跑各的, 靠存着的时间知道另一边改过、查过
const SAID = 'express.changed', ASKED = 'express.asked', timeIn = (key: string) => Number(Storage.get(key)) || 0
let said = timeIn(SAID)
const tell = () => { said = Date.now(); Storage.set(SAID, said); return safeRefreshWidget() }
/** 哪页改了东西都叫这个: 桌面、锁屏和其他页跟着变 */
export const changed = () => { tell(); return reread() }
let owed = 0          // 列表变了, 桌面还没跟上
const settle = async () => { clearTimeout(owed); owed = 0; await refreshWidgetDataCacheFromStore(); await tell() }
/** 标了已取、放回以后: 列表马上变, 桌面、提醒和统计等动画走完再更新, 不然那一下会卡. 连着标几件只更新一次 */
export async function soon(show: (work: () => void) => void) {
  const t = Date.now()
  await reread(show)
  log(`列表重排 ${feed.items.length} 件, ${Date.now() - t} 毫秒`)
  clearTimeout(owed)
  owed = setTimeout(() => { settle().catch(e => console.error(e)) }, 500)
}
export const itemsNow = () => feed.items
/** 另一边改过就重读. 要重新登录的看存着的状态就够, 其他出错提示等那家后来查成了才去掉 */
export const follow = () => {
  const t = timeIn(SAID)
  if (t === said) return
  said = t
  set({ errors: Object.fromEntries(Object.entries(feed.errors).filter(([id, e]) => e && e.kind !== 'login' && timeOf(id as Source) <= wrong)) })
  reread()
}
let wrong = 0            // 最近一次出错的时间
/** 上次去各家查的时间, 不管哪边查的. 没查完、没连上的记早四分钟, 过一分钟就能再查 */
export const askedAt = () => timeIn(ASKED)

// 一件件补很慢, 不能让下拉一直转. 上一轮没补完时接在后面
let filling: Promise<void> = Promise.resolve(), now: Promise<void> | null = null
const again = () => { reread() }
const ones = new Map<Source, Promise<void>>()          // 单独在读的几家
const busy = () => set({ loading: !!now || ones.size > 0, asking: now ? SOURCES : [...ones.keys()] })
/** 几家一起读. 正在读时再叫, 等那一次; 有单独在读的, 等它读完 */
export function load(force = false): Promise<void> {
  if (now) return now
  now = Promise.all(ones.values()).then(() => read(force)).finally(() => { now = null; busy() })
  busy()
  return now
}
/** 没更新完就要退出时, 先把查到的给小组件. 更新完的已经给过了 */
export const handOver = async () => { if (owed) await settle(); if (now) { await refreshWidgetDataCacheFromStore(); await safeRefreshWidget() } }
/** 只读一家, 不动别家: 刚登录好, 或者只更新这一家. 小组件自己查过更新的, 就都读, 不然别家会被这边的旧的盖掉. 正在读的那次可能还没有它, 等完再读一次 */
export function loadOne(id: Source): Promise<void> {
  // 刚登录好的这家已经是新的, 所以看其他家
  if (!now && outdated(Math.max(...SOURCES.filter(x => x !== id).map(timeOf)))) return load(true)
  const p: Promise<void> = (ones.get(id) ?? now ?? Promise.resolve()).then(() => read(true, id)).finally(() => { if (ones.get(id) === p) ones.delete(id); busy() })
  ones.set(id, p)
  busy()
  return p
}
/** 打开脚本、回到前台时自动查. 关了「打开就更新」的不查, 等下拉. 小组件按自己的时间查, 不受影响 */
export const autoLoad = () => { if (settings().openLook) load() }
/** 回到前台: 重读存着的, 小组件上点过「取到了」的跟着变. 小组件自己查过更新的, 这边看不到它查的, 重新查一次, 不拿旧的盖掉它 */
export const resume = () => settings().openLook && outdated() ? load(true) : refreshWidgetDataCacheFromStore().then(() => reread())
async function read(force: boolean, only?: Source) {
  const early = () => { if (!only) Storage.set(ASKED, Date.now() - 4 * 60_000) }, has = (id: Source) => !only || only === id
  early()
  log(`开始更新${only ? ` ${only}` : ''}${force ? ' (手动)' : ''}`)
  set({ errors: only ? { ...feed.errors, [only]: undefined } : {} })
  let listed = false            // 淘宝的包裹读到了. 后面查没发货的和商品图时才要验证的, 别说得像整个账号坏了
  const failed = (from: Source) => (e: unknown) => {
    wrong = Date.now()
    const x = toError(e)
    log(`更新 ${from}: ${x.kind} ${x.message}`)
    set({ errors: { ...feed.errors, [from]: from === 'taobao' && listed && x.kind === 'verify' ? new ParcelError('verify', '包裹能看，没发货的和商品图要验证后才有', x.url) : x } })
  }
  // 各查各的, 一家出错不影响别家, 查完一家先显示一家
  await Promise.all([
    has('taobao') && (async () => { if (loginState() !== 'none') await loadParcels(force).then(() => { listed = true; again(); return loadUnsent(force) }).catch(failed('taobao')); await refreshFollowed(force) })().catch(failed('taobao')).then(again),
    ...SHOP_IDS.filter(has).map(id => (async () => { if (id === 'pdd') await syncPdd(); if (id === 'hw') await wakeHw(); if (shopState(id) === 'ok') await loadOrders(id, force, again) })().catch(failed(id)).then(again)),
    has('dy') && loadDy(force).catch(failed('dy')).then(again),
    has('sf') && loadBills(force).catch(failed('sf')).then(again),
    has('fc') && loadBoxes(force).catch(failed('fc')).then(again),
  ])
  if (Object.values(feed.errors).some(e => e?.kind === 'net')) early()
  else if (!only) { Storage.set(ASKED, Date.now()); looked(readAt()) }
  await refreshWidgetDataCacheFromStore()
  changed()
  // 小组件的图先存, 不等下面的物流. 有的人看一眼就退出
  keepPics(loadWidgetData().tiles).then(got => { if (got) safeRefreshWidget() }).catch(e => console.error(e))
  // 商品图、京东和拼多多的物流一件件补, 补到一件就显示一件
  filling = filling.then(async () => {
    await Promise.all([has('taobao') && fillGoods(again).then(() => fillSteps(again)).catch(failed('taobao')), has('pdd') && fillWays(again).catch(failed('pdd')), has('jd') && fillJd(again).catch(failed('jd')), has('dy') && fillDy(again, force ? 60_000 : undefined).catch(failed('dy')),
      fillStores(STORE_IDS.filter(has), sfCovers(), again, (id, e) => failed(id)(e))])
    await refreshWidgetDataCacheFromStore()
    changed()
    const { tiles } = loadWidgetData(), fresh = await Promise.all([keepPics(tiles), keepMap(tiles.list)])
    fresh.push(await keepShot(mapOf(tiles.list)).catch(e => { console.error(e); return false }))
    if (fresh.some(Boolean)) safeRefreshWidget()
  }).catch(e => console.error(e))
}
/** 等桌面真的画好, 放了几个的都画完. App 开着时系统多半先不画, 退出去一两秒才画, 所以只等四秒 */
async function drawnSince(t: number): Promise<boolean> {
  for (const end = Date.now() + 4000; Date.now() < end;) {
    await new Promise<void>(ok => { setTimeout(ok, 300) })
    const at = drawnAt()
    if (at >= t && Date.now() - at > 1200) return true
  }
  return drawnAt() >= t
}
/** 马上让桌面重画, 不去各家查. 缺的商品图下好了再画一次. 返回还缺几张, 桌面画好了没有 */
export async function redrawWidgets(): Promise<{ lack: number; done: boolean }> {
  await refreshWidgetDataCacheFromStore()
  let from = 0
  const draw = () => { from = Date.now(); redrawing(); safeRefreshWidget() }
  draw()
  const { tiles } = loadWidgetData()
  if (await keepPics(tiles)) draw()
  const lack = lackPics(tiles)
  if (lack) log(`立即刷新小组件: 还缺 ${lack} 张图没下到`)
  const done = await drawnSince(from)
  log(`立即刷新小组件: ${done ? `桌面 ${((drawnAt() - from) / 1000).toFixed(1)} 秒画好` : 'App 开着, 桌面还没画'}`)
  return { lack, done }
}
/** 退出一家以后, 它的包裹和提示都不要了 */
export async function left() {
  set({ errors: {} })
  await refreshWidgetDataCacheFromStore(false, true)
  await changed()
}
