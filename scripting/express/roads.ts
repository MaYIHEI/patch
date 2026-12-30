// 示意路线: 平台没给路线的, 在经过的城市之间沿公路查一条. 苹果和高德各一个开关, 默认都关, 只有打开物流详情才查
// - 苹果要 Scripting PRO. 高德要用户自己的 Key, 只存 Keychain, 只发给高德
// - 发出去的只有两个城市的坐标. 两家和地图底图都用国测局坐标, 不用换算
import { fetch } from 'scripting'
import { log } from './log'
import { settings } from './remind'
import { citiesOf, cityNamed, locate, nextSite } from './route'
import { metersTo } from './sf'
import type { Point, Step, Track } from './taobao'

const KEY = 'express.amap', SAVED = 'express.roads', MOST = 40, REST = 10 * 60_000
const AppStorage = Storage as unknown as { get<T>(k: string): T | null; set(k: string, v: unknown): void }
export type Way = 'apple' | 'amap'
const NAMES = { apple: '苹果', amap: '高德' }

export const hasKey = () => !!Keychain.get(KEY)
export function setKey(key: string) {
  rest.delete('amap')
  if (!key) Keychain.remove(KEY)
  else if (!Keychain.set(KEY, key)) throw Error('没能存进钥匙串')
}

// 两城之间没有公路时返回空的, 别的问题 (没有 PRO、Key 不对、太频繁、没网) 都报错
async function apple(a: Point, b: Point): Promise<Point[]> {
  const at = (p: Point) => ({ latitude: p.latitude, longitude: p.longitude })
  try { return (await MapDirections.calculate({ source: at(a), destination: at(b), transportType: 'automobile' })).routes[0].coordinates } catch (e) {
    if (/directions ?not ?(found|available)|MKErrorDomain error 5\b/i.test(whyOf(e))) return []
    throw e
  }
}
const WHY: Record<string, string> = { 10001: 'Key 不对或过期了', 10003: '今天的次数用完了', 10007: '这个 Key 开了数字签名，要关掉', 10009: 'Key 的类型不对，服务平台要选「Web 服务」', 10044: '今天的次数用完了' }
async function amap(a: Point, b: Point, key = Keychain.get(KEY) ?? ''): Promise<Point[]> {
  const at = (p: Point) => `${p.longitude.toFixed(6)},${p.latitude.toFixed(6)}`
  const r = JSON.parse(await (await fetch(`https://restapi.amap.com/v3/direction/driving?origin=${at(a)}&destination=${at(b)}&strategy=0&extensions=base&key=${encodeURIComponent(key)}`, { timeout: 15 } as any).catch(e => { throw Error(String(e?.message ?? e).replaceAll(key, '*')) })).text())          // 报错里可能带着网址, 不能露出 Key
  if (/^2080\d$/.test(r.infocode)) return []          // 不在大陆、附近没有路、连不上、太远
  if (r.status !== '1') throw Error(WHY[r.infocode] ?? `${r.info} (${r.infocode})`)
  return r.route.paths[0].steps.flatMap((s: any) => String(s.polyline).split(';').map(p => p.split(',').map(Number)).filter(p => p.length === 2).map(([longitude, latitude]) => ({ latitude, longitude })))
}
export const whyOf = (e: unknown) => [(e as any)?.code, (e as Error)?.message ?? e].filter(Boolean).join(' ')
/** 打开开关时先试一条短的: 北京到天津. 不行就报错 */
export async function tryWay(by: Way, key?: string) {
  const a = { latitude: 39.904, longitude: 116.407 }, b = { latitude: 39.085, longitude: 117.201 }
  if (!(await (by === 'apple' ? apple(a, b) : amap(a, b, key))).length) throw Error('没有返回路线')
  rest.delete(by)
}

