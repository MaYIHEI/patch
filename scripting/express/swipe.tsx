// swipe.tsx — 左滑. 卡片坐在系统的横向滚动里, 跟手和回弹都是系统的; 这里只管右边那几滴的样子
// 第一滴从卡片边上挤出来, 拉开了才断; 后面的从前一滴里挤出来; 划到底时整张卡变成它的颜色, 缩进那一滴里
import { Capsule, Circle, HStack, Image, Path2D, PathShape, Rectangle, RoundedRectangle, ScrollView, ScrollViewReader, Text, VStack, ZStack, useEffect, useRef, useState } from 'scripting'
import { FONT, MOTION, RADIUS } from './design'
import { log } from './log'

/** 一件能做的事. leave: 做完这一条会离开列表 */
export type Do = { name: string; icon: string; tint: 'systemGreen' | 'systemBlue' | 'systemOrange' | 'systemGray' | 'systemRed'; go: () => void; leave?: boolean }
/** 一张卡的左滑和长按. full: 划到底等于做第一件 */
export type Also = { swipe: Do[]; full?: boolean; contextMenu: any }

const D = 50, SPACE = 20, STEP = D + 8, TALL = 96                 // 一滴多大, 离卡片多远, 两滴隔多远, 画的高度
const FULL = 22                                                   // 拉到头以后再拉这么多, 算划到底
const LIVE = Number((Device.systemVersion || '0').split('.')[0]) >= (Device.isMac ? 15 : 18)     // 再旧的系统不报滚动位置, 直接画成圆的
const wideOf = (n: number) => SPACE + n * STEP - (STEP - D)            // 拉开后一共多宽, 最后一滴和卡片右边对齐
const clamp = (v: number) => Math.max(0, Math.min(1, v)), soft = (t: number) => t * t * (3 - 2 * t), mix = (a: number, b: number, t: number) => a + (b - a) * t
const outOf = (pull: number, space: number) => clamp((pull - 2) / (space + D - 4))

