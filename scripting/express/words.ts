// 界面上的说法: 平台给的时间、名字换成好读的
import { timeMs } from './parcels'

const two = (n: number) => String(n).padStart(2, '0')
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
/** 今天、昨天、明天、一周内的说周几, 再远写日期 */
export function dayOf(t: number, now = new Date()): string {
  const d = new Date(t), n = Math.round((midnight(d) - midnight(now)) / 86400_000)
  return n === 0 ? '今天' : n === -1 ? '昨天' : n === 1 ? '明天' : n === 2 ? '后天' : n > 2 && n < 7 ? WEEK[d.getDay()] : `${d.getMonth() + 1}-${d.getDate()}`
}
export const clockOf = (t: number) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}` }
/** 物流里的时间: 今天 08:12. 认不出来就照原样 */
export function momentOf(s: string, now = new Date()): string {
  const t = timeMs(s)
  return t ? `${dayOf(t, now)} ${clockOf(t)}` : s
}
export function agoOf(t: number, now = Date.now()): string {
  const m = Math.floor((now - t) / 60_000)
  return m < 1 ? '刚刚更新' : m < 60 ? `${m} 分钟前更新` : m < 24 * 60 ? `${Math.floor(m / 60)} 小时前更新` : `${dayOf(t, new Date(now))}更新`
}

const HOURS = /(\d{1,2}[:：]\d{2})(?::\d{2})?(?:\s*[-~～—至到]+\s*(\d{1,2}[:：]\d{2}))?\s*(之前|前|左右)?/
/** 预计送达拆成哪天和几点. 各家写法不一样, 认不出哪天的整句照写 */
export function arrive(eta: string | undefined, now = new Date()): { day?: string; hours?: string } {
  if (!eta) return {}
  const text = eta.replace(/\s+/g, ' ').replace(/ ?([年月日]) ?/g, '$1').trim()
  // 「09:00-15:00」里的 00-15、「2-3天」都不是日期
  const full = text.replace(/\d{1,2}[:：]\d{2}(?::\d{2})?/g, ' ').match(/(?:(\d{4})[-/.年])?(\d{1,2})(?:[-/.]|月)(\d{1,2})日?(?![\d天小个日内])/), word = text.match(/今[天日晚]|明[天日晚]|后天|(?:周|星期)[一二三四五六日天]/)?.[0]
  let day: string | undefined
  if (full) {
    const month = Number(full[2]) - 1, date = Number(full[3]), at = new Date(full[1] ? Number(full[1]) : now.getFullYear(), month, date)
    // 年底看到的 1 月是明年的
    if (!full[1] && midnight(now) - at.getTime() > 180 * 86400_000) at.setFullYear(at.getFullYear() + 1)
    day = dayOf(at.getTime(), now)
  } else if (word) day = word.replace(/^今.$/, '今天').replace(/^明.$/, '明天').replace('星期', '周').replace('周天', '周日')
  if (!day) return { day: text.replace(/^预计/, '').replace(/(送达|送到|到达)$/, '').trim() || undefined }
  const h = text.replace(full?.[0] ?? '', ' ').match(HOURS), clean = (v?: string) => v?.replace('：', ':')
  // 只给了日期的, 有的平台会补成零点
  if (!h || (!h[2] && /^(0?0:00|23:59)$/.test(clean(h[1])!))) return { day }
  return { day, hours: `${clean(h[1])}${h[2] ? `-${clean(h[2])}` : ''}${h[3] === '左右' ? ' 左右' : h[3] ? ' 前' : ''}` }
}

/** 营业时间只有一段时, 说现在开没开门. 分几段的照原样 */
export function openNow(hours: string | undefined, now = new Date()): { text: string; shut: boolean } | null {
  if (!hours) return null
  const all = [...hours.matchAll(/(\d{1,2})[:：](\d{2})\s*[-~～—至到]+\s*(\d{1,2})[:：](\d{2})/g)]
  if (all.length !== 1) return { text: hours, shut: false }
  const [, a, b, c, d] = all[0].map(Number), from = a * 60 + b, to = c * 60 + d, at = now.getHours() * 60 + now.getMinutes()
  if (from === 0 && to >= 23 * 60 + 59) return { text: '24 小时', shut: false }
  if (to <= from) return { text: hours, shut: false }
  return at >= from && at < to ? { text: `营业到 ${c}:${two(d)}`, shut: false } : { text: `关门了，${a}:${two(b)} 开门`, shut: true }
}

/** 去掉商品名里【】的宣传. 整个名字都在括号里的不动 */
export const plain = (title: string) => title.replace(/【[^】]*】/g, '').trim() || title
/** 去掉物流后面「如遇问题请致电【客服热线：95311】」. 详情页照原文 */
export const noHotline = (text: string) => text.replace(/[，,；;\s]?[^，,。；;【】[\]()（）\s]*[【[(（]?客服(热线|电话)[：:\s]*[\d-]+[】\])）]?/g, '').trim() || text
/** 预计送达不一定准, 只当小字写 */
export const guessOf = (eta?: string) => { const { day, hours } = arrive(eta); return day ? `预计${[day, hours].filter(Boolean).join(' ')}` : '' }
