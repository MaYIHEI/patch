// 桌面小组件用的每一件: 走到哪、最近三条物流、从哪到哪. 只存在脚本自己的存储里, 不进首页公共区
import { signOf } from './brand'
import { Script } from 'scripting'
import { dyState } from './douyin'
import { fcState } from './fengchao'
import { statsOf } from './history'
import { STAGES, keyOf, stage, timeMs } from './parcels'
import type { Item } from './parcels'
import { log } from './log'
import { fitPic } from './look'
import { cityIn, cityNamed, citiesOf, nextSite, noGuess, siteIn, siteName } from './route'
import type { Spot } from './route'
import { sfState } from './sf'
import { SHOP_IDS, refused, seenTrace, shopState } from './shops'
import { stationName, stationOf } from './stations'
import { loginState } from './taobao'
import { noHotline, plain } from './words'

/** 0 待取 1 派送中 2 运输中 3 待发货 */
export const PARTS = ['待取', '派送中', '运输中', '待发货']
export type Tile = {
  id: string; part: number; name: string; company: string; tail?: string; pic?: string
  head: string                 // 最大的字: 取件码, 或者走到哪了
  mini?: string                // 窄的地方放不下时用的大字
  place: string                // 驿站, 或者最新到的地方
  code?: string; sms?: boolean; hours?: string
  t?: number                   // 待取是到站时间, 在路上是最新一条物流的时间
  from?: string; to?: string; far: number
  steps: { text: string; t?: number }[]
  way?: { name: string; address: string }[]          // 经过的城市, 路线图用
  route?: { path: Spot[]; end?: Spot }               // 只有示例里有
}
export type Done = { name: string; place: string; t?: number; pic?: string }
export type Tiles = { list: Tile[]; done: Done[]; month: number; relogin: number }

const short = (city: string) => city.replace(/市$/, '')
/** 在路上的件现在在哪. 只说已经发生的, 不用预计时间 */
export function whereOf(x: Item): { head: string; mini?: string; place: string; from?: string; to?: string; t?: number; steps: { text: string; t?: number }[] } {
  const all = x.steps?.length ? x.steps : seenTrace(x)?.steps ?? [], cities = citiesOf(all).map(c => short(c.name)), at = stage(x), text = all[0]?.text ?? x.last ?? ''
  const said = noGuess(text), reach = /到达|抵达|到了|已到/.test(said), here = siteIn(said), next = nextSite(said), status = x.status || STAGES[at - 1]
  // 写了地方却认不出城市的, 多半是县级市, 不能当成还在上一个城市
  const city = short(all[0]?.city || cityIn(text) || cityNamed(here)) || (!here && /到达|抵达|离开|发出/.test(text) ? cities[cities.length - 1] : '')
  // 只看最新这一条: 写了哪个点就说「城市 + 点」. 列表和小组件常常没有前面几条, 靠前面的判断会和详情页说得不一样
  const now = here ? siteName(here, city) : { full: city, slim: city }, go = next && siteName(next), say = (verb: string, x: { full: string; slim: string }) => [verb + x.full, verb + x.slim]
  const [head, mini] = at === 1 ? ['等发货'] : at === 4 ? ['派送中'] : city && /途[经径]/.test(said) ? [`途经${city}`] : now.full && reach ? say('到了', now) : go ? say('发往', go)
    : now.full && /离开|发出|发往|发车/.test(said) ? say('离开', now) : !city ? [status] : /收件|揽收|揽件/.test(said) ? [`${city}已收件`] : [`在${cityNamed(here) ? now.full : city}`]
  const place = at === 1 ? x.company : at === 4 ? all.map(s => siteIn(s.text)).find(Boolean) : head.startsWith('发往') ? now.full ? `从${now.full}出发` : !head.endsWith(short(next)) && next : head.endsWith(here) ? here && x.company : here
  return {
    head, mini: mini === head ? undefined : mini, place: place || (head === status ? x.company : status),
    // 只经过一个城市时, 不知道是不是从那里发出的
    from: x.ends?.from || (cities.length > 1 || head.endsWith('已收件') ? cities[0] : undefined), to: x.ends?.to, t: timeMs(all[0]?.time ?? x.time),
    steps: all.slice(0, 3).map(s => ({ text: noHotline(s.text).replace(/(1[3-9]\d)\d{4}(\d{4})(?!\d)/g, '$1****$2'), t: timeMs(s.time) })),
  }
}

