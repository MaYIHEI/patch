// 各种样式共用的零件. 颜色从 C 里取, 每次画之前由 setPaint 换成当前外观的
import { Button, Capsule, Circle, HStack, Image, Link, Rectangle, RoundedRectangle, Script, Spacer, Text, Toggle, VStack, Widget, ZStack } from "scripting"
import type { Color } from "scripting"
import { iconOf } from "../accounts"
import { LookIntent, TogglePickedIntent, ViewIntent } from "../app_intents"
import { PLAIN, paintOf } from "../look"
import type { Paint } from "../look"
import { PARTS, picOf } from "../tiles"
import type { Done, Tile } from "../tiles"
import type { View, WidgetDataCache } from "../widgetData"
import { clockOf, dayOf, openNow } from "../words"

export let C: Paint = paintOf(PLAIN, false)
export const setPaint = (p: Paint) => { C = p }
const DAY = 86400_000
export type P = { data: WidgetDataCache; view: View; slot: string }

export const linkTo = (q?: Record<string, string>) => Script.createRunURLScheme(Script.name, q)
/** 点了换一面 */
export const Tap = (props: { slot: string; to: View; children?: any }) => <Button buttonStyle="plain" intent={ViewIntent({ slot: props.slot, view: props.to })}>{props.children}</Button>
export const Line = (props: { left?: number }) => <Rectangle fill={C.line} frame={{ height: 0.5 }} padding={{ leading: props.left ?? 0 }} />
export const Note = (props: { text: string; size?: number; color?: Color; bold?: boolean }) => <Text font={props.size ?? 12} fontWeight={props.bold ? "semibold" : "regular"} foregroundStyle={props.color ?? C.sub} lineLimit={1}>{props.text}</Text>
export const Big = (props: { text: string; size: number }) => <Text font={props.size} fontWeight="bold" fontDesign="rounded" lineLimit={1} minScaleFactor={0.5} fixedSize={{ horizontal: false, vertical: true }}>{props.text}</Text>
export const More = () => <Image systemName="chevron.right" font={12} fontWeight="semibold" foregroundStyle={C.dim} />

/** 商品图. 示例数据里没有图, 用 sf: 开头的系统图标代替 */
export function Fill(props: { url?: string; font: number; small?: boolean }) {
  if (props.url?.startsWith("icon:")) return <Image filePath={iconOf(props.url.slice(5))} resizable scaleToFill />
  const img = props.url?.startsWith("sf:") ? null : picOf(props.url, false, props.small)
  return img ? <Image image={img} resizable scaleToFill /> : <ZStack><Rectangle fill={C.fill} /><Image systemName={props.url?.startsWith("sf:") ? props.url.slice(3) : "shippingbox.fill"} font={props.font} foregroundStyle={props.url ? C.accent : C.dim} /></ZStack>
}
/** 「大片」的图. 平台只给了小图时不硬放大: 模糊的铺满, 清楚的放中间 */
export function Cover(props: { url?: string; font: number; side: number; up?: number }) {
  // 图标只有 200 见方, 不铺满, 放中间
  if (props.url?.startsWith("icon:")) return <ZStack><Rectangle fill={C.fill} /><VStack padding={{ bottom: props.up ?? 0 }}><Pic url={props.url} size={props.side} /></VStack></ZStack>
  const img = props.url?.startsWith("sf:") ? null : picOf(props.url, true)
  if (!img) return <Fill url={props.url} font={props.font} />
  return Math.min(img.width, img.height) >= 600 ? <Image image={img} resizable scaleToFill /> : <ZStack><Image image={img} resizable scaleToFill padding={-40} blur={24} opacity={0.6} /><VStack padding={{ bottom: props.up ?? 0 }}><Pic url={props.url} size={props.side} /></VStack></ZStack>
}
export function Pic(props: { url?: string; size: number }) {
  const r = props.size * 0.24
  return (
    <ZStack frame={{ width: props.size, height: props.size }} clipShape={{ type: "rect", cornerRadius: r, style: "continuous" }} overlay={<RoundedRectangle cornerRadius={r} style="continuous" stroke={{ shapeStyle: C.line, strokeStyle: { lineWidth: 0.5 } }} />}>
      <Fill url={props.url} font={props.size * 0.42} small={props.size <= 60} />
    </ZStack>
  )
}

