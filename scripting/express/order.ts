// 订单信息: 店铺、商品、价格、收货地址、订单编号和时间, 照官方订单详情页的内容
// - 先直接问接口, 问不到或不全时在后台打开官方的订单页, 读它自己收到的数据
// - 淘宝、天猫直接问官方订单详情页用的接口
// - 没有订单的件显示运单信息: 寄件人、收件人、重量、时间
// - 收货人、电话、地址只放内存, 不存不记
import { dyOrder, dyTo } from './douyin'
import { kdRaws } from './jdexpress'
import { sfBill, sfParcels } from './sf'
import { BILLS_KEY, directDetail, directOrder, eraOf, holder, jdTime, loadKd, orderShape, readOrder } from './shops'
import type { ShopId } from './shops'
import { hwStatus, isStore } from './stores'
import { tidy, ParcelError, UNSENT_KEY, cachedParcels, call, loginJar, rawParcel, stamp, webImage } from './taobao'
import type { Parcel, Unsent } from './taobao'

export type Goods = { name: string; pic?: string; spec?: string; price?: string; num?: string }
export type Person = { name: string; tel: string; address: string }
export type OrderInfo = { shop?: string; note?: string; part?: string; goods: Goods[]; prices: [string, string][]; to?: Person; from?: Person; rows: [string, string][]; noTo?: boolean; failed?: ParcelError }      // failed: 只有运单时, 订单为什么没读到. noTo: 这一单官方没有给收货信息这一块

const s = (v: unknown) => typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : ''
const arr = (v: any): any[] => Array.isArray(v) ? v : []
const money = (v: unknown) => { const t = s(v); return /^-?[\d.,]+$/.test(t) ? t.replace(/^(-?)/, '$1¥') : t }
const more = (v: unknown) => Number(v) > 0
/** 只留有内容的 */
const kept = (rows: [string, unknown][]) => rows.map(([k, v]) => [k, s(v)] as [string, string]).filter(([k, v]) => k && v)
const minus = (v: unknown) => more(v) ? `-¥${s(v)}` : ''
const times = (v: unknown) => s(v) ? `x${s(v).replace(/^x/i, '')}` : undefined
/** 平台加密过的姓名地址看不懂, 不显示 */
const readable = (v: unknown) => /[\u4e00-\u9fa5*]/.test(s(v)) ? s(v) : ''
const person = (name: unknown, tel: unknown, address: unknown) => {
  const to = { name: readable(name), tel: /^[\d*+ -]{6,20}$/.test(s(tel)) ? s(tel) : '', address: readable(address) }
  return to.name || to.address ? to : undefined
}

/** 往里找所有符合的对象, 找到的就不再往它里面找 */
function every(o: any, ok: (x: any) => boolean, out: any[] = [], depth = 9): any[] {
  if (!o || typeof o !== 'object' || !depth) return out
  if (!Array.isArray(o) && ok(o)) { out.push(o); return out }
  for (const v of Object.values(o)) every(v, ok, out, depth - 1)
  return out
}

/** 京东的楼层有两种格式: 旧的是 floors[].data, 新的是 data.floors[].subs[].vo. 都摊平成一样的 */
type Floor = { id: string; data: any }
export function jdFloors(all: any[]): Floor[] {
  const out: Floor[] = []
  const walk = (list: any) => arr(list).forEach(f => {
    const id = s(f?.mId) || s(f?.floor_code)
    // 推荐楼层里也有商品, 只要这一单的
    if (/recommend|repurchase|tying|circle|gift/i.test(id)) return
    const data = f?.vo ?? f?.data
    if (data && typeof data === 'object') { out.push({ id, data }); walk(data.shopFloors) }
    walk(f?.subs)
  })
  for (const r of all) { walk(r?.floors); walk(r?.data?.floors) }
  return out
}
/** 不按楼层名认, 按里面的字段认 */
export function jdOrder(all: any[]): OrderInfo | null {
  const floors = jdFloors(all), datas = floors.map(f => f.data), list = datas.flatMap(d => arr(d?.orderInfoItemInfoList)).filter((x, i, all) => all.findIndex(y => s(y?.title) === s(x?.title)) === i)      // 可能分在几层里
  const wares = new Map<string, any>()
  for (const w of every(datas, x => !!s(x.wname))) { const key = s(w.wareId) || s(w.wname); if (!wares.get(key)?.imageurl) wares.set(key, w) }
  if (!list.length && !wares.size) return null
  const people = every([datas, all.map(r => [r?.others, r?.data?.ctx])], x => 'customerName' in x && 'address' in x), to = people.map(x => person(x.customerName, x.mobile, x.address)).find(Boolean), pay = holder(datas, 'shouldPayPrice')
  return {
    shop: s(holder(datas, 'shopName')?.shopName) || undefined,
    goods: [...wares.values()].map(w => ({ name: s(w.wname), pic: webImage(s(w.imageurl)), spec: s(w.propertyExt) || undefined, price: money(w.priceInfo?.actualPrice) || undefined, num: times(w.showNum) ?? times(w.num) })),
    prices: kept([...arr(holder(datas, 'priceDetailList')?.priceDetailList).map((p: any): [string, unknown] => [s(p?.title), money(p?.value)]), [s(pay?.shouldPayText) || '实付', money(pay?.shouldPayPrice)]]),
    to, noTo: people.length ? undefined : true,
    // 看不懂的密文不要, 收货人上面已经有了. 不能只看 decryptStatus, 没加密的几项也带着它
    rows: kept(list.filter((x: any) => !/^(user|address)/i.test(s(x?.type)) && (!x?.decryptStatus || /[\u4e00-\u9fa5]|^[\d\s:.*-]+$/.test(s(x?.value)))).map((x: any): [string, unknown] => [s(x?.title), [s(x?.value), s(x?.subValue)].filter(Boolean).join(' ')])),
  }
}

