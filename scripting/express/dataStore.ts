import type { Config, PickupInfo } from "./types"
import { extractPickupFromText, splitMessages } from "./parser"
import { record } from "./history"
import { allItems, asPickup, keyOf, learnCodes, pickByCode, readAt, same } from "./parcels"
import { announce, remind } from "./remind"
import { learnStations } from "./stations"
import { tilesOf, whereOf } from "./tiles"
import { saveWidgetData, takeWidgetActions } from "./widgetData"

declare const Storage: {
  get<T>(key: string): T | null
  set<T>(key: string, value: T): boolean
  remove(key: string): void
}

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
  homeHidden?: boolean         // 1.1.0 之前删掉的, 不再写
}

const load = () => (Storage.get<Saved[]>(PICKUPS_KEY) || []).filter((x) => !x.homeHidden)
const settings = () => (Storage.get<Partial<Config>>(CONFIG_KEY) || {}) as Partial<Config>
const timeOf = (x: Saved) => new Date(x.date || x.importedAt).getTime() || 0

/** 存之前顺手清理: 取走超过 30 天的, 或超过设置里的天数的 */
function save(list: Saved[]) {
  const cfg = settings(), now = Date.now(), limit = (Number(cfg.cleanupDays) || 7) * DAY
  Storage.set(PICKUPS_KEY, list
    .filter((x) => !x.pickedAt || now - x.pickedAt < (cfg.autoCleanupPicked ? limit : 30 * DAY)))
}

/** 取走一小时内还显示, 方便点错了改回来 */
function visible(): PickupInfo[] {
  return load()
    .filter((x) => !x.pickedAt || Date.now() - x.pickedAt < HOUR)
    .sort((a, b) => timeOf(b) - timeOf(a))
    .map((x) => ({ courier: x.courier, code: x.code, snippet: x.snippet, date: x.date, importedAt: x.importedAt, picked: !!x.pickedAt }))
}

const change = (match: (x: Saved) => boolean, patch: Partial<Saved>) => {
  save(load().map((x) => match(x) ? { ...x, ...patch } : x))
  return refreshWidgetDataCacheFromStore()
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
export const markPickedInStore = (code: string) => { pickByCode(code, true, visible()); return change((x) => x.code === code, { pickedAt: Date.now() }) }
export const unmarkPickedInStore = (code: string) => { pickByCode(code, false, visible()); return change((x) => x.code === code, { pickedAt: undefined }) }

const drop = (match: (x: Saved) => boolean) => {
  save(load().filter((x) => !match(x)))
  return refreshWidgetDataCacheFromStore()
}
export const clearPickedInStore = () => drop((x) => !!x.pickedAt)
export const deleteHomePickupInStore = (code: string) => drop((x) => x.code === code)

export async function resetBusinessDataStore() {
  Storage.remove(PICKUPS_KEY)
  await refreshWidgetDataCacheFromStore()
}

/** 小组件和锁屏上点过「已取」的. 点过就从小组件上消失, 所以点几次都是已取 */
function takePicked() {
  const actions = takeWidgetActions()
  if (!actions.length) return
  const codes = actions.map((a) => a.code).filter(Boolean)
  for (const code of codes) pickByCode(code, true, visible())
  save(load().map((x) => codes.includes(x.code) && !x.pickedAt ? { ...x, pickedAt: Date.now() } : x))
}

const waiting = () => allItems(visible()).filter((x) => x.group === "pickup")

/** 小组件和首页看板读的都是这份. notify: 有新到的就发通知 */
export async function refreshWidgetDataCacheFromStore(notify = false) {
  takePicked()
  const all = allItems(visible()), here = all.filter((x) => x.group === "pickup")
  // 平台已经签收了的, 短信里那条也算取走. 不然过一阵又变回待取, 同一个码的新短信也进不来
  const over = visible().filter((s) => !s.picked && !here.some((x) => same(x.code, s.code))).map((s) => s.code)
  if (over.length) save(load().map((x) => over.includes(x.code) ? { ...x, pickedAt: Date.now() } : x))
  learnStations(all)
  record(all)
  learnCodes(all)
  const items = here.map(asPickup)
  saveWidgetData({
    items,
    moving: all.filter((x) => x.group === "moving").map((x) => ({ title: x.note || x.title, company: x.company, sub: [...new Set([x.status, whereOf(x).head])].join(" · ") })),
    tiles: tilesOf(all),
    parcelsAt: readAt(),
  })
  await remind(items)
  await announce(here.map((x, i) => ({ key: keyOf(x), no: x.no, info: items[i] })), notify)
}
