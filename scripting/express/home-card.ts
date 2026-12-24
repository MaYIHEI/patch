// 首页卡片接入文件 v1 —— 把这个文件原样复制到你的脚本里, 读到数据后调用 publish(...)
// 你只交数据, 四种尺寸、深浅色、图形、提醒都由首页画. 说明见 接入格式.md
// 约定: 以后只会增加可选字段, 已有字段的意思不变, 接过的脚本不用跟着改

import { Script } from 'scripting'

/** 数字: value 是现在的数; 日子用 until (到那天还有几天) 或 since (从那天起过了几天), 毫秒, 首页每天自己算 */
export type CardNumber = {
  value?: number | string
  until?: number
  since?: number
  unit?: string                      // 元 / 步 / 度; 流量用 B KB MB GB, 首页会自己换算
  name?: string                      // 这个数是什么: 话费
  low?: number                       // 低于多少要提醒
}

/** 额度: 有 left 和 total 画剩余比例; 不限量的只写 used */
export type CardQuota = {
  name: string
  unit: string                       // B KB MB GB / 分钟 / 次 / %
  left?: number
  total?: number
  used?: number
  resetAt?: number                   // 哪天重置, 毫秒
  daily?: (number | null)[]          // 每天用了多少, 旧的在前, 最后一项是今天, 没记录写 null. 有它首页才能预测哪天用完
}

/** 走势: use = 每天的量 (用电、步数), 画柱; level = 每次的读数 (金价、体重), 画线 */
export type CardSeries = { name: string; kind: 'use' | 'level'; values: (number | null)[]; unit?: string }

/** 列表里的一行: 快递、公交、日程、服务器 */
export type CardRow = { title: string; sub?: string; t?: number; state?: 'ok' | 'warn' | 'bad'; url?: string }

export type CardItem = {
  id: string                         // 固定不变的编号, 别用手机号这类隐私
  name?: string                      // 主号 / 家里; 只有一条时可以不写
  group?: string                     // 小字: 电信 / 某套餐
  t?: number                         // 这条数据的读取时间, 毫秒
  err?: string                       // 最近一次没读到的原因; 旧数据照常写
  expireAt?: number                  // 哪天到期 (会员、套餐), 毫秒
  number?: CardNumber
  quotas?: CardQuota[]               // 第一条最重要
  series?: CardSeries
  list?: CardRow[]
  text?: string
  info?: [string, string][]          // 详情里的其他明细
  // 下面三项可选: 首页自己判断不了时才写, 比如「2 件到驿站了」
  status?: string                    // 结论, 8 个字以内
  note?: string                      // 一句话解释
  level?: 'ok' | 'warn' | 'bad'      // warn / bad 会进首页的「给你的提醒」
}

export type Card = {
  id: string                         // 作者名.组件名, 小写英文数字和横线, 定了就别改: mayihei.sanwang
  title: string                      // 话费流量
  icon: string                       // SF Symbol 名
  color: CardColor
  look?: CardLook                    // 推荐样式, 添加时默认停在它上面, 用户可以换. 要有对应的数据: ring bars 要 quotas, trend 要 series 或 daily
  refresh?: number                   // 超过多少分钟首页可以在后台叫你的脚本重查, 最少 15. 先做好 home=refresh 再写
  items: CardItem[]                  // 没有账号时写空数组
}
export const CARD_LOOKS = ['number', 'ring', 'bars', 'trend', 'list', 'text'] as const
export type CardLook = typeof CARD_LOOKS[number]
export const CARD_COLORS = ['systemRed', 'systemOrange', 'systemYellow', 'systemGreen', 'systemMint', 'systemTeal', 'systemCyan', 'systemBlue', 'systemIndigo', 'systemPurple', 'systemPink', 'systemBrown', 'systemGray'] as const
export type CardColor = typeof CARD_COLORS[number]