/** 拼多多的价格单位是分, 时间是秒 */
export function pddOrder(all: any[]): OrderInfo | null {
  const o = every(all, x => (Array.isArray(x.order_goods) || Array.isArray(x.orderGoods)) && ('order_amount' in x || 'orderAmount' in x))[0]
  if (!o) return null
  const get = (k: string) => o[k] ?? o[k.replace(/_(\w)/g, (_, c) => c.toUpperCase())], of = (g: any, k: string) => g?.[k] ?? g?.[k.replace(/_(\w)/g, (_, c) => c.toUpperCase())]
  const yuan = (v: unknown) => /^\d+$/.test(s(v)) ? `¥${(Number(v) / 100).toFixed(2)}` : money(v), when = (k: string) => Number(get(k)) > 0 ? stamp(s(get(k)).padEnd(13, '0')) : ''
  return {
    shop: s(of(get('mall'), 'mall_name')) || undefined,
    goods: arr(get('order_goods')).map(g => ({ name: s(of(g, 'goods_name')), pic: webImage(s(of(g, 'thumb_url'))), spec: s(g?.spec) || undefined, price: yuan(of(g, 'goods_price')) || undefined, num: times(of(g, 'goods_number')) })).filter(g => g.name),
    prices: kept([['实付', yuan(get('order_amount_cent') ?? get('order_amount'))]]),
    to: person(get('receive_name'), [get('mobile'), get('masked_mobile')].map(s).find(v => /^[\d*+ -]{6,20}$/.test(v)), ['province_name', 'city_name', 'district_name', 'street_name', 'shipping_address'].map(k => s(get(k))).join('')),
    rows: kept([['订单编号', get('order_sn')], ['订单状态', get('order_status_prompt') || get('status_prompt')], ['备注', get('buyer_memo')], ['下单时间', when('order_time')], ['付款时间', when('pay_time')], ['发货时间', when('shipping_time')], ['签收时间', when('receive_time')]]),
  }
}

export function miOrder(all: any[]): OrderInfo | null {
  const o = all.map(r => r?.data).find(d => s(d?.order_id))
  if (!o) return null
  return {
    shop: '小米商城',
    goods: every(o.product ?? o.products ?? o.delivers, x => !!s(x.product_name)).map(g => ({ name: s(g?.product_name), pic: webImage(s(g?.image_url)), price: more(g?.price) ? money(g?.price_title) || money(g?.price) : undefined, num: times(g?.product_count) })).filter(g => g.name),
    prices: kept([['商品价格', money(o.original_price)], ['运费', money(o.shipment_expense)], ['活动优惠', minus(o.sales_promotion_reduce_price)], ['红包', minus(o.red_packet_reduce_price)], ['支付优惠', minus(o.total_pay_discount)], ['券卡支付', more(o.ecard_amount) ? money(o.ecard_amount) : ''], ['实付', money(o.real_pay_amount)]]),
    to: person(o.consignee, o.tel, [o.province, o.city, o.district, o.address].map(s).join('')),
    rows: kept([['订单编号', o.order_id], ['订单状态', o.order_status_info?.info], ['下单时间', jdTime(s(o.add_time))], ['发票类型', o.invoice_type_name], ['发票抬头', o.invoice_title]]),
  }
}

export function hwOrder(all: any[]): OrderInfo | null {
  const o = every(all, x => !!s(x.orderCode) && Array.isArray(x.orderItemList ?? x.ordItemList))[0]
  if (!o) return null
  const to = every(all, x => 'consignee' in x && !!(x.address || x.contactAddr || x.detailAddress))[0], fee = o.orderFee ?? o.ordBaseFee ?? {}, pay = arr(o.orderPaymentList)[0]
  return {
    shop: s(holder(o, 'shopName')?.shopName) || '华为商城',
    goods: arr(o.orderItemList ?? o.ordItemList).map(g => ({
      name: s(g?.skuName), pic: g?.photoName ? webImage(`https://res.vmallres.com/pimages/${s(g.photoPath).replace(/^\/+/, '')}428_428_${s(g.photoName)}`) : undefined,
      price: money(g?.orderPrice ?? g?.orderItemFee?.orderPrice ?? g?.ordItemFee?.originalPrice) || undefined, num: times(g?.quantity),
    })).filter(g => g.name),
    prices: kept([['商品价格', money(fee.totalPrice)], ['运费', money(o.deliveryFee ?? fee.deliveryFee)], ['优惠', minus(fee.discountFee)], ['实付', money(o.cashPay ?? fee.cashPay)]]),
    to: to && person(to.consignee, to.mobile || to.phone, s(to.detailAddress) || [to.provinceName ?? to.province, to.cityName ?? to.city, to.districtName ?? to.district, to.streetName ?? to.street, to.contactAddr ?? to.address].map(s).join('')),
    rows: kept([['订单编号', o.orderCode], ['下单时间', jdTime(s(o.orderDate))], ['付款时间', jdTime(s(pay?.paymentDate) || s(pay?.paymentTime))], ['完成时间', jdTime(s(o.completeDate))], ['订单状态', hwStatus(o)]]),
  }
}

