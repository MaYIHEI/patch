// 小组件刷新时顺便查一次包裹. 只查不用打开网页的
import { dyAt, fillDy, loadDy } from './douyin'
import { fcAt, loadBoxes } from './fengchao'
import { refreshWidgetDataCacheFromStore } from './dataStore'
import { loadUnsent } from './order'
import { log } from './log'
import { refreshFollowed } from './parcels'
import { settings } from './remind'
import { Shared } from './shared'
import { loadBills, sfAt, sfCovers } from './sf'
import { fillJd, fillStores, fillWays, loadQuick, shopAt } from './shops'
import { STORE_IDS } from './stores'
import { cachedParcels, fillGoods, loadParcels, loginState } from './taobao'
import { keepPicsSmall } from './tiles'
import { loadWidgetData } from './widgetData'

const KEY = 'express.background', AGAIN = 'express.background.again', BEGAN = 'express.background.began', RETRY = 15 * 60_000
/** 下次该查的时间. 从上次查算起, 中间点小组件不往后推 */
export const dueAt = () => (Number(Shared.get(KEY)) || 0) + settings().every * 3600_000

/** 全部查过一遍了, 小组件重新等满间隔. 从 at 算起: App 有几家半小时内不重查, 要按小组件上写的那个时间算, 不然会晚半小时.
 * 但至少再等一刻钟, 不然它跟着重画时又查一遍, 内存不够就画不出来 */
export const looked = (at = Date.now()) => {
  const full = settings().every * 3600_000
  Shared.set(KEY, Math.max(at, Date.now() - full + Math.min(full, RETRY)))
  Shared.set(AGAIN, 0)
}

/** 上次开始查以后, 存着的还没换过: 正在查, 或者查到一半停了 */
export const behind = (updatedAt: number) => updatedAt < (Number(Shared.get(BEGAN)) || 0)

const quiet = () => {}

/** 各家同时查, 都不打开网页. 一家的列表查完就接着一件件问它的每一单, 不等别家. 等不到就先用上次的.
 * step: 小组件用, 列表一家家来, 查到谁就告诉它. 一起查内存会超, 查到一半就被系统停掉.
 * early: 列表到了就叫一次, 最多等三秒, 后面一件件的接着查 */
export async function lookNow(force = true, wait = 10_000, step?: (who: string) => void) {
  // 先记成十五分钟后再查, 查成了才等满间隔. 没查成、中途被系统停掉都不用白等几小时. 自动的又没成就等一小时, 再没成就等满, 免得一直敲
  const full = settings().every * 3600_000, failed = Number(Shared.get(AGAIN)) || 0
  const fresh = force || (full < 60 * 60_000 && !failed), ttl = fresh ? 5 * 60_000 : undefined          // 间隔设得比一小时短的, 到时间就真的去问, 不用半小时内的旧结果. 上次没查完来补的, 只补没查到的
  Shared.set(KEY, Date.now() - full + (force || !failed ? RETRY : failed === 1 ? 60 * 60_000 : Math.max(full, 60 * 60_000)))
  if (!force) Shared.set(AGAIN, failed + 1)          // 手动没查成的不算
  const began = Date.now()
  let done = false
  Shared.set(BEGAN, began)
  // 小组件时间不够查完所有家, 所以最久没查的先查, 不然排在后面的一直轮不到
  const queue: { at: number; run: () => Promise<void> }[] = []
  const turn = <T,>(who: string, at: number, work: () => Promise<T>): Promise<T> => !step ? work() : new Promise<T>((ok, no) => {
    queue.push({ at, run: () => { step(who); const p = work(); p.then(ok, no); return p.then(quiet, quiet) } })
  })
  const after = (list: Promise<unknown> | null, work: () => Promise<unknown>) => Promise.resolve(list).then(work, work)
  const ask = loadQuick(fresh), sf = turn('顺丰', sfAt(), () => loadBills(fresh)), fc = turn('丰巢', fcAt(), () => loadBoxes(fresh))
  const tb = loginState() === 'ok' ? turn('淘宝', cachedParcels()?.t ?? 0, () => loadParcels(fresh).then(() => loadUnsent(fresh))) : null
  const jd = turn('京东', shopAt('jd'), ask.jd), pdd = turn('拼多多', shopAt('pdd'), ask.pdd), stores = STORE_IDS.map((id, i) => turn(id === 'mi' ? '小米商城' : '华为商城', shopAt(id), ask.stores[i])), dy = turn('抖音', dyAt(), () => loadDy(fresh, true))
  queue.sort((a, b) => a.at - b.at)
  ;(async () => { for (const x of queue) await Promise.race([x.run(), new Promise<void>(ok => { setTimeout(ok, 3000) })]) })()          // 一家不回话, 三秒后先查下一家
  const lists = Promise.allSettled([tb, sf, fc, dy, jd, pdd, ...stores]).then(async all => {
    done = true
    // 要重新登录、安全验证、被限流的, 再查也没用
    if (!all.some(r => r.status === 'rejected' && !['login', 'verify', 'busy'].includes(r.reason?.kind))) looked()
    await refreshWidgetDataCacheFromStore(true)          // 后面可能被系统停掉, 先存一次
  })
  // 有的人只看小组件, 新包裹的图也在这里下. 淘宝的图要等商品查完才有, 所以不止一次, 排队来. 有一家迟迟不回话就先下别家的
  let line: Promise<unknown> = Promise.race([lists, new Promise<void>(ok => { setTimeout(ok, 6000) }).then(() => refreshWidgetDataCacheFromStore(true))])
  const round = { tried: new Set<string>(), left: 3 }          // 这一轮试过的不再下
  const pics = () => { line = line.then(() => keepPicsSmall(loadWidgetData().tiles, round)).catch(quiet); return line }
  const work = Promise.allSettled([
    pics(), lists.then(pics), refreshFollowed(fresh, true),
    after(tb, () => refreshFollowed(fresh, false).catch(quiet).then(() => fillGoods(quiet)).then(() => refreshWidgetDataCacheFromStore(true)).then(pics)),
    after(pdd, () => fillWays(quiet, false, ttl)), after(jd, () => fillJd(quiet, false, ttl)), after(dy, () => fillDy(quiet)),
    ...STORE_IDS.map((id, i) => after(stores[i], () => fillStores([id], sfCovers(), quiet, quiet, false, ttl))),
  ])
  const rest = (ms: number) => new Promise<void>(ok => { setTimeout(ok, ms) })
  // 到点了还有没查完的就接着等, 最多二十秒: 小组件一家家来, 不然时间一直停在没轮到的那家; 点箭头时华为可能要先登录
  await Promise.race([work, Promise.all([rest(wait), lists]), rest(Math.max(wait, 20_000))])
  if (step) log(`这次${done ? '各家都查过了' : '没查完'}, 用了 ${Math.round((Date.now() - began) / 1000)} 秒`)
  await refreshWidgetDataCacheFromStore(true)
}

/** 小组件不查的时候也补图, 最多等五秒 */
export const fillPics = () => Promise.race([keepPicsSmall(loadWidgetData().tiles, { tried: new Set(), left: 3 }), new Promise<void>(ok => { setTimeout(ok, 5000) })])

/** 返回查了没有 */
export async function refreshInBackground(step?: (who: string) => void): Promise<boolean> {
  if (Date.now() < dueAt()) return false
  log('到时间了, 自己去各家查')
  await lookNow(false, 8_000, step)      // 系统给小组件的时间很短
  return true
}
