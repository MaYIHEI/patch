// 单一用途的: 按驿站、路线、取件码, 和锁屏的三种
import { AccessoryWidgetBackground, Capsule, Circle, HStack, Image, Rectangle, Spacer, Text, VStack, ZStack } from "scripting"
import type { Tile } from "../tiles"
import { Big, C, Lately, Line, More, Note, Nothing, OpenL, OpenM, PART, Pic, Road, Sheet, Tap, dots, hoursOf, linkTo, low, opened, shop, stayOf, turn, whenOf } from "./parts"
import type { P } from "./parts"
import { Large } from "./board"

const groups = (list: Tile[]) => { const by = new Map<string, Tile[]>(); for (const x of list) if (!x.part) by.set(x.place, [...by.get(x.place) ?? [], x]); return [...by].map(([place, all]) => ({ place, all, hours: hoursOf(all[0]) })) }

export function StationL(p: P) {
  const { list } = p.data.tiles, open = opened(p), all = groups(list), move = list.filter(x => x.part)
  if (open) return <OpenL x={open} slot={p.slot} back={{}} />
  if (!list.length) return <Nothing data={p.data} big />
  if (!all.length) return <Large {...p} />
  // 店名 30, 每件 40, 下面在路上的先留好
  const rows: any[] = []
  let room = (low() ? 290 : 320) - (move.length ? 74 : 0), left = 0
  for (const [i, g] of all.entries()) {
    if (room < 78) { left += g.all.length; continue }
    room -= 38
    const n = Math.min(g.all.length, Math.floor(room / 40)); room -= n * 40; left += g.all.length - n
    rows.push(<VStack key={g.place} alignment="leading" spacing={0} padding={{ top: i ? 6 : 0 }}>
      {i ? <Line /> : null}<HStack spacing={8} frame={{ height: 30 }}><Text font={14} fontWeight="semibold" lineLimit={1}>{g.place}</Text><Spacer minLength={4} /><Note text={dots(g.hours, `${g.all.length} 件`)} /></HStack>
      {g.all.slice(0, n).map(x => <Tap key={x.id} slot={p.slot} to={{ id: x.id }}><HStack spacing={10} frame={{ height: 40 }} contentShape="rect"><Pic url={x.pic} size={32} /><Big text={x.head} size={26} /><Spacer minLength={4} /><Note text={stayOf(x).late ? stayOf(x).text : x.sms ? "短信" : x.name} color={stayOf(x).late ? stayOf(x).color : C.sub} /></HStack></Tap>)}
    </VStack>)
  }
  const roads = move.slice(0, 1 + Math.max(0, Math.floor((room - (left ? 18 : 0)) / 40)))
  const past = left ? 0 : Math.min(5, Math.floor((room - Math.max(0, roads.length - 1) * 40 - 44) / 31))
  return (
    <Sheet>
      {rows}
      {left ? <Note text={`还有 ${left} 件没放下，点开看全部`} /> : null}
      <Spacer minLength={2} />
      {roads.length ? <VStack alignment="leading" spacing={0}><Line /><HStack frame={{ height: 28 }}><Text font={14} fontWeight="semibold">{`在路上 ${move.length} 件`}</Text></HStack>{roads.map(x => <Tap key={x.id} slot={p.slot} to={{ id: x.id }}><HStack spacing={10} frame={{ height: 40 }} contentShape="rect"><Pic url={x.pic} size={32} /><VStack alignment="leading" spacing={1}><Text font={14} fontWeight="semibold" lineLimit={1}>{x.head}</Text><Note text={x.name} size={11} /></VStack><Spacer minLength={4} /><Note text={whenOf(x.t)} /></HStack></Tap>)}</VStack> : null}
      {past > 0 ? <><Spacer minLength={2} /><Lately done={p.data.tiles.done} n={past} /></> : null}
    </Sheet>
  )
}
export function StationM(p: P) {
  const { list } = p.data.tiles, open = opened(p), all = groups(list), show = all.slice(0, 2), more = all.slice(2).reduce((n, g) => n + g.all.length, 0)
  if (open) return <OpenM x={open} slot={p.slot} back={{}} />
  if (!show.length) return list.length ? <RouteM {...p} /> : <Nothing data={p.data} />
  return (
    <Sheet>
      <HStack spacing={12} frame={{ maxWidth: "infinity", maxHeight: "infinity" }}>{show.flatMap((g, i) => [
        i ? <Rectangle key="line" fill={C.line} frame={{ width: 0.5 }} /> : null,
        <VStack key={g.place} alignment="leading" spacing={2} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "topLeading" }}>
          <Text font={14} fontWeight="semibold" lineLimit={1}>{g.place}</Text>
          {g.all.slice(0, 2).map(x => <Tap key={x.id} slot={p.slot} to={{ id: x.id }}><HStack spacing={0} contentShape="rect"><Big text={x.head} size={show.length > 1 ? 25 : 30} /><Spacer minLength={0} /></HStack></Tap>)}
          <Spacer minLength={0} /><Note text={dots(g.hours, g.all.length > 2 ? `还有 ${g.all.length - 2} 件` : "")} /><Note text={i && more ? `别处还有 ${more} 件` : stayOf(g.all[0]).text} color={i && more ? C.sub : stayOf(g.all[0]).color} />
        </VStack>,
      ])}{show.length === 1 ? <VStack spacing={6} frame={{ width: 96, maxHeight: "infinity" }}><Pic url={show[0].all[0].pic} size={64} /><Note text={show[0].all[0].sms ? "短信" : show[0].all[0].name} /></VStack> : null}</HStack>
    </Sheet>
  )
}
export function RouteM(p: P) {
  const open = opened(p), { list } = p.data.tiles, sent = list.filter(x => x.part === 1 || x.part === 2), move = sent.length ? sent : list.filter(x => x.part === 3), k = move.length ? (p.view.n ?? 0) % move.length : 0, x = move[k]
  if (open) return <OpenM x={open} slot={p.slot} back={{ n: p.view.n }} />
  if (!x) return <Sheet><Image systemName="truck.box" font={28} foregroundStyle={C.dim} /><Spacer minLength={4} /><Text font={20} fontWeight="bold">没有在路上的</Text><Note text={p.data.tiles.list.length ? dots(...PART.map((name, i) => { const n = p.data.tiles.list.filter(y => y.part === i).length; return n && `${name} ${n} 件` }).map(v => v || "")) : "新下单的会自动出现"} /></Sheet>
  return (
    <Sheet inset={15}>
      <HStack spacing={10}>
        <Tap slot={p.slot} to={{ n: p.view.n, id: x.id }}><HStack spacing={11} contentShape="rect"><Pic url={x.pic} size={46} /><VStack alignment="leading" spacing={1}><Big text={x.head} size={24} /><Note text={dots(x.place !== x.head && x.place, whenOf(x.t))} color={C.accent} bold /></VStack><Spacer minLength={0} /></HStack></Tap>
        {move.length > 1 ? <Tap slot={p.slot} to={{ n: k + 1 }}><HStack spacing={3} padding={{ horizontal: 9 }} frame={{ height: 28 }} background={<Capsule fill={C.fill} />} contentShape="rect"><Note text={`${k + 1}/${move.length}`} bold /><More /></HStack></Tap> : null}
      </HStack>
      <Spacer minLength={4} />{sent.length ? <Road x={x} bare /> : <Note text="发货以后，这里画走到哪了" size={13} />}<Spacer minLength={4} /><Note text={dots(x.name, x.place !== x.company && x.company)} />
    </Sheet>
  )
}
export function CodesS(p: P) {
  const all = groups(p.data.tiles.list), g = all[0], rest = all.slice(1).reduce((n, o) => n + o.all.length, 0)
  const s = g && stayOf(g.all[0]), more = g && (g.all.length > (g.all.length > 2 ? 3 : 2) || rest)
  if (!g) { const { x } = turn(p); return x ? <Sheet url={linkTo({ x: x.id })}><Pic url={x.pic} size={40} /><Spacer minLength={4} /><Big text={x.head} size={26} /><Note text={x.name} /><Note text="没有待取的" /></Sheet> : <Nothing data={p.data} /> }
  const n = g.all.length > 2 ? 3 : 2
  return (
    <Sheet>
      <Note text={g.place} size={13} color={C.label} bold /><Spacer minLength={2} />
      {g.all.slice(0, n).map(x => <Big key={x.id} text={x.head} size={g.all.length === 1 ? 34 : n === 3 ? 23 : 28} />)}
      <Spacer minLength={2} /><Note text={g.hours || (s.late && !more ? "" : s.text)} size={11} />
      <Note text={more ? `还有 ${g.all.length - Math.min(n, g.all.length) + rest} 件` : s.late ? s.text : `${g.all.length} 件待取`} size={11} color={!more && s.late ? s.color : C.accent} bold />
    </Sheet>
  )
}

