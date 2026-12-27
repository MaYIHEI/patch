// swipe.tsx — 左滑. 卡片坐在系统的横向滚动里, 跟手和回弹都是系统的; 这里只管右边那几滴的样子
// 第一滴从卡片边上挤出来, 拉开了才断; 后面的从前一滴里挤出来; 划到底时整张卡化成一团绿, 被它吸进去
import { Capsule, CustomShape, HStack, Image, Path2D, Rectangle, ScrollView, ScrollViewReader, Text, VStack, ZStack, useEffect, useRef, useState } from 'scripting'
import { FONT, MOTION } from './design'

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
const STUCK = 0.3, FAT = 1.25                                     // melt 到这里算粘回卡片; 吃饱了的那滴胖多少
/** 卡片和第一滴化成一团: 0 没粘, STUCK 粘回卡片, 1 整张卡都缩进那一滴 */
export function melt(m: number, room: number, wide: number, tall: number) {
  const card = wide - room, cy = tall / 2, e = soft(clamp(m / STUCK)), q = clamp((m - STUCK) / (1 - STUCK)), r = (D / 2) * mix(1, FAT, q), cx = card + SPACE + D / 2
  return new Path2D(p => {
    if (e <= 0.01) return
    if (q <= 0) {
      const from = card - 14, neck = Math.min(cy * 0.66, 40) * e, waist = Math.min(neck, r) * mix(0.35, 0.8, e), mid = card + SPACE * 0.6
      p.move({ x: from, y: cy - neck })
      p.addLine({ x: card - 2, y: cy - neck })
      p.addCurve({ x: cx, y: cy - r }, { x: mid - 8, y: cy - waist }, { x: mid, y: cy - waist })
      p.addLine({ x: cx, y: cy + r })
      p.addCurve({ x: card - 2, y: cy + neck }, { x: mid, y: cy + waist }, { x: mid - 8, y: cy + waist })
      p.addLine({ x: from, y: cy + neck })
      p.closeSubpath()
      return
    }
    p.addEllipse({ x: cx - r, y: cy - r, width: r * 2, height: r * 2 })
    // 卡片那头越来越窄, 被拽进圆里, 像一个尾巴
    const half = mix(cy, r * 0.4, soft(q)), left = mix(0, cx - r, q * q), right = mix(card, cx - r * 0.6, soft(q)), round = Math.min(half, mix(24, half, clamp(q * 1.6))), bend = Math.max(left + round, right - 30), end = r * 0.9, waist = Math.min(half, end) * 0.85, near = mix(right, cx, 0.4)
    p.move({ x: left + round, y: cy - half })
    p.addLine({ x: bend, y: cy - half })
    p.addCurve({ x: cx, y: cy - end }, { x: right, y: cy - half }, { x: near, y: cy - waist })
    p.addLine({ x: cx, y: cy + end })
    p.addCurve({ x: bend, y: cy + half }, { x: near, y: cy + waist }, { x: right, y: cy + half })
    p.addLine({ x: left + round, y: cy + half })
    p.addQuadCurve({ x: left, y: cy + half - round }, { x: left, y: cy + half })
    p.addLine({ x: left, y: cy - half + round })
    p.addQuadCurve({ x: left + round, y: cy - half }, { x: left, y: cy - half })
    p.closeSubpath()
  })
}

/** 断开的一下: 先扁着出来, 再弹圆 */
function Round(props: { fill: Do['tint']; width: number; fat: number }) {
  const [calm, setCalm] = useState(false)
  return <Capsule fill={props.fill} frame={{ width: props.width, height: D }} scaleEffect={calm ? { x: props.fat, y: props.fat } : { x: 1.22, y: 0.78 }} onAppear={() => { withAnimation(MOTION.wobble(), () => setCalm(true)) }} />
}

