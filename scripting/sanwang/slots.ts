// sanwang / slots.ts
// 按样式和参数决定查哪几个号; 小组件和 App 内预览共用

import { loadAccount, listAccounts, readCache, carrierOf, CmccError } from './api'
import { histOf } from './history'
import { getNames } from './settings'
import { publishHome } from './home'
import { MULTI, type AccountRef, type StyleDef } from './styles/index'
import type { Slot } from './ui'

/** 单号样式取参数里第一个号 (没写取第一个导入的号); 多号样式取参数里的号, 没写取全部. limit 见 loadAccount */
export async function loadSlots(style: StyleDef, refs: AccountRef[], limit?: number): Promise<Slot[]> {
  const tels = listAccounts()
  const names = getNames()
  if (!tels.length) return [{ name: '三网组件', tel: '', carrier: 'cmcc', error: new CmccError('no_cred', '未导入登录凭证') }]
  const multi = MULTI.includes(style.id)
  const want: AccountRef[] = multi
    ? (refs.length ? refs : tels.map(t => ({ tail: t })))
    : [refs[0] ?? { tail: tels[0] }]
  const slots = await Promise.all(want.map(async (r): Promise<Slot> => {
    const tel = tels.find(t => t.endsWith(r.tail)) ?? ''
    // 参数里写的备注优先, 其次设置页的备注
    const name = r.name ?? names[tel] ?? `尾号 ${(tel || r.tail).slice(-4)}`
    const carrier = carrierOf(tel)
    try {
      return { name, tel, carrier, account: await loadAccount(r.tail, limit), hist: tel ? histOf(tel) : undefined }
    } catch (e) {
      return { name, tel, carrier, error: e as Error }
    }
  }))
  try {
    publishHome(slots.map(s => s.tel))
  } catch (e) {
    console.log('[home card]', (e as Error).message)   // 首页摘要写不进去时, 小组件照常显示
  }
  return slots
}

/** 打开 App 时先显示上次的查询结果, 联网回来再刷新, 免得账号页先空几秒 */
export function cachedSlots(): Slot[] {
  const names = getNames()
  return listAccounts().map(tel => ({ name: names[tel] ?? `尾号 ${tel.slice(-4)}`, tel, carrier: carrierOf(tel), account: readCache(tel) ?? undefined, hist: histOf(tel) }))
}

/** 示例: 样式库预览用; 三家运营商各有, 主号通用、定向、语音都有, 副号欠费 */
export function sampleSlots(): Slot[] {
  const now = Date.now()
  const hist = {
    days: 7,
    daily: (key: string, n: number) => Array.from({ length: n }, (_, i) => (key === 'voice' ? 2 : [3100, 2400, 4800, 1900, 2200, 5600, 1800][i % 7])),
    today: (key: string) => (key === 'voice' ? 1 : 1800),
    avg: (key: string) => (key === 'voice' ? 1 : key === 'tgt' ? 1100 : 3200),
    lastMonthFee: 52,
  } as any
  return [
    {
      name: '主号', tel: '13800000001', carrier: 'cmcc', hist,
      account: {
        balance: 128.5, monthFee: 46, phoneTail: '0001', stale: false, fetchedAt: now, points: 2680,
        general: { totalMB: 102400, usedMB: 36000, remainMB: 66400 },
        targeted: { totalMB: 20480, usedMB: 16000, remainMB: 4480 },
        voice: { total: 300, used: 120, remain: 180 },
        user: { brand: '全球通', starLevel: 4, starScore: 1860, channel: '上海移动', netYears: 8.5 },
        ledger: [
          { name: '本月实时话费', amount: 46, time: now - 3600_000 },
          { name: '上月账单扣费', amount: 52, time: now - 7 * 86_400_000 },
        ],
      },
    },
    {
      name: '流量卡', tel: '13000000003', carrier: 'unicom', hist,
      account: {
        balance: 52.3, monthFee: 29, phoneTail: '0003', stale: false, fetchedAt: now, points: 830,
        general: { totalMB: 133120, usedMB: 46080, remainMB: 87040 },
        voice: { total: 200, used: 112, remain: 88 },
        user: { brand: '冰激凌', member: '铂金会员', channel: '上海联通', netYears: 5.6 },
      },
    },
    {
      name: '电信号', tel: '13300000004', carrier: 'telecom', hist,
      account: {
        balance: 86, monthFee: 39.1, phoneTail: '0004', stale: false, fetchedAt: now, points: 2958,
        general: { totalMB: 81920, usedMB: 6144, remainMB: 75776 },
        voice: { total: 300, used: 20, remain: 280 },
        user: { brand: '星卡' },
      },
    },
    {
      name: '副号', tel: '13800000002', carrier: 'cmcc', hist,
      account: {
        balance: -12.6, monthFee: 28.3, phoneTail: '0002', stale: false, fetchedAt: now, points: 420,
        general: { totalMB: 5120, usedMB: 1100, remainMB: 4020 },
        voice: { total: 100, used: 62, remain: 38 },
        user: { brand: '神州行', starLevel: 2, starScore: 410, channel: '广东移动', netYears: 3.2 },
      },
    },
  ]
}
