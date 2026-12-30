// 小组件刷新时顺便查一次包裹. 只查不用打开网页的
import { dyAt, fillDy, loadDy } from './douyin'
import { fcAt, loadBoxes } from './fengchao'
import { refreshWidgetDataCacheFromStore } from './dataStore'
import { keepMap, keepShot, mapOf } from './map'
import { loadUnsent } from './order'
import { MB, log } from './log'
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
export const looked = (at = Date.now(), over = true) => {
  const full = settings().every * 3600_000
  Shared.set(KEY, Math.max(at, Date.now() - full + Math.min(full, RETRY)))
  Shared.set(AGAIN, 0)
  if (over) Shared.set(ALIVE, null)
}

const TURNS = 'express.background.turns'          // 小组件上次轮到各家问物流是什么时候
/** 小组件查的时候每秒报一次平安, 物流也问完、自己收尾了就清掉. n: 这一轮接着查过几次, from: 这一轮什么时候开始的 */
const ALIVE = 'express.background.alive'
type Alive = { id: number; t: number; n: number; mb: string; from?: number }
const sleep = (ms: number) => new Promise<void>(ok => { setTimeout(ok, ms) })

/** 上次查到一半被系统停掉了: 系统再来叫时不管到没到时间, 都接着查剩下的. 新起来的内存是重新算的. 刚查到的几家不会再问. 一轮最多接两次 */
export async function cutShort(): Promise<boolean> {
  const was = Shared.get<Alive>(ALIVE)
  if (!was || was.n > 1) return false
  while (Math.abs(Date.now() - was.t) < 3000) {          // 还在报平安的是另一个小组件正在查
    await sleep(250)
    if (Shared.get<Alive>(ALIVE)?.t !== was.t) return false
  }
  // 几个小组件一起被叫起来的, 只有一个去查
  const id = Math.random()
  Shared.set(ALIVE, { ...was, id, t: Date.now(), n: was.n + 1 })
  await sleep(200)
  if (Shared.get<Alive>(ALIVE)?.id !== id) return false
  log(`上次查到一半断了, 那时${was.mb}. 接着查剩下的`)
  Shared.set(AGAIN, Math.max(0, (Number(Shared.get(AGAIN)) || 0) - 1))          // 算同一次
  Shared.set(KEY, 0)
  return true
}

/** 上次开始查以后, 存着的还没换过: 正在查, 或者查到一半停了 */
export const behind = (updatedAt: number) => updatedAt < (Number(Shared.get(BEGAN)) || 0)

const quiet = () => {}

/** 各家同时查, 都不打开网页. 一家的列表查完就接着一件件问它的每一单, 不等别家. 等不到就先用上次的.
 * step: 小组件用, 列表一家家来, 查到谁就告诉它. 一起查内存会超, 查到一半就被系统停掉.
 * early: 列表到了就叫一次, 最多等三秒, 后面一件件的接着查 */