const FAR = [1, 2, 6, 10]          // 小车画在十二分之几. 只表示走到第几步, 不是公里数
const nameOf = (x: Item) => x.note || plain(x.title)
const picFor = (x: Item) => x.pic ?? x.logo ?? signOf(x)
function tileOf(x: Item): Tile {
  const w = whereOf(x), at = stage(x), base = { id: keyOf(x) || `sms:${x.code}`, name: x.from === 'sms' ? '短信里的件' : nameOf(x), company: x.company, tail: x.no ? x.no.slice(-4) : undefined, pic: picFor(x), steps: w.steps }
  if (x.group === 'pickup') return {
    ...base, part: 0, head: x.code || '没给取件码', place: x.station ? stationName(x.station) : x.company, code: x.code, sms: x.from === 'sms' || undefined,
    hours: x.hours ?? (x.station ? stationOf(x.station).hours : undefined), t: timeMs(x.time), far: 12,
  }
  return { ...base, part: at === 4 ? 1 : at === 1 ? 3 : 2, head: w.head, mini: w.mini, place: w.place, t: w.t, from: w.from, to: w.to, far: FAR[at - 1] ?? 6, way: at > 1 ? citiesOf(x.steps?.length ? x.steps : seenTrace(x)?.steps ?? []) : undefined }
}

export function tilesOf(all: Item[]): Tiles {
  // 待取的放得最久的在前, 在路上的刚有动静的在前
  const at = (x: Tile) => x.t ?? (x.steps.length ? Infinity : 0)          // 列表刚换了文字、还没单独问到时间的, 就是最新的
  const list = all.filter(x => x.group !== 'done').map(tileOf).sort((a, b) => a.part - b.part || (a.part ? at(b) - at(a) : (a.t ?? Infinity) - (b.t ?? Infinity)) || 0)
  const ended = (x: Item) => x.pickedAt ?? timeMs(x.time || x.ordered) ?? 0
  return {
    list, month: statsOf(stationName).month, relogin: [loginState(), dyState(), sfState(), fcState(), ...SHOP_IDS.map(id => refused(id) ? 'expired' : shopState(id))].filter(s => s === 'expired').length,
    done: all.filter(x => x.group === 'done').sort((a, b) => ended(b) - ended(a)).slice(0, 8).map(x => ({ name: nameOf(x), place: x.station ? stationName(x.station) : x.status, t: ended(x) || undefined, pic: picFor(x) })),
  }
}

