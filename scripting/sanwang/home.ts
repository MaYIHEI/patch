// sanwang / home.ts
// 话费流量摘要: 写进共享 Storage 给首页看板显示, 格式 home.card v1
// 共享区所有脚本都能读, 只写摘要: 不写完整手机号、Cookie、token、密码

import { Script } from 'scripting'

import { listAccounts, readCache, carrierOf, lastError, type Account } from './api'
import { histOf } from './history'
import { getNames } from './settings'
import { metersOf, amount, totalText, infoCells, forecast, md, errorText, CARRIER_NAME, type Meter } from './ui'

const AppStorage = Storage as unknown as {
  get<T = unknown>(key: string, options?: { shared: boolean }): T | null
  set(key: string, value: unknown, options?: { shared: boolean }): void
}

const KEY = 'home.card.phone'
const IDS_KEY = 'cmcc.homeIds'   // 手机号 → 随机编号, 只存本脚本私有区
const SHARED = { shared: true }

type Item = {
  id: string; name: string; tag?: string; t?: number
  value?: string; unit?: string
  bars?: { name: string; text: string; left: number }[]
  rows?: [string, string][]
  note?: string; level?: 'warn' | 'bad'; err?: string
}

/** 首页编号 → 手机号 */
export const telOfId = (id: string) => Object.entries(AppStorage.get<Record<string, string>>(IDS_KEY) ?? {}).find(([, v]) => v === id)?.[0]

/** queried: 这次查过的号, 只有它们的错误状态按这次更新 */
export function publishHome(queried: string[] = []): void {
  const tels = listAccounts()
  const names = getNames()
  const oldIds = AppStorage.get<Record<string, string>>(IDS_KEY) ?? {}
  const ids = Object.fromEntries(tels.map(tel => [tel, oldIds[tel] ?? Math.random().toString(36).slice(2, 12)]))
  AppStorage.set(IDS_KEY, ids)
  const last = AppStorage.get<{ items: Item[] }>(KEY, SHARED)?.items ?? []

  const items = tels.map((tel): Item => {
    const carrier = carrierOf(tel)
    const brand = CARRIER_NAME[carrier].slice(2)
    const tail = tel.slice(-4)
    const name = names[tel]?.split(tel).join(tail)   // 备注里写了完整号码时只留尾号
    const old = last.find(x => x.id === ids[tel])
    const a = readCache(tel)
    // 点刷新会先清掉所有号的缓存, 这次没查到的号沿用上次的摘要
    const { err: oldErr, ...data } = a ? { ...summary(tel, a), err: old?.t === a.fetchedAt ? old.err : undefined } : old ?? { err: undefined }
    const error = lastError.get(tel)
    const err = queried.includes(tel) ? error && errorText(error, carrier).title : oldErr
    return { ...data, id: ids[tel], name: name ?? `尾号 ${tail}`, tag: name ? `${brand} ·${tail}` : brand, ...(err ? { err } : {}) }
  })
  AppStorage.set(KEY, { v: 1, script: Script.name, t: Date.now(), pic: 1, items }, SHARED)
}

function summary(tel: string, a: Account) {
  const meters = metersOf(a)
  const hist = histOf(tel)
  const long = (m: Meter) => (m.key === 'voice' ? m.label : `${m.label}流量`)
  // 总量为 0 = 不限量或没有额度, 算不出剩余比例, 用过的只写已用
  const limited = meters.filter(m => m.total > 0)
  const early = limited.map(m => ({ m, f: forecast(m, hist) })).filter(x => x.f.runOut).sort((x, y) => x.f.runOut! - y.f.runOut!)[0]
  const alert: { level: 'warn' | 'bad'; note: string } | undefined =
    a.balance < 0 ? { level: 'bad', note: '已欠费' }
    : a.balance < 10 ? { level: 'warn', note: '话费余额不足 10 元' }
    : early ? { level: 'warn', note: `${long(early.m)}约 ${md(early.f.runOut!)}用完` }
    : undefined
  const rows: [string, string][] = [
    ...(a.monthFee !== undefined ? [['本月消费', `${a.monthFee.toFixed(2)} 元`] as [string, string]] : []),
    ...meters.filter(m => m.total <= 0 && m.used > 0).map((m): [string, string] => [long(m), `已用 ${amount(m.key, m.used)}`]),
    ...infoCells(a, 0),
  ]
  return {
    t: a.fetchedAt,
    value: a.balance.toFixed(2),
    unit: '元',
    bars: limited.map(m => ({ name: m.label, text: `${totalText(m.key, m.remain)} / ${totalText(m.key, m.total)}`, left: m.remain / m.total })),
    rows,
    ...alert,
  }
}
