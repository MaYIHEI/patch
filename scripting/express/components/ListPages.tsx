// 全部已签收, 和搜索
import { VStack, useEffect, useMemo, useState } from 'scripting'
import { FONT } from '../design'
import { SOURCES, load, loadOne, useFeed } from '../feed'
import type { Source } from '../feed'
import { SOURCE_NAMES, sourcesOf } from '../history'
import { Empty, Fit, Note, Page, Pills, Rows, Title } from '../kit'
import type { Item } from '../parcels'
import { people, personOf } from '../people'
import { dyHidden } from '../douyin'
import { hiddenDone } from '../shops'
import { stationName } from '../stations'
import { Line, sortOut } from './Board'
import { Door, newHold, useOpener } from './Door'
import { idOf, more } from './Looks'

/** 筛选的那一排: 平台按件数从多到少, 常用的不用滑就能点到, 后面是写了名字的家人. 只有一种时不用筛 */
export function pillsOf(items: Item[]): [string, string][] {
  const n: Record<string, number> = {}
  for (const k of items.flatMap(sourcesOf)) n[k] = (n[k] ?? 0) + 1
  const from = Object.keys(n).sort((a, b) => n[b] - n[a]).map(k => [k, (SOURCE_NAMES[k] ?? k).replace(/商城$/, '')] as [string, string]), family = people(items).filter(p => p.name && p.n).map(p => [`to:${p.tail}`, p.name!] as [string, string])
  return from.length + family.length > 1 ? [['', '全部'], ...from, ...family] : []
}
export const picked = (x: Item, only: string) => !only || (only.startsWith('to:') ? x.to === only.slice(3) : sourcesOf(x).includes(only))
/** 选了哪家, 下拉就只更新哪家. 关注的单号和淘宝一起查; 家人的件哪家都有, 短信不用查, 都更新全部 */
export const refresh = (only: string) => only === 'follow' ? loadOne('taobao') : SOURCES.includes(only as Source) ? loadOne(only as Source) : load(true)

/** 先给一屏, 推出来和换一家时都不卡, 停稳了再给全部. 没露出来的不会画 */
function useRoom(now: string): number {
  const [full, setFull] = useState<string | null>(null)
  useEffect(() => { const t = setTimeout(() => setFull(now), 600); return () => clearTimeout(t) }, [now])
  return full === now ? Infinity : 14
}
/** 固定在顶上的筛选, 列表从下面滑过. 换一家时列表回到最上面 */
function float(pills: [string, string][], now: string, pick: (id: string) => void) {
  let top = (_: string) => {}
  // 没有筛选时也占着位置: 滚动视图上的属性不能时有时无
  return { float: pills.length ? <Fit><Pills tight all={pills} now={now} pick={id => { pick(id); top('top') }} /></Fit> : <VStack frame={{ height: 0 }} />, scroll: { more: {}, onPhase: () => {}, reader: (to: (id: string) => void) => { top = to } } }
}
export function AllPage() {
  const { items } = useFeed(), [hold] = useState(newHold), open = useOpener(hold), [only, setOnly] = useState('')
  const { all, pills, missing } = useMemo(() => { const all = sortOut(items).done; return { all, pills: pillsOf(all), missing: hiddenDone() + dyHidden() } }, [items]), now = pills.some(p => p[0] === only) ? only : '', done = all.filter(x => picked(x, now)), n = useRoom(now)
  return (
    <Page title="已签收" behind={<Door hold={hold} />} reload={() => refresh(now)} {...float(pills, now, setOnly)}>
      {done.length ? <Rows lazy left={74} slide={done.slice(0, n).map(more)}>{done.slice(0, n).map(x => <Line key={idOf(x)} x={x} open={open} />)}</Rows> : <Empty icon="tray" title="还没有签收的" text="签收和取走的会放在这里。" />}
      {missing ? <Note text={`还有 ${missing} 件已签收的在补运单号，补到就会出现。`} /> : null}
    </Page>
  )
}

/** 名字、备注、驿站、快递公司、单号、取件码、平台、家人都能搜, 空格隔开的要都有 */
export const found = (x: Item, text: string) => text.toUpperCase().split(/\s+/).filter(Boolean).every(w => [x.title, x.note, x.station, x.station && stationName(x.station), x.company, x.no, x.code, x.last, ...sourcesOf(x).map(k => SOURCE_NAMES[k]), personOf(x.to)].some(v => v?.toUpperCase().includes(w)))
export function SearchPage() {
  const { items } = useFeed(), [hold] = useState(newHold), open = useOpener(hold), [text, setText] = useState(''), [only, setOnly] = useState(''), n = useRoom(only)
  const pills = pillsOf(items), seen = items.filter(x => found(x, text) && picked(x, only)), { wait, move, done } = sortOut(seen)
  const part = (title: string, all: Item[]) => all.length ? <VStack key={title} spacing={8}><Title text={title} more={`${all.length} 件`} /><Rows lazy left={74} slide={all.slice(0, n).map(more)}>{all.slice(0, n).map(x => <Line key={idOf(x)} x={x} open={open} />)}</Rows></VStack> : null
  return (
    <Page title="搜索" behind={<Door hold={hold} />} find={{ value: text, onChanged: setText, prompt: '商品、单号、驿站、取件码' }} {...float(pills, only, setOnly)}>
      {part('待取', wait)}
      {part('在路上', move)}
      {part('已签收', done)}
      {seen.length ? null : <Empty icon="magnifyingglass" title="没有符合的包裹" text={text || only ? '换个词试试，或者选「全部」。' : '登录账号或加单号后，就能在这里搜。'} />}
    </Page>
  )
}
