// 桌面小组件的外观和各尺寸默认样式. 所有小组件共用
import type { Color } from 'scripting'
import { ink } from './design'
import { Shared } from './shared'

export type Family = 'systemSmall' | 'systemMedium' | 'systemLarge' | 'systemExtraLarge' | 'systemExtraLargePortrait' | 'accessoryCircular' | 'accessoryRectangular' | 'accessoryInline'
export type Look = {
  mode: 'plain' | 'custom'                       // 素净跟着系统深浅色走
  back: 'color' | 'image'; color: Color
  blur: number; dim: number                      // 图片的模糊 0-20, 变暗 0-0.7
  text: 'auto' | 'white' | 'black' | 'own'; ownText: Color
  accent: Color
}
export const LOOK_KEY = 'express.look', DEFAULTS_KEY = 'express.styles', PHOTO_KEY = 'express.photo'
export const PLAIN: Look = { mode: 'plain', back: 'color', color: '#141A2E', blur: 6, dim: 0.35, text: 'auto', ownText: '#FFFFFF', accent: '#0A84FF' }
export const BACKS: Color[] = ['#141A2E', '#0B1F3A', '#1D3B2A', '#3A1E2E', '#F2F2F7', '#FFF4E0', '#E8F0FE', '#FDE7EF']
export const ACCENTS: Color[] = ['#0A84FF', '#30D158', '#FF9F0A', '#BF5AF2', '#FF375F', '#64D2FF']
export const getLook = (): Look => ({ ...PLAIN, ...(Shared.get(LOOK_KEY) as Partial<Look> | null) })
export const setLook = (l: Look) => Shared.set(LOOK_KEY, l)
export const getDefaults = () => (Shared.get(DEFAULTS_KEY) ?? {}) as Partial<Record<Family, string>>
export const setDefault = (f: Family, id: string) => Shared.set(DEFAULTS_KEY, { ...getDefaults(), [f]: id })

/** 小组件里一张图的像素总数有上限, 有的手机只有 71 万, 超了整个小组件都画不出来. */
export const fitPic = (img: UIImage, k = 1) => {
  k = Math.min(1, k, Math.sqrt(640_000 / (img.width * img.height)))
  return k < 1 ? img.preparingThumbnail({ width: Math.floor(img.width * k), height: Math.floor(img.height * k) }) ?? img : img
}
export const photo = () => { const d = Storage.getData(PHOTO_KEY), img = d && UIImage.fromData(d); return img ? fitPic(img) : null }
/** 从相册选背景. 小组件内存只有 30MB 左右, 缩小了再存. 没选返回 false */
export async function pickPhoto(): Promise<boolean> {
  const [img] = await Photos.pickPhotos(1) ?? []
  if (!img) return false
  const data = fitPic(img, 1000 / Math.max(img.width, img.height)).toJPEGData(0.8)
  if (data) Storage.setData(PHOTO_KEY, data)
  return !!data
}

/** ColorPicker 给的可能是 rgba(...), 后面算明暗要 #RRGGBB */
export const hex = (c: Color): Color => {
  const m = String(c).match(/rgba?\(([^)]+)\)/)
  return (m ? '#' + m[1].split(',').slice(0, 3).map(v => Math.round(Number(v)).toString(16).padStart(2, '0')).join('') : String(c).slice(0, 7)) as Color
}

const rgb = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))
export const bright = (c: string) => { const [r, g, b] = rgb(c); return (0.299 * r + 0.587 * g + 0.114 * b) / 255 }
const fade = (c: string, a: number) => `rgba(${rgb(c).join(',')},${a})`
/** 样式里用的颜色都从这里取 */
export type Paint = {
  inApp: boolean; custom: boolean; night?: boolean; label: any; sub: any; dim: any; line: any; fill: any; accent: any; on: any; back?: any
  photo?: { img: UIImage; blur: number; dim: number }
  tone: (name: string) => any                    // 橙红绿这些状态色
}
export function paintOf(look: Look, inApp: boolean): Paint {
  if (look.mode === 'plain') return { inApp, custom: false, label: 'label', sub: 'secondaryLabel', dim: 'tertiaryLabel', line: 'separator', fill: 'tertiarySystemFill', accent: 'systemBlue', on: 'white', tone: ink }
  const img = look.back === 'image' ? photo() : null
  // 图片的明暗读不到, 自动时用白字
  const text = look.text === 'white' ? '#FFFFFF' : look.text === 'black' ? '#000000' : look.text === 'own' ? look.ownText : img || bright(look.color) < 0.55 ? '#FFFFFF' : '#000000', light = bright(text) >= 0.5
  return {
    inApp, custom: true, night: light, label: text, sub: fade(text, light ? 0.74 : 0.64), dim: fade(text, 0.45), line: fade(text, 0.16), fill: fade(text, light ? 0.16 : 0.08), accent: look.accent, on: bright(look.accent) > 0.75 ? '#000000' : 'white',
    back: img ? '#000000' : look.color, photo: img ? { img, blur: look.blur, dim: look.dim } : undefined,
    tone: name => { const c = ink(name); return typeof c === 'string' ? c : light ? c.dark : c.light },
  }
}
