// 我的页最上面: 头像外面三圈小圆点一直在转, 外圈的圆点轮流鼓成各家图标, 跟着环一起走, 把旁边的点挤开, 再缩回圆点.
// 整个环由系统逐帧重画, 每一帧只由时间算出来, 不经过界面更新
import { Capsule, Text, TimelineCanvas, useRef, useState } from 'scripting'
import { iconOf } from '../accounts'
import type { Account } from '../accounts'
import type { Avatar, Mood } from '../avatar'
import { STATE } from '../design'
import { FACE, RING, at } from '../sink'
import { Face } from './Logo'
import { Hero, useSunk } from './Sink'
import type { Sink } from './Sink'

type Ctx = any
const C = RING / 2, TAU = Math.PI * 2
/** 每圈几颗, 从外到里: 半径, 点的半径, 错开半格 */
const N = 24, RINGS = [{ r: 104, dot: 6.6, off: 0 }, { r: 86, dot: 4.8, off: 0.5 }, { r: 69.5, dot: 3.3, off: 0 }]
/** 转一圈几秒; 一家从鼓起来到缩完; 什么时候开始缩, 缩多久; 图标半径; 下一家隔几颗 */
const SPIN = 10, TURN = 1.6, SHRINK = 1.25, BACK = 0.33, LOGO = 31, STEP = 7, FIRST = 0.75
/** 颜色按方位固定, 点转过去就变色. 从右边开始顺时针 */
const HUES = [[0, '#A45FD3'], [0.12, '#8D8FE4'], [0.25, '#74B7F3'], [0.38, '#A9B4C6'], [0.5, '#E2AE93'], [0.64, '#E08A80'], [0.76, '#D2637E'], [0.88, '#BD5DA9'], [1, '#A45FD3']] as const

/** 弹簧: 0 到 1, 冲过头一点再落稳 */
const spring = (t: number, response: number, damping: number) => {
  if (t <= 0) return 0
  const w = TAU / response, d = w * Math.sqrt(1 - damping * damping)
  return 1 - Math.exp(-damping * w * t) * (Math.cos(d * t) + damping * w / d * Math.sin(d * t))
}
const clamp = (v: number) => Math.max(0, Math.min(1, v)), ease = (v: number) => { const x = clamp(v); return x * x * (3 - 2 * x) }

function painter(now: { current: Account[] }) {
  return (ctx: Ctx, _: { width: number; height: number }, time: number) => {
    const all = now.current, list = [...all.filter(a => a.state === 'bad'), ...all.filter(a => a.state === 'ok')]
    // 铺一层看不见的底: 系统按画出来的范围裁画布, 图标探出环外时范围会变, 整个环就会闪偏一下
    ctx.fillStyle = 'rgba(128,128,128,0.005)'; ctx.fillRect(0, 0, RING, RING)
    const spin = time / SPIN * TAU - Math.PI / 2
    // 现在轮到谁, 鼓到多大
    const at = time - FIRST, k = Math.floor(at / TURN), t = at - k * TURN, who = at >= 0 && list.length ? list[k % list.length] : null
    const size = who ? spring(t, 0.42, 0.66) * (1 - ease((t - SHRINK) / BACK)) : 0, seat = (k * STEP + 4) % N
    const angle = spin + seat / N * TAU, ix = C + RINGS[0].r * Math.cos(angle), iy = C + RINGS[0].r * Math.sin(angle), big = RINGS[0].dot + (LOGO - RINGS[0].dot) * size, room = (LOGO + 4) * size
    ctx.beginPath()
    RINGS.forEach((ring, j) => {
      const open = spring(time - 0.1 - (2 - j) * 0.06, 0.7, 0.72), r = ring.r * (0.55 + 0.45 * open), dot = ring.dot * Math.max(0, open)
      if (dot < 0.1) return
      for (let i = 0; i < N; i++) {
        if (who && !j && i === seat) continue
        const a = spin + (i + ring.off) / N * TAU
        let x = C + r * Math.cos(a), y = C + r * Math.sin(a)
        if (room > 0.5) {
          // 挤开: 离得近的被推到图标外面, 远的不动
          const dx = x - ix, dy = y - iy, d = Math.hypot(dx, dy), far = Math.sqrt(Math.sqrt(d ** 4 + (room + dot) ** 4))
          x = ix + dx / d * far; y = iy + dy / d * far
        }
        ctx.moveTo(x + dot, y); ctx.arc(x, y, dot, 0, TAU)
      }
    })
    if (who) { ctx.moveTo(ix + RINGS[0].dot, iy); ctx.arc(ix, iy, RINGS[0].dot, 0, TAU) }
    const g = ctx.createConicGradient(0, C, C)
    HUES.forEach(([p, c]) => g.addColorStop(p, c))
    ctx.fillStyle = g
    ctx.fill()
    if (!who || size < 0.01) return
    const s = big / LOGO
    ctx.save()
    ctx.globalAlpha = clamp(size * 5)
    ctx.translate(ix, iy); ctx.scale(s, s)
    ctx.beginPath(); ctx.arc(0, 0, LOGO, 0, TAU)
    // 画布只画得出文件里的图, 内存里的 UIImage 画不出来
    ctx.save(); ctx.clip(); ctx.drawImage({ filePath: iconOf(who.icon) }, -LOGO, -LOGO, LOGO * 2, LOGO * 2); ctx.restore()
    if (who.state === 'bad') {
      ctx.fillStyle = STATE.warn as string; ctx.beginPath(); ctx.arc(22, -22, 11, 0, TAU); ctx.fill()
      ctx.fillStyle = '#FFFFFF'; ctx.font = { name: 'PingFangSC-Semibold', size: 16 } as any; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('!', 22, -22)
    }
    ctx.restore()
  }
}
/** 登录有变化时只换名单, 不重来, 不然头像会跳一下. 进了账号页就停, 省电. 往下看时点先收进头像, 头像再进灵动岛 */
export function Ring(props: { all: Account[]; avatar: Avatar; mood: Mood; wait: number; paused: boolean; sink: Sink }) {
  const now = useRef(props.all), [draw] = useState(() => painter(now)), s = useSunk(props.sink), off = props.paused || at(s, props.sink.base, props.sink.edge).ring <= 0
  now.current = props.all
  return (
    <Hero sink={props.sink} face={<Face avatar={props.avatar} size={FACE} mood={props.mood} live={!off} />}
      front={props.wait ? <Text font={15} fontWeight="bold" foregroundStyle="white" padding={{ horizontal: 7 }} frame={{ minWidth: 26, height: 26 }} background={<Capsule fill="systemRed" />} offset={{ x: 38, y: -38 }}>{String(props.wait)}</Text> : undefined}>
      <TimelineCanvas opaque={false} paused={off} draw={draw} frame={{ width: RING, height: RING }} />
    </Hero>
  )
}
