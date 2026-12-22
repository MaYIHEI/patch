// sanwang / home.ts
// 把话费流量交给首页看板: 只交数据, 结论、提醒和样子都由首页定
// 有备注的号只写备注, 没备注的才写尾号; 公共区所有脚本都能读, 不写完整手机号、Cookie、token、密码

import { loadAccount, listAccounts, readCache, carrierOf, lastError, type Account } from './api'
import { histOf } from './history'
import { publish, cardKey, type Card, type CardItem } from './home-card'
import { getNames, getData } from './settings'
import { metersOf, infoCells, month, errorText, CARRIER_NAME } from './ui'

const AppStorage = Storage as unknown as {
  get<T = unknown>(key: string, options?: { shared: boolean }): T | null
  set(key: string, value: unknown): void
}

const ID = 'mayihei.sanwang'
const IDS_KEY = 'cmcc.homeIds'   // 手机号 → 随机编号, 只存本脚本私有区

/** queried: 这次查过的号, 只有它们的错误状态按这次更新 */
export function publishHome(queried: string[] = []): void {
  const tels = listAccounts()
  const names = getNames()
  const oldIds = AppStorage.get<Record<string, string>>(IDS_KEY) ?? {}
  const ids = Object.fromEntries(tels.map(tel => [tel, oldIds[tel] ?? Math.random().toString(36).slice(2, 12)]))
  AppStorage.set(IDS_KEY, ids)
  const last = AppStorage.get<Card>(cardKey(ID), { shared: true })?.items ?? []

  const items = tels.map((tel): CardItem => {
    const carrier = carrierOf(tel)
    const brand = CARRIER_NAME[carrier].slice(2)
    const tail = tel.slice(-4)
    const name = names[tel]?.replace(/1[3-9]\d{9}/g, n => n.slice(-4))   // 备注里写了完整号码时只留尾号
    const old = last.find(x => x.id === ids[tel])
    const a = readCache(tel)
    // 点刷新会先清掉所有号的缓存, 这次没查到的号沿用上次的摘要
    const { err: oldErr, status: _, ...data }: Partial<CardItem> = a ? { ...summary(tel, a), err: old?.t === a.fetchedAt ? old.err : undefined } : old ?? {}
    const error = lastError.get(tel)
    const err = queried.includes(tel) ? error && errorText(error, carrier).title : oldErr
    return { ...data, id: ids[tel], name: name ?? `尾号 ${tail}`, group: brand, ...(err ? { err } : data.number ? {} : { status: '等待查询' }) }
  })
  publish({ id: ID, title: '话费流量', icon: 'simcard.fill', color: 'systemBlue', refresh: Math.max(15, getData().refresh), items })
}

/** 首页看板在后台叫起: 查全部号, 写摘要, 不开界面. 5 分钟内查过的用缓存 */
export async function refreshHome(): Promise<void> {
  const tels = listAccounts()
  await Promise.all(tels.map(tel => loadAccount(tel, 20_000).catch(() => {})))   // 失败原因记在 lastError, 由摘要写明
  publishHome(tels)
}

function summary(tel: string, a: Account): Omit<CardItem, 'id'> {
  const hist = histOf(tel), resetAt = month().reset
  return {
    t: a.fetchedAt,
    number: { name: '话费', value: a.balance, unit: '元', low: 10 },
    // 总量为 0 = 不限量或没有额度, 只写已用
    quotas: metersOf(a).filter(m => m.total > 0 || m.used > 0).map(m => ({
      name: m.key === 'voice' ? m.label : `${m.label}流量`, unit: m.key === 'voice' ? '分钟' : 'MB',
      ...(m.total > 0 ? { left: m.remain, total: m.total } : {}), used: m.used, resetAt, daily: hist.daily(m.key, 8),
    })),
    info: [...(a.monthFee !== undefined ? [['本月消费', `${a.monthFee.toFixed(2)} 元`] as [string, string]] : []), ...infoCells(a, 0)],
  }
}
