// 桌面和锁屏小组件的入口. 点出来的重画不联网
import { Text, VStack, Widget } from "scripting"

import { behind, cutShort, dueAt, fillPics, refreshInBackground } from "./background"
import { refreshWidgetDataCacheFromStore } from "./dataStore"
import { MB, drawing, log } from "./log"
import { getLook, paintOf } from "./look"
import type { Family } from "./look"
import { draw, styleOf } from "./styles"
import { lackPics } from "./tiles"
import { drawn, justRedrawn, justTapped, loadWidgetData, saidNow, viewOf } from "./widgetData"

/** 存储是过一会儿才写进磁盘的, 小组件一交出去就被挂起. 先等一下, 不然刚下的图和记录会丢 */
const settle = () => new Promise<void>(ok => { setTimeout(ok, 300) })

async function run() {
  const family = Widget.family as Family, slot = `${family} ${Widget.parameter ?? ""}`, now = drawing(slot)
  log(`小组件 ${slot} 系统来叫了, ${MB()}`)          // 只有这句没有「画好」, 就是中途被停掉
  // 几个小组件会一起刷新, 只有一个去查. 别的先画上次的, 过一阵自己会换. 不在这里叫它们重画: 一起重画内存会超, 全都画不出来
  // 上次查到一半被停掉的, 接着查剩下的. 到时间了一定要查, 不看有没有被停过
  const tap = justTapped(), ask = !tap && !justRedrawn() && (Date.now() >= dueAt() || await cutShort())
  let fewer = false          // 这次补到了图
  try {
    if (ask) {
      now.ask()
      await refreshInBackground(now.ask).catch(e => console.error(e))
      now.back()
    } else {
      if (now.killed) await refreshWidgetDataCacheFromStore(true)
      if (!tap) {
        const lack = () => lackPics(loadWidgetData().tiles), was = lack()
        await fillPics()
        fewer = lack() < was
      }
    }
  } catch (e) { console.error(e) }
  let next = { policy: "after" as const, date: new Date(Math.max(dueAt(), Date.now() + 60_000)) }
  try {
    const style = styleOf(Widget.parameter, family), data = loadWidgetData(), paint = paintOf(getLook(), false), open = viewOf(slot), said = saidNow()
    const node = (t: number) => draw(style, family, paint, { data: { ...data, said: said && t < said.until ? said.text : undefined }, view: open && t < open.until ? open.view : {}, slot })
    const lack = lackPics(data.tiles)
    // 刚查完内存不多、点出来的重画不下图, 没下完的一刻钟后再补, 补得动就接着补. 另一个小组件正在查的, 也过一刻钟来换上新的
    if (lack && (ask || tap || fewer) || behind(data.updatedAt)) next = { ...next, date: new Date(Math.min(next.date.getTime(), Date.now() + 15 * 60_000)) }
    now.drew(`画好, ${data.tiles.list.length} 件, 缺 ${lack} 张图, 约好 ${next.date.toTimeString().slice(0, 5)} 再来`)
    drawn()
    await settle()
    // 刚点过的结果过一会儿就去掉, 点开的那面放三分钟, 到时间系统自己换. Scripting 3.2.2 还没有 presentTimeline: 先画现在的, 到时间再来画下一段
    const from = Date.now(), times = [from, ...[said?.until ?? 0, open?.until ?? 0].filter(t => t > from).sort((a, b) => a - b)]
    if (times.length === 1) Widget.present(node(from), next)
    else if (!Widget.presentTimeline) Widget.present(node(from), { ...next, date: new Date(Math.min(next.date.getTime(), times[1])) })
    else Widget.presentTimeline(times.map(t => ({ date: new Date(t), node: node(t) })), next)
  } catch (e) {
    now.drew(`画不出来: ${(e as Error).message}`)
    await settle()
    Widget.present(<VStack><Text font={12} multilineTextAlignment="center">快递取件没画出来, 点开看看</Text></VStack>, next)
  }
}

run()