/** 页面上「名字 值」成对的字, 值可能在同一行, 也可能在下一行 */
const PRICE = /^(小计|商品小计|商品总[价额]|商品金额|运费|实付款?|实付金额|应付款?|订单总计|总计|合计|共优惠|共减|.{0,5}(优惠券?|立减|满减|红包|京豆|礼品卡|东券|京券|补贴|抵扣))$/
const ROW = /^(订单编号|订单号码?|下单时间|拼单时间|付款时间|支付时间|支付方式|付款方式|发货时间|成交时间|完成时间|送货方式|配送方式|配送时间|期望配送时?间?|运单编?号|发票类型|发票抬头|发票内容)$/
export function pageOrder(text: string): Pick<OrderInfo, 'prices' | 'rows' | 'to'> | null {
  // 价格的符号、整数、小数有时各占一行, 先接起来
  const whole = text.replace(/([¥￥])\s*(\d[\d,]*)(?:\s*(\.\d{1,2})(?!\d))?/g, '$1$2$3').replace(/([-−])\s+(?=[¥￥])/g, '$1')
  const prices: [string, string][] = [], rows: [string, string][] = [], lines = whole.split(/\r?\n/).map(x => x.trim()).filter(Boolean)
  let to: OrderInfo['to']
  lines.forEach((line, i) => {
    // 收货人: 名字和打了星的手机号在一起, 地址在上一行或下一行
    const tel = line.match(/(?:^|\s)(1\d{2}\*{2,8}\d{2,4}|1[3-9]\d{9})$/)?.[1]
    if (tel && !to) {
      const name = line.slice(0, line.lastIndexOf(tel)).trim(), address = [lines[i + 1], lines[i - 1], lines[i - 2]].find(x => x && x.length >= 8 && x.length <= 90 && /[省市区县镇乡]/.test(x) && /[路街道村号楼室苑园区城栋*]/.test(x.slice(4)) && !/快递|快件|签收|派送|送达|包裹/.test(x))
      if (address) to = person(name || (lines[i - 1] !== address && (lines[i - 1] ?? '').length <= 10 ? lines[i - 1] : ''), tel, address)
    }
    const [, k, v] = line.match(/^([^:：\s¥￥]{2,8})[:：\s]*(.*)$/) ?? [], value = (v || lines[i + 1] || '').replace(/\s*复制$/, '')
    if (!k || value.length > 40) return
    if (PRICE.test(k) && /^[-−+]?[¥￥]\d/.test(value) && !prices.some(p => p[0] === k)) prices.push([k, value.replace('￥', '¥').replace('−', '-')])
    if (ROW.test(k) && !rows.some(r => r[0] === k)) rows.push([k, value])
  })
  return prices.length || rows.length || to ? { prices, rows, to } : null
}