/** 抽稀: 几千个点只留转弯处, 偏差不超过全长的五千分之一, 一千公里是两百米 */
export function thin(line: Point[]): Point[] {
  if (line.length < 3) return line
  const k = Math.cos(line[0].latitude * Math.PI / 180), at = line.map(p => [p.longitude * k, p.latitude]), keep = new Set([0, line.length - 1]), todo = [[0, line.length - 1]]
  const least = at.reduce((sum, [x, y], i) => i ? sum + Math.hypot(x - at[i - 1][0], y - at[i - 1][1]) : 0, 0) / 5000
  while (todo.length) {
    const [i, j] = todo.pop()!, [x, y] = at[i], dx = at[j][0] - x, dy = at[j][1] - y, long = dx * dx + dy * dy
    let far = least, cut = 0
    for (let n = i + 1; n < j; n++) {
      const px = at[n][0] - x, py = at[n][1] - y, t = long ? Math.max(0, Math.min(1, (px * dx + py * dy) / long)) : 0, d = Math.hypot(px - t * dx, py - t * dy)
      if (d > far) { far = d; cut = n }
    }
    if (cut) { keep.add(cut); todo.push([i, cut], [cut, j]) }
  }
  return line.filter((_, i) => keep.has(i))
}

type City = Point & { name: string }
const rest = new Map<Way, number>()          // 出过错的歇到几点, 免得一直问
/** 两城之间的公路. 先苹果后高德, 同一段每家只查一次, 查过没有的也记下 */
async function roadOf(a: City, b: City): Promise<Point[]> {
  const cfg = settings()
  for (const by of ['apple', 'amap'] as Way[]) {
    if (!(by === 'apple' ? cfg.appleRoad : cfg.amapRoad && hasKey())) continue
    const key = `${by} ${a.name} ${b.name}`, known = AppStorage.get<Record<string, [number, number][]>>(SAVED) ?? {}
    let line = known[key]?.map(([latitude, longitude]) => ({ latitude, longitude }))
    if (!line) {
      if ((rest.get(by) ?? 0) > Date.now()) continue
      try { line = thin(await (by === 'apple' ? apple(a, b) : amap(a, b))) } catch (e) {
        rest.set(by, Date.now() + REST)
        log(`${NAMES[by]}路线没查到, 先歇 10 分钟: ${whyOf(e)}`)
        continue
      }
      log(line.length ? `${NAMES[by]}路线留 ${line.length} 点, 离两头的城市 ${metersTo(line, a)} 米和 ${metersTo(line, b)} 米` : `${NAMES[by]}说这两个城市之间没有公路`)
      const all = [...Object.entries(known), [key, line.map(p => [+p.latitude.toFixed(4), +p.longitude.toFixed(4)])]]
      AppStorage.set(SAVED, Object.fromEntries(all.slice(-MOST)))
    }
    if (line.length) return line
  }
  return []
}

const isProvince = (name: string) => /(省|自治区)$/.test(name)
/** 「郑州航空港」「航空路」是地名; 派送和取件那几条里写的是收货地址附近 */
const flew = (steps: Step[]) => steps.some(s => /航空(?![港路])|空运|航班|飞机|起飞/.test(s.text) && !/派送|派件|投递|签收|取件/.test(s.text))

/** 开关都关着、城市不够两个、最近到的城市找不到坐标时没有 */
export async function sketchOf(steps: Step[]): Promise<Track | undefined> {
  const cfg = settings()
  if (!cfg.appleRoad && !(cfg.amapRoad && hasKey())) return
  const passed = citiesOf(steps).filter(c => !isProvince(c.name)), last = passed[passed.length - 1]?.name, next = cityNamed(nextSite(steps.find(s => !/途[经径]/.test(s.text))?.text ?? ''))          // 「途径某市」是路过, 去哪看前面那条
  if (passed.length + (next && next !== last ? 1 : 0) < 2) return
  const cities = await locate(passed), here = cities[cities.length - 1]
  if (here?.name !== last) return
  const to = next && next !== last ? (await locate([{ name: next, address: next }]))[0] : undefined, air = flew(steps), roads: Point[][] = []
  if (cities.length + (to ? 1 : 0) < 2) return
  if (!air) for (const [i, b] of cities.entries()) if (i && b.name !== cities[i - 1].name) roads.push(await roadOf(cities[i - 1], b))
  const ahead = to && !air ? await roadOf(here, to) : [], found = [...roads, ahead].some(r => r.length)
  return {
    path: [], ahead, here, live: false, sketch: { roads: roads.filter(r => r.length), cities: to ? [...cities, to] : cities },
    note: air ? '这件坐过飞机，只标出途经的城市' : found ? '示意路线，按途经城市规划，不是实际走的路' : '没查到公路路线，只标出途经的城市',
  }
}