/** 一滴: x=0 是它粘着的那条边. 没拉开时粘着, 越拉越细, 断了就是圆 */
export function drop(pull: number, space = SPACE) {
  const cy = TALL / 2, t = outOf(pull, space), r = (D / 2) * soft(clamp(t * 1.3)), cx = r - 6 + (space + 6) * t * t, k = clamp((space * 0.9 - (cx - r)) / (space * 0.9 + 6))
  return new Path2D(p => {
    if (r < 0.5) return
    if (k <= 0) { p.addEllipse({ x: cx - r, y: cy - r, width: r * 2, height: r * 2 }); return }
    // 粘着的那头又宽又圆, 中间收腰, 腰越来越细
    const a = 0.35 + 0.95 * k, wall = r * (0.5 + 0.65 * k) * Math.min(1, k * 4), x = cx - r * Math.cos(a), y = r * Math.sin(a), waist = Math.min(y, r * 0.8) * Math.min(1, k * 1.5), mid = (x - 4) / 2
    p.move({ x: -14, y: cy - wall })                                // 往卡片底下多画一截, 圆角那里才不露缝
    p.addLine({ x: -4, y: cy - wall })
    p.addCurve({ x: mid, y: cy - waist }, { x: -2, y: cy - mix(waist, wall, 0.35) }, { x: mid * 0.4, y: cy - waist })
    p.addCurve({ x, y: cy - y }, { x: mix(mid, x, 0.5), y: cy - waist }, { x: x - (x - mid) * 0.35, y: cy - mix(waist, y, 0.6) })
    p.addRelativeArc({ center: { x: cx, y: cy }, radius: r, startAngle: Math.PI + a, delta: 2 * (Math.PI - a) })
    p.addCurve({ x: mid, y: cy + waist }, { x: x - (x - mid) * 0.35, y: cy + mix(waist, y, 0.6) }, { x: mix(mid, x, 0.5), y: cy + waist })
    p.addCurve({ x: -4, y: cy + wall }, { x: mid * 0.4, y: cy + waist }, { x: -2, y: cy + mix(waist, wall, 0.35) })
    p.addLine({ x: -14, y: cy + wall })
    p.closeSubpath()
  })
}
const FAT = 1.25, BIG = D * FAT                                   // 吃饱了的那滴多大
/** 拉到头时第一滴粘回卡片, 中间这一截. x=0 是卡片的右边. 左头藏在卡片圆角后面; 右头要伸过胶囊的圆角再停, 停早了接缝上有个小缺口 */
const NECK = new Path2D(p => {
  const cy = TALL / 2, r = D / 2, end = SPACE + r * 1.6
  p.move({ x: -20, y: cy - 34 })
  p.addCurve({ x: SPACE + 6, y: cy - r }, { x: -8, y: cy - 32.5 }, { x: 2, y: cy - r })
  p.addLine({ x: end, y: cy - r })
  p.addLine({ x: end, y: cy + r })
  p.addLine({ x: SPACE + 6, y: cy + r })
  p.addCurve({ x: -20, y: cy + 34 }, { x: 2, y: cy + r }, { x: -8, y: cy + 32.5 })
  p.closeSubpath()
})
/** 断开的一下: 先扁着出来, 再弹圆 */
function Round(props: { fill: Do['tint']; width: number; fat: number }) {
  const [calm, setCalm] = useState(false)
  return <Capsule fill={props.fill} frame={{ width: props.width, height: D }} scaleEffect={calm ? { x: props.fat, y: props.fat } : { x: 1.22, y: 0.78 }} onAppear={() => { withAnimation(MOTION.wobble(), () => setCalm(true)) }} />
}
/** 整张卡变成它的颜色, 缩进那一滴里. 用系统自己的形状, 不能用 CustomShape: 它每一帧从画面线程回脚本里要轮廓, 脚本这时正好在改界面, 两边互相等, 整个 App 就卡死 */
function Gulp(props: { fill: Do['tint']; wide: number; tall: number; x: number }) {
  const [small, setSmall] = useState(false), { wide, tall, x } = props
  return <RoundedRectangle cornerRadius={small ? BIG / 2 : RADIUS} style="continuous" fill={props.fill} frame={small ? { width: BIG, height: BIG } : { width: wide, height: tall }} offset={{ x: small ? wide + x - BIG / 2 : 0, y: 0 }}
    transition={Transition.identity()} allowsHitTesting={false} onAppear={() => { withAnimation(MOTION.swallow(), () => setSmall(true)) }} />
}

