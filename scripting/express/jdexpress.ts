// 京东快递: 官方网页 logistics-mrd.jd.com 用的接口, 不用签名, 带京东登录 Cookie 就行
// 登录由 shops.ts 管, Cookie 只发给 lop-proxy.jd.com
import { fetch } from 'scripting'
import { ParcelError, UA, maskPhone, stamp, telIn, webImage } from './taobao'
import type { IdInfo, More, Parcel, Step } from './taobao'

export const JD_LOGO = 'https://img.alicdn.com/imgextra/i4/6000000001570/O1CN011NT6Spx0YnDsG2P_!!6000000001570-2-urc.png'
const s = (v: unknown) => typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : ''

/** 京东快递的几个官方网页走同一个网关, 只是网站名和编号不同 */
async function call(cookie: string, path: string, body: unknown, host = 'logistics-mrd.jd.com', app: object = { appid: 158, ticket_type: 'm', biz: 'express' }, client: object = { appName: 'c2c', client: 'm' }): Promise<any> {
  const res = await fetch(`https://lop-proxy.jd.com${path}`, {
    method: 'POST', timeout: 15,
    headers: {
      'User-Agent': UA, Origin: `https://${host}`, Referer: `https://${host}/`, Cookie: cookie, 'Content-Type': 'application/json;charset=UTF-8', 'LOP-DN': host,
      AppParams: JSON.stringify(app), ClientInfo: JSON.stringify(client),
    },
    body: JSON.stringify([body]),
  } as any)
  if (res.status === 401) throw new ParcelError('login', '京东快递不认这次登录')
  try { return JSON.parse(await res.text()) } catch { throw new ParcelError('net', `京东快递返回的内容看不懂 (${res.status})`) }
}

// 官方网页里的状态. 6 是已取消, 不列
const STATUS: Record<string, [string, Parcel['group']]> = {
  1: ['待揽件', 'moving'], 2: ['运输中', 'moving'], 3: ['派送中', 'moving'], 4: ['已签收', 'done'], 5: ['已拒收', 'done'], 7: ['异常', 'moving'], 8: ['已揽件', 'moving'], 9: ['待自提', 'pickup'],
}
export function fromKd(o: any): Parcel | null {
  const b = o?.baseOrderInfo, no = s(b?.customOrderNo).toUpperCase(), known = STATUS[s(b?.cusBaseInfo?.orderStatus)], ship = o?.shipmentInfo ?? {}
  if (!no || !known) return null
  // 寄件时拍的照片, 官方列表也拿它当包裹图
  const shot = (Array.isArray(o.attachmentInfos) ? o.attachmentInfos : []).find((x: any) => x?.attachmentType === 'pickUp'), eta = known[1] === 'moving' ? stamp(ship.planDeliveryTime) || stamp(ship.originalPromiseTime) : ''
  return {
    no, order: `jd:${no}`, shop: 'jd', company: '京东快递', logo: JD_LOGO, title: s(o.goodsInfos?.[0]?.goodsName) || `京东快递 尾号 ${no.slice(-4)}`,
    // receiveCode 是收件人的取件码; 旁边的 pickupCode 是寄件用的, 不能拿来显示
    ...(known[1] === 'pickup' ? { code: s(ship.receiveCode) || s(ship.extendProps?.waitSelfMessage) || undefined, station: s(ship.endStation?.stationName) || undefined, address: s(ship.endStation?.addressInfo?.address) || undefined, tel: s(ship.endStation?.telephone) || undefined } : {}),
    pic: webImage(s(o.cargoInfos?.[0]?.imageUrl), s(shot?.cusAttachmentInfoDtoList?.find((x: any) => String(x?.fileFormatType) === '2')?.attachmentUrlList?.[0]), s(shot?.attachmentUrl)), eta: eta ? `预计 ${eta.slice(5, 16)} 送达` : undefined,
    group: known[1], status: s(b.cusBaseInfo.orderStatusName) || known[0], to: String(o.consigneeInfo?.consigneeMobile ?? '').match(/\d{4}$/)?.[0], time: (known[1] === 'done' && stamp(b.cusBaseInfo.deliveryEndTime)) || undefined,
  }
}

