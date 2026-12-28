import { AppIntentManager, AppIntentProtocol, Widget } from "scripting"

import {
  appendWidgetAction,
  applyWidgetToggleToCache,
  clearWidgetCacheItems,
  loadWidgetData,
  looking,
  say,
  setView,
  tapped,
} from "./widgetData"
import type { View } from "./widgetData"
import { lookNow } from "./background"
import { MB, log } from "./log"
import { remind } from "./remind"
import { syncLock } from "./live_activity"

function reloadWidgets() {
  tapped()
  try {
    if ((Widget as any)?.reloadAll) {
      ;(Widget as any).reloadAll()
    }
  } catch {}
}

// 要改锁屏上的实时活动, 类型得是 LiveActivityIntent
export const TogglePickedIntent = AppIntentManager.register({
  name: "TogglePickedIntent",
  protocol: AppIntentProtocol.LiveActivityIntent,
  perform: async (code: string) => {
    appendWidgetAction({ code, createdAt: Date.now() })
    applyWidgetToggleToCache(code)
    reloadWidgets()
    await syncLock()
    await remind(loadWidgetData().items)
  },
})

export const MarkAllPickedIntent = AppIntentManager.register({
  name: "MarkAllPickedIntent",
  protocol: AppIntentProtocol.LiveActivityIntent,
  perform: async (_: void) => {
    // 记下是哪几件, 之后新到的不算
    for (const { code } of loadWidgetData().items) if (code) appendWidgetAction({ code, createdAt: Date.now() })
    clearWidgetCacheItems()
    reloadWidgets()
    await syncLock()
    await remind([])
  },
})

/** 在小组件上换一面: 看哪一类、第几页、展开哪件 */
export const ViewIntent = AppIntentManager.register({
  name: "ExpressViewIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async ({ slot, view }: { slot: string; view: View }) => {
    log(`点了小组件 ${slot} 换一面`)
    setView(slot, view)
    reloadWidgets()
  },
})

/** 在小组件上查一次最新的. 用 LiveActivityIntent 才在 App 的进程里跑, 普通的在小组件进程里, 联网查到一半就断 */
export const LookIntent = AppIntentManager.register({
  name: "ExpressLookIntent",
  protocol: AppIntentProtocol.LiveActivityIntent,
  perform: async (_: void) => {
    if (looking()) return          // 还在查, 连着点的不算
    log(`点了小组件上的刷新, ${MB()}`)
    const start = Date.now()
    say({ text: "", t: start, busy: true })
    try { await lookNow(true) } catch (e) { console.error(e) }
    // 一家都没登录的没有更新时间, 不写. 有一家没查成就说部分
    const { parcelsAt = 0, newest = 0 } = loadWidgetData(), fresh = parcelsAt > start - 60_000
    say({ text: newest >= start ? fresh ? "已更新" : "部分没更新" : fresh ? "已是最新" : newest ? "没连上" : "", t: Date.now() })
    log(`小组件上的刷新查完, 叫它重画, ${MB()}`)
    reloadWidgets()
  },
})
