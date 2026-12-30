// 菜鸟/淘宝 H5 接口: 登录、我的包裹、按单号查物流
// 移植自 mykohuang/kuaidi-skill, 商品图的取法来自 Halo0sama/ExpressAssistant (都是 MIT, 见 LICENSE)
// - 登录信息只存 Keychain, 只发给 *.taobao.com
// - 碰到安全验证就停下, 由用户在官方页面里自己完成, 不重试也不绕过
import { Script, fetch } from 'scripting'
import { log, place } from './log'

const HOST = 'https://h5api.m.taobao.com'
const APP_KEY = '12574478'
const LOGIN_REFERER = 'https://login.taobao.com/member/login.jhtml'
const QR = 'https://login.taobao.com/havanaone/loginLegacy/qrCode'
const QR_BIZ = 'bizEntrance=taobao_h5&bizName=taobao'
export const LOGIN_URL = 'https://login.m.taobao.com/login.htm'
/** 官方「我的订单」. 淘宝没给验证地址, 或给的不在 taobao.com 下时打开它 */
const ORDERS_URL = 'https://main.m.taobao.com/olist/index.html'
export const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'

const LOGIN_KEY = 'express.taobao'          // Keychain
export const STEPS_KEY = 'express.steps'      // 各家上次读到的物流, 重开脚本后先显示, 电话打码
const LIST_KEY = 'express.parcels'          // Storage, 只有包裹, 没有登录信息
/** 没发货的淘宝订单. ids 是里面出现过的订单编号, 有了运单就按它换成菜鸟那条 */
export const UNSENT_KEY = 'express.unsent'
export type Unsent = { t: number; items: { x: Parcel; ids: string[] }[] }
const GOODS_KEY = 'express.goods'          // Storage, 每个单号的商品名和图
const LIST_TTL = 10 * 60_000
const TRACE_TTL = 15 * 60_000

type Jar = Record<string, string>
type Login = { jar: Jar; state: 'none' | 'ok' | 'expired' }
const AppStorage = Storage as unknown as { get<T>(k: string): T | null; set(k: string, v: unknown): void; remove(k: string): void }

/** kind: login 要重新登录, verify 要用户自己过安全验证, busy 被限流, net 网络或接口出错 */
export class ParcelError extends Error {
  kind: 'login' | 'verify' | 'busy' | 'net'
  url?: string
  constructor(kind: ParcelError['kind'], message: string, url?: string) {
    super(message)
    this.kind = kind
    this.url = url
  }
}

// ── 登录信息 ────────────────────────────────────────────
// 首页一直开着, 用户可能在另外打开的脚本里换了登录, 所以每次都看钥匙串变了没有
let login: Login | null = null, from = ''
function current(): Login {
  const raw = Keychain.get(LOGIN_KEY) ?? ''
  if (!login || raw !== from) { from = raw; login = raw ? JSON.parse(raw) as Login : { jar: {}, state: 'none' } }
  return login
}
/** 要安全验证或查得太频繁时停一分钟, 同一轮后面的不再问. 验证好、重新登录就清掉 */
let stop: { e: ParcelError; t: number } | null = null
function save(next: Login) {
  stop = null
  login = next
  from = JSON.stringify(next)
  if (!Keychain.set(LOGIN_KEY, from)) throw new ParcelError('net', '登录信息没能存进钥匙串')
}
export const loginState = () => current().state
export const loginJar = () => ({ ...current().jar })

export const keepCookies = (jar: Jar) => save({ ...current(), jar: { ...current().jar, ...jar } })

export function logout() {
  const mine = new Set(cachedParcels()?.items.map(x => x.no))
  Keychain.remove(LOGIN_KEY)
  AppStorage.set(STEPS_KEY, Object.fromEntries(Object.entries(AppStorage.get<Record<string, unknown>>(STEPS_KEY) ?? {}).filter(([no]) => !mine.has(no))))
  AppStorage.remove(LIST_KEY)
  AppStorage.remove(GOODS_KEY)
  AppStorage.remove(UNSENT_KEY)
  traces.clear()
  raws.clear()
  login = null
}

// ── 请求 ────────────────────────────────────────────────
const isTaobao = (url: string) => /^https:\/\/([\w-]+\.)*taobao\.com(:443)?(\/|\?|$)/i.test(url)

