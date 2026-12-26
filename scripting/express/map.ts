// 「路线图」款用的坐标: 在 App 里更新完时查好存着, 小组件自己不联网. 系统的地图截图要付费版, 所以只存点, 画线在样式里
import type { MapRegion } from 'scripting'
import type { Point } from './taobao'
import type { Tile } from './tiles'
import { log } from './log'
import { locate } from './route'
import { settings } from './remind'
import type { Spot } from './route'

const KEY = 'express.map'
type Saved = { id: string; key: string; path: Spot[]; end?: Spot }
/** 找最近有动静、至少走过两个城市或知道去哪的一件. 路线没变就不重查. 返回有没有新的 */
export async function keepMap(list: Tile[]): Promise<boolean> {
  const old = Storage.get<Saved>(KEY)
  for (const x of list.filter(t => (t.part === 1 || t.part === 2) && t.way?.length)) {
    const last = x.way![x.way!.length - 1].name.replace(/市$/, ''), to = x.to && x.to !== last ? x.to : '', key = [x.id, ...x.way!.map(c => c.name), to].join()
    if (x.way!.length < 2 && !to) continue
    if (old?.key === key) return false
    const path = await locate(x.way!), end = to ? (await locate([{ name: to, address: to }]))[0] : undefined
    if (path.length + (end ? 1 : 0) < 2 || !path.length) continue
    Storage.set(KEY, { id: x.id, key, path, end })
    return true
  }
  Storage.remove(KEY)
  return !!old
}
export type Route = { x: Tile; key: string; path: Spot[]; end?: Spot }
/** 那一件还在路上才有. 示例里的坐标直接写在件上 */
export function mapOf(list: Tile[]): Route | null {
  const demo = list.find(t => t.route)
  if (demo) return { x: demo, key: 'demo', ...demo.route! }
  const m = Storage.get<Saved>(KEY), x = m && list.find(t => t.id === m.id && t.part)
  return m && x ? { x, key: m.key, path: m.path, end: m.end } : null
}
/** 经纬度放进一块画布: 比例不变, 四边留空 */
export function fit(all: Point[], w: number, h: number, pad: { x: number; top: number; bottom: number }): { x: number; y: number }[] {
  const k = Math.cos(all[0].latitude * Math.PI / 180), xs = all.map(p => p.longitude * k), ys = all.map(p => -p.latitude), x0 = Math.min(...xs), y0 = Math.min(...ys), dx = Math.max(...xs) - x0, dy = Math.max(...ys) - y0
  const W = w - pad.x * 2, H = h - pad.top - pad.bottom, s = Math.min(W / (dx || 1e-6), H / (dy || 1e-6))
  return all.map((_, i) => ({ x: pad.x + (W - dx * s) / 2 + (xs[i] - x0) * s, y: pad.top + (H - dy * s) / 2 + (ys[i] - y0) * s }))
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
