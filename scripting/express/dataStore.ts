import { Script } from "scripting"

import type { Config, PickupInfo } from "./types"
import { extractPickupFromText, splitMessages } from "./parser"
import { record } from "./history"
import { allItems, asPickup, keyOf, learnCodes, markOf, newestAt, pickByCode, readAt, same } from "./parcels"
import type { Item } from "./parcels"
import { announce, remind } from "./remind"
import { Shared } from "./shared"
import { learnStations } from "./stations"
import { tilesOf, whereOf } from "./tiles"
import { appendWidgetAction, loadWidgetData, saveWidgetData, takeWidgetActions } from "./widgetData"

// 原版用 SQLite, 要 Scripting PRO; 取件码最多几十条, 普通存储就够. 不保存短信原文
const CONFIG_KEY = "smsPickup_widget_config_v2"
const PICKUPS_KEY = "smsPickup_pickups_v1"
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

type Saved = {
  code: string
  courier: string | null
  snippet: string
  date: string | null          // 短信里写的时间
  importedAt: string
  pickedAt?: number
  mine?: boolean               // 自己点的. 平台签收了跟着算取走的没有
  homeHidden?: boolean         // 1.1.0 之前删掉的, 不再写
}

const load = () => (Shared.get<Saved[]>(PICKUPS_KEY) || []).filter((x) => !x.homeHidden)
const settings = () => Shared.get<Partial<Config>>(CONFIG_KEY) ?? {}
const timeOf = (x: Saved) => new Date(x.date || x.importedAt).getTime() || 0

function kept(x: Saved) {
  const cfg = settings()
  return !x.pickedAt || Date.now() - x.pickedAt < (cfg.autoCleanupPicked ? Number(cfg.cleanupDays) || 7 : 30) * DAY
}
/** 存之前顺手清理: 取走超过 30 天的, 或超过设置里的天数的 */
function save(list: Saved[]) {
  Shared.set(PICKUPS_KEY, list.filter(kept))
}

const fresh = (x: Saved) => !!x.pickedAt && Date.now() - x.pickedAt < HOUR
/** 自己点了取到了的留着, 列在「已签收」里 */
function visible(): PickupInfo[] {
  return load()
    .filter((x) => !x.pickedAt || fresh(x) || (x.mine && kept(x)))
    .sort((a, b) => timeOf(b) - timeOf(a))
    .map((x) => ({ courier: x.courier, code: x.code, snippet: x.snippet, date: x.date, importedAt: x.importedAt, picked: !!x.pickedAt, ...(x.mine ? { pickedAt: x.pickedAt } : {}) }))
}

export async function getHomePickupsFromStore() {
  return visible()
}

/** 返回新增了几个取件码 */
export async function importAnyDataToStore(data: string) {
  const list = load()
  let added = 0
  for (const part of splitMessages(data)) {
    for (const item of extractPickupFromText(part)) {
      const at = list.findIndex((x) => x.code === item.code), old = list[at]
      // 同一条短信再来一次不算新的; 取走一天后又来同一个码, 是新包裹
      const again = old?.pickedAt && Date.now() - old.pickedAt > DAY
      if (old && !again) continue
      if (old) list.splice(at, 1)
      list.push({ code: item.code, courier: item.courier, snippet: item.snippet, date: item.date, importedAt: new Date().toISOString() })
      added++
    }
  }
  if (added) save(list)
  await refreshWidgetDataCacheFromStore()
  return added
}

/** 短信和淘宝包裹里同一个取件码一起标记 */
export function setPicked(code: string, on: boolean, items: Item[] = allItems(visible())) {
  pickByCode(code, on, items)
  save(load().map((x) => x.code === code ? { ...x, pickedAt: on ? Date.now() : undefined, mine: on || undefined } : x))
}
export const markPickedInStore = (code: string) => { setPicked(code, true); return refreshWidgetDataCacheFromStore() }
export const unmarkPickedInStore = (code: string) => { setPicked(code, false); return refreshWidgetDataCacheFromStore() }