export async function lookNow(force = true, wait = 10_000, step?: (who: string) => void, since = Infinity) {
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
  const old = (at: number) => fresh && at < since          // 接着查的, 这一轮已经查过的列表不再问
  const ask = loadQuick(fresh, since), sf = turn('顺丰', sfAt(), () => loadBills(old(sfAt()))), fc = turn('丰巢', fcAt(), () => loadBoxes(old(fcAt())))
  const tb = loginState() === 'ok' ? turn('淘宝', cachedParcels()?.t ?? 0, () => loadParcels(old(cachedParcels()?.t ?? 0)).then(() => loadUnsent(fresh))) : null
  const jd = turn('京东', shopAt('jd'), ask.jd), pdd = turn('拼多多', shopAt('pdd'), ask.pdd), stores = STORE_IDS.map((id, i) => turn(id === 'mi' ? '小米商城' : '华为商城', shopAt(id), ask.stores[i])), dy = turn('抖音', dyAt(), () => loadDy(old(dyAt()), true))
  queue.sort((a, b) => a.at - b.at)
  ;(async () => { for (const x of queue) await Promise.race([x.run(), new Promise<void>(ok => { setTimeout(ok, 3000) })]) })()          // 一家不回话, 三秒后先查下一家
  const lists = Promise.allSettled([tb, sf, fc, dy, jd, pdd, ...stores]).then(async all => {
    done = true
    // 要重新登录、安全验证、被限流的, 再查也没用
    if (!all.some(r => r.status === 'rejected' && !['login', 'verify', 'busy'].includes(r.reason?.kind))) looked(undefined, !step)
    await refreshWidgetDataCacheFromStore(true)          // 后面可能被系统停掉, 先存一次
    step?.('物流')
  })
  // 小组件等各家的列表都查完存好了, 再一件件问物流, 同时只问一件, 内存不挤在一起. 要画了就不再往下问
  // 件多的一次问不完, 最久没轮到的那家先问, 不然排在后面的永远轮不到. 快画了才开始、没几秒就停的不算轮到过
  let over = false
  const rest = (ms: number) => new Promise<void>(ok => { setTimeout(ok, ms) })
  const turns = Shared.get<Record<string, number>>(TURNS) ?? {}, chain: { who: string; run: () => Promise<unknown> }[] = []
  const after = (who: string, list: Promise<unknown> | null, work: () => Promise<unknown>) => {
    if (!step) return Promise.resolve(list).then(work, work)
    const had = () => { if (!over) Shared.set(TURNS, { ...Shared.get<Record<string, number>>(TURNS), [who]: Date.now() }) }
    return new Promise<unknown>(ok => { chain.push({ who, run: async () => {
      if (!over) { const p = Promise.resolve().then(work).catch(quiet); await Promise.race([p, rest(3000)]); had(); await p }
      ok(null)
    } }) })
  }
  // 有的人只看小组件, 新包裹的图也在这里下. 淘宝的图要等商品查完才有, 所以不止一次, 排队来. 有一家迟迟不回话就先下别家的
  let line: Promise<unknown> = Promise.race([lists, new Promise<void>(ok => { setTimeout(ok, 6000) }).then(() => refreshWidgetDataCacheFromStore(true))])
  const round = { tried: new Set<string>(), left: 3 }          // 这一轮试过的不再下
  const pics = () => { line = line.then(() => keepPicsSmall(loadWidgetData().tiles, round)).catch(quiet); return line }
  const work = Promise.allSettled([
    // 小组件照这个顺序来. 京东两件之间要歇几秒, 放最后
    step ? null : pics(), after('follow', null, () => refreshFollowed(fresh, true)),
    after('pdd', pdd, () => fillWays(quiet, false, ttl)), after('dy', dy, () => fillDy(quiet, ttl, !!step)),
    ...STORE_IDS.map((id, i) => after(id, stores[i], () => fillStores([id], sfCovers(), quiet, quiet, false, ttl))),
    after('taobao', tb, () => refreshFollowed(fresh, false).catch(quiet).then(() => fillGoods(quiet)).then(() => refreshWidgetDataCacheFromStore(true)).then(() => step ? null : pics())),
    after('pics', lists, pics), after('jd', jd, () => fillJd(quiet, false, ttl)),
  ])
  chain.sort((a, b) => (turns[a.who] ?? 0) - (turns[b.who] ?? 0))
  lists.then(async () => { for (const x of chain) await x.run() })
  // 到点了还有没查完的就接着等, 点箭头最多二十秒, 小组件最多二十二秒: 小组件一家家来, 不然时间一直停在没轮到的那家; 点箭头时华为可能要先登录. 小组件的物流留十秒
  await Promise.race([work, Promise.all([rest(wait), lists.then(() => step && rest(10_000))]), rest(Math.max(wait, step ? 22_000 : 20_000))])
  over = true
  if (step) log(`这次${done ? '各家都查过了' : '没查完'}, 用了 ${Math.round((Date.now() - began) / 1000)} 秒`)
  await refreshWidgetDataCacheFromStore(true)
  // 「路线图」那款: 到了没见过的城市要查坐标. 小组件自己查时不做, 内存不够. 点箭头的「正在查」只管二十秒, 别超过
  if (!step) { const { list } = loadWidgetData().tiles; await Promise.race([keepMap(list).then(() => keepShot(mapOf(list))).catch(quiet), rest(Math.max(0, Math.min(4000, began + 19_000 - Date.now())))]) }
}

/** 小组件不查的时候也补图, 最多等五秒 */
export const fillPics = () => Promise.race([keepPicsSmall(loadWidgetData().tiles, { tried: new Set(), left: 3 }), new Promise<void>(ok => { setTimeout(ok, 5000) })])

/** 返回查了没有 */
export async function refreshInBackground(step?: (who: string) => void): Promise<boolean> {
  if (Date.now() < dueAt()) return false
  log('到时间了, 自己去各家查')
  const was = Shared.get<Alive>(ALIVE), id = Math.random(), n = was && Date.now() - was.t < 1000 ? was.n : 0, from = (n && was?.from) || Date.now()
  // 记下轮到每一家时用了多少内存, 看哪家最占
  const used = [MB()], beat = () => Shared.set(ALIVE, { id, from, t: Date.now(), n, mb: `${MB()} (${used.join('; ')})` })
  if (step) beat()
  let over = !step
  const keep = async () => { for (await sleep(1000); !over && Shared.get<Alive>(ALIVE)?.id === id; await sleep(1000)) beat() }
  if (step) keep().catch(quiet)
  try { await lookNow(false, 8_000, step && (who => { used.push(`${who} ${MB().match(/\d+/)?.[0]}`); step(who) }), from); if (step) log(`查的时候的内存: ${used.join('; ')}; 查完 ${MB().match(/\d+/)?.[0]}`) }      // 系统给小组件的时间很短
  finally { over = true; if (step) Shared.set(ALIVE, null) }
  return true
}