export const days = (t?: number) => t ? Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / DAY) : -1
/** 放了几天. 一天半变橙, 三天变红, 和 App 里一样 */
export function stayOf(x: Tile): { text: string; color: any; late: boolean } {
  const n = days(x.t), age = Date.now() - (x.t ?? Date.now()), late = age > 1.5 * DAY
  return { text: n > 0 ? `放了 ${n} 天` : n === 0 ? "今天到" : "", color: late ? C.tone(age > 3 * DAY ? "systemRed" : "systemOrange") : C.sub, late }
}
/** 今天的写几点, 以前的写哪天 */
export const whenOf = (t?: number) => !t ? "" : days(t) === 0 ? clockOf(t) : dayOf(t)
/** short: 地方窄, 关了门的只写几点开门 */
export const hoursOf = (x: Tile, short?: boolean) => { const text = openNow(x.hours)?.text ?? ""; return short ? text.replace(/^关门了，/, "") : text }
export const goods = (x: Tile) => x.sms ? "短信" : x.name
export const dots = (...all: (string | false | undefined)[]) => all.filter(Boolean).join(" · ")

/** 上次查到的时间和刷新. 刚点过的写上结果.
 * 箭头用开关不用按钮: 按钮没跑完之前系统不重画, 看不出点没点到; 开关一点就变成打开的样子(淡蓝圆), 重画后变回来. borderless 平时没有底.
 * 箭头和数字差不多高, 往上抬一点: 尖角在上面, 居中时圆圈看着偏低.
 * 平时和时间一样是灰的, 不和左边选中的那类抢. 圆比箭头大一圈, 往右让出去, 箭头才和下面的图对齐; 左边留一点空, 圆出来时不贴着时间.
 * 系统画的底是 25 高的扁块, 圆要比它小, 不然上下是平的. App 里的预览画不出带动作的开关 */
export function Again({ data, text }: { data: WidgetDataCache; text?: string }) {
  const icon = <Image systemName="arrow.clockwise" font={10} fontWeight="semibold" foregroundStyle={data.said ? C.accent : C.sub} padding={{ bottom: 2 }} />
  return <HStack spacing={3} padding={{ trailing: -6 }} frame={{ height: 28 }}>
    <Note text={dots(text ?? whenOf(data.parcelsAt), data.said)} color={data.said ? C.accent : undefined} />
    {Script.env === "widget" ? <Toggle value={false} intent={LookIntent(undefined)} toggleStyle="button" buttonStyle="borderless" controlSize="mini" frame={{ width: 22, height: 22 }} clipShape="circle" tint={C.accent}>{icon}</Toggle> : <HStack frame={{ width: 22, height: 22 }}>{icon}</HStack>}
  </HStack>
}
/** 从哪到哪, 小车画在现在这一步 */
export function Road(props: { x: Tile; pic?: boolean; bare?: boolean }) {
  const { x } = props, on = Math.min(11, x.far)
  return (
    <HStack spacing={10}>
      {props.pic ? <Pic url={x.pic} size={42} /> : null}
      <VStack spacing={2}>
        <HStack spacing={8}>
          <Big text={x.from ?? "发货"} size={16} />
          <HStack spacing={0} frame={{ maxWidth: "infinity" }}>
            {Array.from({ length: on }, (_, i) => <Rectangle key={`a${i}`} fill={C.accent} frame={{ maxWidth: "infinity", minHeight: 4, maxHeight: 4 }} />)}
            <Image systemName="box.truck.fill" font={11} foregroundStyle={C.on} frame={{ width: 25, height: 25 }} background={<Circle fill={C.accent} />} />
            {Array.from({ length: 12 - on }, (_, i) => <HStack key={`b${i}`} spacing={0} frame={{ maxWidth: "infinity", minHeight: 4, maxHeight: 4 }}><Circle fill={C.dim} frame={{ width: 2.5, height: 2.5 }} /></HStack>)}
          </HStack>
          {x.to ? <Big text={x.to} size={16} /> : <Image systemName="house.fill" font={14} foregroundStyle={C.sub} accessibilityLabel="收货地" />}
        </HStack>
        {props.bare ? null : <HStack spacing={6}><Note text={dots(x.head, x.place !== x.head && x.place)} color={C.accent} bold /><Spacer minLength={0} /><Note text={whenOf(x.t)} /></HStack>}
      </VStack>
    </HStack>
  )
}