/** 淘宝的详情是一块块的, 每块的内容在 fields 里. 字段名来自官方页面的模板 */
/** 新的详情页里的价格: 名字旁边写着金额的都算, 商品自己的不算 */
const cash = (o: any): [string, unknown][] => {
  const word = (v: any) => s(v) || s(v?.text), sum = (x: any) => [word(x.price), word(x.value)].find(v => /^[-−+]?\s*[¥￥]\s*[-−]?\d/.test(v) || /^[-−]?\d+\.\d\d$/.test(v))
  return every(o, x => !!s(x.pic) || (!!(word(x.title) || word(x.name)) && !!sum(x))).filter(x => !s(x.pic)).map(x => [(word(x.title) || word(x.name)).replace(/[:：]$/, ''), money(sum(x)!.replace('￥', '¥'))])
}
export function tbOrder(r: any): OrderInfo | null {
  const all = every(r, x => !!x.fields && typeof x.fields === 'object' && !Array.isArray(x.fields)).map(x => x.fields), of = (k: string) => all.filter(f => k in f)
  const yen = (v: unknown) => money(s(v).replace('￥', '¥')), pairs = (list: any): [string, unknown][] => arr(list).map(p => [s(p?.name).replace(/[:：]$/, ''), yen(p?.value)])
  // 新的详情页把商品放在 item 里, 旁边还有推荐的别的商品
  const items = of('item').map(f => f.item).filter(x => s(x?.title))
  const goods = (items.length ? items : all).filter(f => s(f.title) && (f.priceInfo || f.quantity || f.skuText)).map(f => ({ name: tidy(s(f.title)), pic: webImage(s(f.pic)), spec: (Array.isArray(f.skuText) ? f.skuText.map(s).join(' ') : s(f.skuText)) || undefined, price: yen(f.priceInfo?.actualTotalFee) || yen(f.priceInfo?.promotion) || yen(f.priceInfo?.original) || undefined, num: times(f.quantity) }))
  // 最上面的状态, 比如「交易成功」, 下面还有一行说明
  const tags = kept(of('labels').flatMap(f => arr(f.labels).map((p: any): [string, unknown] => [s(p?.name).replace(/[:：]$/, ''), p?.value])))
  const head = Object.entries(r?.data ?? {}).find(([k, v]: [string, any]) => /orderdetail_title/i.test(`${k} ${s(v?.tag)} ${s(v?.type)}`))?.[1] as any
  // 「我的订单」列表里的没有样式, 状态在最前面
  const top = all.find(f => f.style && s(f.text) && !s(f.title)) ?? (tags.length || r?.hierarchy ? undefined : all.find(f => s(f.text) && !s(f.title))), memo = all.find(f => /备注|留言/.test(s(f.title)) && s(f.content)), words = Object.values(top?.extra && typeof top.extra === 'object' ? top.extra : [top?.extra]).map(s).filter(Boolean).join(' ')
  const to = of('mobilephone')[0], at = of('addressData')[0]?.addressData, fee = of('actualFee')[0]?.actualFee, rows = kept(([...tags] as [string, unknown][]).concat([['订单编号', tags.some(p => /订单(编号|号)/.test(p[0])) ? '' : of('mainOrderId')[0]?.mainOrderId], ['订单状态', top?.text || head?.fields?.title], ['状态说明', words], ['备注', memo?.content]]))
  if (!goods.length && !rows.length) return null
  const prices = kept(all.flatMap(f => [...pairs(f.orderPriceDetails), ...pairs(f.details), ...pairs(f.promotions), ...pairs(f.postFees), ...pairs(f.payDetails)]).concat(r?.hierarchy ? cash(r.data) : []).concat([['商品总价', yen(of('totalFee')[0]?.totalFee?.value)], ['优惠', yen(of('discountFee')[0]?.discountFee?.value)], ['运费', yen(of('postFee')[0]?.postFee?.value)], [s(fee?.name).replace(/[:：]$/, '') || '实付款', yen(fee?.value)]]))
  return {
    shop: s(of('shopName')[0]?.shopName) || s(of('nick')[0]?.nick) || undefined, goods, rows,
    prices: prices.filter(([k], i) => prices.findIndex(p => p[0] === k) === i),
    to: to ? person(to.name, to.mobilephone, to.value) : at && person(at.nick, at.phoneNumber, at.address),
  }
}

const hour = (v: unknown) => stamp(v).slice(0, 16), kilo = (v: unknown) => more(v) ? `${Number(v)} 公斤` : ''
/** 菜鸟列表里的一件 */
export const cnBill = (o: any): OrderInfo => ({
  goods: [], prices: [], from: person(o.senderName, o.senderTel, o.senderAddr), to: person(o.receiverName, o.receiverTel, o.receiverAddr),
  rows: kept([['快递公司', o.partnerName], ['运单号', o.mailNo], ['来源', o.pkgSourceDesc], ['发货时间', hour(o.consignDate)], ['揽收时间', hour(o.gotDate)], ['派送时间', hour(o.deliveryDate)], ['签收时间', hour(o.signedDate)]]),
})
/** 顺丰的一个运单. 官网只用到地址, 姓名电话的字段名没见过, 按名字的样子找 */
export function sfInfo(o: any): OrderInfo {
  const find = (re: RegExp) => { const k = Object.keys(o ?? {}).find(k => re.test(k) && s(o[k])); return k ? s(o[k]) : '' }
  return {
    goods: [], prices: more(o.waybillFee) ? [['运费', money(o.waybillFee)]] : [],
    from: person(find(/^consignor(Cont|Name|Contact)/) || o.originateContacts, find(/^consignor(Mobile|Tel|Phone)/), s(o.consignorAddr) || s(o.originateCityName)),
    to: person(find(/^(addressee|consignee)(Cont|Name|Contact)/) || o.destinationContacts, find(/^(addressee|consignee)(Mobile|Tel|Phone)/), s(o.addresseeAddr) || s(o.destinationCityName)),
    rows: kept([['快递公司', '顺丰速运'], ['运单号', o.waybillno || o.waybillNo], ['计费重量', kilo(find(/^meterageWeight/))], ['实际重量', kilo(find(/^realWeight/))], ['签收时间', hour(jdTime(s(o.endTime)))]]),
  }
}
/** 京东快递列表里的一件 */
export function kdInfo(o: any): OrderInfo {
  const a = o.consignorInfo ?? {}, b = o.consigneeInfo ?? {}, now = o.baseOrderInfo?.cusBaseInfo ?? {}
  const place = (x: any) => { const area = [x?.provinceName, x?.cityName, x?.countyName, x?.townName].map(s).join(''), at = s(x?.address); return at.startsWith(s(x?.provinceName)) && at ? at : area + at }
  return {
    goods: arr(o.goodsInfos).filter(g => s(g?.goodsName)).map(g => ({ name: s(g.goodsName), num: times(g.goodsQuantity?.value ?? g.goodsQuantity) })), prices: [],
    from: person(a.consignorName, a.consignorMobile, place(a.addressInfo)), to: person(b.consigneeName, b.consigneeMobile, place(b.addressInfo)),
    rows: kept([['快递公司', '京东快递'], ['运单号', o.baseOrderInfo?.customOrderNo], ['重量', kilo(now.actualWeight?.value ?? now.actualWeight)], ['签收时间', hour(now.deliveryEndTime)]]),
  }
}