// 小组件内存小, 又等不了网络, 所以图先缩小存在本机. 存文件会弹出「读写文件」的权限, 所以放在 Storage 里
// 2 是列表里的小图, 4 是「大片」用的大图, 只存最前面几件. 名字对不上的旧图会当成不用的删掉
const HUGE = 'express.huge', PIC = 'express.pic.', SMALL = 400, BIG = 900, BIGS = 8
/** 只认路径. 同一张图每次给的服务器名和问号后面的签名会变, 算进去就会删了旧的又等新的 */
const picKey = (url: string, big = false) => `${PIC}${big ? 4 : 2}.` + url.replace(/^https?:\/\/[^/]+|[?#].*$/g, '').replace(/[^\w]/g, '').slice(-80)
// 小组件一次要画几段, 同一张图只解一次, 省内存
const drawn = new Map<string, UIImage>()
// small: 60 以下的小图, 小组件里先缩到够用, 超大号一面有十几张
function saved(key: string, small = false): UIImage | null {
  const name = small ? `${key} small` : key, had = drawn.get(name)
  if (had) return had
  const d = Storage.getData(key), full = d ? UIImage.fromData(d) : null
  if (!full || Script.env !== 'widget') return full
  const img = small ? fitPic(full, 190 / Math.min(full.width, full.height)) : full
  drawn.set(name, img)
  return img
}
export const picOf = (url?: string, big = false, small = false) => url ? (big ? saved(picKey(url, true)) : null) ?? saved(picKey(url), small) : null
/** 平台给的多半是缩略图, 换成大图的地址 */
export const bigUrl = (url: string) => /360buyimg\.com/.test(url) ? url.replace(/\/(s\d+x\d+_)?jfs\//, `/s${BIG}x${BIG}_jfs/`).replace(/(\.(?:jpe?g|png|webp|gif))!.*$/i, '$1')
  : /alicdn\.com|taobaocdn\.com/.test(url) ? url.replace(/(\.(?:jpe?g|png|webp|gif))_.*$/i, '$1')
  : /pddpic\.com|yangkeduo\.com/.test(url) ? url.replace(/\?image(Mogr|View)2.*$/i, '')
  : /vmallres\.com/.test(url) ? url.replace('/428_428_', '/800_800_') : url
const fetched = (url: string) => UIImage.fromURL(url).catch(() => null)
type Pics = Pick<Tiles, 'list' | 'done'>
/** 要用到的图. 不用了的顺手删掉. 小组件不删: 它手里的列表可能是旧的, 会把 App 刚下好的新图删掉 */
function wanted({ list, done }: Pics) {
  const some = (xs: { pic?: string }[]) => [...new Set(xs.map(x => x.pic).filter((u): u is string => /^https?:/.test(u ?? '')))]
  const urls = some([...list.slice(0, 24), ...done]), bigs = some(list.slice(0, BIGS)), keep = new Set([...urls.map(u => picKey(u)), ...bigs.map(u => picKey(u, true))])
  if (/^(index|home_screen)$/.test(Script.env ?? '')) for (const key of Storage.keys()) if (key.startsWith(PIC) && !keep.has(key)) Storage.remove(key)
  return { urls, bigs }
}
/** 缩小了存下来 */
function shrink(img: UIImage, key: string, side: number) {
  const data = fitPic(img, side / Math.min(img.width, img.height)).toJPEGData(0.8)
  if (data) Storage.setData(key, data)
}
/** 还缺几张小图 */
export const lackPics = (tiles: Pics) => wanted(tiles).urls.filter(u => !Storage.contains(picKey(u))).length
/** 小组件自己补图. 它的内存只有 30MB 左右, 用超了会被系统关掉, 所以一张张来, 解开以后占不到剩下的三分之一、还剩 8MB 画图才解. 解过的图不会马上放掉,
 * 所以一轮最多补三张, 还要留够画小组件用的, 剩下的下次再补. 先补小图, 再补大图. 真机上还没查就只剩 13MB, 小图留 9MB 就下 */
export async function keepPicsSmall(tiles: Pics, round: { tried: Set<string>; left: number }): Promise<void> {
  const { urls, bigs } = wanted(tiles), before = lackPics(tiles)
  const skip = Storage.get<string[]>(HUGE) ?? []          // 大图太大解不开的, 不再下
  let low = false, huge = 0, large = 0          // large: 去下过的大图
  for (const [url, key, side] of [...urls.map(u => [u, picKey(u), SMALL] as const), ...bigs.map(u => [bigUrl(u), picKey(u, true), BIG] as const)]) {
    if (!/^https:/.test(url) || Storage.contains(key) || round.tried.has(key) || skip.includes(key)) continue
    if (!round.left) break
    if (Device.availableMemory < (side === BIG ? 14e6 : 9e6)) { low = side === SMALL; break }
    round.tried.add(key)
    if (side === BIG) large++
    const img = await Promise.race([fetched(url), new Promise<null>(ok => { setTimeout(() => ok(null), 4000) })])
    try {
      if (!img) continue
      const free = Device.availableMemory
      if (img.width * img.height * 4 < Math.min(free / 3, free - 8e6)) { round.left--; shrink(img, key, side) } else if (side === SMALL) huge++; else { skip.push(key); Storage.set(HUGE, skip.slice(-50)) }
    } catch (e) { console.error(e) }
  }
  if (before || large) log(`小组件补图: 缺 ${before} 张, 补完还缺 ${lackPics(tiles)} 张, 还剩 ${Math.round(Device.availableMemory / 1048576)} MB${low ? ', 内存不够先停' : ''}${huge ? `, ${huge} 张太大没解` : ''}${large ? `, 下了 ${large} 张大图` : ''}`)
}
/** 补上没存过的. 返回有没有新的 */
export async function keepPics(tiles: Pics): Promise<boolean> {
  const { urls, bigs } = wanted(tiles)
  const got = await Promise.all(urls.map(async url => {
    const want = [[picKey(url), SMALL], ...(bigs.includes(url) ? [[picKey(url, true), BIG]] : [])].filter(([key]) => !Storage.contains(key as string)) as [string, number][]
    if (!want.length) return false
    try {
      const large = bigUrl(url), img = (large !== url && bigs.includes(url) ? await fetched(large) : null) ?? await fetched(url)
      if (!img) return false
      for (const [key, side] of want) shrink(img, key, side)
      return true
    } catch (e) { console.error(e); return false }
  }))
  return got.some(Boolean)
}