export const Pill = (props: { text: string; icon?: string; main?: boolean; tall?: boolean }) => (
  <HStack spacing={5} frame={{ maxWidth: "infinity", minHeight: props.tall ? 42 : 34, maxHeight: props.tall ? 42 : 34 }} background={<Capsule fill={props.main ? C.accent : C.fill} />} foregroundStyle={props.main ? C.on : C.accent} contentShape="rect">
    {props.icon ? <Image systemName={props.icon} font={13} fontWeight="semibold" /> : null}<Text font={props.tall ? 16 : 14} fontWeight="semibold" lineLimit={1}>{props.text}</Text>
  </HStack>
)
export const IdCode = (props: { tall?: boolean }) => <Link buttonStyle="plain" url={linkTo({ tab: "code" })}><Pill text={props.tall ? "出示身份码" : "身份码"} icon="barcode" main tall={props.tall} /></Link>
export const Taken = (props: { code: string }) => <Button buttonStyle="plain" intent={TogglePickedIntent(props.code)}><Pill text="取到了" icon="checkmark" main /></Button>
export const Detail = (props: { x: Tile; text?: string; main?: boolean }) => <Link buttonStyle="plain" url={linkTo({ x: props.x.id })}><Pill text={props.text ?? "看详情"} main={props.main} /></Link>
/** 账号里的件会自己更新, 只有短信里的才要手动点 */
export const Acts = ({ x }: { x: Tile }) => x.part ? <Detail x={x} text="看路线和详情" main /> : <HStack spacing={10}>{x.sms && x.code ? <Taken code={x.code} /> : <IdCode />}<Detail x={x} /></HStack>

export const Steps = (props: { x: Tile; n: number }) => (
  <VStack spacing={9}>{props.x.steps.slice(0, props.n).map((s, i) => (
    <HStack key={String(i)} spacing={9}><Circle fill={i ? C.dim : C.accent} frame={{ width: 8, height: 8 }} /><Text font={13} fontWeight={i ? "regular" : "semibold"} foregroundStyle={i ? C.sub : C.label} lineLimit={1}>{s.text}</Text><Spacer minLength={4} /><Text font={12} foregroundStyle={C.sub} fixedSize>{s.t ? `${days(s.t) ? `${dayOf(s.t)} ` : ""}${clockOf(s.t)}` : ""}</Text></HStack>
  ))}</VStack>
)

/** 没有物流可写时, 写它的几样信息 */
export const Facts = ({ x }: { x: Tile }) => <VStack spacing={9}>{[["商品", x.sms ? "" : x.name], [x.part === 3 ? "商城" : "快递", dots(x.company, x.tail && `尾号 ${x.tail}`)], [x.part ? "更新" : "到站", x.t ? dots(dayOf(x.t), clockOf(x.t)) : ""]].filter(f => f[1]).map(([name, text]) => (
  <HStack key={name} spacing={12}><Text font={13} foregroundStyle={C.sub} fixedSize>{name}</Text><Text font={13} fontWeight="medium" lineLimit={1}>{text}</Text><Spacer minLength={0} /></HStack>
))}</VStack>

/** 列表里的一行 */
export function Row(props: { x: Tile; slot: string; view: View; size?: number }) {
  const { x, slot, view } = props, s = stayOf(x)
  return (
    <Tap slot={slot} to={{ ...view, id: x.id }}>
      <HStack spacing={10} frame={{ height: props.size ?? 46 }} contentShape="rect">
        <Pic url={x.pic} size={38} />
        <VStack alignment="leading" spacing={1}><Big text={x.head} size={16} /><Note text={dots(x.sms ? "短信" : x.name, x.place !== x.head && x.place)} /></VStack>
        <Spacer minLength={4} />
        <Text font={12} fontWeight={!x.part && s.late ? "semibold" : "regular"} foregroundStyle={x.part ? C.sub : s.color} fixedSize>{x.part ? whenOf(x.t) : s.text}</Text><More />
      </HStack>
    </Tap>
  )
}
export const listed = (rows: any[]) => rows.flatMap((r, i) => i ? [<Line key={`l${i}`} left={48} />, r] : [r])
/** 一页放不下时翻页 */
export function pageOf(all: Tile[], view: View, size: number) {
  const pages = Math.max(1, Math.ceil(all.length / size)), page = Math.min(view.page ?? 0, pages - 1)
  return { pages, page, here: all.slice(page * size, page * size + size) }
}

