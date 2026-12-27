// 小米商城、华为商城的订单怎么读. 主要为了运单号、商品名和商品图, 和顺丰那件对上
// 直接问官方接口, 问不到再读官方网页收到的数据
import { groupBy, jdTime } from './shops'
import { telIn, webImage } from './taobao'
import type { Parcel, Step } from './taobao'

export type StoreId = 'mi' | 'hw'
export type StoreTrace = { nos: string[]; company?: string; steps: Step[] }
/** form: 按表单发, 否则发 JSON */
export type Ask = { url: string; body: Record<string, unknown>; form?: boolean; headers?: Record<string, string> }
type Store = {
  name: string
  orders: string
  enter?: string          // 登录从这里进, 没有就从订单页
  site: RegExp             // 只收、只放回这些域名的 Cookie
  sso: RegExp              // 账号中心. 商城的登录过几天就到期, 官方网页靠它自动续上. 只放回网页, 不发给接口
  cookie?: string          // 登录后才有的 Cookie. 没有写的, 看到订单才算登录
  login: RegExp
  urls: string             // 只抄这些接口的返回
  page: (id: string) => string
  list: (r: any) => any[] | null
  idOf: (o: any) => string
  word: (o: any) => string
  read: (o: any) => Parcel | null
  trace: (all: any[]) => StoreTrace | null         // null 是还没等到
  direct: { list: (page: number) => Ask; one?: (id: string) => Ask }          // 不开网页直接问. 网页自己也是这样发的, 没有签名
}

const s = (v: unknown) => typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : ''
const arr = (v: any): any[] => Array.isArray(v) ? v : []
/** 不是包裹的不列. 付了款还没发货的要列 */
const NOT_SENT = /取消|关闭|退款|售后|待付|待支付|未支付|处理中|待处理|已提交|审核|定金|订金|尾款|预约|自提|取货/
const miAsk = (path: string, body: Record<string, unknown>): Ask => ({ url: `https://m.mi.com/v1/miorder/${path}`, form: true, headers: { 'X-User-Agent': 'channel/mishop platform/mishop.m' }, body: { client_id: '180100031051', channel_id: '', webp: 1, ...body } })
const isBill = (v: string) => /^[A-Za-z0-9]{8,30}$/.test(v)
const SIGNED = /已签收|签收人|已妥投|已送达|[被由].{1,12}签收/

const step = (time: string, text: string): Step => ({ time: jdTime(time), status: SIGNED.test(text) ? '已签收' : '', text, province: '', city: '', tel: telIn(text) })
const sorted = (steps: Step[]) => steps.filter(x => x.text).sort((a, b) => a.time < b.time ? 1 : a.time > b.time ? -1 : 0)

function parcel(shop: StoreId, id: string, status: string, goods: { name: string; pic: string }[], more: Partial<Parcel> = {}): Parcel | null {
  if (!id || !status || NOT_SENT.test(status)) return null
  const name = goods[0]?.name || `${STORES[shop].name}订单`
  return {
    no: '', order: `${shop}:${id}`, shop, company: STORES[shop].name, title: name + (goods.length > 1 ? ` 等 ${goods.length} 件` : ''),
    group: groupBy(status, ''), status, pic: webImage(goods[0]?.pic ?? ''), brief: goods.length ? { goods: goods.map(g => ({ name: g.name, pic: webImage(g.pic) })) } : undefined, ...more,
  }
}

// ── 华为 ────────────────────────────────────────────────
// 编号和文字照官方页面: 1 2 3 是付了款还没出库
const HW_STATUS: Record<string, string> = { 4: '正在出库', 5: '等待发货', 501: '部分出库', 6: '待收货', 601: '部分发货', 7: '已完成' }
export const hwStatus = (o: any) => { const n = s(o?.status) || s(o?.orderStatus); return s(o?.ordBaseExt?.cancelFlag) === '1' ? '' : HW_STATUS[n] ?? (/^[123]$/.test(n) && s(o?.paymentStatus) === '1' ? '等待出库' : '') }
const hwGoods = (o: any) => arr(o?.ordItemList ?? o?.orderItemList)

/** 物流页有新旧两种返回, 名字不一样, 所以整份翻一遍. 一单可能分几个包裹, 发票的不要 */
function hwTrace(all: any[]): StoreTrace | null {
  const nos: string[] = [], logs = new Map<string, any[]>()
  let company = '', seen = false
  const walk = (x: any, no: string) => {
    if (!x || typeof x !== 'object') return
    if (Array.isArray(x)) { x.forEach(y => walk(y, no)); return }
    const own = x.orderLogisticsInfo ?? x, bill = s(own.logisticsRefId) || s(own.logisticsNumbers)
    if (isBill(bill)) {
      if (s(own.logisticsType) && s(own.logisticsType) !== '0') return
      no = bill
      if (!nos.includes(bill)) nos.push(bill)
      company ||= s(own.logisticsName) || s(own.expressName)
    }
    // logType 1 是商城自己的处理记录
    const text = s(x.logDescription) || s(x.disposeInfo)
    if (text && s(x.logType) !== '1') logs.set(no, [...logs.get(no) ?? [], step(s(x.disposeTimeInfo) || s(x.disposeDate), text)])
    for (const v of Object.values(x)) walk(v, no)
  }
  for (const r of all) if (r?.orderDetail || r?.orderDetails) { seen = true; walk(r, '') }
  return seen ? { nos, company: company || undefined, steps: sorted(logs.get(nos[0] ?? '') ?? logs.get('') ?? []) } : null
}

