import { Widget } from "scripting"

import type { Config } from "./types"
import { importAnyDataToStore, refreshWidgetDataCacheFromStore, resetBusinessDataStore } from "./dataStore"
import { resetMarks } from "./parcels"
import { settings } from "./remind"
import { Shared } from "./shared"
import { DEFAULTS_KEY, LOOK_KEY, PHOTO_KEY } from "./look"
import { refreshLock } from "./live_activity"

declare const Storage: {
  get(key: string): any
  set(key: string, value: any): boolean
  remove(key: string): void
}

export const CONFIG_KEY = "smsPickup_widget_config_v2"
export const INTENT_DATA_KEY = "smsPickup_intent_data_temp_v2"
export const CLEANUP_DAY_OPTIONS = [3, 7, 14, 30]

export function loadConfig(): Config {
  return { autoCleanupPicked: false, cleanupDays: 7, ...settings() }
}

export function saveConfig(next: Partial<Config>) {
  Shared.set(CONFIG_KEY, { ...loadConfig(), ...next })
  return refreshWidgetDataCacheFromStore()
}

export async function resetConfig() {
  Shared.remove(CONFIG_KEY)
  Storage.remove(INTENT_DATA_KEY)
  Keychain.remove("express.amap")
  for (const key of ["express.geo", "express.roads", "express.stations", "express.people", "express.log", "express.events", "express.events.widget", "express.seen", "express.live.seen", "express.codes", LOOK_KEY, DEFAULTS_KEY, PHOTO_KEY, "express.map.shot", "express.map.shot.light", "express.map.shot.dark"]) Shared.remove(key)
  resetMarks()
  await resetBusinessDataStore()
}

export const handleAnyData = (data: string) => importAnyDataToStore(data)

/** 返回的是锁屏改完没有. 脚本马上要退出时等它 */
export function safeRefreshWidget(): Promise<void> {
  const lock = refreshLock()
  try {
    ;(Widget as any).reloadAll?.()
  } catch {}
  return lock
}

/** 更新间隔怎么写 */
export const everyText = (h: number) => Number.isInteger(h) ? `${h} 小时` : `${Math.round(h * 60)} 分钟`

export function ago(dateStr: string | null | undefined) {
  const d = new Date(dateStr || NaN)
  if (isNaN(d.getTime())) return "未知时间"
  const minutes = Math.max(0, Math.floor((Date.now() - d.getTime()) / 60000))
  if (minutes < 1) return "刚刚"
  if (minutes < 60) return `${minutes} 分钟前`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} 小时前`
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / 60 / 24)} 天前`
  return `${d.getMonth() + 1}-${d.getDate()}`
}