const drop = (match: (x: Saved) => boolean) => {
  save(load().filter((x) => !match(x)))
  return refreshWidgetDataCacheFromStore()
}
export const clearPickedInStore = () => drop(fresh)
export const deleteHomePickupInStore = (code: string) => drop((x) => x.code === code)

export async function resetBusinessDataStore() {
  Shared.remove(PICKUPS_KEY)
  await refreshWidgetDataCacheFromStore()
}

/** 小组件和锁屏上点过「已取」的. 点过就从小组件上消失, 所以点几次都是已取 */
function takePicked() {
  const actions = takeWidgetActions()
  if (!actions.length) return
  const codes = actions.map((a) => a.code).filter(Boolean)
  // 只有另一边才知道的件, 这边还没有, 留着等查到了再记
  const known = allItems(visible())
  for (const a of actions) if (a.code && Date.now() - a.createdAt < DAY && !known.some((x) => same(x.code, a.code))) appendWidgetAction(a)
  for (const code of codes) pickByCode(code, true, allItems(visible()))
  save(load().map((x) => codes.includes(x.code) && !x.pickedAt ? { ...x, pickedAt: Date.now(), mine: true } : x))
}

const me = () => Script.env === "widget" ? "widget" : "app"
/** 平台的列表 App 和小组件各存各的. 小组件上显示的是另一边查的, 而且比这边存的新 */
export const outdated = (mine = newestAt()) => { const w = loadWidgetData(); return !!w.by && w.by !== me() && (w.newest ?? 0) > mine }

/** 小组件和首页看板读的都是这份. notify: 有新到的就发通知. mine: 就用这边的, 不管新旧 */
export async function refreshWidgetDataCacheFromStore(notify = false, mine = false) {
  takePicked()
  const all = allItems(visible()), here = all.filter((x) => x.group === "pickup")
  // 平台已经签收了的, 短信里那条也算取走. 不然过一阵又变回待取, 同一个码的新短信也进不来
  const over = visible().filter((s) => !s.picked && !here.some((x) => same(x.code, s.code))).map((s) => s.code)
  if (over.length) save(load().map((x) => over.includes(x.code) ? { ...x, pickedAt: Date.now() } : x))
  learnStations(all)
  record(all)
  learnCodes(all)
  const tiles = tilesOf(all)
  if (!mine && outdated()) {
    // 平台的件留着另一边查到的, 只换短信里的和刚标了已取的
    const old = loadWidgetData(), gone = (x: { id: string; code?: string }) => !!markOf(x.id).picked || load().some((s) => fresh(s) && same(s.code, x.code))
    const kept = old.tiles.list.filter((x) => !x.sms && !gone(x)), sms = tiles.list.filter((x) => x.sms && !kept.some((y) => same(x.code, y.code)))
    const list = [...sms, ...kept].sort((a, b) => a.part - b.part), codes = list.filter((x) => !x.part), own = here.map(asPickup)
    const items = codes.map((x) => (x.code && [...old.items, ...own].find((y) => same(y.code, x.code))) || { code: x.code ?? "", courier: x.place, snippet: "", date: x.t ? new Date(x.t).toISOString() : null })
    saveWidgetData({ ...old, items, tiles: { ...old.tiles, list, relogin: tiles.relogin } })
    await remind(items)
    return announce(items.map((info, i) => ({ key: codes[i].id, no: "", info })), notify)
  }
  const items = here.map(asPickup)
  saveWidgetData({
    items,
    moving: all.filter((x) => x.group === "moving").map((x) => ({ title: x.note || x.title, company: x.company, sub: [...new Set([x.status, whereOf(x).head])].join(" · ") })),
    tiles,
    parcelsAt: readAt(),
    newest: newestAt(),
    by: me(),
  })
  await remind(items)
  await announce(here.map((x, i) => ({ key: keyOf(x), no: x.no, info: items[i] })), notify)
}
