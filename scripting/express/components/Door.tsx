// 只管跳转. 单独拿出来, 点一件时整页不用重画, 立刻就推
import { Rectangle, Text, useEffect, useRef, useState } from 'scripting'
import { isNo, cleanNo } from '../taobao'
import type { Item } from '../parcels'
import { keyOf } from '../parcels'
import { log } from '../log'
import { stationName } from '../stations'
import { AccountsPage } from './AccountsPage'
import { AddPage } from './AddPage'
import { idOf, showCodes } from './Looks'
import { AllPage, SearchPage } from './ListPages'
import { StationPage } from './StationsPage'
import { TracePage } from './TracePage'

type To = { item: Item } | { no: string } | { station: string } | 'all' | 'search' | 'add' | 'accounts'
export type Hold = { go: (to: To) => void }
export const newHold = (): Hold => ({ go: () => {} })
/** 打开一件. 没有单号的看取件码, 都没有就说明一下 */
export const opener = (hold: Hold) => (x: Item) => {
  if (isNo(x.no) || x.order) { log('看详情'); hold.go({ item: x }) }
  else if (x.code) showCodes(x.station ? stationName(x.station) : x.company, [x])
  else Dialog.alert({ title: x.title, message: '这件没有给出运单号，查不了物流。' })
}
/** 点进来的那一页用: 刚推出来时手指可能还在连点上一页的按钮, 等页面停稳再认. 先等画完, 再等推完 */
export function useOpener(hold: Hold) {
  const ready = useRef(false)
  useEffect(() => { let t = setTimeout(() => { t = setTimeout(() => { ready.current = true }, 400) }, 0); return () => clearTimeout(t) }, [])
  const [open] = useState(() => { const go = opener(hold); return (x: Item) => { if (ready.current) go(x) } })
  return open
}
export function Door(props: { hold: Hold }) {
  const [to, setTo] = useState<To | null>(null), [open, setOpen] = useState(false)
  props.hold.go = v => { setTo(v); setOpen(true) }
  const page = to === 'all' ? <AllPage /> : to === 'search' ? <SearchPage /> : to === 'add' ? <AddPage /> : to === 'accounts' ? <AccountsPage />
    : !to ? <Text>{''}</Text> : 'station' in to ? <StationPage key={to.station} id={to.station} /> : 'item' in to ? <TracePage key={idOf(to.item)} id={keyOf(to.item)} item={to.item} /> : <TracePage key={to.no} id={cleanNo(to.no)} />
  return <Rectangle fill="rgba(0,0,0,0)" frame={{ width: 0, height: 0 }} navigationDestination={{ isPresented: open, onChanged: (v: boolean) => setOpen(v), content: page }} />
}