/** 快递员, 只放内存. 列表里的和单独问到的字段名不一样 */
const men = new Map<string, More>()
const manOf = (name: unknown, tel: unknown, face: unknown, level: unknown): More => {
  const stars = Math.round(Number(level)), phone = s(tel)
  return Object.fromEntries(Object.entries({ courier: s(name) || undefined, tel: /^[\d,-]{8,20}$/.test(phone) ? phone : undefined, face: webImage(s(face)), stars: stars >= 1 && stars <= 5 ? stars : undefined }).filter(([, v]) => v !== undefined))
}
let manShape = ''          // 排查用, 只有字段名
/** 列表原样, 里面有寄件人和收件人, 只放内存 */
export const kdRaws = new Map<string, any>()
export const forgetMen = () => { men.clear(); kdRaws.clear(); photos.clear() }
export const kdManReport = () => manShape && `京东快递员: ${manShape}`
/** 送这件的快递员, 签收以后也有. 官方网页的签收照片页用的接口 */
export async function kdMan(cookie: string, no: string): Promise<More> {
  const old = men.get(no)
  if (old?.face && old.tel) return old
  const r = await call(cookie, '/order/queryStaffInfoFromTrace', { waybillCode: no, pin: '' }), d = r?.data ?? {}
  manShape = Object.keys(d).sort().join(' ') || `没给, 外层: ${Object.keys(r ?? {}).join(' ')}`
  const man = { ...old, ...manOf(d.staffName, d.phone, d.operatorPhotoUrl, d.starLevel) }
  men.set(no, man)
  return man
}

/** 签收照片. 官方网页的签收照片页用的接口, 直接返回图片地址 */
const photos = new Map<string, string>()
export async function kdPhoto(cookie: string, no: string): Promise<string | undefined> {
  if (photos.has(no)) return photos.get(no)
  const url = s((await call(cookie, '/order/getSignImageOssUrlWithPin', no))?.data)
  const pic = webImage(url.replace(/^http:/, 'https:').replace('.local', '.com'))
  if (pic) photos.set(no, pic)
  return pic
}

/** 签收验证码, 只放内存 */
export const kdSigns = new Map<string, string>()
const PAGE = 20
/** 我收的件, 最近 60 件, 包括已签收的. shape 是排查用的, 只有字段名和状态编号 */
export async function kdList(cookie: string): Promise<{ items: Parcel[]; shape: string }> {
  const ask = (pageNum: number) => call(cookie, '/order/searchOrderNew', {
    operator: '', channelInfo: { versionRequest: 0, orderMedium: 'JD-H5', businessEntry: '800' },
    baseCondition: { searchTypeList: [1] }, pageInfo: { pageSize: PAGE, pageNum }, extendProps: { volumeUnit: 'M3', version: 1 },
  })
  const r = await ask(1), first = r?.packageReceiveData?.orderInfos
  if (!Array.isArray(first)) throw new ParcelError('net', `京东快递没返回列表, 字段: ${Object.keys(r ?? {}).join(' ')}`)
  const list = [...first], numbers = new Set(first.map(o => s(o?.baseOrderInfo?.customOrderNo)))
  // 后面的页读不到不影响前面的
  for (let n = 2, size = first.length; n <= 3 && size === PAGE; n++) {
    await new Promise<void>(ok => { setTimeout(ok, 500) })
    const more = await ask(n).then(r => r?.packageReceiveData?.orderInfos).catch(() => null), fresh = (Array.isArray(more) ? more : []).filter((o: any) => !numbers.has(s(o?.baseOrderInfo?.customOrderNo)))
    if (!fresh.length) break
    fresh.forEach((o: any) => numbers.add(s(o?.baseOrderInfo?.customOrderNo)))
    list.push(...fresh)
    size = more.length
  }
  for (const o of list) { const no = s(o?.baseOrderInfo?.customOrderNo).toUpperCase(), sign = s(o?.shipmentInfo?.extendProps?.signVerifyCode); if (no) kdRaws.set(no, o); if (no && sign) kdSigns.set(no, sign); const p = o?.shipmentInfo?.endStation?.staffInfo; if (no && p) men.set(no, { ...manOf(p.staffName, p.staffTelephone, p.staffAvatar, p.starLevel), ...men.get(no) }) }
  const items = list.map(fromKd).filter((x): x is Parcel => !!x), keys = (o: any) => Object.keys(o ?? {}).sort().join(' ') || '没有', b = list[0]?.baseOrderInfo
  return { items, shape: [`${list.length} 件, 列出 ${items.length} 件`, `状态: ${[...new Set(list.map(o => s(o?.baseOrderInfo?.cusBaseInfo?.orderStatus)))].join(' ')}`, `字段: ${keys(list[0])}`, `单号: ${keys(b)}`, `扩展: ${keys(b?.extendProps)}`, `状态字段: ${keys(b?.cusBaseInfo)}`, `配送: ${keys(list[0]?.shipmentInfo)}`, `配送扩展: ${keys(list[0]?.shipmentInfo?.extendProps)}`, `站点: ${keys(list[0]?.shipmentInfo?.endStation)}`, `货物: ${keys(list[0]?.goodsInfos?.[0] ?? list[0]?.cargoInfos?.[0])}`].join('\n') }
}