type Hand = { move: (pull: number) => void }
const spot = (i: number) => SPACE + i * STEP + D / 2                 // 第几滴的中心离卡片多远
/** 右边那几滴. 滚动位置只让这一块重画, 卡片不动. gone 是正在走的是第几滴, 没有是 -1 */
function Drops(props: { all: Do[]; hand: Hand; hot: boolean; gone: number; run: (x: Do) => void }) {
  const { all, hot, gone } = props, room = wideOf(all.length), [pull, setPull] = useState(LIVE ? 0 : room), going = gone >= 0
  props.hand.move = setPull
  // 没拉开时什么也看不见, 不画. 长列表里每行都带着一份
  if (pull <= 0) return <ZStack frame={{ width: room, height: D }} />
  return (
    <ZStack alignment="leading" frame={{ width: room, height: D, alignment: 'leading' }}>
      <PathShape path={NECK} fill={all[0].tint} frame={{ width: SPACE + D, height: TALL }} scaleEffect={hot && !going ? { x: 1, y: 1 } : { x: 1, y: 0.3 }} opacity={hot && !going ? 1 : 0} allowsHitTesting={false} />
      {all.map((x, i) => {
        // 第一滴从卡片里挤出来, 后面的从前一滴里挤出来
        const space = i ? STEP - D + 8 : SPACE, from = i ? SPACE + i * STEP - space : 0, mine = pull - from, t = outOf(mine, space), me = gone === i, hide = going ? !me : !!i && hot, long = !i && hot && !going, wide = long ? Math.max(room, pull) - SPACE : D
        return (
          <ZStack alignment="leading" frame={{ width: space + D, height: TALL, alignment: 'leading' }} offset={{ x: from, y: 0 }} zIndex={all.length - i} opacity={hide ? 0 : 1} scaleEffect={hide ? 0.4 : 1}>
            {t >= 1
              ? <ZStack offset={{ x: space, y: 0 }} contentShape="capsule" onTapGesture={() => props.run(x)} accessibilityLabel={x.name}><Round fill={x.tint} width={wide} fat={me ? FAT : 1} /></ZStack>
              : <PathShape path={drop(mine, space)} fill={x.tint} frame={{ width: space + D, height: TALL }} allowsHitTesting={false} />}
            <ZStack frame={{ width: D, height: D }} offset={{ x: space - (1 - t) * (space + 8) + (long ? 6 : 0), y: 0 }} scaleEffect={(0.4 + 0.6 * t) * (me ? FAT : 1)} opacity={clamp(t * 2 - 0.8)} foregroundStyle="white" allowsHitTesting={false}>
              <Image systemName={me ? 'checkmark' : x.icon} font={19} fontWeight="bold" contentTransition="symbolEffectReplace" />
            </ZStack>
            {i ? null : <Text font={FONT.text} fontWeight="semibold" lineLimit={1} fixedSize foregroundStyle="white" offset={{ x: SPACE + D + 4, y: 0 }} opacity={long ? 1 : 0} animation={{ animation: Animation.easeOut(0.1), value: going }} allowsHitTesting={false}>{x.name}</Text>}
          </ZStack>
        )
      })}
    </ZStack>
  )
}

let last: (() => void) | undefined
/** 把划开的那条合上. 同时只开一条 */
export const shut = () => { const f = last; last = undefined; f?.() }
const hands = new Set<() => void>()          // 手指还按着、还在滑的那几条

