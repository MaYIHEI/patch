// 排查记录: 按时间记下问了哪个接口、平台怎么回的、官方页面跳去了哪里. 只存在本机, 用户自己导出才会离开手机
// 单号、手机号、码、Cookie 的值都不记: 网址只留网站和路径, 长数字和长串一律换成 *
import { Script } from 'scripting'

const KEY = 'express.events', MAX = 400
type Line = [number, string, string]              // 时间, 哪里跑的, 内容
const AppStorage = Storage as unknown as { get<T>(k: string): T | null; set(k: string, v: unknown): void }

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
  const all = AppStorage.get<Line[]>(KEY) ?? []
  AppStorage.set(KEY, [...all, [Date.now(), Script.env ?? '', hide(text).replace(/\s+/g, ' ').slice(0, 300)]].slice(-MAX))
}
/** 小组件画到哪一步. 画完就删, 下次开头还在, 说明上次被系统停掉了 */
const DRAW = 'express.draw.', MB = () => `用了 ${Math.round((Device.processMemoryUsage ?? 0) / 1048576)} MB, 还剩 ${Math.round(Device.availableMemory / 1048576)} MB`
export function drawing(slot: string) {
  const key = DRAW + slot, old = AppStorage.get<[number, string]>(key)
  // 不到一分钟的可能是另一个同样的小组件正在画
  if (old && Date.now() - old[0] > 60_000) log(`小组件 ${slot} 在 ${time(old[0])} 没画完, 停在: ${old[1]}`)
  return { at: (step: string) => AppStorage.set(key, [Date.now(), `${step}, ${MB()}`]), done: () => Storage.remove(key) }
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
export const logText = () => (AppStorage.get<Line[]>(KEY) ?? []).map(([t, env, text]) => `${time(t)} ${env === 'index' || !env ? '' : `[${env}] `}${text}`).join('\n') || '还没有记录'
