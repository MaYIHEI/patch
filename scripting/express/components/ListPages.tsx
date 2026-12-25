// 全部已签收, 和搜索
import { Text, VStack, useState } from 'scripting'
import { FONT } from '../design'
import { load, useFeed } from '../feed'
import { SOURCE_NAMES, sourcesOf } from '../history'
import { Empty, Note, Page, Pills, Rows, Title } from '../kit'
import type { Item } from '../parcels'
import { people, personOf } from '../people'
import { hiddenDone } from '../shops'
import { stationName } from '../stations'
import { Line, sortOut } from './Board'
import { Door, newHold, opener } from './Door'
import { idOf, more } from './Looks'

export function AllPage() {
  const { items } = useFeed(), [hold] = useState(newHold), [open] = useState(() => opener(hold)), [n, setN] = useState(40), done = sortOut(items).done, missing = hiddenDone()
  return (
    <Page title="已签收" behind={<Door hold={hold} />} reload={() => load(true)}>
      {done.length ? <Rows left={74} slide={done.slice(0, n).map(more)}>{done.slice(0, n).map(x => <Line key={idOf(x)} x={x} open={open} />)}</Rows> : <Empty icon="tray" title="还没有签收的" text="签收和取走的会放在这里。" />}
      {/* 一次画太多会卡, 滑到底再接着画 */}
      {done.length > n ? <Text key={`more${n}`} font={FONT.label} foregroundStyle="secondaryLabel" frame={{ maxWidth: 'infinity' }} padding={12} onAppear={() => setN(n + 40)}>接着显示…</Text> : null}
      {missing ? <Note text={`还有 ${missing} 件已签收的在补运单号，补到就会出现。`} /> : null}
    </Page>
  )
}

/** 名字、备注、驿站、快递公司、单号、取件码、平台、家人都能搜, 空格隔开的要都有 */
export const found = (x: Item, text: string) => text.toUpperCase().split(/\s+/).filter(Boolean).every(w => [x.title, x.note, x.station, x.station && stationName(x.station), x.company, x.no, x.code, x.last, ...sourcesOf(x).map(k => SOURCE_NAMES[k]), personOf(x.to)].some(v => v?.toUpperCase().includes(w)))
export function SearchPage() {
  const { items } = useFeed(), [hold] = useState(newHold), [open] = useState(() => opener(hold)), [text, setText] = useState(''), [only, setOnly] = useState('')
  const family = people(items).filter(p => p.name && p.n), from = [...new Set<string>(items.flatMap(sourcesOf))]
  const pills: [string, string][] = [['', '全部'], ...from.map(k => [k, SOURCE_NAMES[k] ?? k] as [string, string]), ...family.map(p => [`to:${p.tail}`, p.name!] as [string, string])]
  const seen = items.filter(x => found(x, text) && (!only || (only.startsWith('to:') ? x.to === only.slice(3) : sourcesOf(x).includes(only)))), { wait, move, done } = sortOut(seen)
  const part = (title: string, all: Item[]) => all.length ? <VStack key={title} spacing={8}><Title text={title} more={`${all.length} 件`} /><Rows left={74} slide={all.slice(0, 40).map(more)}>{all.slice(0, 40).map(x => <Line key={idOf(x)} x={x} open={open} />)}</Rows></VStack> : null
  return (
    <Page title="搜索" behind={<Door hold={hold} />} find={{ value: text, onChanged: setText, prompt: '商品、单号、驿站、取件码' }}>
      {pills.length > 2 ? <Pills all={pills} now={only} pick={setOnly} /> : null}
      {part('待取', wait)}
      {part('在路上', move)}
      {part('已签收', done)}
      {seen.length ? null : <Empty icon="magnifyingglass" title="没有符合的包裹" text={text || only ? '换个词试试，或者选「全部」。' : '登录账号或加单号后，就能在这里搜。'} />}
    </Page>
  )
}