const READ: Partial<Record<ShopId, (all: any[]) => OrderInfo | null>> = { jd: jdOrder, pdd: pddOrder, mi: miOrder, hw: hwOrder }
const seen = new Map<string, { t: number; data: OrderInfo }>()
const notes: Partial<Record<ShopId, string>> = {}      // 排查用, 只有各项的名字
const notesOf: Record<string, string> = {}
export const orderReport = () => Object.entries({ ...notes, ...notesOf }).map(([id, n]) => `订单信息 ${id}: ${n}`).join('\n')
/** 京东列表里只有运单号的件不是京东订单, 没有详情. 只在拼多多驿站里的也没有 */
export const hasOrder = (x?: Parcel): x is Parcel => !!x?.order && x.order !== `jd:${x.no}` && (/^jd:\d+$/.test(x.order) || /^(pdd|mi|hw|dy):./.test(x.order))

/** 这一件能看什么: 商城的订单、淘宝的订单, 都没有时看运单 */
export type Detail = { key: string; title: string; x: Parcel; trade?: string }
export function detailOf(x: Parcel | undefined, bought?: Parcel): Detail | null {
  if (hasOrder(bought)) return { key: bought.order!, title: '订单信息', x: bought }
  if (!x) return null
  if (x.trade && !x.no) return { key: x.order!, title: '订单信息', x, trade: x.trade }
  const mine = x.no ? cachedParcels()?.items.find(p => p.no === x.no) : undefined
  if (mine?.trade) return { key: `tb:${mine.trade}:${x.no}`, title: '订单信息', x, trade: mine.trade }
  return x.no && (mine || sfParcels().some(p => p.no === x.no) || (x.shop === 'jd' && x.order === `jd:${x.no}`)) ? { key: `bill:${x.no}`, title: '运单信息', x } : null
}
const names = (o: any) => Object.keys(o ?? {}).sort().join(' ')
/** 运单: 寄件人和收件人. 顺丰、京东快递自己给的比菜鸟的全 */
async function askBill(x: Parcel): Promise<OrderInfo> {
  const no = x.no
  if (sfParcels().some(p => p.no === no)) {
    try { const o = await sfBill(no); notesOf['顺丰运单'] = names(o); return sfInfo(o) }
    catch (e) { const o = await rawParcel(no).catch(() => null); if (o) return cnBill(o); throw e }
  }
  if (x.shop === 'jd') {
    if (!kdRaws.has(no)) await loadKd()
    const o = kdRaws.get(no)
    if (o) { notesOf['京东快递运单'] = `寄件: ${names(o.consignorInfo)}, 收件: ${names(o.consigneeInfo)}, 地址: ${names(o.consigneeInfo?.addressInfo)}`; return kdInfo(o) }
  }
  const o = await rawParcel(no)
  if (!o) throw new ParcelError('net', '这次没读到运单信息')
  return cnBill(o)
}
const TTID = '201200@taobao_h5_9.18.0'
const FROM = { referer: 'https://main.m.taobao.com/', query: { ttid: TTID, isSec: '0', ecode: '1', AntiFlood: 'true', AntiCreep: 'true', H5Request: 'true', needLogin: 'true', LoginRequest: 'true' } }
/** 官方订单详情页现在用的接口, 有的订单它不给, 官方页面会换回上一版接口, 这里也一样. requestIdentity 只写明是普通网页 */
async function tbDetail(id: string, archive = false): Promise<any> {
  const same = { appVersion: '3.0', appName: 'tborder', bizOrderId: id, ttid: TTID, requestIdentity: '#t#ip##_h5_web_unknown', condition: '{"version":"1.0.0"}' }
  const ok = (r: any, name: string) => {
    const g = r?.global ?? {}, shape = `外层: ${names(r)}; global: ${names(g)} ${s(g.taoTmDegrade)} ${s(g.errorCode)} ${s(g.redirectUrl).split('?')[0]}; ${Object.entries(r?.data ?? {}).map(([k, v]: [string, any]) => `${k}(${names(v?.fields)})`).join(' ') || '没有内容'}; 各块: ${every(r, x => !!x.cellType).map(x => `${s(x.cellType)}(${names(Object.assign({}, ...arr(x.cellData).map((c: any) => c?.fields)))})`).join(' ')}`
    notesOf[name] = shape.replace(/\d{3,}/g, '0').slice(0, 2500)
    return !!tbOrder(r)?.goods.length
  }
  const miss = (name: string) => (e: unknown) => { if (!(e instanceof ParcelError) || e.kind !== 'net') throw e; notesOf[name] = e.message; return null }
  const now = await call('mtop.taobao.order.query.detailv2', {
    ...same, archive, from: 'OrderListActivity', useV2: 'true',
    extParams: JSON.stringify({ weexPage: 'neworderdetail4', isTBH5: 'true', appChannel: '', useNewDetail: true }),
  }, '1.0', FROM).catch(miss('淘宝订单详情'))
  if (now && ok(now, '淘宝订单详情')) return now
  const old = await call('mtop.taobao.query.detail', { ...same, archive: String(archive) }, '1.0', FROM).catch(miss('淘宝订单详情 (上一版)'))
  if (old && ok(old, '淘宝订单详情 (上一版)')) return old
  // 有的订单官方会转去旧的天猫订单页, 那一页用的是和「我的订单」列表同一代的接口
  const first = await call('mtop.order.querydetail', { appVersion: '1.0', appName: 'tborder', bizOrderId: id, requestIdentity: same.requestIdentity }, '4.0', FROM).catch(miss('淘宝订单详情 (旧版)'))
  if (first && ok(first, '淘宝订单详情 (旧版)')) return first
  throw new ParcelError('net', '淘宝没给这一单的详情')
}
const pagesOf = new Map<string, { t: number; who: string; r: any }>()
/** 官方「我的订单」列表, 可以像官方页面那样按商品名搜 */
const askList = (page: number, tabCode: string, name = '') => call('mtop.order.queryBoughtList', { page, tabCode, appVersion: '1.0', appName: 'tborder', ...(name ? { condition: JSON.stringify({ itemTitle: name }) } : {}) }, '4.0', FROM)
/** 一单是 { 编号: [店铺和状态, 商品, 实付, …] } */
const groupsIn = (r: any) => every(r, x => Object.values(x).some(v => Array.isArray(v) && v.some(c => Array.isArray(c?.cellData))))
async function tbList(page: number, name = ''): Promise<any> {
  const key = `${page} ${name}`, who = loginJar().unb ?? '', hit = pagesOf.get(key)
  if (hit && hit.who === who && Date.now() - hit.t < 10 * 60_000) return hit.r
  const r = await askList(page, 'all', name)
  pagesOf.set(key, { t: Date.now(), who, r })
  return r
}
/** 淘宝没发货的. 菜鸟里有运单才有包裹, 这些只在「我的订单 · 待发货」里 */
export async function loadUnsent(force = false): Promise<void> {
  const old = AppStorage.get<Unsent>(UNSENT_KEY), who = loginJar().unb
  if (old && Date.now() - old.t < (force ? 60_000 : 30 * 60_000)) return
  let all: any[]
  try { all = groupsIn(await askList(1, 'waitSend')) } catch (e) {
    notesOf['淘宝待发货'] = (e as Error).message
    if (e instanceof ParcelError && e.kind === 'net') return          // 少了这几件不影响别的
    throw e
  }
  const words = new Set<string>(), items: Unsent['items'] = []
  for (const g of all) {
    const own = tbOrder(g), status = own?.rows.find(p => p[0] === '订单状态')?.[1] ?? '', id = s(every(g, x => !!s(x.mainOrderId))[0]?.mainOrderId) || Object.keys(g).map(k => k.match(/\d{10,}/)?.[0]).find(Boolean)
    words.add(status.slice(0, 12) || '没写')
    // 只要真的在等发货的, 接口没按这一栏给时也不会混进别的
    if (!own?.goods.length || !id || !/待发货|未发货|等待.{0,4}发货|已付款|付款成功/.test(status)) continue
    const goods = own.goods.map(({ name, pic, spec, num }) => ({ name, pic, spec, num })), pay = own.prices.find(p => /实付/.test(p[0]))?.[1]
    items.push({ ids: [...new Set(JSON.stringify(g).match(/\d{10,}/g) ?? [])], x: { no: '', company: '淘宝', title: goods[0].name + (goods.length > 1 ? ` 等 ${goods.length} 件` : ''), pic: goods[0].pic, group: 'moving', status: '待发货', order: `tb:${id}`, trade: id, ordered: own.rows.find(p => /下单时间|创建时间/.test(p[0]))?.[1], brief: { shop: own.shop, pay, goods } } })
  }
  // 刚发货、菜鸟里还没有的: 在「待收货」里就先留着, 免得消失一阵
  const sent = cachedParcels()?.items ?? [], gone = (old?.items ?? []).filter(w => !items.some(y => y.x.order === w.x.order) && !sent.some(x => x.trade && w.ids.includes(x.trade)))
  if (gone.length) {
    const on = await askList(1, 'waitConfirm').then(r => JSON.stringify(groupsIn(r)), () => null)          // 没问到的先照旧
    for (const w of gone) if (on === null) items.push(w); else if (on.includes(w.x.trade!)) items.push({ ...w, x: { ...w.x, status: '已发货' } })
  }
  notesOf['淘宝待发货'] = `${all.length} 单, 列出 ${items.length}, 状态 ${[...words].join(' ') || '没有'}`
  if (loginJar().unb === who) AppStorage.set(UNSENT_KEY, { t: Date.now(), items })
}
/** 先在订单列表里找到这一单, 再用列表里写的编号问详情: 菜鸟给的编号可能只是其中一件商品的. 详情不给时用列表里的. 哪里都没有的是 null, 多半是别人买的 */
async function askTbOrder(id: string, name: string): Promise<any> {
  const told: string[] = []
  let own: any = null, read = false
  for (const [page, word] of [...(name ? [[1, name]] : []), [1, ''], [2, ''], [3, '']] as [number, string][]) {
    const how = word ? '按商品名搜' : `第 ${page} 页`
    try {
      const all = groupsIn(await tbList(page, word))
      if (all.length) read = true
      own = all.find(g => JSON.stringify(g).includes(id))
      told.push(`${how} ${all.length} 单${own ? ', 找到' : ''}`)
      if (own || (!word && !all.length)) break
    } catch (e) {
      if (!(e instanceof ParcelError) || e.kind !== 'net') throw e
      told.push(`${how}: ${e.message}`)
      if (!word) break
    }
  }
  // 整单的编号和有没有归档, 列表里写着的才准
  const main = s(every(own, x => !!s(x.mainOrderId))[0]?.mainOrderId) || id, archive = every(own, x => 'archive' in x).some(x => String(x.archive) === 'true')
  if (own) told.push(`编号${main === id ? '一样' : '不一样'}, ${archive ? '已归档' : '没归档'}`)
  try { return await tbDetail(main, archive) } catch (e) {
    if (!(e instanceof ParcelError) || e.kind !== 'net') throw e
    told.push(`详情: ${e.message}`)
    if (!own && !read) throw e          // 列表也没读到, 不能说不是自己的
    return own ?? null
  } finally { notesOf['淘宝订单列表'] = told.join('; ') }
}
/** 淘宝的订单加上菜鸟的寄件人和时间. 订单读不到时至少有运单 */
async function askTaobao(d: Detail): Promise<OrderInfo> {
  // 订单和运单一起问
  const asked = askTbOrder(d.trade!, /^(尾号 \d+ 的)?包裹$/.test(d.x.title) ? '' : d.x.title.replace(/ 等 \d+ 件$/, ''))
  asked.catch(() => { /* 原因下面会处理 */ })
  const bill = d.x.no ? await askBill(d.x).catch(() => null) : null
  try {
    const r = await asked, own = tbOrder(r)
    if (!r && bill) { notesOf['淘宝订单'] = '不在最近的订单里'; return { ...bill, note: '这件不在你最近的淘宝订单里，可能是别人买给你的，也可能是比较早的订单，所以只有运单信息。' } }
    notesOf['淘宝订单'] = own ? `商品 ${own.goods.length}, 价格 ${own.prices.map(p => p[0]).join(' ') || '没有'}, 收货人 ${own.to ? '有' : '没有'}, 其他 ${own.rows.map(p => p[0]).join(' ') || '没有'}` : `认不出, 外层: ${names(r)}, 里面: ${names(r?.data)}`
    if (!own) throw new ParcelError('net', '淘宝没返回这一单')
    return { ...own, to: own.to ?? bill?.to, from: bill?.from, rows: [...own.rows, ...(bill?.rows ?? []).filter(([k]) => !own.rows.some(r => r[0] === k))] }
  } catch (e) {
    if (!notesOf['淘宝订单']?.startsWith('认不出')) notesOf['淘宝订单'] = (e as Error).message
    if (!bill) throw e          // 有运单就先看运单, 原因写在上面
    return { ...bill, part: (e as Error).message, failed: e instanceof ParcelError ? e : undefined }
  }
}

