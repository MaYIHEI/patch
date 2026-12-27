// 小组件刷新时顺便查一次包裹. 只查不用打开网页的
import { fillDy, loadDy } from './douyin'
import { loadBoxes } from './fengchao'
import { refreshWidgetDataCacheFromStore } from './dataStore'
import { loadUnsent } from './order'
import { refreshFollowed } from './parcels'
import { settings } from './remind'
import { loadBills, sfCovers } from './sf'
import { fillJd, fillStores, fillWays, loadQuick } from './shops'
import { STORE_IDS } from './stores'
import { fillGoods, loadParcels, loginState } from './taobao'
import { keepPicsSmall } from './tiles'
import { loadWidgetData } from './widgetData'

const KEY = 'express.background', AGAIN = 'express.background.again', RETRY = 15 * 60_000
/** 下次该查的时间. 从上次查算起, 中间点小组件不往后推 */
export const dueAt = () => (Number(Storage.get(KEY)) || 0) + settings().every * 3600_000

/** App 刚全部查过一遍, 小组件从现在起重新等满间隔. 不然它跟着重画时又查一遍, 内存不够就画不出来 */
export const looked = () => { Storage.set(KEY, Date.now()); Storage.set(AGAIN, false) }

const quiet = () => {}

/** 各家同时查, 都不打开网页. 一家的列表查完就接着一件件问它的每一单, 不等别家. 等不到就先用上次的 */
export async function lookNow(force = true, wait = 10_000) {
  // 先记成十五分钟后再查, 查成了才等满间隔. 没查成、中途被系统停掉都不用白等几小时. 连着两次没成就等满, 免得一直敲
  const full = settings().every * 3600_000, again = Storage.get(AGAIN) === true, ttl = force ? 5 * 60_000 : undefined
  Storage.set(KEY, Date.now() - (again ? 0 : full - RETRY))
  Storage.set(AGAIN, !again)
  const after = (list: Promise<unknown> | null, work: () => Promise<unknown>) => Promise.resolve(list).then(work, work)
  const tb = loginState() === 'ok' ? loadParcels(force).then(() => loadUnsent(force)) : null, quick = loadQuick(force), dy = loadDy(force, true)
  const lists = Promise.allSettled([tb, loadBills(force), loadBoxes(force), dy, quick.jd, quick.pdd, ...quick.stores]).then(async all => {
    // 要重新登录、安全验证、被限流的, 再查也没用
    if (!all.some(r => r.status === 'rejected' && !['login', 'verify', 'busy'].includes(r.reason?.kind))) looked()
    await refreshWidgetDataCacheFromStore(true)          // 后面可能被系统停掉, 先存一次
  })
  // 有的人只看小组件, 新包裹的图也在这里下. 淘宝的图要等商品查完才有, 所以不止一次, 排队来. 有一家迟迟不回话就先下别家的
  let line: Promise<unknown> = Promise.race([lists, new Promise<void>(ok => { setTimeout(ok, 6000) }).then(() => refreshWidgetDataCacheFromStore(true))])
  const round = { tried: new Set<string>(), left: 3 }          // 这一轮试过的不再下
  const pics = () => { line = line.then(() => keepPicsSmall(loadWidgetData().tiles, round)).catch(quiet); return line }
  const work = Promise.allSettled([
    pics(), lists.then(pics), refreshFollowed(force, true),
    after(tb, () => refreshFollowed(force, false).catch(quiet).then(() => fillGoods(quiet)).then(() => refreshWidgetDataCacheFromStore(true)).then(pics)),
    after(quick.pdd, () => fillWays(quiet, false, ttl)), after(quick.jd, () => fillJd(quiet, false, ttl)), after(dy, () => fillDy(quiet)),
    ...STORE_IDS.map((id, i) => after(quick.stores[i], () => fillStores([id], sfCovers(), quiet, quiet, false, ttl))),
  ])
  await Promise.race([work, new Promise<void>(ok => { setTimeout(ok, wait) })])
  await refreshWidgetDataCacheFromStore(true)
}

/** 返回查了没有 */
export async function refreshInBackground(): Promise<boolean> {
  if (Date.now() < dueAt()) return false
  await lookNow(false, 8_000)      // 系统给小组件的时间很短
  return true
}