type Hand = { move: (pull: number) => void }
/** 右边那几滴. 滚动位置只让这一块重画, 卡片不动 */
function Drops(props: { all: Do[]; hand: Hand; hot: boolean; gone: boolean; run: (x: Do) => void }) {
  const { all, hot, gone } = props, room = wideOf(all.length), [pull, setPull] = useState(LIVE ? 0 : room)
  props.hand.move = setPull
  // 没拉开时什么也看不见, 不画. 长列表里每行都带着一份
  if (pull <= 0) return <ZStack frame={{ width: room, height: D }} />
  return (
    <ZStack alignment="leading" frame={{ width: room, height: D, alignment: 'leading' }}>
      {all.map((x, i) => {
        // 第一滴从卡片里挤出来, 后面的从前一滴里挤出来
        const space = i ? STEP - D + 8 : SPACE, from = i ? SPACE + i * STEP - space : 0, mine = pull - from, t = outOf(mine, space), hide = !!i && (hot || gone), wide = !i && hot && !gone ? Math.max(room, pull) - SPACE : D
        return (
          <ZStack key={x.name} alignment="leading" frame={{ width: space + D, height: TALL, alignment: 'leading' }} offset={{ x: from, y: 0 }} zIndex={all.length - i} opacity={hide ? 0 : 1} scaleEffect={hide ? 0.4 : 1}>
            {t >= 1
              ? <ZStack key="round" offset={{ x: space, y: 0 }} contentShape="capsule" onTapGesture={() => props.run(x)} accessibilityLabel={x.name}><Round fill={x.tint} width={wide} fat={!i && gone ? FAT : 1} /></ZStack>
              : <CustomShape key="drop" value={mine} path={v => drop(v, space)} fill={x.tint} frame={{ width: space + D, height: TALL }} allowsHitTesting={false} />}
            <HStack key="icon" spacing={7} frame={{ width: wide, height: D }} offset={{ x: space - (1 - t) * (space + 8), y: 0 }} scaleEffect={0.4 + 0.6 * t} opacity={clamp(t * 2 - 0.8)} foregroundStyle="white" allowsHitTesting={false}>
              <Image systemName={!i && gone ? 'checkmark' : x.icon} font={gone ? 24 : 19} fontWeight="bold" contentTransition="symbolEffectReplace" />
              {!i && hot && !gone ? <Text font={FONT.text} fontWeight="semibold" lineLimit={1} fixedSize>{x.name}</Text> : null}
            </HStack>
          </ZStack>
        )
      })}
    </ZStack>
  )
}

let last: (() => void) | undefined
/** 把划开的那条合上. 同时只开一条 */
export const shut = () => { const f = last; last = undefined; f?.() }

/** 能左滑的一条. lift 告诉外面它离开原位了, 好让上下的角也变圆 */
export function Swipe(props: { also: Also; lift?: (on: boolean) => void; children?: any }) {
  const { swipe: all, full, contextMenu } = props.also, room = wideOf(all.length)
  const go = useRef<(to: 'card') => void>(() => {}), [open, setOpen] = useState(false), [hot, setHot] = useState(false), [gone, setGone] = useState(false)
  const now = useRef({ hot: false, up: false, off: false }).current, hand = useRef<Hand>({ move: () => {} }).current
  const [close] = useState(() => () => { withAnimation(MOTION.swap(), () => go.current('card')) })
  useEffect(() => () => { if (last === close) last = undefined; props.lift?.(false) }, [])
  if (!all.length) return <VStack spacing={0} contextMenu={contextMenu}>{props.children}</VStack>

  function run(x: Do) {
    if (gone) return
    if (!x.leave) { shut(); close(); x.go(); return }
    withAnimation(MOTION.swallow(), () => setGone(true))
    setTimeout(x.go, 640)
    setTimeout(() => { setGone(false); close() }, 2500)            // 没走成就放回来
  }
  function move(pull: number) {
    hand.move(pull)
    const off = pull >= SPACE + D - 2, up = pull > 2, far = !!full && pull > room + FULL
    if (off !== now.off) { now.off = off; if (off) HapticFeedback.lightImpact() }                // 断开的那一下
    if (up !== now.up) { now.up = up; if (!up) setOpen(false); props.lift?.(up) }
    if (far !== now.hot) { now.hot = far; if (far) HapticFeedback.mediumImpact(); withAnimation(MOTION.swap(), () => setHot(far)) }
  }
  function phase(old: string, next: string, pull: number) {
    if (next === 'interacting' && last !== close) { shut(); last = close }
    if (old === 'interacting' && now.hot) run(all[0])
    if (next === 'idle') setOpen(pull > room / 2)
  }
  return (
    // 不要绑 scrollPosition: 一重画就会自己弹回去
    <ScrollViewReader>{to => { go.current = id => to.scrollTo(id, 'leading'); return <ScrollView axes="horizontal" scrollIndicator="hidden" scrollClipDisabled={LIVE} scrollTargetBehavior="viewAligned" scrollDisabled={gone}
      onScrollGeometryChange={{ of: 'contentOffset.x', onChanged: (_, x) => move(x) }} onScrollPhaseChange={(old, next, c) => phase(old, next, c.geometry.contentOffset.x)}>
      <HStack spacing={0} scrollTargetLayout background={full ? <CustomShape value={gone ? 1 : hot ? STUCK : 0} path={(m, rect) => melt(m, room, rect.width, rect.height)} fill={all[0].tint} allowsHitTesting={false} /> : undefined}>
        <VStack key="card" spacing={0} containerRelativeFrame={{ axes: 'horizontal', count: 1, spacing: 0 }} zIndex={1} contextMenu={contextMenu}
          scaleEffect={gone ? { x: 0.1, y: 0.3, anchor: 'trailing' } : { x: 1, y: 1, anchor: 'trailing' }} blur={gone ? 14 : 0} opacity={gone ? 0 : 1}
          overlay={open && !gone ? <Rectangle fill="rgba(0,0,0,0.001)" onTapGesture={close} /> : undefined}>{props.children}</VStack>
        <Drops key="drops" all={all} hand={hand} hot={hot} gone={gone} run={run} />
      </HStack>
    </ScrollView> }}</ScrollViewReader>
  )
}