/** 只带、只收 taobao.com 的 Cookie. 自己跟跳转, 每一跳都收 */
async function http(jar: Jar, url: string, init: { form?: string; referer: string }): Promise<string> {
  let at = url, form = init.form
  for (let hop = 0; hop < 7; hop++) {
    const mine = isTaobao(at)
    let next = ''
    const res = await fetch(at, {
      method: form === undefined ? 'GET' : 'POST',
      headers: {
        'User-Agent': UA, Referer: init.referer, Accept: 'application/json, text/plain, */*', 'Accept-Language': 'zh-CN,zh;q=0.9',
        ...(mine && Object.keys(jar).length ? { Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') } : {}),
        ...(form !== undefined ? { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' } : {}),
      },
      ...(form !== undefined ? { body: form } : {}),
      timeout: 20,
      handleRedirect: async (r: { url: string }) => { next = r.url; return null },
    } as any)
    if (mine) for (const c of res.cookies) { if (c.value) jar[c.name] = c.value; else delete jar[c.name] }
    if (!next) return res.text()
    if (!next.startsWith('https://')) return ''
    at = next
    form = undefined
  }
  return ''
}

export const md5 = (s: string) => Crypto.md5(Data.fromRawString(s, 'utf-8')!).toHexString()
const encode = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')
export const str = (o: any, ...keys: string[]): string => {
  for (const k of keys) {
    const v = o?.[k]
    if (typeof v === 'string' && v.trim() && v.trim() !== 'null') return v.trim()
    if (typeof v === 'number') return String(v)
  }
  return ''
}

/** 调一次网关. 第一次没有令牌会被拒绝并下发令牌, 带上再试 */
/** 有的接口要看是哪个官方页面发的: 页面地址和它多带的参数 */
type Page = { referer: string; query: Record<string, string> }
async function mtop(jar: Jar, api: string, data: Record<string, unknown>, v = '1.0', page?: Page): Promise<any> {
  const body = JSON.stringify(data)
  let ret = ''
  for (let i = 0; i < 3; i++) {
    const t = String(Date.now()), token = (jar._m_h5_tk ?? '').split('_')[0]
    const text = await http(jar, `${HOST}/h5/${api.toLowerCase()}/${v}/?${encode({
      jsv: '2.7.4', appKey: APP_KEY, t, sign: md5(`${token}&${t}&${APP_KEY}&${body}`), api, v, type: 'originaljson', dataType: 'json', ...page?.query, data: body,
    })}`, { referer: page?.referer ?? 'https://h5.m.taobao.com/' })
    let j: any
    try { j = JSON.parse(text) } catch { log(`淘宝 ${api}: 不是数据, ${text.length} 字`); throw new ParcelError('net', '菜鸟返回的内容看不懂，稍后再试') }
    ret = String(j.ret?.[0] ?? '')
    log(`淘宝 ${api}: ${ret.startsWith('SUCCESS') ? '有' : ret || '没说原因'}${typeof j.data?.url === 'string' ? `, 要去 ${place(j.data.url)}` : ''}`)
    if (ret.startsWith('SUCCESS')) return j.data ?? {}
    const url = typeof j.data?.url === 'string' && isTaobao(j.data.url) ? j.data.url : undefined
    if (/USER_VALIDATE|RGV587|punish/i.test(ret + (url ?? ''))) throw new ParcelError('verify', '淘宝要求做一次安全验证', url ?? ORDERS_URL)
    if (/TRAFFIC_LIMIT/i.test(ret)) throw new ParcelError('busy', '查得太频繁，过一会儿再试')
    if (/SESSION/i.test(ret)) throw new ParcelError('login', '登录已过期，请重新登录')
    if (!/TOKEN_|ILLEGAL_ACCESS/i.test(ret)) break
  }
  throw new ParcelError('net', `淘宝没返回结果：${ret.split('::').pop() || '没有说明原因'}`)
}

/** 用已存的登录信息调用, 顺手存下新令牌, 过期就记下来 */
export async function call(api: string, data: Record<string, unknown>, v?: string, page?: Page) {
  if (stop && Date.now() - stop.t < 60_000) { log(`淘宝 ${api}: 一分钟内被拦过, 没问`); throw stop.e }
  const now = current(), jar = { ...now.jar }, before = JSON.stringify(jar)
  try {
    const r = await mtop(jar, api, data, v, page)
    // 查的途中可能退出或换了账号, 别把旧的写回去
    if (current() === now && JSON.stringify(jar) !== before) save({ ...now, jar })
    return r
  } catch (e) {
    if (!(e instanceof ParcelError)) log(`淘宝 ${api}: 没连上, ${(e as Error).message}`)
    if (e instanceof ParcelError && (e.kind === 'verify' || e.kind === 'busy')) stop = { e, t: Date.now() }
    if (e instanceof ParcelError && e.kind === 'login' && current() === now && now.state === 'ok') save({ ...now, state: 'expired' })
    throw e
  }
}

// ── 登录 ────────────────────────────────────────────────
/** 真的能用才存 */
export async function acceptLogin(jar: Jar): Promise<void> {
  await mtop(jar, 'mtop.cainiao.lpc.packageservice.user.package.count.query', { appName: 'GUOGUO' })
  AppStorage.remove(LIST_KEY)
  AppStorage.remove(UNSENT_KEY)
  save({ jar, state: 'ok' })
}

export type QrLogin = { content: string; poll: () => Promise<'NEW' | 'SCANED' | 'CONFIRMED' | 'EXPIRED'> }

export async function startQr(): Promise<QrLogin> {
  const jar: Jar = {}
  const read = (text: string) => { try { return JSON.parse(text).content?.data ?? {} } catch { return {} } }
  const d = read(await http(jar, `${QR}/generate.do?${QR_BIZ}`, { referer: LOGIN_REFERER }))
  if (!d.t || !d.ck || !d.codeContent) throw new ParcelError('net', '没拿到二维码，改用网页登录')
  return {
    content: String(d.codeContent),
    async poll() {
      const r = read(await http(jar, `${QR}/query.do?${QR_BIZ}`, {
        referer: LOGIN_REFERER,
        form: encode({ t: String(d.t), ck: String(d.ck), ua: '', navlanguage: 'zh-CN', navUserAgent: UA, navPlatform: 'iPhone' }),
      }))
      const s = String(r.qrCodeStatus ?? '').toUpperCase()
      if (s === 'EXPIRED' || s === 'CANCELED' || s === 'ERROR') return 'EXPIRED'
      if (s !== 'CONFIRMED') return s === 'SCANED' ? 'SCANED' : 'NEW'
      // 剩下的登录 Cookie 分散在这些网址的响应里, 漏了会提示过期
      const urls = [r.asyncUrls, r.miniLogouts, r.miniVsts].flatMap(v => v && typeof v === 'object' ? Object.values(v) : [])
        .concat([r.redirectUrl, r.replaceUrl, r.parentRedirectUrl, r.iframeRedirectUrl])
      for (const u of new Set(urls)) {
        if (typeof u !== 'string' || !u.startsWith('https://')) continue
        try { await http(jar, u, { referer: LOGIN_REFERER }) } catch { /* 个别域名打不开不影响, 下面会验证登录是否成功 */ }
      }
      await acceptLogin(jar)
      return 'CONFIRMED'
    },
  }
}

// ── 我的包裹 ────────────────────────────────────────────
export type Parcel = {
  no: string
  keys?: string[]        // 同一件用过的其他编号, 备注和「已收到」按这些也能找到
  company: string
  title: string
  group: 'pickup' | 'moving' | 'done'
  status: string
  code?: string
  oldCode?: string       // 已经取走的那件用过的取件码, 只用来和短信对上
  station?: string
  tel?: string           // 驿站电话
  hours?: string         // 驿站营业时间
  address?: string       // 驿站地址
  to?: string            // 收件手机号后四位
  last?: string          // 最新一条物流
  eta?: string           // 预计送达
  time?: string          // 待取是到站时间, 已签收是签收时间
  nos?: string[]         // 一单分几个包裹时的全部运单号
  ordered?: string       // 下单时间, 没有签收时间时用
  pic?: string           // 商品图
  logo?: string          // 快递公司图标
  shop?: 'jd' | 'pdd' | 'mi' | 'hw' | 'dy' | 'sf' | 'fc'      // 不是从淘宝来的
  order?: string         // 京东、拼多多、丰巢自己的编号, 前面带来源
  link?: string          // 京东的物流页
  trade?: string         // 淘宝、天猫的订单编号
  steps?: Step[]         // 顺丰的列表里就有的最近几条物流
  ends?: { from?: string; to?: string }      // 从哪个城市到哪个城市, 只有顺丰给
  part?: boolean         // 一单分几个包裹时, 第一个以外的
  goods?: { name: string; pic?: string }[]      // 一个包裹里有几件商品时的全部
  box?: Box              // 在丰巢柜里
  brief?: { shop?: string; pay?: string; prices?: [string, string][]; goods: { name: string; pic?: string; spec?: string; num?: string }[] }      // 订单列表里就有的, 订单信息先显示这些
}
/** spot 是第几格; courier 是投件快递员的电话 */
export type Box = { id: string; spot?: string; courier?: string; fee?: boolean }
export type ParcelList = { t: number; items: Parcel[]; shape: string }

const NO_CODE = /^(need_?sms|-1|0|null|none|true|false)?$/i
const DATE = /20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}/

export const webImage = (...urls: string[]) => urls.map(u => u.replace(/^(http:)?\/\//i, 'https://')).find(u => /^https:\/\//i.test(u))

/** 下了单还没发货. 京东的「商品出库」是仓库正在处理, 交给快递后才变成「等待收货」 */
export const UNSENT = /商品出库|付款成功|待发货|未发货|等待发货|正在出库|待出库|等待出库|已下单|仓库处理|拣货|打包|配货|备货|准备发货/

/** 代收点签收 (AGENT_SIGN) 有两种: 说明写着待取的还在驿站, 其余算签收 */
export function groupOf(raw: string, status: string, atStation = false): Parcel['group'] {
  if (/^(SIGN|CANCEL|REJECT|RETURN|LOST)$/.test(raw)) return 'done'
  return atStation || /待取/.test(status) ? 'pickup' : raw === 'AGENT_SIGN' ? 'done' : 'moving'
}

const SIGNS: Record<string, string> = { bull: '•', middot: '·', amp: '&', nbsp: ' ', quot: '"', apos: "'", lt: '<', gt: '>', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', hellip: '…', mdash: '—', ndash: '–', times: '×', deg: '°', reg: '®', trade: '™', copy: '©' }
/** 商品名里没转好的网页符号, 比如 &bull; */
export const tidy = (name: string) => name.replace(/&(?:#(\d{2,5})|([a-z]{2,6}));/gi, (all, n, word) => n ? String.fromCharCode(Number(n)) : SIGNS[word.toLowerCase()] ?? all)

export function toParcel(o: any): Parcel {
  const st = o.packageStation ?? o.package_station ?? o.station ?? o.pkgStation ?? {}
  const f = o.feature ?? {}, tel = str(o, 'receiverTel', 'receiver_tel')
  const code = [str(st, 'authCode', 'auth_code'), str(st, 'showPickupCode', 'show_pickup_code', 'pickUpCode', 'pickupCode'), str(f, 'stationOrderPickUpCode', 'station_order_pick_up_code')].find(x => !NO_CODE.test(x))
  const raw = str(o, 'logisticsStatus', 'logistics_status').toUpperCase(), no = str(o, 'mailNo', 'mail_no'), id = str(o, 'packageId', 'orderCode', 'tradeId')
  const status = str(o, 'logisticsStatusDesc', 'packageStatusDesc') || raw
  const signed = str(o, 'signedDate', 'signed_date', 'signTime')
  const by = groupOf(raw, status, !!str(st, 'stationId', 'station_id'))
  const group = by === 'moving' && DATE.test(signed) ? 'done' : by
  const item = o.packageItem?.[0] ?? {}, inside = (Array.isArray(o.packageItem) ? o.packageItem : []).map((g: any) => ({ name: str(g, 'itemTitle', 'item_title', 'composeImageTitle'), pic: webImage(str(g, 'itemPic', 'item_pic')) })).filter((g: any) => g.name)
  return {
    // 刚下单的还没有运单号, 记已收到和备注要有别的编号
    no, order: !no && id ? `cn:${id}` : undefined, keys: no && id ? [no, `cn:${id}`] : undefined, trade: /^(TAOBAO|TMALL)$/.test(str(o, 'pkgSource')) && /^\d{10,}$/.test(str(o, 'tradeId')) ? str(o, 'tradeId') : undefined, company: str(o, 'partnerName', 'partner_name') || '快递', group, status,
    title: str(f, 'recommendPackageTitle', 'recommend_package_title') || str(o, 'userRemark') || str(item, 'itemTitle', 'item_title', 'composeImageTitle') || str(f, 'waybillItemName') || (tel.length >= 11 ? `尾号 ${tel.slice(-4)} 的包裹` : '包裹'),
    code: group === 'pickup' ? code : undefined,
    oldCode: group === 'done' ? code : undefined,
    pic: webImage(str(item, 'itemPic', 'item_pic'), str(f, 'recommendPackagePic', 'recommend_package_pic'), str(f, 'waybillItemPic')),
    logo: webImage(str(o, 'partnerLogoUrl', 'partner_logo_url')),
    goods: inside.length > 1 ? inside : undefined,
    tel: str(st, 'mobile', 'phone', 'stationPhone', 'telephone') || undefined,
    hours: str(st, 'officeTime', 'office_time', 'businessHours') || undefined,
    address: str(st, 'stationDeliveryAddress', 'stationAddress', 'address', 'detailAddress') || undefined,
    to: tel.match(/\d{4}$/)?.[0],
    station: str(st, 'stationName', 'station_name') || undefined,
    last: str(o, 'lastLogisticDetail', 'last_logistic_detail') || undefined,
    eta: str(o, 'expectTimeDesc', 'expect_time_desc') || str(o.packageDyn?.packageDynInfo, 'expectTimeDesc') || undefined,
    time: (group === 'done' && signed) || str(o, 'arrivalTime', 'arriveTime', 'inTime', 'inStationTime') || str(st, 'arrivalTime', 'inTime') || undefined,
  }
}

/** 排查用: 只有字段名和状态、来源这类取值, 没有单号、姓名、电话、地址 */
function shapeOf(list: any[]): string {
  const lines = new Map<string, Set<string>>()
  for (const o of list) for (const [prefix, x] of [['', o], ['station.', o.packageStation], ['feature.', o.feature], ['item.', o.packageItem?.[0]], ['dyn.', o.packageDyn?.packageDynInfo]] as [string, any][]) {
    if (!x || typeof x !== 'object') continue
    for (const [k, v] of Object.entries(x)) {
      const set = lines.get(prefix + k) ?? new Set<string>()
      if (/status|source|type|platform|partner(Name|Code)|cpCode/i.test(k) && /^[A-Za-z_\u4e00-\u9fa5]{1,16}$|^\d{1,3}$/.test(String(v))) set.add(String(v))
      lines.set(prefix + k, set)
    }
  }
  return [`包裹 ${list.length} 件`, ...[...lines].sort().map(([k, v]) => v.size ? `${k} = ${[...v].slice(0, 12).join(' | ')}` : k)].join('\n')
}

export const cachedParcels = () => AppStorage.get<ParcelList>(LIST_KEY)

/** 列表原样, 里面有寄件人和收件人, 只放内存 */
const raws = new Map<string, any>()
let rawAsk: Promise<unknown> | null = null
export async function rawParcel(no: string): Promise<any> {
  // 打开以后还没读过列表时读一次
  if (!raws.has(no) && loginState() === 'ok') { rawAsk ??= loadParcels(true, true).catch(e => { rawAsk = null; throw e }); await rawAsk }
  return raws.get(no)
}
/** 菜鸟单独给的派件员电话 */
export const postOf = async (no: string) => { const v = str(await rawParcel(no), 'postmanMobile'); return /^1\d{10}$/.test(v) ? v : undefined }

/** 小组件时间和内存都少, 列表不用翻到底. 新的都在最上面: 上次还没签收的都看到了, 又翻到了以前就有的, 再往后全是早就签收的, 用上次存的 */
export const enough = (old: Parcel[] | undefined, seen: (x: Parcel) => boolean) =>
  Script.env === 'widget' && !!old?.some(seen) && old.every(x => x.group === 'done' || seen(x))

/** 10 分钟内用上次的; 下拉强制刷新也至少隔 1 分钟 */
export async function loadParcels(force = false, now = false): Promise<ParcelList> {
  const old = cachedParcels()
  if (!now && old && Date.now() - old.t < (force ? 60_000 : LIST_TTL)) return old
  const who = current()
  const raw: any[] = [], items: Parcel[] = [], idOf = (x: Parcel) => x.no || x.order, seen = (x: Parcel) => items.some(y => idOf(y) === idOf(x))
  let rest: Parcel[] = []
  for (let page = 1; page <= 10; page++) {
    const r = await call('mtop.cainiao.lpc.packageservice.queryPdsPackageDataList', {
      pageSize: 50, currentPage: page, needTemporality: false, needDynInfo: "{'needFindTemporality':true,'needAppointment':true}",
    })
    const d = r.data ?? r, list = Array.isArray(d.packages) ? d.packages : []
    const good = list.filter((x: any) => x && typeof x === 'object')
    raw.push(...good)
    items.push(...good.map(toParcel))
    if (!list.length || page >= Number(d.totalPage || 1)) break
    if (enough(old?.items, seen)) { rest = old!.items.filter(x => !seen(x)); break }
    await new Promise<void>(ok => { setTimeout(ok, 1200) })
  }
  const next = { t: Date.now(), items: [...items, ...rest], shape: shapeOf(raw) }
  if (who.state !== 'none' && loginState() === 'none') throw new ParcelError('login', '已退出登录')
  if (who.jar.unb !== current().jar.unb) throw new ParcelError('net', '账号换了，下拉重新查')
  raws.clear()
  for (const o of raw) raws.set(str(o, 'mailNo', 'mail_no'), o)
  AppStorage.set(LIST_KEY, next)
  return next
}

// ── 身份码 ──────────────────────────────────────────────
// 淘宝的接口是官方身份码网页自己用的; 菜鸟的来自 polygongfw/pickup-assistant (MIT, 见 LICENSE)
// 姓名、证件号和手机号只交给页面显示, 不存不记. 平台没打码的在这里打码
export type IdInfo = { code: string; seconds: number; phone?: string; name?: string; idCard?: string; certified?: boolean; bound?: boolean; notice?: { title: string; text: string } }
export const maskPhone = (s: string) => s.match(/1\d{2}[*＊•\d]{4}\d{4}/)?.[0].replace(/^(\d{3}).{4}/, '$1****')
const maskId = (s: string) => /^\d{15}(\d{2}[\dXx])?$/.test(s) ? `${s.slice(0, 6)}${'*'.repeat(s.length - 10)}${s.slice(-4)}` : s
const yes = (v: unknown) => v === undefined || v === null ? undefined : String(v) === 'true'
export const inner = (r: any, key: string) => [r, r?.model, r?.data, r?.result, r?.data?.model].find(o => o?.[key] !== undefined && o[key] !== null) ?? {}

/** 官方淘宝身份码页上面那个手机号. 问不到不影响出码, 也不动登录状态 */
const myPhone = () => mtop({ ...loginJar() }, 'mtop.com.cainiao.pickup.user.get', {}).then(r => maskPhone(str(inner(r, 'mobile'), 'mobile')), () => undefined)

export async function identityCode(from: 'taobao' | 'cainiao'): Promise<IdInfo> {
  const phone = myPhone()
  const r = from === 'taobao' ? await call('mtop.cainiao.pickup.identity.getIdentityMessage', {}) : await call('mtop.cainiao.nbpickup.identitycode.get', { appName: 'GUOGUO', verifyVersion: 'V2' })
  const x = inner(r, 'identityCode'), code = str(x, 'identityCode')
  if (!code) {
    const parts = [r, r?.model, r?.data, r?.result].filter(o => o && typeof o === 'object')
    log(`身份码 ${from}: 没有码, 字段 ${parts.map(o => Object.keys(o).join(' ')).join(' | ')}, ${parts.map(o => `${str(o, 'errorCode', 'errCode', 'code')} ${str(o, 'errorMsg', 'errorMessage', 'message', 'msg')}`).join(' ')}`)
    throw new ParcelError('net', '平台没给身份码，过一会儿再试')
  }
  const text = str(x.msgInfo, 'content')
  return {
    code, seconds: from === 'taobao' ? 180 : Math.max(60, Number(str(x, 'expireTime')) || 600), phone: await phone,
    name: str(x, 'fullname', 'fullName') || undefined, idCard: maskId(str(x, 'idCardNumber')) || undefined, certified: yes(x.certificated), bound: yes(x.mobileExists),
    notice: text ? { title: str(x.msgInfo, 'title'), text } : undefined,
  }
}

// ── 商品名和图 ──────────────────────────────────────────
// 包裹列表里常常没有商品, 登录后按单号查物流时才有, 而且只给买家本人
type Goods = { t: number; title?: string; pic?: string; count?: number; host?: string; all?: Parcel['goods'] }
const GOODS_RETRY = 86400_000
const goodsBook = () => AppStorage.get<Record<string, Goods>>(GOODS_KEY) ?? {}
let goodsError = '', filling = false

/** 列表里的包裹, 补上查到的商品 */
export function parcelsWithGoods(): Parcel[] {
  const book = goodsBook()
  const sent = cachedParcels()?.items ?? [], waiting = (AppStorage.get<Unsent>(UNSENT_KEY)?.items ?? []).filter(w => !sent.some(x => x.trade && w.ids.includes(x.trade))).map(w => w.x)
  return [...sent, ...waiting].map(x => {
    const g = book[x.no]
    return g ? { ...x, title: g.title ? g.title + (g.count! > 1 ? ` 等 ${g.count} 件` : '') : x.title, pic: x.pic ?? g.pic, goods: g.all ?? x.goods } : x
  })
}

/** 一件一件补商品, 每件只查到一次为止. 一次最多 12 件, 没有商品的隔天再问 */
export async function fillGoods(onEach: () => void): Promise<void> {
  if (filling || loginState() !== 'ok') return
  filling = true
  try { await askGoods(onEach) } finally { filling = false }
}

async function askGoods(onEach: () => void) {
  const book = goodsBook(), rank = { pickup: 0, moving: 1, done: 2 }
  const due = (cachedParcels()?.items ?? [])
    .filter(x => isNo(x.no) && !x.pic && !book[x.no]?.pic && Date.now() - (book[x.no]?.t ?? 0) > GOODS_RETRY)
    .sort((a, b) => rank[a.group] - rank[b.group]).slice(0, 12)
  goodsError = ''
  for (const [i, x] of due.entries()) {
    if (i) await new Promise<void>(ok => { setTimeout(ok, 1200) })
    if (loginState() !== 'ok') return
    let r: any
    try {
      r = await call('mtop.taobao.logisticstracedetailservice.queryalltrace', {
        mailNo: x.no, appName: 'GUOGUO', actor: 'RECEIVER', isShowItem: true, isStandard: true, isUnique: true, ignoreInvalidNode: true,
      })
    } catch (e) {
      goodsError = (e as Error).message
      if (e instanceof ParcelError && e.kind !== 'net') throw e
      // 淘宝自己说不行的过两小时再问, 没连上网的下次就问
      if (e instanceof ParcelError) AppStorage.set(GOODS_KEY, { ...goodsBook(), [x.no]: { ...goodsBook()[x.no], t: Date.now() - GOODS_RETRY + 2 * 3600_000 } })
      continue
    }
    const list = (Array.isArray(r.result) ? r.result : []).filter((p: any) => str(p, 'mailNo').toUpperCase() === x.no.toUpperCase()).flatMap((p: any) => Array.isArray(p.packageItems) ? p.packageItems : [])
    const first = list.find((g: any) => str(g, 'goodsName')) ?? {}, url = str(first, 'itemPic', 'allPicUrl')
    if (loginState() !== 'ok') return
    AppStorage.set(GOODS_KEY, { ...goodsBook(), [x.no]: { t: Date.now(), title: str(first, 'goodsName') || undefined, pic: webImage(url), count: list.length, all: list.length > 1 ? list.slice(0, 20).map((g: any) => ({ name: str(g, 'goodsName'), pic: webImage(str(g, 'itemPic', 'allPicUrl')) })).filter((g: any) => g.name) : undefined, host: url && (url.match(/^(?:https?:)?\/\/([\w.-]+)/)?.[1] ?? '不是网址') } })
    onEach()
  }
}

/** 排查用: 包裹字段 + 商品查得怎么样, 没有隐私 */
export function report(): string {
  const goods = Object.values(goodsBook())
  return [
    '【淘宝】', cachedParcels()?.shape ?? '还没有查到过包裹',
    `商品: 问过 ${goods.length} 件, 有名字 ${goods.filter(g => g.title).length}, 有图 ${goods.filter(g => g.pic).length}`,
    `图片域名: ${[...new Set(goods.map(g => g.host).filter(Boolean))].join(' | ') || '没有'}`,
    goodsError && `商品出错: ${goodsError}`,
    `在路上的物流字段: ${AppStorage.get<string[]>(NAMES_KEY)?.sort().join(' ') || '还没查过'}`,
  ].filter(Boolean).join('\n')
}

// ── 按单号查物流, 不用登录 ──────────────────────────────
/** tel 是文字里派件员的电话, pics 是送达照片 */
export type Step = { time: string; text: string; status: string; province: string; city: string; tel?: string; pics?: string[] }
export type Point = { latitude: number; longitude: number }
/** 平台自己给的路线: 走过的、还没走的、现在的位置. 只在内存里, 里面可能有收货地址. 有 sketch 的不是平台给的, 是 roads.ts 按城市查的示意路线 */
export type Track = { path: Point[]; ahead: Point[]; here: Point; live: boolean; distance?: string; note?: string; sketch?: { roads: Point[][]; cities: (Point & { name: string })[] } }
/** 顺丰的单号为什么没给物流: 不是自己名下的要手机号后四位、填的没对上、查得太多、没登录 */
export type Lock = 'need' | 'wrong' | 'busy' | 'login'
export type Trace = { company: string; phone?: string; group: Parcel['group']; status: string; steps: Step[]; track?: Track; post?: string; lock?: Lock } & More        // post 是菜鸟列表里写的派件员电话
/** 平台另外给的: 预计送达、签收码、快递员、他手上还剩几件. 只在内存里 */
export type More = { eta?: string; guess?: string; sign?: string; signPic?: string; courier?: string; tel?: string; left?: number; seenAt?: string; face?: string; stars?: number; spot?: SpotInfo; packages?: Pack[] }
/** 取件点另外写着的: 取件时间、说明、电话、地址 */
export type SpotInfo = { name?: string; hours?: string; text?: string; tel?: string; address?: string; at?: Point }
/** 一单拆成几个包裹时的每一个 */
export type Pack = { name: string; status?: string; text?: string; pic?: string; steps?: Step[]; no?: string }
/** 物流文字里写在手机号前面的派件员名字 */
export function manIn(text: string): string | undefined {
  const m = text.match(/([\u4e00-\u9fa5]+)[】\]）)]?[\s，,、（(【[:：]*(?:(?:联系)?(?:电话|手机号?|方式))?[\s:：]*1[3-9]\d{9}(?!\d)/), name = m?.[1].replace(/^.*[的员哥手]/, '') ?? ''
  return /^[\u4e00-\u9fa5]{2,4}$/.test(name) && !/电话|联系|手机|派|快递|客服|站|点|部|司|您|请|已/.test(name) ? name : undefined
}
/** 派件员的电话. 只认说到派件的那几句 */
export const telIn = (text: string) => /派|送|快递员|业务员|小哥|骑手/.test(text) ? text.match(/(?:^|\D)(1[3-9]\d{9})(?!\d)/)?.[1] : undefined
/** 平台自己写的预计送达 */
export const ETA = /预计[^，。；,;]{1,24}?(?:送达|送到|到达)/
/** 物流和操作记录. 里面的预计送达是旧话, 也可能是别的包裹的 */
const PAST = /(logs|loglist|_trace|^(detail|trace|transit)list)$/i
const WHEN = /\d|[今明后][天日晚早]|周|星期/, PROMISE = /付款|下单|拍下|发货|时间|送达.*送达/
/** 在返回的内容里找预计送达, 没说哪天的不算. 平台怎么写就怎么用 */
export function etaIn(o: any, steps: Step[] = []): string | undefined {
  if (typeof o === 'string') {
    const text = o.replace(/<[^>]+>/g, ''), m = text.match(ETA), got = m?.[0]
    if (!got || !WHEN.test(got) || PROMISE.test(got) || steps.some(p => p.text.includes(got)) || (/到达$/.test(got) && /^\s*[【\[\u4e00-\u9fa5]/.test(text.slice(m.index! + got.length)))) return undefined          // 「预计明天到达上海转运中心」不是送到家
    return got
  }
  for (const [k, v] of o && typeof o === 'object' ? Object.entries(o) : []) { const got = PAST.test(k) ? undefined : etaIn(v, steps); if (got) return got }
}
/** 排查用: 哪家没写预计送达时, 记下像预计时间的字段叫什么、长什么样. 只留说时间的那几个字, 数字打码, 别的只写多长 */
const ETA_KEY = 'express.eta'
const SAID = /(?:预计|承诺)?[\d\s:：~～至月日号时分点前后内早中晚上下午今明天周星期一二三四五六小-]{0,20}(?:送达|送到|到达|发货)/
export function noEta(who: string, o: any): void {
  const all = new Set<string>(), walk = (v: any, key: string) => {
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, Array.isArray(v) ? key : k)
    else if (/predict|expect|estimat|promis|arriv|forecast|(^|_)eta$/i.test(key) && v !== '' && v != null) {
      const w = String(v), said = /^(true|false|[\d\s:/.-]+)$/.test(w) ? w : w.match(SAID)?.[0]
      all.add(`${key.replace(/\d+/g, '#').slice(0, 40)}=${said?.replace(/\d/g, '0').slice(0, 30) ?? `文字${w.length}`}`)
    }
  }
  walk(o, '')
  const old = AppStorage.get<Record<string, string>>(ETA_KEY) ?? {}, now = [...all].slice(0, 12).join(' ') || '没有'
  if (old[who] !== now) AppStorage.set(ETA_KEY, { ...old, [who]: now })
}
export const etaReport = () => Object.entries(AppStorage.get<Record<string, string>>(ETA_KEY) ?? {}).map(([who, w]) => `没写预计送达的 ${who}: ${w}`).join('\n')
/** 排查用: 在路上的件, 菜鸟返回里都有哪些字段. 只有名字, 用来看给没给路线和坐标 */
const NAMES_KEY = 'express.names'
export function keepNames(o: any, key = NAMES_KEY): void {
  const all = new Set(AppStorage.get<string[]>(key) ?? []), had = all.size
  const walk = (v: any) => { for (const [k, x] of v && typeof v === 'object' ? Object.entries(v) : []) { if (!Array.isArray(v) && /^[A-Za-z_]\w*$/.test(k)) all.add(k.replace(/\d{4,}/g, '#')); walk(x) } }
  walk(o)
  if (all.size > had) AppStorage.set(key, [...all])
}
const traces = new Map<string, { t: number; data: Trace }>()
export const cleanNo = (s: string) => s.replace(/\s/g, '').toUpperCase()
export const isNo = (s: string) => /^[A-Z0-9-]{8,30}$/.test(cleanNo(s))

/** 15 分钟内用上次的; 用户主动刷新也至少隔 1 分钟 */
export async function loadTrace(no: string, force = false): Promise<Trace> {
  const mailNo = cleanNo(no), hit = traces.get(mailNo)
  if (hit && Date.now() - hit.t < (force ? 60_000 : TRACE_TTL)) return hit.data
  let r: any
  try {
    r = await call('mtop.cainiao.logisticsdetail.packages.pid.orderCode.mailNo.get', { mailNo })
  } catch (e) {
    if (!(e instanceof ParcelError) || e.kind !== 'net') throw e
    const cp = await call('mtop.taobao.logisticsDetailTraceQueryService.queryCpByMailNo', { mailNo })
    r = await call('mtop.taobao.logisticstracedetailservice.queryalltrace', {
      mailNo, cpCode: str(cp.result?.[0], 'tpCode'), actor: 'RECEIVER', isShowAllDetail: true, isShowExceptionDetail: true, isShowExpressMan: true, isShowConsignDetail: true,
      isShowDeliveryProgress: true, isShowStationProxyOrder: true, isShowServiceProvider: true, isStandard: true, isUnique: true, ignoreInvalidNode: true,
    })
  }
  const p = Array.isArray(r.result) ? r.result[0] ?? {} : r.result ?? r
  const nodes = [p.detailList, p.traceList, p.transitList].find(Array.isArray) ?? []
  const steps: Step[] = nodes.map((n: any) => ({
    time: str(n, 'time', 'ocurrTimeStr', 'occurTimeStr', 'gmtCreate', 'statusTime').slice(0, 19),
    text: str(n, 'standerdDesc', 'desc', 'content', 'statusDesc', 'action'),
    status: str(n, 'statusDesc'), province: str(n, 'province'), city: str(n, 'city'), tel: telIn(str(n, 'desc')) ?? telIn(str(n, 'standerdDesc')),      // standerdDesc 里的电话会缩成内部短号
  })).filter((n: any) => n.text).sort((a: any, b: any) => a.time < b.time ? 1 : a.time > b.time ? -1 : 0)
  const status = str(p.status, 'statusDesc') || steps[0]?.status || ''
  const post = str(raws.get(mailNo), 'postmanMobile')
  const data: Trace = {
    post: /^1\d{10}$/.test(post) ? post : undefined,
    company: str(p.companyList?.[0], 'companyName') || str(p, 'cpName', 'companyName', 'logisticsCompanyName') || str(nodes[0], 'tpName') || '快递',
    phone: str(p.companyList?.[0], 'companyContact') || undefined,
    status, steps, group: groupOf(str(p.status, 'statusCode').toUpperCase(), status),
  }
  if (data.group === 'moving' && steps.length && !(data.eta = etaIn(p, steps))) noEta('菜鸟', p)
  if (data.group === 'moving') keepNames(p)
  if (data.steps.length) traces.set(mailNo, { t: Date.now(), data })
  return data
}

/** 派送中的件: 快递员现在在哪、还剩几件. 不是每家快递都给, 没有就是空的 */
export async function delivering(no: string): Promise<{ left?: number; man?: Point; seenAt?: string }> {
  const r = await call('mtop.taobao.logisticstracedetailservice.queryalltrace', { mailNo: cleanNo(no), actor: 'RECEIVER', isShowDeliveryProgress: true, isShowExpressMan: true, isStandard: true, isUnique: true, ignoreInvalidNode: true })
  const p = (Array.isArray(r.result) ? r.result[0] : r.result)?.deliveryProgress ?? {}, latitude = Number(p.expressManLat), longitude = Number(p.expressManLon), left = Number(p.expressManPackages)
  log(`菜鸟派送: 快递员位置${latitude && longitude ? '有' : '没有'}, App 里的地图${String(p.canEnterPackageMapMode) === 'true' ? '能' : '不能'}看`)
  return { left: left > 0 ? left : undefined, seenAt: Number(p.expressManLatestTime) > 0 ? stamp(p.expressManLatestTime) || undefined : undefined, man: latitude && longitude ? { latitude, longitude } : undefined }
}

/** 时间有毫秒和文字两种, 统一成「2026-12-23 10:00:00」 */
export function stamp(v: unknown): string {
  const t = typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : ''
  if (!/^\d{13}$/.test(t)) return /^20\d\d-\d\d-\d\d/.test(t) ? t.slice(0, 19).replace('T', ' ') : ''
  const d = new Date(Number(t)), two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`
}
