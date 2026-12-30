// 设计规范: 颜色、字号、间距、动画都从这里取, 新样式不要自己写数字.

/** 状态色. 只表示好坏, 不拿来装饰 */
export const STATE = { ok: 'systemGreen', warn: 'systemOrange', bad: 'systemRed' } as const

/** 每张卡一个主色, 只用在图形和小标签. 浅色模式下这几种写成字看不清, 用深一号的 */
const INK: Record<string, string> = { systemYellow: '#8F5F00', systemOrange: '#B84300', systemGreen: '#1E7A36', systemMint: '#0B756F', systemTeal: '#00728A', systemCyan: '#0069A0' }
export const ink = (c: string): any => INK[c] ? { light: INK[c], dark: c } : c

export const FONT = {
  tag: 11,          // 右上角小字
  note: 12,         // 说明
  label: 13,        // 卡名、明细
  text: 15,         // 列表和正文
  title: 17,        // 结论
  big: 20,          // 宽卡大卡的结论
  num: { s: 40, t: 48, w: 56, l: 84 },     // 大数字样式的主数字, 圆体
}
export const GAP = 12             // 卡片之间
export const PAD = 14             // 卡片内边距
export const RADIUS = 24          // 卡片圆角

/** 六种动作, 各有各的节奏, 都能被打断 */
export const MOTION = {
  move: () => Animation.smooth({ duration: 0.35 }),                  // 收走、展开、跳到某一段. 不回弹
  swap: () => Animation.spring({ duration: 0.45, bounce: 0.12 }),     // 换样式、翻样式
  swallow: () => Animation.spring({ duration: 0.42, bounce: 0.16 }),   // 左滑到底, 卡片被吸进去
  wobble: () => Animation.spring({ duration: 0.5, bounce: 0.55 }),    // 水滴断开, 弹一下
  draw: () => Animation.spring({ duration: 0.9, bounce: 0.1 }),       // 图形从零画出来, 只在换样式时出现
  fade: () => Animation.smooth({ duration: 0.25 }),                   // 文字淡入淡出
}
