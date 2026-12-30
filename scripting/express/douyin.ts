// 抖音商城: 抖音、极速版、头条这些 App 共用一套订单
// - 登录: 用户在抖音官方的登录页里自己收验证码. 页面在 components/SiteLogin.tsx 里跟着走
// - 订单先问抖音商城现在用的接口, 没给再问官方订单网页用的那个. 运单号、整条物流和订单详情只有后一套有
// - 只带登录 Cookie, 不带签名, 不写设备编号. 平台不给就停, 不绕
// - 登录只存 Keychain, 只发给抖音自家的订单接口. 收货人不存
import { fetch } from 'scripting'
import { askOnce, directReport, forgetDirect } from './direct'
import { log } from './log'
import { sfCovers, sfParcels, sfTrace } from './sf'
import { catchUp, groupBy, jdTime, keepOpened } from './shops'
import { ParcelError, UA, cachedParcels, etaIn, keepNames, loadTrace, loginState, noEta, telIn, webImage } from './taobao'
import { briefOrder } from './order'
import type { OrderInfo } from './order'
import type { Parcel, Step, Trace } from './taobao'

const KEY = 'express.dy'              // Keychain 存登录, Storage 存订单
const NAMES_KEY = 'express.names.dy'
const TTL = 30 * 60_000
const HOME = 'https://www.douyin.com/', H5 = 'https://haohuo.jinritemai.com/'
const AppStorage = Storage as unknown as { get<T>(k: string): T | null; set(k: string, v: unknown): void; remove(k: string): void }
type Cookies = { name: string; value: string; domain: string }[]
type Login = { cookie: string; state: 'ok' | 'expired'; since: number }
/** 单独问到的运单号和物流 */
type Way = { t: number; no: string; company?: string; steps: Step[]; signed: boolean; code?: string; station?: string; eta?: string }
/** part: 「全部」还没翻完就断了, 下次打开接着查, 不等半小时 */
type Orders = { t: number; items: Parcel[]; ways: Record<string, Way>; shape: string; part?: boolean }

const readLogin = (): Login | null => { const raw = Keychain.get(KEY); return raw ? JSON.parse(raw) as Login : null }
const saveLogin = (x: Login) => { if (!Keychain.set(KEY, JSON.stringify(x))) throw new ParcelError('net', '登录信息没能存进钥匙串') }
export const dyState = () => readLogin()?.state ?? 'none'
export function dyLogout() { Keychain.remove(KEY); AppStorage.remove(KEY); forgetDirect('dy') }
const orders = () => AppStorage.get<Orders>(KEY)
export const dyAt = () => orders()?.t ?? 0