export const STORES: Record<StoreId, Store> = {
  mi: {
    name: '小米商城', orders: 'https://m.mi.com/order/list', direct: { list: n => miAsk('order_list', { type: '', ...(n > 1 ? { pageindex: n } : {}) }), one: id => miAsk('order_view', { order_id: id }) }, site: /(^|\.)mi\.com$/i, sso: /(^|\.)xiaomi\.com$/i, cookie: 'serviceToken', login: /\/\/account\.xiaomi\.com/i,
    urls: 'miorder\\/order_(list|view)', page: id => `https://m.mi.com/order/view/${id}`,
    list: r => /\/order_list$/.test(s(r?.__url)) && Array.isArray(r?.data?.list) ? r.data.list : null,
    idOf: o => s(o?.order_id), word: o => s(o?.order_status_info?.info),
    read: o => o?.pickup_info?.is_pick_up ? null : parcel('mi', s(o?.order_id), s(o?.order_status_info?.info), arr(o?.product).map(g => ({ name: s(g?.product_name), pic: s(g?.image_url) })), { ordered: jdTime(s(o?.add_time)) || undefined }),
    trace: all => {
      const got = all.find(r => /\/order_view$/.test(s(r?.__url)) && r?.data)
      if (!got) return null
      const sent = arr(got.data.delivers).filter(d => isBill(s(d?.express_sn)))
      return { nos: sent.map(d => s(d.express_sn)), company: s(sent[0]?.express_name) || undefined, steps: sorted(arr(sent[0]?.express_trace).map(t => step(s(t?.time), s(t?.track)))) }
    },
  },
  hw: {
    // 商城自己的入口要的是低权限登录, 账号中心不留登录, 几小时后续不上. 同一个官方登录页, 不要那两项就是普通登录
    enter: `https://oauth-login.cloud.huawei.com/oauth2/v3/authorize?response_type=code&access_type=offline&client_id=10049053&req_client_type=26&login_channel=26000002&redirect_uri=${encodeURIComponent('https://m.vmall.com/account/atlogin?url=https%3A%2F%2Fm.vmall.com%2Fmember%2Forder')}&scope=openid+https%3A%2F%2Fwww.huawei.com%2Fauth%2Faccount%2Fbase.profile+https%3A%2F%2Fwww.huawei.com%2Fauth%2Faccount%2Faccountlist`,
    name: '华为商城', orders: 'https://m.vmall.com/member/order', site: /(^|\.)vmall\.com$/i, sso: /(^|\.)huawei\.com$/i, login: /\/\/[\w.-]*\.huawei\.com/i,
    direct: { list: n => ({ url: 'https://openapi.vmall.com/mcp/order/queryOrderListNoneCar', body: { pageNo: n, pageSize: 10, live: 1, queryHis: false, optionalDataForEopRtn: ['shopBaseInfo'], optionalDataList: ['skuCodeTopicDTO'], sortType: 'DESC', fromRN: true, portal: 2, country: 'CN', lang: 'zh_CN' } }),
      one: id => ({ url: 'https://openapi.vmall.com/mcp/v2/order/queryOrderDetail', body: { orderCode: id, live: 0, optionalDataList: ['orderDetail', 'orderContactList', 'orderDelivery', 'orderShipmentList', 'orderLogisticsList', 'orderLogList', 'orderServiceLog'], optionalDataForEopRtn: ['orderShipmentPackages', 'unShipProductInfoList', 'fromRN', 'shippingTimeMsg', 'storeFlashSendLogistics'], portal: 2, country: 'CN', lang: 'zh_CN' } }) },
    urls: 'mcp\\/(v\\d\\/)?(order\\/queryOrder(List|Detail)|queryUserOrderDetail)', page: id => `https://m.vmall.com/bpreact/order/trace?orderCode=${id}`,
    list: r => /queryOrderList/.test(s(r?.__url)) && Array.isArray(r?.orderList) ? r.orderList : null,
    idOf: o => s(o?.orderCode), word: o => `${s(o?.status) || s(o?.orderStatus)}`,
    // 2 和 6 是到店自己取的
    read: o => !hwStatus(o) || /^[26]$/.test(s(o?.deliveryMode)) ? null : parcel('hw', s(o?.orderCode), hwStatus(o),
      hwGoods(o).map(g => ({ name: s(g?.skuName), pic: g?.photoName ? `https://res.vmallres.com/pimages/${s(g.photoPath).replace(/^\/+/, '')}428_428_${s(g.photoName)}` : '' })), { ordered: jdTime(s(o?.orderDate)) || undefined, time: jdTime(s(o?.completeDate)) || undefined }),
    trace: hwTrace,
  },
}
export const STORE_IDS: StoreId[] = ['mi', 'hw']
export const isStore = (id?: string): id is StoreId => STORE_IDS.includes(id as StoreId)