/** 送达照片这类附件的图片地址 */
const picsOf = (list: unknown): string[] | undefined => {
  const all = (Array.isArray(list) ? list : []).flatMap((a: any) => [a?.attachmentUrl, ...(Array.isArray(a?.attachmentUrlList) ? a.attachmentUrlList : [])]).map(v => webImage(s(v))).filter((v): v is string => !!v)
  return all.length ? [...new Set(all)] : undefined
}
export async function kdSteps(cookie: string, no: string): Promise<Step[]> {
  const r = await call(cookie, '/order/queryExpressTraceGroupPublicNew', { entrance: 'JDAPP', client: '2', apiVersion: '1.0.0', source: 4, productType: 10, waybillCode: no, phoneLast4: '', pin: '' })
  const groups: any[] = Array.isArray(r?.data?.waybillTraceDtos) ? r.data.waybillTraceDtos : []
  return groups.flatMap(g => (Array.isArray(g?.waybillTraceList) ? g.waybillTraceList : []).filter((x: any) => x?.hideStatus !== 1)
    .map((x: any) => ({ time: stamp(x.operateTime), status: s(g.categoryName), text: s(x.descr), province: '', city: '', tel: telIn(s(x.descr)), pics: picsOf(x.attachmentInfos) })))
    .filter(x => x.text).sort((a, b) => a.time < b.time ? 1 : a.time > b.time ? -1 : 0)
}

/** 官方地图用的坐标, 由 shops.ts 的 trackIn 读 */
export const kdMap = (cookie: string, no: string, going: boolean): Promise<any> => call(cookie, '/order/queryTrackingWithCondition', {
  userPin: '', source: 2, billType: 1, ...(going ? { destinationType: 2 } : {}), searchType: '2', waybillNo: no, uuid: Date.now(), carrierType: 1,
})

/** 身份码, 官方网页 convenient-h5.jd.com 用的接口 */
export async function kdCode(cookie: string): Promise<IdInfo> {
  const r = await call(cookie, '/generateIdentityCode', { source: 'ConvenientH5', jdPin: -1 }, 'convenient-h5.jd.com', { appid: '2410', ticket_type: 'm' }, { client: 'm' })
  const code = s(r?.data?.identityCode)
  if (!code) throw new ParcelError('net', s(r?.message) || s(r?.errorDesc) || '京东没给身份码')
  return { code, seconds: Math.max(60, Number(r.data.expirationTime) || 1200), phone: maskPhone(s(r.data.phone)) }
}