const shared = Storage as unknown as { get<T>(k: string, o: { shared: boolean }): T | null; set(k: string, v: unknown, o: { shared: boolean }): void }
const SHARED = { shared: true }
export const CARD_INDEX = 'home.cards'                       // 公共登记表: 有哪些卡
export const cardKey = (id: string) => `home.card/${id}`     // 每张卡的数据

const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
const isMs = (v: unknown) => isNum(v) && (v as number) > 1e12

/** 找出写错的地方, 没有错就是空数组 */
export function checkCard(c: Card): string[] {
  const bad: string[] = []
  const need = (ok: unknown, msg: string) => { if (!ok) bad.push(msg) }
  need(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(c.id), 'id 要写成「作者名.组件名」, 只用小写英文、数字和横线')
  need(c.title, '缺 title')
  need(c.icon, '缺 icon')
  need(CARD_COLORS.includes(c.color), `color 只能是: ${CARD_COLORS.join(' ')}`)
  need(c.look === undefined || CARD_LOOKS.includes(c.look), `look 只能是: ${CARD_LOOKS.join(' ')}`)
  need(c.refresh === undefined || (isNum(c.refresh) && c.refresh >= 15), 'refresh 最少 15 分钟')
  need(Array.isArray(c.items), 'items 要是数组')
  if (!Array.isArray(c.items)) return bad
  need(c.items.length <= 20, 'items 最多 20 条')
  need(new Set(c.items.map(x => x.id)).size === c.items.length, 'items 里的 id 重复了')
  for (const x of c.items) {
    const at = `「${x.name ?? x.id}」`
    need(x.id, `${at}缺 id`)
    need(x.err || x.status || x.number || x.quotas?.length || x.series || x.list || x.text, `${at}没有内容: number quotas series list text 至少写一个`)
    for (const [k, v] of [['t', x.t], ['expireAt', x.expireAt], ['number.until', x.number?.until], ['number.since', x.number?.since]] as const) need(v === undefined || isMs(v), `${at}${k} 要写毫秒时间`)
    if (x.number) need(x.number.value !== undefined || x.number.until || x.number.since, `${at}number 要有 value、until 或 since`)
    for (const q of x.quotas ?? []) {
      need(q.name && q.unit, `${at}额度要有 name 和 unit`)
      need((isNum(q.left) && isNum(q.total)) || isNum(q.used), `${at}额度「${q.name}」要写 left 和 total, 不限量的写 used`)
      need(q.resetAt === undefined || isMs(q.resetAt), `${at}额度「${q.name}」的 resetAt 要写毫秒时间`)
    }
    if (x.series) need(x.series.name && (x.series.kind === 'use' || x.series.kind === 'level') && Array.isArray(x.series.values), `${at}series 要有 name、kind (use / level) 和 values`)
    for (const r of x.list ?? []) need(r.title, `${at}列表里有一行缺 title`)
  }
  need(JSON.stringify(c).length <= 64_000, '内容太多, 最多约 6 万字')
  const words = JSON.stringify(c, (_, v) => typeof v === 'number' ? 0 : v)      // 只查文字, 字节数也可能刚好 11 位
  need(!/(^|\D)1[3-9]\d{9}(\D|$)/.test(words), '里面像是有完整手机号, 公共区所有脚本都能读, 请只写备注或尾号')
  return bad
}

/** 把卡片数据交给首页. 写错会抛出错误, 说明错在哪. 别放 Cookie、密钥、订阅链接: 公共区所有脚本都能读 */
export function publish(card: Card): void {
  const bad = checkCard(card)
  if (bad.length) throw new Error(`首页卡片没写进去:\n${bad.join('\n')}`)
  shared.set(cardKey(card.id), { v: 1, script: Script.name, t: Date.now(), ...card }, SHARED)
  const all = shared.get<string[]>(CARD_INDEX, SHARED) ?? []
  if (!all.includes(card.id)) shared.set(CARD_INDEX, [...all, card.id], SHARED)
}

/** 首页在后台叫你重查时为 true: 查完 publish, 然后 Script.exit(), 别打开界面 */
export const calledByHome = () => Script.queryParameters?.home === 'refresh'
