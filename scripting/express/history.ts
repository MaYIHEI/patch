// 收件记录: 平台只给最近的包裹, 见过的记一笔, 统计用. 不存商品名和取件码
import { timeMs } from './parcels'
import type { Item } from './parcels'

const KEY = 'express.log'
const KEEP = 3000
const AppStorage = Storage as unknown as { get<T>(k: string): T | null; set(k: string, v: unknown): void }
/** t: 签收、到站或下单的时间; done: 已经拿到了 */
export type Entry = { t: number; place?: string; from: string; done?: boolean }
type Log = Record<string, Entry>
const log = () => AppStorage.get<Log>(KEY) ?? {}

export const sourceOf = (x: Item) => x.from === 'sms' ? 'sms' : x.from === 'follow' ? 'follow' : x.shop ?? 'taobao'
/** 同一件合并了几家的, 每一家都算 */
export const sourcesOf = (x: Item): string[] => x.sources ?? [sourceOf(x)]
export const SOURCE_NAMES: Record<string, string> = { taobao: '淘宝', jd: '京东', pdd: '拼多多', dy: '抖音商城', mi: '小米商城', hw: '华为商城', sf: '顺丰', fc: '丰巢', follow: '关注的', sms: '短信' }

export function record(items: Item[]) {
  const old = log(), next: Log = { ...old }, here = new Set<string>()
  for (const x of items) {
    if (x.group === 'moving') continue
    const at = timeMs(x.time) ?? timeMs(x.ordered)
    const key = x.no || x.order || (at ? `sms:${x.code}:${at}` : '')      // 同一件后来换了来源也要对得上, 所以先用运单号
    if (!key || !at) continue
    here.add(key)
    if (x.no) for (const k of x.keys ?? [x.order]) if (k && k !== key && next[k] && k !== x.no) delete next[k]      // 后来才知道运单号的, 换掉原来那条
    next[key] = { t: at, place: x.station ?? old[key]?.place, from: sourceOf(x), ...(x.group === 'done' ? { done: true } : {}) }
  }
  // 短信里的取走后就不在列表里了; 不是取走而是和平台的包裹对上了, 就只留平台那条
  for (const [key, x] of Object.entries(next)) {
    if (!key.startsWith('sms:') || here.has(key) || x.done) continue
    const code = key.split(':')[1]
    if (items.some(y => y.from !== 'sms' && (y.code === code || y.oldCode === code))) delete next[key]
    else next[key] = { ...x, done: true }
  }
  const kept = Object.entries(next).sort((a, b) => b[1].t - a[1].t).slice(0, KEEP)
  if (JSON.stringify(old) !== JSON.stringify(Object.fromEntries(kept))) AppStorage.set(KEY, Object.fromEntries(kept))
}

export type Stats = { total: number; month: number; perMonth: number; since?: number; months: { name: string; n: number }[]; places: [string, number][]; sources: [string, number][] }
export function statsOf(nameOf: (place: string) => string, now = new Date()): Stats {
  const got = Object.values(log()).filter(x => x.done), monthOf = (t: number) => { const d = new Date(t); return d.getFullYear() * 12 + d.getMonth() }
  const this_ = monthOf(now.getTime()), first = got.length ? Math.min(...got.map(x => x.t)) : undefined
  const top = (keys: string[]) => {
    const n = new Map<string, number>()
    for (const k of keys) n.set(k, (n.get(k) ?? 0) + 1)
    return [...n].sort((a, b) => b[1] - a[1])
  }
  const inMonth = (m: number) => got.filter(x => monthOf(x.t) === m).length
  return {
    total: got.length, month: inMonth(this_), since: first,
    perMonth: first ? Math.round(got.length / (this_ - monthOf(first) + 1) * 10) / 10 : 0,
    months: [5, 4, 3, 2, 1, 0].map(back => { const m = this_ - back; return { name: `${m % 12 + 1}月`, n: inMonth(m) } }),
    places: top(got.filter(x => x.place).map(x => nameOf(x.place!))).slice(0, 5),
    sources: top(got.map(x => SOURCE_NAMES[x.from] ?? x.from)),
  }
}