/** 订单列表里就有的那些, 不用再问 */
export const briefOrder = (x: Parcel): OrderInfo | null => x.brief ? {
  shop: x.brief.shop, goods: x.brief.goods, prices: x.brief.prices ?? (x.brief.pay ? [['实付', x.brief.pay]] : []), rows: kept([['订单编号', x.order!.slice(x.order!.indexOf(':') + 1)], ['下单时间', x.ordered], ['订单状态', x.status]]),
} : null
const AppStorage = Storage as unknown as { get<T>(k: string): T | null; set(k: string, v: unknown): void }
const saved = () => AppStorage.get<Record<string, OrderInfo>>(BILLS_KEY) ?? {}
/** 签收了的订单不会再变, 存下来下次马上显示. 收货人和寄件人不存 */
function keepBill(key: string, { to, from, ...rest }: OrderInfo) {
  const { [key]: _, ...others } = saved()
  AppStorage.set(BILLS_KEY, Object.fromEntries([[key, rest], ...Object.entries(others)].slice(0, 60)))
}
export const seenOrder = (key: string) => seen.get(key)?.data ?? saved()[key] ?? null

const asking = new Map<string, Promise<OrderInfo>>()
/** 物流页会提前来问, 同一单正在问时一起等 */
export function loadDetail(d: Detail, force = false): Promise<OrderInfo> {
  const hit = seen.get(d.key), now = asking.get(d.key)
  if (hit && Date.now() - hit.t < (force ? 30_000 : 10 * 60_000)) return Promise.resolve(hit.data)
  if (now) return now
  // 签收了的不会再变, 存过就不再问. 下拉可以重读
  const old = !force && d.key === d.x.order && d.x.group === 'done' ? saved()[d.key] : undefined
  if (old?.goods.length && old.rows.length) return Promise.resolve(old)
  const from = eraOf(d.x.shop as ShopId)
  const p = (d.trade ? askTaobao(d) : d.key.startsWith('bill:') ? askBill(d.x) : askOrder(d.x)).then(data => { if (eraOf(d.x.shop as ShopId) !== from) return data; if (!data.part) seen.set(d.key, { t: Date.now(), data }); if (d.key === d.x.order && d.x.group === 'done' && data.prices.length && d.x.shop !== 'dy') keepBill(d.key, data); return data }).finally(() => asking.delete(d.key))
  asking.set(d.key, p)
  return p
}
/** 收货人能不能点一下再查 */
export const canAskTo = (d: Detail, data: OrderInfo) => (!!d.trade && !!d.x.no) || (d.key.startsWith('pdd:') && !!d.x.no) || (d.key.startsWith('dy:') && !/待发货|等待发货/.test(d.x.status)) || (d.key.startsWith('jd:') && (!data.noTo || !!d.x.no))
/** 用户点了才查收货人: 先问快递公司, 京东没有的再看官方页面上写的. 只放内存 */
export async function loadTo(d: Detail): Promise<OrderInfo['to']> {
  const x = d.x, read = (text: string) => pageOrder(text)?.to
  let to = d.key.startsWith('dy:') ? await dyTo(x) : undefined, polls = 0
  if (!to && x.no) to = (await askBill(x).catch(() => null))?.to
  if (!to && d.key.startsWith('jd:') && !seenOrder(d.key)?.noTo) to = (await readOrder<{ to: OrderInfo['to'] }>(x, (_, text) => {
    const got = read(text)
    if (text) polls++
    return got ? { to: got } : polls > 16 ? { to: undefined } : null
    // 最后一个是排查用的: 页面上打码的字长什么样, 汉字和数字都换掉
  }, text => ({ to: read(text) }), text => { notesOf['京东收货人'] = `${read(text) ? '有' : '没有'}, 页面: ${text.split('\n').filter(l => l.includes('*')).slice(0, 6).map(l => l.trim().replace(/[\u4e00-\u9fa5]/g, '字').replace(/[A-Za-z]/g, 'a').replace(/\d/g, '0').slice(0, 40)).join(' | ') || `没有打码的字, 共 ${text.length} 字`}` })).to
  const hit = seen.get(d.key), data = hit?.data ?? saved()[d.key]
  if (to && data) seen.set(d.key, { t: hit?.t ?? Date.now(), data: { ...data, to } })
  return to
}
export const loadOrder = (x: Parcel, force = false) => loadDetail({ key: x.order!, title: '', x }, force)
async function askOrder(x: Parcel): Promise<OrderInfo> {
  if (x.shop === 'dy') return dyOrder(x)
  const id = x.shop as ShopId
  const read = READ[id] ?? (() => null)
  let data = isStore(id) ? await directOrder(id, x.order!.slice(3)).then(r => read([r])).catch(() => null) : null
  // 数据、页面上的字、订单列表里的, 前面没有的用后面的补
  const fill = (own: OrderInfo | null, text: string): OrderInfo | null => {
    const page = pageOrder(text), brief = briefOrder(x)
    if (!own && !page) return null
    const pick = (k: 'goods' | 'prices' | 'rows'): any[] => own?.[k].length ? own[k] : (k !== 'goods' && page?.[k].length ? page[k] : brief?.[k]) ?? []
    return { ...own, shop: own?.shop || brief?.shop, goods: pick('goods'), prices: x.shop === 'pdd' && x.brief?.prices ? x.brief.prices : pick('prices'), rows: pick('rows'), to: own?.to ?? page?.to }
  }
  // 直连和网页收到的是同一份, 有商品和价格就不用再开网页
  let first = ''
  if (!isStore(id)) data = await directDetail(x, r => { const own = read([r]); first = `商品 ${own?.goods.length ?? 0} 价格 ${own?.prices.length ?? 0} 其他 ${own?.rows.length ?? 0}`; return own?.goods.length && (own.rows.length || own.prices.length) ? fill(own, '') : null })
  if (!isStore(id) && !data) first = `先直连: ${first} ${orderShape}; `
  let came = 0
  try {
    data ??= await readOrder<OrderInfo>(x, (all, text) => {
      const own = read(all)
      if (id !== 'jd') return own && fill(own, text)
      // 收货人是加密的, 等用户点了再查
      if (own?.goods.length && own.rows.length && own.prices.length) return own
      // 京东的数据到了, 但有几项认不出来: 等页面画好, 用页面上的字补
      if (own || all.some(r => r?.__main && s(r.code) === '0')) came++          // 每 1/4 秒来一次
      return came > 6 ? fill(own, text) : null
    }, text => fill(null, text))
  } catch (e) { notes[id] = `${(e as Error).message} ${orderShape}`; throw e }
  notes[id] = `商品 ${data.goods.length}, 价格 ${data.prices.map(p => p[0]).join(' ') || '没有'}, 收货人 ${data.to ? '有' : '没有'}, 其他 ${data.rows.map(r => r[0]).join(' ') || '没有'}${isStore(id) ? '' : `; ${first} ${orderShape}`}`
  if (!data.goods.length) data.goods = [{ name: x.title, pic: x.pic }]
  return data
}
