// 「路线图」款用的坐标: 新城市在 App 里更新完或点箭头时查好存着, 小组件自己不查. 系统的地图截图要付费版, 所以只存点, 画线在样式里
import type { MapRegion } from 'scripting'
import type { Point } from './taobao'
import type { Tile } from './tiles'
import { log } from './log'
import { locate, located } from './route'
import { settings } from './remind'
import type { Spot } from './route'

export type Route = { x: Tile; key: string; path: Spot[]; end?: Spot }
const nextOf = (x: Tile) => x.to && x.to !== x.way![x.way!.length - 1].name.replace(/市$/, '') ? [{ name: x.to, address: x.to }] : []
/** 在路上、至少走过两个城市或知道去哪的. 现在这站还没查到坐标的不算, 不能把车停在上一站 */
function routeOf(x: Tile): Route | null {
  if ((x.part !== 1 && x.part !== 2) || !x.way?.length) return null
  const path = located(x.way), [end] = located(nextOf(x))
  if (path[path.length - 1]?.name !== x.way[x.way.length - 1].name || path.length + (end ? 1 : 0) < 2) return null
  // 带上几个点: 3.21 的截图可能少存了没查到坐标的城市, 名字却一样, 对不上就重新截
  return { x, key: [x.id, path.length + (end ? 1 : 0), ...path.map(c => c.name), end?.name ?? ''].join(), path, end }
}
/** 最近有动静的那一件的路线. 每次按最新的物流现算, 不联网. 示例里的坐标直接写在件上 */
export function mapOf(list: Tile[]): Route | null {
  const demo = list.find(t => t.route)
  if (demo) return { x: demo, key: 'demo', ...demo.route! }
  for (const x of list) { const r = routeOf(x); if (r) return r }
  return null
}
/** 没见过的城市查一次坐标. 返回路线有没有变 */
export async function keepMap(list: Tile[]): Promise<boolean> {
  const was = mapOf(list)?.key
  for (const x of list) {
    if ((x.part !== 1 && x.part !== 2) || !x.way?.length || x.way.length + nextOf(x).length < 2) continue
    await locate([...x.way, ...nextOf(x)])
    if (routeOf(x)) break
  }
  return mapOf(list)?.key !== was
}
/** 经纬度放进一块画布: 现在这站在正中, 上一站和下一站看得见. 两站远近差太多时先顾近的, 远的画到外面去 */
export function fit(all: Point[], now: number, w: number, h: number): { x: number; y: number }[] {
  const c = all[now], k = Math.cos(c.latitude * Math.PI / 180), at = all.map(p => ({ x: (p.longitude - c.longitude) * k, y: c.latitude - p.latitude })), near = [at[now - 1], at[now + 1]].filter(Boolean)
  const s = Math.max(Math.min(...near.map(p => Math.min((w / 2 - 46) / (Math.abs(p.x) || 1e-6), (h / 2 - 36) / (Math.abs(p.y) || 1e-6)))), 48 / (Math.min(...near.map(p => Math.hypot(p.x, p.y))) || 1e-6))
  return at.map(p => ({ x: w / 2 + p.x * s, y: h / 2 + p.y * s }))
}

// ── 真实地图底图. 截图要 Scripting PRO, 「我的」里打开才用. 小组件不能联网截, 所以在 App 里截好浅色深色两张存着 ──
const SHOT = 'express.map.shot', SHOT_W = 364, SHOT_H = 186, PAD = { x: 46, top: 40, bottom: 34 }
type XY = { x: number; y: number }
/** 按墨卡托投影算出要截的范围: 所有点都在里面, 四边留出写城市名的地方 */
function regionOf(all: Point[]): MapRegion {
  const RAD = Math.PI / 180, my = (lat: number) => Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2)) / RAD, lat = (y: number) => (2 * Math.atan(Math.exp(y * RAD)) - Math.PI / 2) / RAD
  const xs = all.map(p => p.longitude), ys = all.map(p => my(p.latitude)), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  // 每个点是多少度. 挨得太近时不放得太大
  const k = Math.max((x1 - x0) / (SHOT_W - PAD.x * 2), (y1 - y0) / (SHOT_H - PAD.top - PAD.bottom), 0.4 / SHOT_W), mid = (y0 + y1) / 2 + (PAD.top - PAD.bottom) / 2 * k, half = SHOT_H / 2 * k
  return { center: { latitude: lat(mid), longitude: (x0 + x1) / 2 }, span: { latitudeDelta: lat(mid + half) - lat(mid - half), longitudeDelta: SHOT_W * k } }
}
/** 截这条路线的地图. 截过的不再截, 没开就删掉. 返回有没有新的; 没有 PRO 会抛错 */
export async function keepShot(map: Route | null, on = settings().realMap): Promise<boolean> {
  if (!on) { for (const k of [SHOT, `${SHOT}.light`, `${SHOT}.dark`]) Storage.remove(k); return false }
  if (!map || Storage.get<{ key: string }>(SHOT)?.key === map.key) return false
  const all = map.end ? [...map.path, map.end] : map.path, region = regionOf(all), size = { width: SHOT_W, height: SHOT_H }
  const span = `${region.span.latitudeDelta.toFixed(2)}×${region.span.longitudeDelta.toFixed(2)}`
  const [light, dark] = await Promise.all((['light', 'dark'] as const).map(appearance => MapSnapshotter.take({ region, size, scale: 2, appearance, mapStyle: { style: 'standard', pointsOfInterest: 'excludingAll' } }))).catch(e => { log(`真实地图 范围 ${span}: ${(e as Error).message}`); throw e })
  log(`真实地图 范围 ${span}: 截到了`)
  const a = light.image.toJPEGData(0.85), b = dark.image.toJPEGData(0.85)
  if (!a || !b) throw new Error('地图没截下来')
  Storage.setData(`${SHOT}.light`, a); Storage.setData(`${SHOT}.dark`, b)
  Storage.set(SHOT, { key: map.key, at: all.map(p => { const { x, y } = light.point({ latitude: p.latitude, longitude: p.longitude }); return { x, y } }) })
  return true
}
/** 存着的底图和各点的位置, 铺满 w × h. 没开或者换了路线就没有 */
export function shotOf(map: Route, w: number, h: number): { light: UIImage; dark: UIImage; at: XY[] } | null {
  const s = settings().realMap ? Storage.get<{ key: string; at: XY[] }>(SHOT) : null
  if (s?.key !== map.key) return null
  const read = (k: string) => { const d = Storage.getData(`${SHOT}.${k}`); return d ? UIImage.fromData(d) : null }, light = read('light'), dark = read('dark'), k = Math.max(w / SHOT_W, h / SHOT_H)
  return light && dark ? { light, dark, at: s.at.map(p => ({ x: p.x * k + (w - SHOT_W * k) / 2, y: p.y * k + (h - SHOT_H * k) / 2 })) } : null
}
