// 我的页往下看时, 头像被灵动岛吸进去. 形状在 sink.ts. 滚动位置只让头像这一块重画, 页面不动
import { Circle, PathShape, Rectangle, Spacer, VStack, ZStack, useEffect, useRef, useState } from 'scripting'
import type { ScrollGeometry } from 'scripting'
import { MOTION } from '../design'
import { FACE, RING, at, blob, edgeOf, wayOf } from '../sink'

const BAR = Number((Device.systemVersion || '0').split('.')[0]) >= 26 ? 54 : 44, PULL = 2 * Math.PI / 0.4      // PULL: 吸过去的弹簧有多快
/** 顶上安全区多高. 只能在打开页面之前问: 在画页面的半道上问, iPhone 会插进来把这一页再画一遍, 两遍撞上就整页空白 */
let safe = 0
const PHONE = Device.isiPhone
export const measure = () => { safe = Device.safeAreaInsets?.top || safe }
measure()
/** lift: 有岛时那圈点往上挪进导航栏后面, 离岛近一点 */
export type Sink = { s: number; base: number; edge: number; lift: number; safe: number; heard: Set<() => void>; snap: (id: 'up' | 'down') => void }

/** 推了多少. 只有滚到头像那一段时才变 */
export function useSunk(sink: Sink) {
  const [s, set] = useState(sink.s)
  useEffect(() => { const f = () => set(sink.s); f(); sink.heard.add(f); return () => { sink.heard.delete(f) } }, [])
  return s
}
/** full: 头像已经全进去了, 这时才显示标题 */
export function useSink() {
  const ref = useRef<Sink | null>(null), [full, setFull] = useState(false)
  if (!ref.current) { const edge = edgeOf(safe, PHONE), lift = edge ? BAR : 0; ref.current = { s: 0, base: safe + BAR - lift, edge, lift, safe, heard: new Set(), snap: () => {} } }
  const now = ref.current, way = () => wayOf(now.base, now.edge)
  /** raw 滚到哪, was 最近几次滚到哪, 用来算手速; run 正在吸过去; touched 手指碰过没有, 没碰过绝不自己滚 */
  const v = useRef({ raw: 0, top: 0, was: [] as { t: number; y: number }[], phase: 'idle', aim: null as number | null, run: 0 as any, touched: false }).current
  useEffect(() => () => clearInterval(v.run), [])
  const move = (s: number) => {
    if (s === now.s) return
    now.s = s
    now.heard.forEach(f => f())
    if ((s >= way() - 1) !== full) withAnimation(MOTION.fade(), () => setFull(s >= way() - 1))
  }
  const follow = () => move(Math.min(way(), v.raw))
  const stop = () => { clearInterval(v.run); v.run = 0 }
  const speed = () => { const a = v.was[0], b = v.was[v.was.length - 1]; return a && b && b.t > a.t && Date.now() - b.t < 60 ? (b.y - a.y) / (b.t - a.t) : 0 }
  /** 会停在半路就直接吸到头. 滚动和头像用同一条弹簧, 都接着松手时的手速走, 所以只减速一次 */
  const settle = () => {
    if (!now.edge || !v.touched || v.run || v.aim === null || v.raw <= 1 || v.raw >= way() - 1 || v.aim >= way()) return
    const from = v.raw, up = v.aim < way() / 2, to = up ? 0 : way(), u = Math.max(0, Math.min(PULL, speed() * 1000 / (to - from))), t0 = Date.now()
    v.aim = null
    withAnimation(Animation.interpolatingSpring({ mass: 1, stiffness: PULL * PULL, damping: 2 * PULL, initialVelocity: u }), () => now.snap(up ? 'up' : 'down'))
    v.run = setInterval(() => {
      const t = (Date.now() - t0) / 1000
      if (t > 0.65) { stop(); v.touched = false; follow() } else move(from + (to - from) * (1 - Math.exp(-PULL * t) * (1 + (PULL - u) * t)))
    }, 16)
  }
  const scroll = {
    onScrollGeometryChange: { of: 'geometry' as const, onChanged: (_: ScrollGeometry, g: ScrollGeometry) => {
      // 顶上的留白就是导航栏下边的位置. 刚打开时系统会先报几次没排好的, 有岛时留白不到安全区就不算; 下拉更新时会多出一截, 也不算
      const top = g.contentInsets.top, t = Date.now()
      if (now.edge && top < now.safe) return
      if (top > 0 && top < now.safe + 80) v.top = top
      if (v.top) now.base = v.top - now.lift
      v.raw = g.contentOffset.y + v.top
      v.was = [...v.was.filter(x => t - x.t < 80), { t, y: v.raw }]
      if (v.run) return
      follow()
      if (v.phase === 'decelerating') settle()
    } },
    onPhase: (next: string) => {
      v.phase = next
      if (next === 'interacting') { v.touched = true; stop(); v.aim = null; follow() }
      if (next === 'decelerating') { v.aim = v.raw + speed() * 499; settle() }      // 499: 系统松手后还会滑多远
      if (next === 'idle') { v.aim = v.raw; v.was = []; settle(); if (!v.run) v.touched = false }
    },
  }
  return { sink: now, full, scroll }
}
/** 头像. face 是头像本身, children 是外面那圈. 有岛时整个画在页面最上面这层, 和岛用同一个位置算, 才不会一个快一个慢; 没有岛就跟着页面走 */
export function Hero(props: { sink: Sink; face: any; front?: any; children?: any }) {
  const s = useSunk(props.sink), { base, edge } = props.sink, { r, y, ring, blur, dark, top, seen } = at(s, base, edge), small = 0.3 + 0.7 * ring, k = r / (FACE / 2)
  const it = (
    <ZStack frame={{ width: RING, height: RING }} opacity={seen}>
      <ZStack frame={{ width: RING, height: RING }} scaleEffect={small} opacity={ring}>{props.children}</ZStack>
      <ZStack scaleEffect={k}>
        <ZStack frame={{ width: FACE, height: FACE }} clipShape="circle">
          <ZStack scaleEffect={1 + blur * 0.02}><ZStack blur={blur}>{props.face}</ZStack></ZStack>
          <Rectangle fill={{ gradient: [{ color: 'rgba(0,0,0,1)', location: 0.05 }, { color: 'rgba(0,0,0,0)', location: 0.75 }], startPoint: 'top', endPoint: 'bottom' }} opacity={top} />
          <Circle fill="black" opacity={dark} />
        </ZStack>
      </ZStack>
      <ZStack frame={{ width: RING, height: RING }} scaleEffect={small} opacity={ring}>{props.front}</ZStack>
    </ZStack>
  )
  if (!edge) return it
  return (
    <ZStack alignment="top" frame={{ maxWidth: 'infinity', maxHeight: 'infinity', alignment: 'top' }} ignoresSafeArea allowsHitTesting={false} accessibilityHidden>
      <VStack spacing={0} opacity={seen}><PathShape path={blob(s, base, edge, 80)} fill="black" frame={{ width: 160, height: edge + 120 }} /><Spacer minLength={0} /></VStack>
      <VStack spacing={0} offset={{ x: 0, y: y - RING / 2 }}>{it}<Spacer minLength={0} /></VStack>
    </ZStack>
  )
}
