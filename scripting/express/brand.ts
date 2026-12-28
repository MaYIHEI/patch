// 没有商品图时用的官方图标: 短信里的件用驿站的, 自己加的单号用快递公司的
import type { Item } from './parcels'

const BRANDS: [RegExp, string][] = [
  [/丰巢|蜂巢/, 'fc'], [/兔喜/, 'tuxi'], [/妈妈驿站/, 'mama'], [/韵达超市/, 'ydcs'], [/快宝/, 'kuaibao'], [/熊猫快收/, 'panda'], [/近邻宝/, 'jlb'], [/多多/, 'pdd'], [/菜鸟/, 'cainiao'],
  [/顺丰/, 'sf'], [/京东/, 'jd'], [/邮政|EMS/i, 'ems'], [/中通/, 'zto'], [/圆通/, 'yto'], [/申通/, 'sto'], [/韵达/, 'yunda'], [/德邦/, 'deppon'],
]
/** icon: 开头的是图标文件, sf: 开头的是系统图形: 认不出是哪家的按地方画 */
export function brandOf(place = '', note = ''): string {
  const find = (text: string) => BRANDS.find(([re]) => re.test(text))?.[1], icon = find(place) ?? find(note), text = place + note
  return icon ? `icon:${icon}` : `sf:${/柜/.test(text) ? 'cabinet.fill' : /驿站|店|超市|代收|服务/.test(text) ? 'storefront.fill' : 'shippingbox.fill'}`
}
/** 商品图和平台给的图标都没有时用什么. 空的就是灰色盒子 */
export function signOf(x?: Item): string | undefined {
  if (!x || x.pic || x.logo) return undefined
  if (x.from === 'sms') return brandOf(x.station, x.last)
  const sign = brandOf(x.company)
  return sign.startsWith('icon:') ? sign : undefined
}
