import type { PickupInfo } from "./types"
import type { Tiles } from "./tiles"
import { publishHome } from "./home"

declare const Storage: {
  get<T>(key: string): T | null
  set<T>(key: string, value: T): boolean
}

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
  updatedAt: number
}

export function loadWidgetData(): WidgetDataCache {
  const cache = Storage.get<Partial<WidgetDataCache>>(WIDGET_DATA_KEY)
  return {
    items: cache?.items ?? [],
    moving: cache?.moving ?? [],
    tiles: cache?.tiles ?? { list: [], done: [], month: 0, relogin: 0 },
    parcelsAt: cache?.parcelsAt,
    updatedAt: cache?.updatedAt ?? 0,
  }
}

export function saveWidgetData(next: Omit<WidgetDataCache, "updatedAt">) {
  // 首页是附带的, 写不进去也不能影响小组件
  try { publishHome(next.items, next.moving, next.parcelsAt) } catch (e) { console.error(e) }
  return Storage.set(WIDGET_DATA_KEY, { ...next, updatedAt: Date.now() })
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
  const actions = Storage.get<WidgetAction[]>(WIDGET_ACTIONS_KEY) || []
  actions.push(action)
  Storage.set(WIDGET_ACTIONS_KEY, actions.slice(-50))
}

export function takeWidgetActions() {
  const actions = Storage.get<WidgetAction[]>(WIDGET_ACTIONS_KEY) || []
  Storage.set(WIDGET_ACTIONS_KEY, [])
  return actions
}

// 小组件上点开了什么. 每个尺寸和参数各记各的, 三分钟后回到默认
export type View = { part?: number; page?: number; id?: string; n?: number }
const VIEW_KEY = "express.view", TAP_KEY = "express.tap"
export const VIEW_LIFE = 3 * 60_000
type Views = Record<string, View & { t: number }>
export function viewOf(slot: string): { view: View; until: number } | null {
  const v = Storage.get<Views>(VIEW_KEY)?.[slot]
  return v && Date.now() - v.t < VIEW_LIFE ? { view: v, until: v.t + VIEW_LIFE } : null
}
export function setView(slot: string, view: View) {
  const now = Date.now(), live = Object.entries(Storage.get<Views>(VIEW_KEY) ?? {}).filter(([, v]) => now - v.t < VIEW_LIFE)
  Storage.set(VIEW_KEY, { ...Object.fromEntries(live), [slot]: { ...view, t: now } })
}
/** 点小组件引起的重画不能等网络 */
export const tapped = () => Storage.set(TAP_KEY, Date.now())
export const justTapped = () => Date.now() - (Storage.get<number>(TAP_KEY) ?? 0) < 15_000
