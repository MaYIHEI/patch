// sink.ts — 我的页往下看时, 头像一路变糊变暗, 贴近灵动岛时被它粘住, 吸进去. 这里只管每一刻的形状, 画在 components/Sink.tsx.
// base 是那圈点上面留白的顶, 从屏幕顶上算
import { Path2D } from 'scripting'

export const RING = 284, FACE = 104                               // 头像外面那圈点的大小, 头像的大小
export const GAP_TOP = 6                                          // 页面顶上的留白
const WIDE = 126, TALL = 37, END = 15                             // 灵动岛多大; 头像最后缩到多小, 要能藏在岛后面
const NEAR = 30, STICK = 18                                       // 离岛多近时岛开始往下鼓, 多近时粘上
const clamp = (v: number) => Math.max(0, Math.min(1, v)), soft = (t: number) => t * t * (3 - 2 * t), mix = (a: number, b: number, t: number) => a + (b - a) * t

/** 岛下边在哪, 没有岛就是 0. safe 是顶上安全区多高: 有岛的 iPhone 都是 59 起, 刘海的最多 50 */
export const edgeOf = (safe: number, phone: boolean) => phone && safe >= 55 ? safe - 48 + TALL : 0
/** 往上推多少, 头像正好全进去. 没有岛就是淡没 */
export const wayOf = (base: number, edge: number) => edge ? base + GAP_TOP + RING / 2 - edge + TALL / 2 : base / 2 + GAP_TOP + RING / 2

/** 推了 s 时的样子. r 头像半径, y 头像中心, gap 离岛多远, blur 多糊, dark 多黑, ring 外面那圈点还剩多少, top 上沿被岛染黑多少.
 *  先慢后快地缩, 碰到岛时还够大, 才看得出是头像被吸进去 */
export function at(s: number, base: number, edge: number) {
  const t = clamp(s / wayOf(base, edge)), r = mix(FACE / 2, END, t * t), y = base + GAP_TOP + RING / 2 - s, gap = y - r - edge
  return { t, r, y, gap, ring: 1 - soft(clamp(t / 0.5)), blur: clamp((t - 0.12) / 0.7) * 9, dark: edge ? clamp((t - 0.35) / 0.5) : 0, top: edge ? soft(clamp(1 - gap / NEAR)) : 0, seen: edge ? (t < 1 ? 1 : 0) : 1 - clamp((t - 0.5) / 0.4) }
}

/** 岛往下鼓的那一块, 粘上以后和头像连成一滴. x=mid 是正中间. 岛里面那截多画一点, 接缝才看不出来 */
export function blob(s: number, base: number, edge: number, mid: number) {
  return new Path2D(p => {
    if (!edge) return
    const { t, r, y, gap } = at(s, base, edge), up = edge - 10
    if (t <= 0 || t >= 1 || gap >= NEAR) return
    if (gap > STICK) {
      // 还没粘上: 岛自己先鼓一点
      const k = soft((NEAR - gap) / (NEAR - STICK)), w = mix(16, 44, k), low = edge + STICK * k
      p.move({ x: mid - w, y: up })
      p.addLine({ x: mid - w, y: edge })
      p.addCurve({ x: mid, y: low }, { x: mid - w * 0.35, y: edge }, { x: mid - 7, y: low })
      p.addCurve({ x: mid + w, y: edge }, { x: mid + 7, y: low }, { x: mid + w * 0.35, y: edge })
      p.addLine({ x: mid + w, y: up })
      p.closeSubpath()
      return
    }
    const low = y + r - edge                                      // 岛下面还露多少
    if (low <= 0) return
    // a 是粘在圆上哪里, 从正上方算起. 越近粘得越宽, 圆进了岛就粘在露出来的那段上
    const k = clamp(1 - gap / STICK), deep = clamp((edge - (y - r)) / (2 * r)), a = Math.min(Math.PI - 0.12, Math.max(mix(0.16, 1.35, soft(Math.sqrt(k))), Math.acos(Math.max(-1, Math.min(1, (y - edge) / r))) + mix(0.4, 0.8, k) * (1 - deep * 0.5)))
    const x = r * Math.sin(a), cy = y - r * Math.cos(a), chord = y < edge ? Math.sqrt(Math.max(0, r * r - (edge - y) ** 2)) : r, w = Math.min(WIDE / 2 - 16, chord + mix(4, 14, k) * clamp(low / r)), bend = Math.max(2, (cy - edge) * 0.6)
    const px = x - Math.cos(a) * bend, py = Math.max(edge, cy - Math.sin(a) * bend), inner = Math.min(w, mix(w * 0.35, x, k))
    p.move({ x: mid - w, y: up })
    p.addLine({ x: mid - w, y: edge })
    p.addCurve({ x: mid - x, y: cy }, { x: mid - inner, y: edge }, { x: mid - px, y: py })
    p.addRelativeArc({ center: { x: mid, y }, radius: r, startAngle: -Math.PI / 2 - a, delta: -2 * (Math.PI - a) })
    p.addCurve({ x: mid + w, y: edge }, { x: mid + px, y: py }, { x: mid + inner, y: edge })
    p.addLine({ x: mid + w, y: up })
    p.closeSubpath()
  })
}
