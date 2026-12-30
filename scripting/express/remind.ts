// 取件提醒: 每天固定时间、放太久、到驿站附近. 每次更新包裹时全部重排, 到点时不联网
import { Notification } from 'scripting'
import type { Config, PickupInfo } from './types'
import { Shared } from './shared'
import { placeOf } from './stations'

export const HOUR_OPTIONS = [8, 10, 12, 14, 16, 17, 18, 19, 20, 21]
const NEAR = 200                                  // 离驿站多少米提醒
const DEFAULTS = { remindHour: 18, overdueDays: 3, overdueTimes: 1, remindHour2: 0, autoLock: true, nearby: false, realMap: false, appleRoad: false, amapRoad: false, openLook: true, every: 2 }
export const settings = () => ({ ...DEFAULTS, ...Shared.get<Partial<Config>>('smsPickup_widget_config_v2') })
let line: Promise<void> = Promise.resolve()       // 一个接一个, 否则同时来两次会排出两条

let blocked = false
/** 上次没排上, 多半是没给 Scripting 通知权限 */
export const remindBlocked = () => blocked

const byPlace = (items: PickupInfo[]) => {
  const out = new Map<string, PickupInfo[]>()
  for (const x of items) out.set(x.courier || '快递', [...(out.get(x.courier || '快递') ?? []), x])
  return [...out].sort((a, b) => b[1].length - a[1].length)
}
const placesText = (items: PickupInfo[]) => { const p = byPlace(items); return p.slice(0, 3).map(([name, xs]) => `${name} ${xs.length} 件`).join('、') + (p.length > 3 ? ' 等' : '') }
const codesText = (items: PickupInfo[]) => items.map(x => x.code).filter(Boolean).slice(0, 6).join('、')

/** 放满 days 天那天的上午 10 点提醒, 要多次的连着几天提醒, 同一天的合成一条. 已经过了的由每天的提醒管 */
export function overdue(items: PickupInfo[], days: number, now = Date.now(), times = 1): { when: Date; items: PickupInfo[] }[] {
  const out = new Map<number, PickupInfo[]>()
  for (const x of items) {
    if (!days || !x.date) continue
    for (let n = 0; n < times; n++) {
      const d = new Date(x.date)
      d.setDate(d.getDate() + days + n)
      const t = d.setHours(10, 0, 0, 0)
      if (t > now) out.set(t, [...(out.get(t) ?? []), x])
    }
  }
  return [...out].sort((a, b) => a[0] - b[0]).map(([t, items]) => ({ when: new Date(t), items }))
}

export function remind(items: PickupInfo[]): Promise<void> {
  const cfg = settings()
  return line = line.then(async () => {
    // 先排新的再删旧的. 反过来的话, 中途被系统停掉就一条提醒都不剩
    const old = (await Notification.getAllPendingsOfCurrentScript()).map(x => x.identifier)
    blocked = false
    if (items.length) await plan(items, cfg)
    if (old.length) await Notification.removePendings(old)
  }).catch(e => { blocked = true; console.error(e) })              // 提醒是附带的, 排不上也不能影响包裹
}
async function plan(items: PickupInfo[], cfg: ReturnType<typeof settings>) {
  const add = async (x: { title: string; body: string; trigger: any }) => { if (!await Notification.schedule(x)) blocked = true }
  for (const hour of new Set([cfg.remindHour, cfg.remindHour && cfg.remindHour2].filter(Boolean))) await add({
    title: `还有 ${items.length} 件快递没取`, body: placesText(items),
    trigger: new CalendarNotificationTrigger({ dateMatching: new DateComponents({ hour, minute: 0 }), repeats: true }),
  })
  for (const x of overdue(items, cfg.overdueDays, Date.now(), cfg.overdueTimes).slice(0, 14)) await add({
    title: `${x.items.length} 件快递放了 ${cfg.overdueDays} 天${cfg.overdueTimes > 1 ? '以上' : ''}`, body: `${placesText(x.items)}，再不取可能收费或退回`,
    trigger: new CalendarNotificationTrigger({ dateMatching: new DateComponents({ year: x.when.getFullYear(), month: x.when.getMonth() + 1, day: x.when.getDate(), hour: 10, minute: 0 }), repeats: false }),
  })
  if (cfg.nearby) for (const [name, xs] of byPlace(items).slice(0, 5)) {
    const at = placeOf(name)
    if (at) await add({
      title: `到${name}了，有 ${xs.length} 件要取`, body: codesText(xs) ? `取件码 ${codesText(xs)}` : '打开看取件码',
      trigger: new LocationNotificationTrigger({ region: { identifier: `express.${name}`, center: { latitude: at.latitude, longitude: at.longitude }, radius: NEAR, notifyOnEntry: true, notifyOnExit: false }, repeats: true }),
    })
  }
}

const SEEN_KEY = 'express.seen'
/** 比上次多出来的待取件. 后台查到新的才通知; 在 App 里看到的只记下 */
export async function announce(items: { key: string; no: string; info: PickupInfo }[], notify: boolean) {
  const seen = Shared.get<string[]>(SEEN_KEY), ids = (x: { key: string; no: string; info: PickupInfo }) => [x.key, x.no, x.info.code].filter(Boolean)
  Shared.set(SEEN_KEY, items.flatMap(ids))
  const fresh = items.filter(x => ids(x).length && !ids(x).some(id => seen?.includes(id))).map(x => x.info)
  if (!notify || !seen || !fresh.length) return
  try { await Notification.schedule({ title: `${fresh.length} 件快递到了`, body: [placesText(fresh), codesText(fresh) && `取件码 ${codesText(fresh)}`].filter(Boolean).join('，') }) } catch (e) { console.error(e) }
}
