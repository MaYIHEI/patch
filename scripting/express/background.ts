// 小组件刷新时顺便查一次包裹. 只查不用打开网页的
import { loadBoxes } from './fengchao'
import { refreshWidgetDataCacheFromStore } from './dataStore'
import { settings } from './remind'
import { loadBills } from './sf'
import { loadQuick } from './shops'
import { loadParcels, loginState } from './taobao'

const KEY = 'express.background', RETRY = 15 * 60_000
/** 下次该查的时间. 从上次查算起, 中间点小组件不往后推 */
export const dueAt = () => (Number(Storage.get(KEY)) || 0) + settings().every * 3600_000

/** 不用打开网页的几家一起查. 等不到就先用上次的 */
export async function lookNow(force = true, wait = 10_000) {
  // 先记成十五分钟后再查, 查成了才等满间隔. 没查成、中途被系统停掉都不用白等几小时
  Storage.set(KEY, Date.now() - settings().every * 3600_000 + RETRY)
  const work = Promise.allSettled([loginState() === 'ok' ? loadParcels(force) : null, loadBills(force), loadBoxes(force), ...loadQuick(force)])
  const all = await Promise.race([work, new Promise<null>(ok => { setTimeout(() => ok(null), wait) })])
  // 要重新登录、安全验证、被限流的, 再查也没用
  if (all && !all.some(r => r.status === 'rejected' && !['login', 'verify', 'busy'].includes(r.reason?.kind))) Storage.set(KEY, Date.now())
  await refreshWidgetDataCacheFromStore(true)
}

/** 返回查了没有 */
export async function refreshInBackground(): Promise<boolean> {
  if (Date.now() < dueAt()) return false
  await lookNow(false, 15_000)      // 系统给小组件的时间很短
  return true
}
