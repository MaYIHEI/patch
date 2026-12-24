import { AppIntentManager, AppIntentProtocol, Widget } from "scripting"

import {
  appendWidgetAction,
  applyWidgetToggleToCache,
  clearWidgetCacheItems,
  loadWidgetData,
  setView,
  tapped,
} from "./widgetData"
import type { View } from "./widgetData"
import { lookNow } from "./background"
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
    setView(slot, view)
    reloadWidgets()
  },
})

/** 在小组件上查一次最新的 */
export const LookIntent = AppIntentManager.register({
  name: "ExpressLookIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async (_: void) => {
    try { await lookNow() } catch (e) { console.error(e) }
    reloadWidgets()
  },
})
