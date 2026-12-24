// 小组件刷新时顺便查一次包裹. 只查不用打开网页的: 淘宝、顺丰、丰巢、京东快递
import { loadBoxes } from './fengchao'
import { refreshWidgetDataCacheFromStore } from './dataStore'
import { settings } from './remind'
import { loadBills } from './sf'
import { loadKd } from './shops'
import { loadParcels, loginState } from './taobao'

const KEY = 'express.background'
/** 下次该查的时间. 从上次查算起, 中间点小组件不往后推 */
export const dueAt = () => (Number(Storage.get(KEY)) || 0) + settings().every * 3600_000

/** 不用打开网页的几家一起查. 等不到就先用上次的 */
export async function lookNow(force = true, wait = 10_000) {
  Storage.set(KEY, Date.now())
  const work = Promise.allSettled([loginState() === 'ok' ? loadParcels(force) : null, loadBills(force), loadBoxes(force), loadKd()])
  await Promise.race([work, new Promise<void>(ok => { setTimeout(ok, wait) })])
  await refreshWidgetDataCacheFromStore(true)
}

/** 返回查了没有 */
export async function refreshInBackground(): Promise<boolean> {
  if (Date.now() < dueAt()) return false
  await lookNow(false, 15_000)      // 系统给小组件的时间很短
  return true
}