export const Old = (props: { done: Done[]; n?: number; gap?: number }) => (
  <VStack alignment="leading" spacing={props.gap ?? 8}>
    <Text font={13} fontWeight="semibold">最近签收</Text>
    {props.done.slice(0, props.n ?? 3).map((x, i) => <HStack key={String(i)} spacing={10}><Pic url={x.pic} size={38} /><VStack alignment="leading" spacing={1}><Text font={14} fontWeight="medium" lineLimit={1}>{x.name}</Text><Note text={x.place} /></VStack><Spacer minLength={4} /><Note text={x.t ? dayOf(x.t) : ""} /></HStack>)}
  </VStack>
)

/** 件少时补在下面空着的地方, 一行 31 高. 没签收过就不写 */
export const Lately = (props: { done: Done[]; n: number }) => props.n > 0 && props.done.length ? <VStack alignment="leading" spacing={7}><Note text="最近签收" bold />{props.done.slice(0, props.n).map((d, i) => <HStack key={String(i)} spacing={9}><Pic url={d.pic} size={24} /><Text font={13} lineLimit={1}>{d.name}</Text><Spacer minLength={4} /><Note text={whenOf(d.t)} /></HStack>)}</VStack> : null

/** 地方窄时店名去掉前面的「菜鸟驿站」 */
export const shop = (place: string) => place.replace(/^菜鸟驿站(?=.{2})/, "")
/** 各款的内容都放这里面: 左上对齐, 占满 */
export const Sheet = (props: { inset?: number; url?: string; children?: any }) => <VStack alignment="leading" spacing={0} padding={props.inset ?? 14} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "topLeading" }} widgetURL={props.url ?? linkTo()}>{props.children}</VStack>
/** 小屏手机的大号矮一截 */
export const low = () => !C.inApp && (Widget.displaySize?.height ?? 354) < 340
/** 状态的两个字和颜色 */
export const PART = ["待取", "派送", "运输", "待发"]
export const partColor = (k: number) => k === 0 ? C.accent : k === 1 ? C.tone("systemGreen") : k === 2 ? C.label : C.sub
/** 主角那一件, 点「还有几件」往后换 */
export function turn({ data, view }: P) {
  const { list } = data.tiles, k = list.length ? (view.n ?? 0) % list.length : 0
  return { list, x: list[k] as Tile | undefined, next: { n: k + 1 }, left: list.length - 1 }
}
export const Nothing = ({ data, big }: { data: WidgetDataCache; big?: boolean }) => <Sheet>
  <Image systemName="checkmark.circle.fill" font={big ? 40 : 28} foregroundStyle={C.tone("systemGreen")} />
  <Spacer minLength={4} />
  <Text font={big ? 24 : 18} fontWeight="bold">没有在等的快递</Text>
  <Note text={data.tiles.done[0] && !big ? dots("最近签收", data.tiles.done[0].name) : "新下单的会自动出现"} />
  {big && data.tiles.done.length ? <><Spacer minLength={4} /><Old done={data.tiles.done} /></> : null}
</Sheet>

