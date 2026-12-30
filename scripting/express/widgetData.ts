import type { PickupInfo } from "./types"
import type { Tiles } from "./tiles"
import { publishHome } from "./home"
import { Shared } from "./shared"

export const WIDGET_DATA_KEY = "smsPickup_widget_data_cache_v1"
export const WIDGET_ACTIONS_KEY = "smsPickup_widget_actions_v1"

/** 点过「已取」的取件码 */
export type WidgetAction = { code: string; createdAt: number }

export type Moving = { title: string; company: string; sub: string }

export type WidgetDataCache = {
  items: PickupInfo[]
  moving: Moving[]
  tiles: Tiles
  parcelsAt?: number          // 最近一次从平台读到包裹的时间
  newest?: number             // 最近一次有哪家查成的时间
  by?: string                 // 哪个进程写的. 平台的列表两边各存各的, 靠这两样认出谁的旧
  updatedAt: number
  said?: string               // 刚点过刷新的结果, 只在画的时候带上
}

export function loadWidgetData(): WidgetDataCache {
  const cache = Shared.get<Partial<WidgetDataCache>>(WIDGET_DATA_KEY)
  return {
    items: cache?.items ?? [],
    moving: cache?.moving ?? [],
    tiles: cache?.tiles ?? { list: [], done: [], month: 0, relogin: 0 },
    parcelsAt: cache?.parcelsAt,
    newest: cache?.newest,
    by: cache?.by,
    updatedAt: cache?.updatedAt ?? 0,
  }
}

export function saveWidgetData(next: Omit<WidgetDataCache, "updatedAt">) {
  // 首页是附带的, 写不进去也不能影响小组件
  try { publishHome(next.items, next.moving, next.parcelsAt) } catch (e) { console.error(e) }
  Shared.set(WIDGET_DATA_KEY, { ...next, updatedAt: Date.now() })
}

export function applyWidgetToggleToCache(code: string) {
  const cache = loadWidgetData()
  saveWidgetData({ ...cache, items: cache.items.filter((item) => item.code !== code), tiles: { ...cache.tiles, list: cache.tiles.list.filter((x) => x.code !== code) } })
}

export function clearWidgetCacheItems() {
  const cache = loadWidgetData()
  saveWidgetData({ ...cache, items: [], tiles: { ...cache.tiles, list: cache.tiles.list.filter((x) => x.part) } })
}

export function appendWidgetAction(action: WidgetAction) {
  const actions = Shared.get<WidgetAction[]>(WIDGET_ACTIONS_KEY) || []
  actions.push(action)
  Shared.set(WIDGET_ACTIONS_KEY, actions.slice(-50))
}

export function takeWidgetActions() {
  const actions = Shared.get<WidgetAction[]>(WIDGET_ACTIONS_KEY) || []
  Shared.set(WIDGET_ACTIONS_KEY, [])
  return actions
}

// 小组件上点开了什么. 每个尺寸和参数各记各的, 三分钟后回到默认
export type View = { part?: number; page?: number; id?: string; n?: number }
const VIEW_KEY = "express.view", TAP_KEY = "express.tap", REDRAW_KEY = "express.redraw"
export const VIEW_LIFE = 3 * 60_000
type Views = Record<string, View & { t: number }>
export function viewOf(slot: string): { view: View; until: number } | null {
  const v = Shared.get<Views>(VIEW_KEY)?.[slot]
  return v && Date.now() - v.t < VIEW_LIFE ? { view: v, until: v.t + VIEW_LIFE } : null
}
export function setView(slot: string, view: View) {
  const now = Date.now(), live = Object.entries(Shared.get<Views>(VIEW_KEY) ?? {}).filter(([, v]) => now - v.t < VIEW_LIFE)
  Shared.set(VIEW_KEY, { ...Object.fromEntries(live), [slot]: { ...view, t: now } })
}
/** 点小组件引起的重画不能等网络 */
export const tapped = () => Shared.set(TAP_KEY, Date.now())
export const justTapped = () => Date.now() - (Shared.get<number>(TAP_KEY) ?? 0) < 15_000
/** App 里点了「立即刷新」: 只重画, 不去各家查, 缺的图照样补 */
export const redrawing = () => Shared.set(REDRAW_KEY, Date.now())
export const justRedrawn = () => Date.now() - (Shared.get<number>(REDRAW_KEY) ?? 0) < 15_000
/** 小组件上次画好的时间. 「立即刷新」看到它变了才说刷新好了 */
const DRAWN_KEY = "express.painted"
export const drawn = () => Shared.set(DRAWN_KEY, Date.now())
export const drawnAt = () => Shared.get<number>(DRAWN_KEY) ?? 0

/** 点了刷新的结果, 写在更新时间旁边, 二十秒后去掉 */
export type Said = { text: string; t: number; busy?: boolean }
const SAID_KEY = "express.looked", SAID_LIFE = 20_000
export const say = (x: Said) => Shared.set(SAID_KEY, x)
const lastSaid = () => { const x = Shared.get<Said>(SAID_KEY); return x && Date.now() - x.t < SAID_LIFE ? x : null }
export const saidNow = () => { const x = lastSaid(); return x?.text ? { text: x.text, until: x.t + SAID_LIFE } : null }
export const looking = () => !!lastSaid()?.busy