const s = (v: unknown) => typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : ''
const arr = (v: any): any[] => Array.isArray(v) ? v : []
/** 订单号有 19 位, 当数字读会变样. 引号里面的不动 */
export const parse = (text: string) => JSON.parse(text.replace(/"[^"\\]*(?:\\.[^"\\]*)*"|-?\d[\d.eE+-]*/g, m => /^\d{16,}$/.test(m) ? `"${m}"` : m))

// ── 接口 ────────────────────────────────────────────────
type Got = { data: any; login?: boolean; cut?: boolean }          // login: 平台说没登录. cut: 没读全
async function ask(cookie: string, name: string, url: string, referer: string, body?: object, one = false): Promise<Got> {
  let login = false
  const data = await askOnce(`dy:${name}`, async () => {
    const res = await fetch(url, { method: body ? 'POST' : 'GET', timeout: 15, headers: { 'User-Agent': UA, Referer: referer, Cookie: cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) } as any)
    const fresh = (res.cookies ?? []).map((c: any) => s(c?.name)).filter((n: string) => /^(sessionid|sid_guard|sid_tt)/.test(n))
    if (fresh.length) log(`抖音: ${name} 给了新的登录 ${fresh.join(' ')}`)          // 先只看它会不会自动续, 只记名字
    let r: any = null
    try { r = parse(await res.text()) } catch { /* 不是数据就是没给 */ }
    const code = s(r?.status_code) || s(r?.code) || s(r?.st), msg = s(r?.status_msg) || s(r?.msg) || s(r?.message)
    login = code === '250000002' || code === '10001010A' || /未登录|请(重新|先)?登录/.test(msg)
    const ok = !!r && (!code || code === '0') && (r.data ?? r.yata_data) != null
    return { data: ok ? r : null, no: !ok && (!one || login || !r), why: `没给, ${res.status}, 代码 ${code || '没有'} ${msg.replace(/\d/g, '0').slice(0, 40)}`.trim() }
  })
  return { data, login }
}
type Next = { params: unknown; session?: string }
/** tab: 0 全部, 2 待发货, 3 待收货. next 是上一页给的, query_params 要放在最外层, 放在里面拿到的还是第一页 */
const askList = (cookie: string, tab: number, next?: Next) => ask(cookie, next ? 'more' : 'list', 'https://ec.ecombdapi.com/order/yata/orderListQuery', HOME, {
  ex_params: { is_split: '0', is_in_applet: false, is_in_first_applet_page: false, page_type: 'YATA_Android', query_type: 1, order_list_params: { tab, is_first_enter: !next }, hide_guess_you_like: true, yata_session_id: next?.session, custom_dynamic_params: {} }, yata_version: '1.23.9', query_params: next?.params,
}, !!next)
const OLD = 'https://ec.snssdk.com', MORE = '&b_type_new=0&device_id=0&is_outside=1'
const askPage = (cookie: string, tab: string) => ask(cookie, 'page', `${OLD}/order/page?tab=${tab}&page=0${MORE}`, H5)
const askWay = (cookie: string, id: string) => ask(cookie, 'way', `${OLD}/logistics/ajaxindex?id=${encodeURIComponent(id)}${MORE}`, H5, undefined, true)

// ── 解析 ────────────────────────────────────────────────
const isId = (v: string) => /^\d{16,20}$/.test(v)
/** 新接口给的是一块块界面, 有的块里又套了一段 JSON 文字. 都拆开, 按订单号归在一起 */
export function ordersIn(r: any): Map<string, any[]> {
  const out = new Map<string, any[]>()
  const walk = (v: any, depth: number) => {
    v = opened(v)
    if (!v || typeof v !== 'object' || depth > 12) return
    if (Array.isArray(v)) return v.forEach(x => walk(x, depth + 1))
    const own = [s(v.shop_order_id), s(v.order_id)].find(isId)
    if (own) { out.set(own, [...out.get(own) ?? [], v]); return }
    for (const [k, x] of Object.entries(v)) { const id = k.match(/(?:^|_)(\d{16,20})$/)?.[1]; if (id) out.set(id, [...out.get(id) ?? [], opened(x)]); else walk(x, depth + 1) }
  }
  walk(r, 0)
  return out
}
const opened = (v: any) => { if (typeof v !== 'string' || !/^\s*[[{]/.test(v)) return v; try { return parse(v) } catch { return v } }
/** 订单以外的每一项, 翻页的参数在这里. 名字带着外面几层 */
function outside(v: any, each: (name: string, v: any) => void, name = '', depth = 0): void {
  v = opened(v)
  if (!v || typeof v !== 'object' || depth > 12 || [s(v.shop_order_id), s(v.order_id)].some(isId)) return
  for (const [k, x] of Object.entries(v)) if (!/(?:^|_)\d{16,20}$/.test(k)) { const at = Array.isArray(v) ? name : `${name}.${k}`; each(at, x); outside(x, each, at, depth + 1) }
}
/** 下一页的参数. 没有, 或者说没有更多了, 是 null */
function nextOf(r: any): Next | null {
  let params: unknown, session: string | undefined, end = false
  outside(r, (name, v) => { if (/\.query_params$/.test(name) && v) params ??= v; if (/\.yata_session$/.test(name) && s(v)) session ??= s(v); if (/\.has_more$/.test(name) && /^(false|0)$/.test(String(v))) end = true })
  return end || !params ? null : { params, session }
}
type Leaf = { key: string; value: string }
/** 每个值和它的名字, 名字只是 url 的用外面那层的. 里面套着的对象也交给 each */
function leaves(v: any, each: (o: any) => void = () => {}, key = '', out: Leaf[] = []): Leaf[] {
  v = opened(v)
  if (Array.isArray(v)) v.forEach(x => leaves(x, each, key, out))
  else if (v && typeof v === 'object') { each(v); for (const [k, x] of Object.entries(v)) leaves(x, each, key && /^(url|uri|url_list)$/.test(k) ? key : k, out) }
  else if (s(v)) out.push({ key, value: s(v) })
  return out
}
const pick = (all: Leaf[], key: RegExp, ok: RegExp | ((v: string) => boolean) = () => true) => all.find(x => key.test(x.key) && (typeof ok === 'function' ? ok(x.value) : ok.test(x.value)))?.value ?? ''

/** 商品图. 店铺标签、图标也是图片, 不能要 */
const photo = (all: Leaf[]) => webImage(pick(all, /^:?(img|pic|cover|(product|goods|item|main|sku)_?(img|image|pic|cover)(_url)?)$/, /^(https?:)?\/\//) || pick(all.filter(x => !/tag|icon|logo|badge|avatar|brand|shop|author|button|bg|back/i.test(x.key)), /./, PIC))
/** order_pay_price 是分: 四位数对着卡片上的 ¥00.00 */
const cents = (v: string) => Number(v) > 0 ? (Number(v) / 100).toFixed(2) : ''
const NAME = /^(product|goods|item)_?(name|title)$/, PIC = /^(https?:)?\/\/\S*(ecombdimg|byteimg|pstatp|\.(jpe?g|png|webp|heic|image))/i
/** 官方订单网页用的编号. 新接口如果写了字, 听写的 */
const NUMBER: Record<string, string> = { 2: '待发货', 3: '已发货', 101: '部分发货', 5: '交易成功' }
const WORD = /^(待发货|等待发货|部分发货|已发货|待收货|运输中|派送中|待取件|已签收|交易成功|交易完成|已完成|待评价|已收货)$/
const OFF = /^(待付款|待支付|等待付款|已取消|已关闭|交易关闭|订单关闭|订单已取消|退款中|退款成功|已退款|售后中)$/
const TEXT = /status|state|title|text|desc|name|content/i
const stepsOf = (d: any): Step[] => [d, ...arr(d?.order_section_logistics_list)].flatMap(x => arr(x?.data))
  .map(x => { const text = s(x?.context).replace(/<[^>]+>/g, ''); return { time: jdTime(s(x?.ftime) || s(x?.time)), status: s(x?.title), text, province: '', city: '', tel: telIn(text) } })
  .filter((x, i, all) => x.text && all.findIndex(y => y.time === x.time && y.text === x.text) === i)          // 同一份物流会给两遍
  .sort((a, b) => a.time < b.time ? 1 : a.time > b.time ? -1 : 0)
const signedIn = (d: any) => [d, ...arr(d?.order_section_logistics_list)].some(x => s(arr(x?.data)[0]?.state) === '3')
const billIn = (v: string) => /^[A-Za-z]{0,4}\d{9,18}$/.test(v) ? v.toUpperCase() : ''

/** 一单. nodes 是写着这个订单号的几块. 没付款和取消的不列 */
export function fromDy(id: string, nodes: any[]): Parcel | null {
  const goods: { name: string; pic?: string; spec?: string; num?: string; price?: string }[] = []
  const all = leaves(nodes, o => {
    const name = Object.entries(o).filter(([k, v]) => NAME.test(k) && s(v)).map(([, v]) => s(v))[0]
    if (!name) return
    const own = leaves(o), spec = pick(own, /^(sku|spec)_?(desc|name|text|spec|info)?$/, /[^\d]/), num = pick(own, /^(combo_|product_|goods_|buy_|item_)?(num|count|quantity|amount_num)$/, /^\d{1,3}$/) || pick(own, /^count_desc$/).match(/\d{1,3}/)?.[0]
    const next = { name, pic: photo(own), spec: spec || undefined, price: pick(own, /^aria_price_(desc|content)$/, /^[¥￥]\s*\d+(\.\d+)?$/).replace(/[￥¥]\s*/, '¥') || undefined, num: num ? `x${num}` : undefined }
    // 同一件可能写在几块里, 有的块没写规格或图, 合在一起
    const old = goods.find(g => g.name === name && (!g.spec || !next.spec || g.spec === next.spec))
    if (old) { old.pic ??= next.pic; old.spec ??= next.spec; old.num ??= next.num; old.price ??= next.price } else goods.push(next)
  })
  if (pick(all, TEXT, OFF)) return null
  const word = pick(all, TEXT, WORD) || NUMBER[pick(all, /^shop_order_status$/) || pick(all, /^(order_status|final_status)$/)]
  if (!word) return null
  const way = nodes.map(o => o?.logistics).find(Boolean), first = stepsOf(way)[0], said = first?.text ?? pick(all, /^extend_title$/, /[\u4e00-\u9fa5]{4}/)
  const pic = goods.find(g => g.pic)?.pic ?? photo(all), name = goods[0]?.name ?? '抖音商城订单', at = /待发货|等待发货/.test(word)
  const group = signedIn(way) ? 'done' : at ? 'moving' : groupBy(first?.status || word, said), code = pick(all, /^pick(up)?_?code$/, /^[A-Za-z0-9-]{3,20}$/)
  const eta = group === 'moving' ? etaIn(nodes, stepsOf(way)) : undefined
  if (group === 'moving' && !eta) noEta('抖音列表', all.map(x => ({ [x.key]: x.value })))
  const pay = all.map(x => { const m = x.value.match(/(?:实付|合计)[^¥￥\d]{0,6}(?:[¥￥]\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*元)/); return m?.[1] ?? m?.[2] }).find(Boolean) ?? cents(pick(all, /^order_pay_price$/, /^\d+$/))
  // 单价减实付就是一共优惠了多少. 买了几件的, 单价是一件还是合计说不准, 不算
  const full = goods.reduce((n, g) => n + (g.price && (!g.num || g.num === 'x1') ? Number(g.price.slice(1)) : NaN), 0), less = full - Number(pay || NaN)
  const prices: [string, string][] | undefined = less >= 0.01 ? [['商品总价', `¥${full.toFixed(2)}`], ['共优惠', `-¥${less.toFixed(2)}`], ['实付', `¥${pay}`]] : undefined
  return {
    no: billIn(pick(all, /track|waybill|mail_?no|express_?no|logistics_?(no|code|num)/i, v => v !== id && !!billIn(v))), order: `dy:${id}`, shop: 'dy',
    company: pick(all, /^(company|express_company|company_name|logistics_company|express_name)$/, /^[\u4e00-\u9fa5A-Za-z]{2,12}$/) || '抖音商城', title: name + (goods.length > 1 ? ` 等 ${goods.length} 件` : ''), pic,
    eta,
    group, status: group === 'done' ? '已签收' : group === 'pickup' ? '待取件' : first?.status || word, last: said || undefined, time: first?.time || (group === 'done' ? jdTime(pick(all, /^receipt_time$/)) : '') || undefined,
    code: group === 'pickup' ? code || undefined : undefined, ordered: jdTime(pick(all, /^(order_)?create_time$/)) || undefined, brief: goods.length ? { shop: pick(all, /^(shop|store)_name$/) || undefined, pay: pay ? `¥${pay}` : undefined, prices, goods } : undefined,
  }
}

export function wayOf(d: any): Way {
  const p = d?.pick_info, steps = stepsOf(d)
  return { t: Date.now(), no: billIn(s(d?.trackingno)), company: s(d?.name) || s(d?.express_company) || undefined, steps, signed: signedIn(d) || groupBy(steps[0]?.status ?? '', '') === 'done', eta: etaIn(d, steps), code: s(p?.pick_code) || undefined, station: s(p?.pick_site) || undefined }
}

/** 排查用: 链接去哪和参数的名字, 不写参数的值. 里面套着的链接也拆开 */
function linkOf(v: string): string {
  const [to, rest = ''] = v.split('?')
  return `${to.replace(/\d{5,}/g, '#').slice(0, 90)}?${rest.split('&').map(p => { const [k, x = ''] = p.split('='); let y = x; try { y = decodeURIComponent(x) } catch { /* 不是链接 */ } return /^\w+:\/\//.test(y) ? `${k}=(${linkOf(y)})` : k }).join('&').slice(0, 500)}`
}
/** 排查用, 只有状态和字段名 */
function shapeOf(from: string, all: Map<string, any[]>, items: Parcel[]): string {
  const flat = leaves([...all.values()]), some = (list: string[], max: number) => [...new Set(list)].slice(0, max).join(' ') || '没有', n = (ok: (x: Parcel) => unknown) => items.filter(ok).length
  return [`${from}: 订单 ${all.size} 个, 列出 ${items.length} 个`, `有商品名 ${n(x => x.brief)}, 有图 ${n(x => x.pic)}, 有快递公司 ${n(x => x.company !== '抖音商城')}, 有运单号 ${n(x => x.no)}, 有取件码 ${n(x => x.code)}`,
    `状态: ${some(flat.filter(x => /status$/.test(x.key) && /^\d{1,4}$/.test(x.value)).map(x => `${x.key}=${x.value}`), 15)}`, `样子: ${some(flat.filter(x => /^(order_pay_price|re_product_price|aria_price_content|product_count|count_desc|aria_price_desc|aria_count_desc|create_time|status_desc)$/.test(x.key)).map(x => `${x.key}=${x.value.replace(/\d/g, '0').slice(0, 24)}`), 15)}`, `链接: ${some(flat.filter(x => /^schema(_url)?$/.test(x.key)).map(x => linkOf(x.value)), 8)}`, `字段: ${some(flat.map(x => x.key.replace(/\d{3,}/g, '#')), 200)}`].join('\n')
}
/** 排查用: 外层的字段名, 像翻页的带上样子. 数字和文字都打码 */
function outerOf(data: any[]): string {
  const names = new Set<string>(), page = new Set<string>()
  for (const r of data) outside(r, (name, v) => {
    const at = name.replace(/\d{3,}/g, '#').slice(1)
    names.add(at)
    if (/(page|cursor|more|offset|next|size|total|query_params|session|last)[^.]*$/i.test(at)) page.add(`${at}=${v && typeof v === 'object' ? `{${Object.keys(v).join(' ')}}` : typeof v === 'string' ? `文字${v.length}` : String(v).replace(/\d/g, '0')}`.slice(0, 120))
  })
  return `翻页: ${turned.join(', ') || '没翻'}\n像翻页的: ${[...page].slice(0, 40).join(' ') || '没有'}\n外层: ${[...names].slice(0, 150).join(' ') || '没有'}`
}
let turned: string[] = []          // 排查用: 每一栏每页几单
let last = ''              // 排查用: 查成过一次但认不出的

type Read = Omit<Orders, 'ways'> & { ids: string[]; cut: boolean }
/** quick: 小组件在后台查, 时间很短, 「全部」只看一页, 另外两栏两页. half: 没签收的两栏读完就先给一次 */
async function read(cookie: string, quick = false, half?: (x: Read) => void): Promise<Read> {
  // 「全部」里最近的可能都签收了, 所以「待收货」单独问. 两边都有的合在一起看
  turned = []
  const now = await askAll(cookie, (c, tab: number) => askPages(c, tab, tab ? quick ? 2 : 8 : quick ? 1 : 4, quick), [3, 2, 0], data => {
    const x = digest('新接口', { data, cut: true })
    // 上次没签收的都还在这两栏里, 小组件就不用再看「全部」
    if (quick && orders()?.items.every(y => y.group === 'done' || x.ids.includes(y.order!))) return true
    if (x.items.length) half?.(x)
    return false
  }), a = now.data && digest('新接口', now)
  if (a && (a.items.length || !a.count)) return a
  const old = await askAll(cookie, askPage, ['delivery', 'all']), b = old.data && digest('网页接口', old)
  // 网页接口常常是空的, 不能当成真的没有. 它给的也不全
  if (b?.items.length) return { ...b, ids: [...b.ids, ...a ? a.ids : []], cut: true }
  if (a) return a          // 有订单但都不用列, 或者认不出, 排查信息里看得到
  throw now.login ? new ParcelError('login', '抖音登录已过期，请重新登录') : new ParcelError('busy', '抖音这次没给订单，过十分钟再试')
}
const rest = () => new Promise<void>(ok => { setTimeout(ok, 700) })
/** 前两页各 5 单, 后面的多一些. 翻页没给不影响前面的 */
async function askPages(cookie: string, tab: number, max: number, quick: boolean): Promise<Got> {
  const first = await askList(cookie, tab)
  if (!first.data) return first
  const list = [first.data], seen = new Set(ordersIn(first.data).keys()), sizes = [seen.size]
  let cut = quick && !tab
  for (let next = nextOf(first.data); next && list.length < max; next = nextOf(list[list.length - 1])) {
    await rest()
    const more = await askList(cookie, tab, next).catch(() => null)
    if (!more?.data) { sizes.push(-1); cut = true; break }
    const fresh = [...ordersIn(more.data).keys()].filter(id => !seen.has(id))
    sizes.push(fresh.length)
    if (!fresh.length) break
    fresh.forEach(id => seen.add(id))
    list.push(more.data)
  }
  turned.push(`${tab === 3 ? '待收货' : tab ? '待发货' : '全部'} ${sizes.map(n => n < 0 ? '没给' : n).join('+')}`)
  return { data: list, cut }
}
/** 几栏挨个问, 第一栏没给就算没给 */
async function askAll<T>(cookie: string, one: (cookie: string, tab: T) => Promise<Got>, tabs: T[], half?: (data: any[]) => boolean): Promise<Got> {
  const data: any[] = []
  let cut = false
  for (const [i, tab] of tabs.entries()) {
    if (i === 2 && half?.(data.flat())) return { data: data.flat(), cut: true }
    if (i) await rest()
    const x = await one(cookie, tab)
    if (!x.data && !data.length) return x
    if (!x.data || x.cut) cut = true
    if (x.data) data.push(x.data)
  }
  return { data: data.flat(), cut }
}
function digest(from: string, { data, cut = false }: Got) {
  const all = new Map<string, any[]>()
  for (const r of data) for (const [id, nodes] of ordersIn(r)) if (!all.has(id)) all.set(id, nodes)
  const items = [...all].map(([id, nodes]) => fromDy(id, nodes)).filter((x): x is Parcel => !!x)
  last = `${shapeOf(from, all, items)}\n${outerOf(data)}`
  // 一单都认不出, 又不是都取消了: 平台换了写法, 以前的先留着
  const lost = !items.length && [...all.values()].some(nodes => !pick(leaves(nodes), TEXT, OFF))
  return { t: Date.now(), items, shape: last, count: all.size, ids: lost ? [] : [...all.keys()].map(id => `dy:${id}`), cut: cut || lost }
}

// ── 登录和更新 ──────────────────────────────────────────
export const LOGIN_URL = 'https://www.douyin.com/login_page?service=https%3A%2F%2Fwww.douyin.com%2F'
const ours = (all: Cookies) => all.filter(c => c.value && /(^|\.)douyin\.com$/i.test(c.domain))
export const loggedIn = (all: Cookies) => ours(all).some(c => c.name === 'sessionid')
/** 重新打开登录页时, 上次被拒的停顿不再算 */
export const freshDy = () => forgetDirect('dy')
/** 真能查到订单才算登录成功 */
export async function acceptDy(all: Cookies): Promise<void> {
  if (!loggedIn(all)) throw new ParcelError('login', '还没登录成功，再试一次')
  const cookie = [...new Map(ours(all).map(c => [c.name, c.value]))].map(([k, v]) => `${k}=${v}`).join('; ')
  log('抖音: 官网登录好了')
  let got: Read | undefined
  // 只是没连上的, 登录是好的, 留着. 重新登录又要短信又要扫码
  try { got = await read(cookie) } catch (e) { if (e instanceof ParcelError && e.kind !== 'net') throw e.kind === 'login' ? new ParcelError('net', '官网登录成功了，但抖音的订单接口不认这个登录。请在「我的」里导出排查信息发给作者') : e }
  saveLogin({ cookie, state: 'ok', since: Date.now() })
  if (got) AppStorage.set(KEY, { t: got.t, items: got.items, shape: got.shape, ways: {} })
  else AppStorage.remove(KEY)
}

/** 菜鸟列表里还在等着取的 */
const waiting = (no: string) => !!cachedParcels()?.items.some(x => x.group === 'pickup' && x.no.toUpperCase() === no.toUpperCase())
function joined(): Parcel[] {
  const all = orders()
  return (all?.items ?? []).map(x => {
    const w = all!.ways[x.order!], top = w?.steps[0], at = top && groupBy(top.status, top.text)
    if (!w) return x
    // 列表说已经到站了, 单独问到的还是路上的, 按列表的. 单独问的可能没给, 时间新不代表物流新. 菜鸟物流里说的签收可能只是代收点收下了, 哪边的列表还说待取, 就等抖音自己说签收
    if (!w.signed && (x.group === 'pickup' ? at !== 'pickup' : at === 'done' && waiting(w.no || x.no))) return { ...x, no: w.no || x.no, company: w.company ?? x.company, code: w.code ?? x.code, station: w.station, steps: w.steps }
    const group = x.group === 'done' || w.signed ? 'done' : at ?? x.group
    return {
      ...x, no: w.no || x.no, company: w.company ?? x.company, group, status: group === 'done' ? '已签收' : group === 'pickup' ? '待取件' : top?.status || x.status, last: top?.text ?? x.last, time: top?.time || x.time, steps: w.steps,
      eta: group === 'moving' ? (all!.t > w.t && x.eta) || (w.eta ?? x.eta) : undefined, code: group === 'pickup' ? w.code ?? x.code : undefined, station: group === 'pickup' ? w.station : undefined,
    }
  })
}
/** 签收了又没有运单号的不列, 分不清和菜鸟、顺丰里的是不是同一件 */
const listed = (x: Parcel) => !!x.no || x.group !== 'done'
export const dyParcels = () => joined().filter(listed)
export const dyHidden = () => joined().filter(x => !listed(x)).length
/** 登录到哪天为止. 抖音写在 sid_guard 里: 编号|登录时间|有效秒数|到期日 */
export function tillOf(cookie: string): string {
  const [, from, long] = decodeURIComponent(cookie.match(/(?:^|; )sid_guard=([^;]*)/)?.[1] ?? '').split('|').map(Number)
  return from > 1e9 && long > 0 ? `有效 ${Math.round(long / 86400)} 天, 到 ${new Date((from + long) * 1000).toLocaleString('zh-CN')} 为止` : '没写有效期'
}
export function dyReport(): string {
  const said = directReport('dy'), login = readLogin()
  if (!login && !said) return ''
  return ['【抖音商城】', login && `登录: ${Math.floor((Date.now() - login.since) / 86400_000)} 天前, ${tillOf(login.cookie)}`, orders()?.shape ?? (last || '还没有查到过'), said, `单独问到运单号 ${Object.values(orders()?.ways ?? {}).filter(w => w.no).length} 个`,
    `在路上的物流字段: ${AppStorage.get<string[]>(NAMES_KEY)?.sort().join(' ') || '还没查过'}`].filter(Boolean).join('\n')
}

export async function loadDy(force = false, quick = false): Promise<void> {
  const old = orders(), login = readLogin()
  if (login?.state !== 'ok' || (old && Date.now() - old.t < (force || old.part ? 60_000 : TTL))) return
  const same = () => readLogin()?.cookie === login.cookie          // 查的途中可能退出或换了账号
  const keep = (got: Read, part?: boolean) => {
    // 没读全的, 这次没看到的留着
    if (got.cut) got.items.push(...(orders()?.items ?? []).filter(x => !got.ids.includes(x.order!)))
    const ids = new Set(got.items.map(x => x.order))
    if (same()) AppStorage.set(KEY, { ...orders(), t: got.t, items: got.items, shape: got.shape, part, ways: Object.fromEntries(Object.entries(orders()?.ways ?? {}).filter(([id]) => ids.has(id))) })
  }
  try {
    keep(await read(login.cookie, quick, x => keep(x, true)))
  } catch (e) {
    if (e instanceof ParcelError && e.kind === 'login' && same()) saveLogin({ ...login, state: 'expired' })
    throw e
  }
}

/** 存之前去掉电话, 电话只在内存里 */
const kept = (steps: Step[]) => steps.slice(0, 40).map(({ tel, ...p }) => ({ ...p, text: p.text.replace(/(1[3-9]\d)\d{4}(\d{4})(?!\d)/g, '$1****$2') }))
/** 物流听更新的那边. 菜鸟常比抖音自己的快, 从菜鸟听到的不能又被抖音旧的盖掉 */
const newer = (steps: Step[], than?: Step[]) => (steps[0]?.time ?? '') > (than?.[0]?.time ?? '')
function learn(order: string, t: Trace) {
  if (t.group === 'done' && /退|拒|取消|丢/.test(t.status)) return          // 不是签收, 等抖音自己说
  const all = orders(), w = all?.ways[order]
  if (all && w && (t.eta || newer(t.steps, w.steps))) AppStorage.set(KEY, { ...all, ways: { ...all.ways, [order]: { ...w, eta: t.eta ?? w.eta, ...(newer(t.steps, w.steps) ? { steps: kept(t.steps) } : {}) } } })
}

/** 一单的运单号和物流. 没给是 null. 这个接口不认登录时不算登录过期, 订单列表说了才算 */
async function readWay(x: Parcel): Promise<Way | null> {
  const login = readLogin()
  if (login?.state !== 'ok') throw new ParcelError('login', '抖音登录已过期，请重新登录')
  const { data } = await askWay(login.cookie, x.order!.slice(3))
  const all = orders(), mine = all && readLogin()?.cookie === login.cookie, keep = (w: Way) => { if (mine) AppStorage.set(KEY, { ...all, ways: { ...all.ways, [x.order!]: w } }) }
  // 没给的也记下时间, 半小时内不重复问
  if (!data) { keep({ ...all?.ways[x.order!] ?? { no: '', steps: [], signed: false }, eta: undefined, t: Date.now() }); return null }
  const way = wayOf(data.data), old = all?.ways[x.order!]
  // 排查用: 在路上的物流给了哪些字段, 看有没有地图. 套在文字里的也拆开
  if (!way.signed) { const all: any[] = []; leaves(data.data, o => all.push(o)); keepNames(all, NAMES_KEY) }
  if (!way.signed && !way.eta) noEta('抖音物流', leaves(data.data).map(x => ({ [x.key]: x.value })))
  keep(old && old.no === way.no && newer(old.steps, way.steps) ? { ...way, steps: old.steps, signed: way.signed || old.signed } : { ...way, steps: kept(way.steps) })
  return way
}

/** 一单单补运单号和物流, 一次最多 6 单, 最久没问的先问. 没发货的不用问, 顺丰自己会更新的也不用.
 * ttl: 在路上的隔多久再问, 手动更新时短. live: 小组件用, 只问在路上的 */
export async function fillDy(onEach: () => void, ttl = TTL, live = false): Promise<void> {
  if (dyState() !== 'ok') return
  const sf = sfCovers(), ways = orders()?.ways ?? {}, age = (x: Parcel) => Date.now() - (ways[x.order!]?.t ?? 0)
  const due = joined().filter(x => !/待发货|等待发货/.test(x.status) && (!live || x.group !== 'done') && (x.no ? x.group !== 'done' && !sf.has(x.no) && age(x) > ttl : age(x) > (x.group === 'done' ? 86400_000 : ttl)))
    .sort((a, b) => Number(a.group === 'done') - Number(b.group === 'done') || age(b) - age(a)).slice(0, 6)
  for (const [i, x] of due.entries()) {
    if (i) await new Promise<void>(ok => { setTimeout(ok, 800) })
    const way = await readWay(x), no = way?.no || x.no
    // 点开看物流时先问菜鸟, 列表也要一样新
    if (no && !sf.has(no) && x.group !== 'done' && loginState() === 'ok') await loadTrace(no, ttl < TTL).then(t => { learn(x.order!, t); keepOpened(no, t) }, e => log(`抖音这件问菜鸟: ${(e as Error).message}`))
    if (way) onEach()
  }
}

/** 顺丰的问顺丰, 其他先问菜鸟 (带城市), 问不到用抖音自己的 */
export async function dyTrace(x: Parcel, force = false): Promise<Trace> {
  const find = () => joined().find(p => p.order === x.order) ?? x
  let y = find(), way = orders()?.ways[x.order!], none = false, bad: unknown          // none: 这次问了没给. bad: 抖音没问成, 有运单号的还能问别家
  if (/待发货|等待发货/.test(y.status)) return { company: y.company, group: y.group, status: y.status, steps: [] }
  if (!way || force || Date.now() - way.t > TTL) try { const got = await readWay(x); none = !got; way = got ?? way; y = find() } catch (e) { if (!y.no) throw e; bad = e }
  const sf = sfParcels().find(p => y.no && p.no === y.no)
  if (sf) return sfTrace(sf, force)
  if (y.no) try { const t = await loadTrace(y.no, force); if (t.steps.length) { learn(x.order!, t); keepOpened(y.no, t); const now = find(); return catchUp(t.group === 'done' && (now.group === 'pickup' || (now.group === 'moving' && waiting(y.no))) ? { ...t, group: 'pickup', status: '待取件' } : t, now) } } catch (e) { if (!way?.steps.length && (bad || !(e instanceof ParcelError && e.kind === 'login'))) throw bad ?? e }          // 是淘宝没登录, 不能说成抖音的
  if (bad && !way?.steps.length) throw bad
  if (none && !y.no && !way?.steps.length) throw new ParcelError('net', '抖音这次没给运单号和物流，晚点再看')
  return { company: y.company, group: y.group, status: y.status, steps: way?.steps ?? [] }
}

// ── 订单详情 ────────────────────────────────────────────
/** 用户点了才问: 收货人在物流接口里, 官方物流页也是这样显示的. 不存 */
export async function dyTo(x: Parcel): Promise<OrderInfo['to']> {
  const login = readLogin()
  if (login?.state !== 'ok') throw new ParcelError('login', '抖音登录已过期，请重新登录')
  const { data } = await askWay(login.cookie, x.order!.slice(3)), p = data?.data?.receiver_info
  log(`抖音收货人: ${p ? Object.keys(p).join(' ') : '没有'}; 物流字段: ${Object.keys(data?.data ?? {}).join(' ') || '没有'}`)
  return s(p?.post_receiver) || s(p?.post_addr) ? { name: s(p.post_receiver), tel: s(p.post_tel), address: s(p.post_addr) } : undefined
}
/** 价格只有列表里的: 抖音的订单详情接口 (网页旧版、新版都试过, 带登录) 在 App 外面一律回空的 */
export function dyOrder(x: Parcel): OrderInfo {
  const brief = briefOrder(x) ?? { goods: [{ name: x.title, pic: x.pic }], prices: [], rows: [['订单编号', x.order!.slice(3)]] as [string, string][] }
  // 列表里只有下单时间. 揽收和签收从存着的物流里取, 越往后越早
  const way = orders()?.ways[x.order!], old = [...way?.steps ?? []].reverse()
  const got = old.find(p => /已揽|揽收|揽件|已收件/.test(p.status + p.text) && !/待揽|等待揽/.test(p.status + p.text)), signed = way?.signed ? old.find(p => /签收/.test(p.status) && !/待|未/.test(p.status)) ?? way.steps[0] : undefined
  return { ...brief, rows: [...brief.rows, ...([['揽收时间', got?.time ?? ''], ['签收时间', signed?.time ?? '']] as [string, string][]).filter(r => r[1]), ...(x.no ? [['快递公司', x.company], ['运单号', x.no]] as [string, string][] : [])] }
}
