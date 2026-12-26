// 桌面和锁屏小组件的入口. 点出来的重画不联网
import { Text, VStack, Widget } from "scripting"

import { dueAt, refreshInBackground } from "./background"
import { drawing, log } from "./log"
import { getLook, paintOf } from "./look"
import type { Family } from "./look"
import { draw, styleOf } from "./styles"
import { justTapped, loadWidgetData, viewOf } from "./widgetData"
import type { View } from "./widgetData"

async function run() {
  const family = Widget.family as Family, slot = `${family} ${Widget.parameter ?? ""}`, now = drawing(slot)
  // 几个小组件会一起刷新, 只有一个去查. 别的先画上次的, 过一阵自己会换. 不在这里叫它们重画: 一起重画内存会超, 全都画不出来
  now.at("查包裹")
  if (!justTapped()) try { await refreshInBackground() } catch (e) { console.error(e) }
  now.at("画")
  const next = { policy: "after", date: new Date(Math.max(dueAt(), Date.now() + 60_000)) } as const
  try {
    const style = styleOf(Widget.parameter, family), data = loadWidgetData(), paint = paintOf(getLook(), false), open = viewOf(slot)
    const node = (view: View) => draw(style, family, paint, { data, view, slot })
    // 点开的那面放三分钟, 到时间系统自己换回默认的
    const shown = open ? [{ date: new Date(), node: node(open.view) }, { date: new Date(open.until), node: node({}) }] : node({})
    now.at("交给系统")
    if (Array.isArray(shown)) Widget.presentTimeline(shown, next)
    else Widget.present(shown, next)
    now.done()
  } catch (e) {
    log(`小组件 ${slot} 画不出来: ${(e as Error).message}`)
    now.done()
    Widget.present(<VStack><Text font={12} multilineTextAlignment="center">快递取件没画出来, 点开看看</Text></VStack>, next)
  }
}

run()