/** 没件时的中号: 最近签收的摆一排 */
export const EmptyM = ({ data }: { data: WidgetDataCache }) => { const { done, month, relogin } = data.tiles; return <Sheet inset={15}>
  <HStack><Text font={17} fontWeight="bold">没有在等的快递</Text><Spacer minLength={4} /><Again data={data} /></HStack>
  {relogin ? <Note text={`${relogin} 个账号要重新登录`} color={C.tone("systemOrange")} bold /> : <Note text={month ? `本月收了 ${month} 件` : "新下单的会自动出现"} />}
  <Spacer minLength={4} />
  {done.length ? <HStack spacing={12}>{done.slice(0, 4).map((d, i) => <VStack key={String(i)} alignment="leading" spacing={1} frame={{ maxWidth: "infinity", alignment: "leading" }}><Pic url={d.pic} size={42} /><Text font={11} fontWeight="medium" lineLimit={1}>{d.name}</Text><Note text={d.t ? dayOf(d.t) : ""} size={11} /></VStack>)}</HStack> : <Image systemName="shippingbox" font={40} fontWeight="light" foregroundStyle={C.dim} />}
</Sheet> }

/** 点开的那一件: 大号 */
export const OpenL = (props: { x: Tile; slot: string; back: View }) => { const open = props.x, s = stayOf(open); return <Sheet>
    <HStack>
      <Tap slot={props.slot} to={props.back}><HStack spacing={3} padding={{ leading: 8, trailing: 12 }} frame={{ height: 32 }} background={<Capsule fill={C.fill} />} foregroundStyle={C.accent} contentShape="rect"><Image systemName="chevron.left" font={13} fontWeight="semibold" /><Text font={13} fontWeight="semibold">{props.back.part === undefined ? "返回" : (PARTS[props.back.part] ?? "在路上")}</Text></HStack></Tap>
      <Spacer minLength={6} />{open.steps.length ? <Note text={dots(open.company, open.tail && `尾号 ${open.tail}`)} /> : null}
    </HStack>
    <Spacer minLength={4} />
    <HStack spacing={13}>
      <Pic url={open.pic} size={84} />
      <VStack alignment="leading" spacing={1}>{!open.part && s.text ? <Note text={s.text} color={s.color} bold /> : null}<Big text={open.head} size={34} /><Text font={15} fontWeight="semibold" lineLimit={1}>{open.place}</Text><Note text={dots(!open.part && hoursOf(open), goods(open))} /></VStack>
      <Spacer minLength={0} />
    </HStack>
    <Spacer minLength={4} />
    {open.part && open.part < 3 ? <><Road x={open} bare /><Spacer minLength={4} /></> : null}
    <Line /><Spacer minLength={4} />
    {open.steps.length ? <Steps x={open} n={3} /> : <Facts x={open} />}
    {open.sms ? <VStack spacing={0} padding={{ top: 8 }}><Note text="短信里的件不会自动更新，取完点一下。" /></VStack> : null}
    <Spacer minLength={4} />
    <Acts x={open} />
</Sheet> }
/** 点开的那一件: 中号 */
export const OpenM = (props: { x: Tile; slot: string; back: View }) => { const open = props.x, s = stayOf(open), who = dots(goods(open), open.company, open.tail && `尾号 ${open.tail}`); return <Sheet inset={13}>
    <HStack spacing={11}>
      <Pic url={open.pic} size={46} />
      <VStack alignment="leading" spacing={1}><Big text={open.head} size={24} /><HStack spacing={4}>{!open.part && s.text ? <Note text={s.text} color={s.color} bold={s.late} /> : null}<Note text={open.part ? dots(whenOf(open.t), open.place) : dots(open.place, hoursOf(open))} /></HStack></VStack>
      <Spacer minLength={0} />
    </HStack>
    <Spacer minLength={2} />
    <VStack alignment="leading" spacing={2}>
      {open.sms ? <Note text="短信里的件不会自动更新，取完点一下。" /> : open.steps[0] ? <Text font={12} fontWeight="semibold" lineLimit={1}>{dots(whenOf(open.steps[0].t), open.steps[0].text)}</Text> : null}
      <Note text={who} />
    </VStack>
    <Spacer minLength={2} />
    <HStack spacing={8}><Tap slot={props.slot} to={props.back}><Pill text="返回" icon="chevron.left" /></Tap>{open.part ? null : open.sms && open.code ? <Taken code={open.code} /> : <IdCode />}<Detail x={open} text="详情" main={!!open.part} /></HStack>
</Sheet> }
export const opened = ({ data, view }: P) => view.id ? data.tiles.list.find(x => x.id === view.id) : undefined
