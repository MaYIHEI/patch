// 桌面和锁屏小组件的入口. 点出来的重画不联网
import { Widget } from "scripting"

import { dueAt, refreshInBackground } from "./background"
import { getLook, paintOf } from "./look"
import type { Family } from "./look"
import { draw, styleOf } from "./styles"
import { justTapped, loadWidgetData, viewOf } from "./widgetData"
import type { View } from "./widgetData"

async function run() {
  // 几个小组件会一起刷新, 只有一个去查, 查完叫其他的重画. 刚查过就不会再查, 所以不会没完没了
  if (!justTapped()) try { if (await refreshInBackground()) Widget.reloadAll() } catch (e) { console.error(e) }
  const family = Widget.family as Family, style = styleOf(Widget.parameter, family), next = { policy: "after", date: new Date(Math.max(dueAt(), Date.now() + 60_000)) } as const
  const data = loadWidgetData(), slot = `${family} ${Widget.parameter ?? ""}`, paint = paintOf(getLook(), false), open = viewOf(slot)
  const node = (view: View) => draw(style, family, paint, { data, view, slot })
  // 点开的那面放三分钟, 到时间系统自己换回默认的
  if (open) Widget.presentTimeline([{ date: new Date(), node: node(open.view) }, { date: new Date(open.until), node: node({}) }], next)
  else Widget.present(node({}), next)
}

run()
