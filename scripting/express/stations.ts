// 驿站资料: 平台给的地址、电话、营业时间自动记下, 用户改过的以用户的为准. 只存在这台设备上
import type { Item } from './parcels'
import type { Point } from './taobao'

const KEY = 'express.stations'
const AppStorage = Storage as unknown as { get<T>(k: string): T | null; set(k: string, v: unknown): void }

type Info = { address?: string; hours?: string; tel?: string }
type Saved = Info & { alias?: string; note?: string; at?: Point; seen?: Info; t: number }      // seen 是平台给的
export type Station = Info & { id: string; name: string; note?: string; at?: Point; t: number }

const all = () => AppStorage.get<Record<string, Saved>>(KEY) ?? {}
const toStation = (id: string, x: Saved): Station => ({
  id, name: x.alias || id, address: x.address || x.seen?.address, hours: x.hours || x.seen?.hours, tel: x.tel || x.seen?.tel, note: x.note, at: x.at, t: x.t,
})

/** 包裹里的驿站名就是编号 */
export const stationName = (id: string) => all()[id]?.alias || id
export const stationOf = (id: string): Station => toStation(id, all()[id] ?? { t: 0 })
/** 最近用过的在前 */
export const stations = () => Object.entries(all()).map(([id, x]) => toStation(id, x)).sort((a, b) => b.t - a.t)
/** 按显示的名字找设过位置的. 几个驿站起了同一个名字时算一处 */
export const placeOf = (name: string) => stations().find(x => x.name === name && x.at)?.at

export function editStation(id: string, change: Partial<Omit<Saved, 'seen' | 't'>>) {
  const old = all()
  AppStorage.set(KEY, { ...old, [id]: { ...(old[id] ?? { t: Date.now() }), ...change } })
}
export function removeStation(id: string) {
  const { [id]: _, ...rest } = all()
  AppStorage.set(KEY, rest)
}

/** 从待取的件里收集. 没有变化就不写 */
export function learnStations(items: Item[]) {
  const next = all(), before = JSON.stringify(next)
  for (const x of items) {
    if (!x.station || x.group !== 'pickup') continue
    const old = next[x.station], seen = { address: x.address ?? old?.seen?.address, hours: x.hours ?? old?.seen?.hours, tel: x.tel ?? old?.seen?.tel }
    next[x.station] = { ...old, seen, t: Math.max(old?.t ?? 0, new Date().setHours(0, 0, 0, 0)) }
  }
  if (JSON.stringify(next) !== before) AppStorage.set(KEY, next)
}
