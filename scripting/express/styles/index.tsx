// 样式目录: 名字、说明、支持的尺寸. 桌面和 App 里的预览都从这里画
import { Image, Rectangle, RoundedRectangle, ZStack } from "scripting"
import { getDefaults } from "../look"
import type { Family, Paint } from "../look"
import { Large, Medium, Small } from "./board"
import { DenseL, FlowL, TableL, TableM, TableS } from "./data"
import { Huge, Wide } from "./huge"
import { CodesS, LockCodes, LockCount, LockLine, LockRoad, RouteM, StationL, StationM } from "./one"
import { C, setPaint } from "./parts"
import type { P } from "./parts"
import { FilmL, FilmM, MapL, TicketL, TicketM, TicketS } from "./show"

export type Kind = "全景" | "美观" | "数据" | "单一用途"
export type Style = { name: string; kind: Kind; text: string; views: Partial<Record<Family, (p: P) => any>> }
export const STYLES: Style[] = [
  { name: "全景看板", kind: "全景", text: "最该看的一件写大，其他的排在旁边或下面，件多改成两列。点上面换一类，点一件展开", views: { systemSmall: Small, systemMedium: Medium, systemLarge: Large, systemExtraLarge: Wide, systemExtraLargePortrait: Huge } },
  { name: "取件票", kind: "美观", text: "像一张登机牌，上面是取件码，下面是路线", views: { systemSmall: TicketS, systemMedium: TicketM, systemLarge: TicketL } },
  { name: "大片", kind: "美观", text: "商品图占一大块，点小图换一件", views: { systemMedium: FilmM, systemLarge: FilmL } },
  { name: "路线图", kind: "美观", text: "在路上的一件经过了哪些城市，按真实位置连成线。还没走过两个城市时换成取件票", views: { systemLarge: MapL } },
  { name: "表格", kind: "数据", text: "一行一件，大号可以分类、翻页、点开", views: { systemSmall: TableS, systemMedium: TableM, systemLarge: TableL } },
  { name: "紧凑表格", kind: "数据", text: "一屏 11 件，五列对齐，只看不点", views: { systemLarge: DenseL } },
  { name: "流水", kind: "数据", text: "所有件的动态按时间排在一起", views: { systemLarge: FlowL } },
  { name: "按驿站", kind: "单一用途", text: "同一个驿站的取件码放一起", views: { systemMedium: StationM, systemLarge: StationL } },
  { name: "路线", kind: "单一用途", text: "在路上的一件从哪到哪，点右上角换下一件", views: { systemMedium: RouteM } },
  { name: "取件码", kind: "单一用途", text: "只放取件码", views: { systemSmall: CodesS, accessoryRectangular: LockCodes, accessoryInline: LockLine } },
  { name: "件数", kind: "单一用途", text: "几件待取，没有待取的就写在路上几件", views: { accessoryCircular: LockCount } },
  { name: "进度", kind: "单一用途", text: "最近在路上的那件走到哪了", views: { accessoryRectangular: LockRoad } },
]
export const stylesFor = (f: Family) => STYLES.filter(s => s.views[f])
export const defaultOf = (f: Family): Style => { const all = stylesFor(f), id = getDefaults()[f]; return all.find(s => s.name === id) ?? all[0] }
/** 桌面参数里写样式名. 没写、写错或这个尺寸没有的, 用默认的 */
export const styleOf = (param: string | null | undefined, f: Family) => stylesFor(f).find(s => s.name === param?.trim()) ?? defaultOf(f)

const Backdrop = ({ paint }: { paint: Paint }) => paint.photo ? <ZStack><Image image={paint.photo.img} resizable scaleToFill blur={paint.photo.blur} /><Rectangle fill="black" opacity={paint.photo.dim} /></ZStack> : <Rectangle fill="clear" />
/** 画一个小组件. App 里预览时自己画底色和圆角 */
export function draw(style: Style, family: Family, paint: Paint, p: P) {
  setPaint(paint)
  const View = style.views[family]!, node = <View {...p} />
  if (family.startsWith("accessory")) return node
  const shown = { frame: { maxWidth: "infinity", maxHeight: "infinity" } as const, foregroundStyle: C.label }
  if (!paint.inApp) return <ZStack {...shown} {...(paint.back ? { widgetBackground: paint.back } : {})} background={<Backdrop paint={paint} />} clipped>{node}</ZStack>
  return (
    <ZStack {...shown} background={<ZStack><Rectangle fill={paint.back ?? "secondarySystemGroupedBackground"} /><Backdrop paint={paint} /></ZStack>} clipShape={{ type: "rect", cornerRadius: 24, style: "continuous" }}
      overlay={<RoundedRectangle cornerRadius={24} style="continuous" stroke={{ shapeStyle: "separator", strokeStyle: { lineWidth: 0.5 } }} />}>{node}</ZStack>
  )
}
