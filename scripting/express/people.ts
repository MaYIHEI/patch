// 家人: 按收件手机号的后四位起名字. 只存后四位
import type { Item } from './parcels'

const KEY = 'express.people'
const AppStorage = Storage as unknown as { get<T>(k: string): T | null; set(k: string, v: unknown): void }
const names = () => AppStorage.get<Record<string, string>>(KEY) ?? {}

export const personOf = (tail?: string) => tail ? names()[tail] : undefined
export const setPerson = (tail: string, name: string) => AppStorage.set(KEY, Object.fromEntries(Object.entries({ ...names(), [tail]: name.trim() }).filter(([, n]) => n)))
/** 包裹里出现过的和起过名字的号码 */
export function people(items: Item[]): { tail: string; name?: string; n: number }[] {
  const known = names(), n = new Map(Object.keys(known).map(k => [k, 0]))
  for (const x of items) if (x.to) n.set(x.to, (n.get(x.to) ?? 0) + 1)
  return [...n].map(([tail, n]) => ({ tail, name: known[tail], n })).sort((a, b) => b.n - a.n)
}
