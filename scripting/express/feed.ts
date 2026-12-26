// 三页共用的包裹: 从各平台读、出错、正在读都在这里, 变了就叫各页重画
import { useEffect, useState } from 'scripting'
import { getHomePickupsFromStore, refreshWidgetDataCacheFromStore } from './dataStore'
import { fcAt, fcState, loadBoxes } from './fengchao'
import { loadUnsent } from './order'
import { log } from './log'
import { keepMap, keepShot, mapOf } from './map'
import { allItems, refreshFollowed } from './parcels'
import type { Item } from './parcels'
import { loadBills, sfAt, sfCovers, sfParcels, sfState } from './sf'
import { STORE_IDS } from './stores'
import { SHOP_IDS, fillJd, fillSteps, fillStores, fillWays, loadOrders, shopAt, shopState } from './shops'
import type { ShopId } from './shops'
import { ParcelError, cachedParcels, fillGoods, loadParcels, loginState } from './taobao'
import { keepPics } from './tiles'
import { safeRefreshWidget } from './utils'
import { loadWidgetData } from './widgetData'

export type Source = 'taobao' | 'sf' | 'fc' | ShopId
export const SOURCES: Source[] = ['taobao', 'jd', 'pdd', 'sf', 'fc', ...SHOP_IDS.filter(id => id !== 'jd' && id !== 'pdd')]
export const stateOf = (from: Source) => from === 'taobao' ? loginState() : from === 'sf' ? sfState() : from === 'fc' ? fcState() : shopState(from)
export const timeOf = (from: Source) => from === 'taobao' ? cachedParcels()?.t ?? 0 : from === 'sf' ? sfAt() : from === 'fc' ? fcAt() : shopAt(from)

export const toError = (e: unknown) => e instanceof ParcelError ? e : new ParcelError('net', (e as Error)?.message || '没连上网络')

type Feed = { items: Item[]; errors: Partial<Record<Source, ParcelError>>; loading: boolean; ready: boolean }       // ready: 存着的已经读出来了
let feed: Feed = { items: [], errors: {}, loading: false, ready: false }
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
/** 哪页改了东西都叫这个: 桌面、锁屏和其他页跟着变 */
export const changed = () => { said = Date.now(); Storage.set(SAID, said); safeRefreshWidget(); return reread() }
/** 另一边改过就重读. 要重新登录的看存着的状态就够, 其他出错提示等那家后来查成了才去掉 */
export const follow = () => {
  const t = timeIn(SAID)
  if (t === said) return
  said = t
  set({ errors: Object.fromEntries(Object.entries(feed.errors).filter(([id, e]) => e.kind !== 'login' && timeOf(id as Source) <= wrong)) })
  reread()
}
let wrong = 0            // 最近一次出错的时间
/** 上次去各家查的时间, 不管哪边查的. 没查完、没连上的记早四分钟, 过一分钟就能再查 */
export const askedAt = () => timeIn(ASKED)

// 一件件补很慢, 不能让下拉一直转. 上一轮没补完时接在后面
let filling: Promise<void> = Promise.resolve(), now: Promise<void> | null = null
const again = () => { reread() }
/** 正在读时再叫, 等那一次 */
export function load(force = false): Promise<void> {
  return now ??= read(force).finally(() => { now = null; set({ loading: false }) })
}
/** 刚登录好: 正在读的那次没有它, 要再读一次 */
export const loadNew = () => (now ?? Promise.resolve()).then(() => load(true))
async function read(force: boolean) {
  const early = () => Storage.set(ASKED, Date.now() - 4 * 60_000)
  early()
  log(`开始更新${force ? ' (手动)' : ''}`)
  set({ loading: true, errors: {} })
  let listed = false            // 淘宝的包裹读到了. 后面查没发货的和商品图时才要验证的, 别说得像整个账号坏了
  const failed = (from: Source) => (e: unknown) => {
    wrong = Date.now()
    const x = toError(e)
    log(`更新 ${from}: ${x.kind} ${x.message}`)
    set({ errors: { ...feed.errors, [from]: from === 'taobao' && listed && x.kind === 'verify' ? new ParcelError('verify', '包裹能看，没发货的和商品图要验证后才有', x.url) : x } })
  }
  // 各查各的, 一家出错不影响别家, 查完一家先显示一家
  await Promise.all([
    (async () => { if (loginState() !== 'none') await loadParcels(force).then(() => { listed = true; again(); return loadUnsent(force) }).catch(failed('taobao')); await refreshFollowed(force) })().catch(failed('taobao')).then(again),
    ...SHOP_IDS.map(id => (async () => { if (shopState(id) === 'ok') await loadOrders(id, force, again) })().catch(failed(id)).then(again)),
    loadBills(force).catch(failed('sf')).then(again),
    loadBoxes(force).catch(failed('fc')).then(again),
  ])
  if (Object.values(feed.errors).some(e => e.kind === 'net')) early()
  else Storage.set(ASKED, Date.now())
  await refreshWidgetDataCacheFromStore()
  changed()
  // 商品图、京东和拼多多的物流一件件补, 补到一件就显示一件
  filling = filling.then(async () => {
    await Promise.all([fillGoods(again).then(() => fillSteps(again)).catch(failed('taobao')), fillWays(again).catch(failed('pdd')), fillJd(again).catch(failed('jd')),
      fillStores(STORE_IDS, sfCovers(), again, (id, e) => failed(id)(e))])
    await refreshWidgetDataCacheFromStore()
    changed()
    const { tiles } = loadWidgetData(), fresh = await Promise.all([keepPics(tiles), keepMap(tiles.list)])
    fresh.push(await keepShot(mapOf(tiles.list)).catch(e => { console.error(e); return false }))
    if (fresh.some(Boolean)) safeRefreshWidget()
  }).catch(e => console.error(e))
}
/** 退出一家以后, 它的包裹和提示都不要了 */
export async function left() {
  set({ errors: {} })
  await refreshWidgetDataCacheFromStore()
  await changed()
}