/** 能左滑的一条. lift 告诉外面它离开原位了, 好让上下的角也变圆 */
export function Swipe(props: { also: Also; lift?: (on: boolean) => void; children?: any }) {
  const { swipe: all, full, contextMenu } = props.also, room = wideOf(all.length)
  const go = useRef<(to: 'card') => void>(() => {}), [open, setOpen] = useState(false), [hot, setHot] = useState(false), [gone, setGone] = useState(-1), [flat, setFlat] = useState(false)
  const now = useRef({ hot: false, up: false, off: false, back: 0, wide: 0, tall: 0 }).current, hand = useRef<Hand>({ move: () => {} }).current
  const [close] = useState(() => () => { withAnimation(MOTION.swap(), () => go.current('card')) })
  useEffect(() => () => { if (last === close) last = undefined; hands.delete(close); clearTimeout(now.back); if (now.up) { now.up = false; props.lift?.(false) } }, [])
  if (!all.length) return <VStack spacing={0} contextMenu={contextMenu}>{props.children}</VStack>
  const going = gone >= 0, tint = all[Math.max(0, gone)].tint
  // 吞完了: 位置和刚才一样的一个对勾, 列表合拢时它一起缩掉, 中间不空着
  if (flat) return (
    <VStack spacing={0} allowsHitTesting={false} accessibilityHidden transition={Transition.scale(0.2, { x: now.wide ? 1 - (room - spot(gone)) / now.wide : 1, y: 0.5 }).combined(Transition.opacity())}
      overlay={{ alignment: 'trailing', content: <ZStack frame={{ width: BIG, height: BIG }} padding={{ trailing: room - spot(gone) - BIG / 2 }}><Circle fill={tint} /><Image systemName="checkmark" font={19} fontWeight="bold" foregroundStyle="white" scaleEffect={FAT} /></ZStack> }}>
      <VStack spacing={0} opacity={0}>{props.children}</VStack>
    </VStack>
  )

  function run(x: Do) {
    if (going) return
    if (!x.leave) { shut(); close(); x.go(); return }
    // 连着划几件时 Scripting 会崩: 不能叫正在走的这条合上, 也不能带着滚动和没收完的动画从列表里拿走. 先原地换成看不见的普通卡, 等手指离开别的行再拿走
    if (last === close) last = undefined
    log(`左滑 ${x.name}`)
    withAnimation(MOTION.swallow(), () => setGone(all.indexOf(x)))
    setTimeout(() => { hands.delete(close); setFlat(true); setTimeout(() => leave(x), 50) }, 400)
  }
  function leave(x: Do, tries = 0) {
    if (hands.size && tries < 20) { setTimeout(() => leave(x, tries + 1), 120); return }          // 最多等三秒, 不能一直不记
    if (now.up) { now.up = false; props.lift?.(false) }
    now.back = setTimeout(() => { now.hot = now.off = false; setOpen(false); setHot(false); setGone(-1); setFlat(false) }, 2500)            // 没走成就放回来
    x.go()
  }
  function move(pull: number) {
    hand.move(pull)
    const off = pull >= SPACE + D - 2, up = pull > 2, far = !!full && pull > room + FULL
    if (off !== now.off) { now.off = off; if (off) HapticFeedback.lightImpact() }                // 断开的那一下
    if (up !== now.up) { now.up = up; if (!up) setOpen(false); props.lift?.(up) }
    if (far !== now.hot) { now.hot = far; if (far) HapticFeedback.mediumImpact(); withAnimation(MOTION.swap(), () => setHot(far)) }
  }
  function phase(old: string, next: string, at: { contentOffset: { x: number }; containerSize: { width: number }; contentSize: { height: number } }) {
    const pull = at.contentOffset.x
    now.wide = at.containerSize.width; now.tall = at.contentSize.height
    next === 'idle' ? hands.delete(close) : hands.add(close)
    if (next === 'interacting' && last !== close) { shut(); last = close }
    if (old === 'interacting' && now.hot) run(all[0])
    if (next === 'idle') setOpen(pull > room / 2)
  }
  return (
    // 不要绑 scrollPosition: 一重画就会自己弹回去
    <ScrollViewReader>{to => { go.current = id => to.scrollTo(id, 'leading'); return <ScrollView axes="horizontal" scrollIndicator="hidden" scrollClipDisabled={LIVE} scrollTargetBehavior="viewAligned" scrollDisabled={going}
      onScrollGeometryChange={{ of: 'contentOffset.x', onChanged: (_, x) => move(x) }} onScrollPhaseChange={(old, next, c) => phase(old, next, c.geometry)}>
      <HStack spacing={0} scrollTargetLayout background={{ alignment: 'leading', content: going && now.wide ? <Gulp fill={tint} wide={now.wide} tall={now.tall} x={spot(gone)} /> : <ZStack /> }}>
        <VStack key="card" spacing={0} containerRelativeFrame={{ axes: 'horizontal', count: 1, spacing: 0 }} zIndex={1} contextMenu={contextMenu}
          scaleEffect={going ? { x: 0.5, y: 0.7, anchor: 'trailing' } : { x: 1, y: 1, anchor: 'trailing' }} opacity={going ? 0 : 1} animation={{ animation: Animation.easeOut(0.14), value: going }}
          overlay={open && !going ? <Rectangle fill="rgba(0,0,0,0.001)" onTapGesture={close} /> : undefined}>{props.children}</VStack>
        <Drops key="drops" all={all} hand={hand} hot={hot} gone={gone} run={run} />
      </HStack>
    </ScrollView> }}</ScrollViewReader>
  )
}
