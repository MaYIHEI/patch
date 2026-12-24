// 各家账号的名字、颜色和现在的状态, 还有头像. 头像从相册选, 缩小后只存在这台设备
import { Script } from 'scripting'
import { SOURCES, stateOf, timeOf } from './feed'
import type { Source } from './feed'
import type { ParcelError } from './taobao'
import { agoOf } from './words'

export type Brand = { icon: string; name: string; hue: string; has: string }
export type Account = Brand & { id: Source; state: 'ok' | 'bad' | 'off'; say: string }
export const BRANDS: Record<Source, Brand> = {
  taobao: { icon: 'taobao', name: '淘宝和菜鸟', hue: '#FF6A00', has: '大部分快递都在这里' },
  jd: { icon: 'jd', name: '京东', hue: '#E1251B', has: '订单和京东快递' },
  pdd: { icon: 'pdd', name: '拼多多', hue: '#E02E24', has: '订单和多多驿站' },
  sf: { icon: 'sf', name: '顺丰', hue: '#5B5B63', has: '寄给你的顺丰件' },
  fc: { icon: 'fc', name: '丰巢', hue: '#00A870', has: '柜子里等你取的' },
  mi: { icon: 'mi', name: '小米商城', hue: '#FF6900', has: '官方商城的订单' },
  hw: { icon: 'hw', name: '华为商城', hue: '#CF0A2C', has: '官方商城的订单' },
}
export const SOON = [{ icon: 'douyin', name: '抖音' }, { icon: 'dewu', name: '得物' }, { icon: 'vip', name: '唯品会' }]

/** 各家的 App 图标, 在 icons 文件夹里 */
export const iconOf = (icon: string) => `${Script.directory}/icons/${icon}.jpg`

export const accounts = (errors: Partial<Record<Source, ParcelError>> = {}): Account[] => SOURCES.map(id => {
  const state = stateOf(id), e = errors[id], bad = state === 'expired' || (state === 'ok' && (e?.kind === 'login' || e?.kind === 'verify')), at = timeOf(id)
  return { ...BRANDS[id], id, state: bad ? 'bad' : state === 'ok' ? 'ok' : 'off',
    say: bad ? e?.kind === 'verify' ? '要去官方页面验证一下' : '登录过期了，看不到新包裹' : state !== 'ok' ? BRANDS[id].has : e ? '这次没更新上' : at ? agoOf(at) : '已登录' }
})

const FACE = 'express.face'
export const loadFace = () => { const d = Storage.getData(FACE); return d ? UIImage.fromData(d) : null }
export async function pickFace() {
  const [img] = await Photos.pickPhotos(1) ?? []
  if (!img) return null
  const k = Math.min(1, 480 / Math.min(img.width, img.height)), small = img.preparingThumbnail({ width: Math.round(img.width * k), height: Math.round(img.height * k) }) ?? img, data = small.toJPEGData(0.85)
  if (data) Storage.setData(FACE, data)
  return small
}
export const dropFace = () => Storage.remove(FACE)
