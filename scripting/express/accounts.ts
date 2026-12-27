// 各家账号的名字、颜色和现在的状态
import { Script } from 'scripting'
import { SOURCES, stateOf, timeOf } from './feed'
import type { Source } from './feed'
import type { ParcelError } from './taobao'
import { agoOf } from './words'

export type Brand = { icon: string; name: string; hue: string; has: string }
export type Account = Brand & { id: Source; state: 'ok' | 'bad' | 'off'; verify?: boolean; say: string }      // verify: 不用重新登录, 去官方页面验证一下就好
export const BRANDS: Record<Source, Brand> = {
  taobao: { icon: 'taobao', name: '淘宝和菜鸟', hue: '#FF6A00', has: '大部分快递都在这里' },
  jd: { icon: 'jd', name: '京东', hue: '#E1251B', has: '订单和京东快递' },
  pdd: { icon: 'pdd', name: '拼多多', hue: '#E02E24', has: '订单和多多驿站' },
  dy: { icon: 'douyin', name: '抖音商城', hue: '#FE2C55', has: '抖音里买的东西' },
  sf: { icon: 'sf', name: '顺丰', hue: '#5B5B63', has: '寄给你的顺丰件' },
  fc: { icon: 'fc', name: '丰巢', hue: '#00A870', has: '柜子里等你取的' },
  mi: { icon: 'mi', name: '小米商城', hue: '#FF6900', has: '官方商城的订单' },
  hw: { icon: 'hw', name: '华为商城', hue: '#CF0A2C', has: '官方商城的订单' },
}
export const SOON = [{ icon: 'dewu', name: '得物' }, { icon: 'vip', name: '唯品会' }, { icon: 'ks', name: '快手' }, { icon: 'ems', name: 'EMS' }]

/** 各家的 App 图标, 在 icons 文件夹里 */
export const iconOf = (icon: string) => `${Script.directory}/icons/${icon}.jpg`

export const accounts = (errors: Partial<Record<Source, ParcelError>> = {}): Account[] => SOURCES.map(id => {
  const state = stateOf(id), e = errors[id], verify = state === 'ok' && e?.kind === 'verify', bad = state === 'expired' || verify || (state === 'ok' && e?.kind === 'login'), at = timeOf(id)
  return { ...BRANDS[id], id, state: bad ? 'bad' : state === 'ok' ? 'ok' : 'off', verify,
    say: verify ? id === 'taobao' ? e!.message : '要去官方页面验证一下' : bad ? '登录过期了，看不到新包裹' : state !== 'ok' ? BRANDS[id].has : e ? '这次没更新上' : at ? agoOf(at) : '已登录' }
})
