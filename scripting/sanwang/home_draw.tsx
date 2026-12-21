// sanwang / home_draw.tsx
// 首页看板要小组件原图时: 它用 Script.run 带参数启动本脚本, 这里画成图片还回去, 不开界面
// 图片只交给首页, 不写共享区; 点图片里的标签和按钮不会有反应

import { ImageRenderer, ZStack } from 'scripting'

import { getLook, type Family } from './settings'
import { resolveStyle, renderStyle, styleById } from './styles/index'
import { cachedSlots, loadSlots } from './slots'
import { telOfId, publishHome } from './home'
import { logoImages } from './ui'

/** id: 首页摘要里的编号, 不写就是全部号码 */
type Job = { key: string; family: Family; id?: string; w: number; h: number }
type Request = { scheme: 'light' | 'dark'; scale: number; fresh: boolean; jobs: Job[] }

const store = Storage as unknown as { get<T>(k: string): T | null; set(k: string, v: unknown): void }

/** 画图时来不及等网络图标, 先取好 (取过一次就存本机); 取不到就不显示图标 */
async function prepareLogos(carriers: string[]) {
  await Promise.all(carriers.map(async c => {
    const key = `cmcc.logo.${c}`
    const saved = store.get<string>(key)
    const img = saved ? UIImage.fromBase64String(saved) : await UIImage.fromURL(`https://raw.githubusercontent.com/MaYIHEI/pin/refs/heads/main/app/${c}.png`).catch(() => null)
    if (!img) return
    logoImages[c] = img
    if (!saved) store.set(key, img.toPNGBase64String())
  }))
}

export async function drawHome(raw: string) {
  const req = JSON.parse(raw) as Request
  // fresh: 联网查一遍 (到时间就用缓存), 否则直接画上次的数据
  const slots = req.fresh ? await loadSlots(styleById('W')!, [], 10_000) : cachedSlots()
  if (!req.fresh) publishHome()
  await prepareLogos([...new Set(slots.map(s => s.carrier))])
  const pics: Record<string, string> = {}
  for (const j of req.jobs) {
    const tel = j.id ? telOfId(j.id) : undefined
    const mine = j.id ? slots.filter(s => s.tel === tel) : slots
    if (!mine.some(s => s.account || s.error)) continue      // 从没查到过, 没有可画的
    // 用组件里给这个尺寸设的默认样式; 「多号对照」只有一个号时没法对照, 换全景
    const def = resolveStyle('', j.family)
    const style = j.id && def.id === 'S' ? styleById('W')! : def
    const img = await ImageRenderer.toUIImage(
      <ZStack frame={{ width: j.w, height: j.h }} environments={{ colorScheme: req.scheme }}>
        {renderStyle(style, j.family, { inApp: true, slots: mine, look: getLook(), page: 0 })}
      </ZStack>,
      { scale: req.scale },
    )
    const png = img?.toPNGBase64String()
    if (png) pics[j.key] = png
  }
  return { pics }
}