// 锁屏的颜色由系统管, 不套外观
const Bar = (props: { children?: any }) => <VStack alignment="leading" spacing={1} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "leading" }} widgetURL={linkTo()}>{props.children}</VStack>
const LockText = (props: { text: string; size?: number; bold?: boolean }) => <Text font={props.size ?? 13} fontWeight={props.bold ? "bold" : "regular"} fontDesign={props.bold ? "rounded" : "default"} lineLimit={1} minScaleFactor={0.7}>{props.text}</Text>
const split = (p: P) => { const { list } = p.data.tiles; return { wait: list.filter(x => !x.part), move: list.filter(x => x.part === 1 || x.part === 2), list } }
const summary = (p: P) => { const { wait, move, list } = split(p); return wait.length ? `${wait.length} 件待取` : move.length ? `${move.length} 件在路上` : list.length ? `${list.length} 件待发货` : "没有快递" }
export const LockCount = (p: P) => { const { wait, list } = split(p); return (
  <ZStack widgetURL={linkTo()}><AccessoryWidgetBackground /><VStack spacing={0}><Image systemName={wait.length || !list.length ? "shippingbox.fill" : "truck.box.fill"} font={14} /><Text font={22} fontWeight="bold" fontDesign="rounded">{String(wait.length || list.length)}</Text></VStack></ZStack>
) }
export const LockLine = (p: P) => { const { wait } = split(p); return <Text widgetURL={linkTo()}>{wait[0] ? `${wait.length} 件待取 ${wait[0].head}` : summary(p)}</Text> }
export const LockCodes = (p: P) => { const { wait, move } = split(p); return (
  <Bar><LockText text={summary(p)} bold />{(wait.length ? wait : move).slice(0, 2).map((x, i) => <LockText key={x.id} text={dots(x.head, wait.length ? shop(x.place) : x.name)} size={i ? 13 : 16} bold={!i} />)}</Bar>
) }
/** 几格里亮几格. 没有在路上的就写取件码 */
export const LockRoad = (p: P) => { const x = split(p).move[0]; return !x ? <LockCodes {...p} /> : (
  <Bar><LockText text={x.head} size={16} bold /><LockText text={x.name} /><HStack spacing={3} padding={{ top: 4 }}>{[1, 2, 6, 10].map(k => <Capsule key={String(k)} fill="label" opacity={x.far >= k ? 1 : 0.25} frame={{ maxWidth: "infinity", minHeight: 4, maxHeight: 4 }} />)}</HStack></Bar>
) }
