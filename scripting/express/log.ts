// 排查记录: 按时间记下问了哪个接口、平台怎么回的、官方页面跳去了哪里. 只存在本机, 用户自己导出才会离开手机
// 单号、手机号、码、Cookie 的值都不记: 网址只留网站和路径, 长数字和长串一律换成 *
import { Script } from 'scripting'
import { Shared } from './shared'

// 小组件是另一个进程, 和 App 写同一份会互相盖掉, 所以各记各的, 导出时按时间合起来
const APP = 'express.events', WIDGET = 'express.events.widget', MAX = 400
type Line = [number, string, string]              // 时间, 哪里跑的, 内容

export const hide = (text: string) => text
  .replace(/https?:\/\/[^\s"'，。]+/g, place)
  .replace(/\d{2,}[*＊•]+\d*/g, '*')
  .replace(/(?=[A-Za-z0-9_%+=-]*\d)[A-Za-z0-9_%+=-]{16,}/g, '*')
  .replace(/[A-Za-z]{0,4}\d{5,}/g, '*')
/** 网址里问号后面可能有登录信息, 不要 */
export function place(url: string): string {
  const m = url.match(/^(https?):\/\/([^/?#:]+)[^/?#]*([^?#]*)/i)
  return m ? m[2] + m[3].split('/').map(p => /\d{5,}/.test(p) || p.length > 40 ? '*' : p).join('/') : url.split(':')[0] + ':'
}
export function log(text: string) {
  const key = Script.env === 'widget' ? WIDGET : APP, all = Shared.get<Line[]>(key) ?? []
  Shared.set(key, [...all, [Date.now(), Script.env ?? '', hide(text).replace(/\s+/g, ' ').slice(0, 300)]].slice(-MAX))
}
/** 小组件去联网前记一下, 回来就清掉. 下次开头还在, 说明上次查到一半被系统停掉了 */
const DRAW = 'express.draw.'
export const MB = () => `用了 ${Math.round((Device.processMemoryUsage ?? 0) / 1048576)} MB, 还剩 ${Math.round(Device.availableMemory / 1048576)} MB`
export function drawing(slot: string) {
  const key = DRAW + slot, now = Date.now(), old = Shared.get<[number, string] | null>(key)
  // 不到一分钟的可能是另一个同样的小组件正在查
  let over = false               // 等不及先画了, 后面才轮到的不再记
  const killed = !!old && now - old[0] > 60_000
  if (old && killed) { log(`小组件 ${slot} 在 ${time(old[0])} 查包裹时被停掉, ${old[1]}`); Shared.set(key, null) }
  return { killed, ask: (who = '') => { if (!over) Shared.set(key, [now, `${who ? `正在查${who}, ` : ''}${MB()}`]) }, back: () => { over = true; Shared.set(key, null) }, drew: (what: string) => log(`小组件 ${slot} ${what}, ${MB()}`) }
}
/** 记官方页面的跳转. 同一个地方只记前三次, 免得来回跳把前面的挤掉, 关掉时再写共跳了几次 */
export function trail(name: string) {
  const seen = new Map<string, number>()
  log(`${name} 打开`)
  return {
    go(url: string) {
      if (!/^https?:/i.test(url)) { if (!/^(about|data|blob):/i.test(url)) log(`${name} 想跳去 App ${place(url)}`); return }
      const at = place(url), n = (seen.get(at) ?? 0) + 1
      seen.set(at, n)
      if (n <= 3) log(`${name} → ${at}`)
    },
    end(last: string | null) {
      const often = [...seen].filter(([, n]) => n > 3).map(([at, n]) => `${at} ${n} 次`)
      log(`${name} 关掉, 停在 ${last ? place(last) : '没有网页'}${often.length ? `, 反复跳: ${often.join(' ')}` : ''}`)
    },
  }
}
const time = (t: number) => { const d = new Date(t), p = (n: number) => String(n).padStart(2, '0'); return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` }
export const logText = () => [APP, WIDGET].flatMap(k => Shared.get<Line[]>(k) ?? []).sort((a, b) => a[0] - b[0]).map(([t, env, text]) => `${time(t)} ${env === 'index' || !env ? '' : `[${env}] `}${text}`).join('\n') || '还没有记录'
