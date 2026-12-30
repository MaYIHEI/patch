// 数据版: 表格、紧凑表格、流水. 一行一件, 列对齐, 双数行带底色
import { Capsule, Circle, HStack, RoundedRectangle, Spacer, Text, VStack } from "scripting"
import type { Done, Tile } from "../tiles"
import { Again, Big, C, EmptyM, Lately, Line, More, Note, Nothing, OpenL, PART, Pic, Sheet, Tap, days, dots, goods, low, opened, pageOf, partColor, shop, stayOf, whenOf } from "./parts"
import type { P } from "./parts"
import { clockOf, dayOf } from "../words"

const ROADS = 5            // 「在路上」是派送、运输、待发三类合起来, 不和单独一类的编号重
const band = (i: number) => i % 2 ? {} : { background: <RoundedRectangle cornerRadius={9} style="continuous" fill={C.fill} /> }
const State = (props: { k: number; size?: number; w?: number }) => <Text font={props.size ?? 12} fontWeight="semibold" foregroundStyle={partColor(props.k)} fixedSize frame={{ width: props.w ?? 28, alignment: "leading" }}>{PART[props.k]}</Text>
const When = (props: { x: Tile; size?: number; w?: number }) => { const { x } = props, s = stayOf(x); return <Text font={props.size ?? 12} fontWeight={!x.part && s.late ? "semibold" : "regular"} foregroundStyle={x.part ? C.sub : s.color} lineLimit={1} frame={props.w ? { width: props.w, alignment: "trailing" } : undefined}>{x.part ? whenOf(x.t) : s.text.replace("放了 ", "").replace("今天到", "今天")}</Text> }
/** 件少时行高一点, 下面不空 */
const tall = (high: number) => ({ minHeight: high, maxHeight: Math.round(high * 1.45) })

export function TableL(p: P) {
  const { list, done } = p.data.tiles, { slot } = p, open = opened(p), part = p.view.part === 0 || p.view.part === ROADS ? p.view.part : undefined
  if (open) return <OpenL x={open} slot={slot} back={{ part, page: p.view.page }} />
  if (!list.length) return <Nothing data={p.data} big />
  const mine = part === undefined ? list : list.filter(x => part ? x.part : !x.part), { pages, page, here } = pageOf(mine, p.view, low() ? 5 : 6)
  return (
    <Sheet inset={12}>
      <HStack spacing={2} padding={{ horizontal: 4 }}>
        {([["全部", undefined, list.length], ["待取", 0, list.filter(x => !x.part).length], ["在路上", ROADS, list.filter(x => x.part).length]] as [string, number | undefined, number][]).map(([name, to, n]) => <Tap key={name} slot={slot} to={{ part: to }}><Text font={13} fontWeight="semibold" foregroundStyle={part === to ? C.accent : C.sub} padding={{ horizontal: 10 }} frame={{ height: 30 }} background={<Capsule fill={part === to ? C.fill : "clear"} />} contentShape="rect">{`${name} ${n}`}</Text></Tap>)}
        <Spacer minLength={0} />{pages > 1 ? <Tap slot={slot} to={{ part, page: (page + 1) % pages }}><HStack spacing={4} padding={{ horizontal: 6 }} frame={{ height: 30 }} contentShape="rect"><Note text={`${page + 1}/${pages}`} bold /><More /></HStack></Tap> : <Again data={p.data} />}
      </HStack>
      <VStack spacing={2} padding={{ top: 7 }}>{here.map((x, i) => (
        <Tap key={x.id} slot={slot} to={{ part, page, id: x.id }}>
          <HStack spacing={9} padding={{ horizontal: 8 }} frame={{ height: 46 }} {...band(i)} contentShape="rect">
            <Pic url={x.pic} size={32} /><VStack alignment="leading" spacing={1}><Big text={x.head} size={15} /><Note text={dots(goods(x), x.place !== x.head && shop(x.place), x.company !== x.place && x.company)} size={11} /></VStack>
            <Spacer minLength={2} /><VStack alignment="trailing" spacing={2}><State k={x.part} size={11} w={24} /><When x={x} size={11} /></VStack>
          </HStack>
        </Tap>
      ))}</VStack>
      <Spacer minLength={0} />
      {pages === 1 ? <VStack padding={{ horizontal: 8, bottom: 6 }}><Lately done={done} n={Math.floor(((low() ? 228 : 258) - here.length * 48) / 31)} /></VStack> : null}
    </Sheet>
  )
}
const Cols = (props: { x: Tile; i: number; high: number; size: number }) => {
  const { x, size } = props
  return (
    <HStack spacing={8} padding={{ horizontal: 8 }} frame={tall(props.high)} {...band(props.i)}>
      <State k={x.part} size={size - 1} /><Text font={size} fontWeight="bold" fontDesign="rounded" lineLimit={1} minScaleFactor={0.6} frame={{ maxWidth: "infinity", alignment: "leading" }}>{x.head}</Text>
      <HStack spacing={5} frame={{ width: 88, alignment: "leading" }}><Pic url={x.pic} size={props.high - 8} /><Text font={size - 1} lineLimit={1}>{goods(x)}</Text></HStack>
      <Text font={size - 1} foregroundStyle={C.sub} lineLimit={1} frame={{ width: 28, alignment: "leading" }}>{x.company.slice(0, 2)}</Text><When x={x} size={size - 1} w={38} />
    </HStack>
  )
}
/** 不够一屏时接着写最近签收的 */
const Past = (props: { d: Done; i: number; high: number; size: number }) => (
  <HStack spacing={8} padding={{ horizontal: 8 }} frame={tall(props.high)} {...band(props.i)}><Text font={props.size - 1} foregroundStyle={C.sub} fixedSize frame={{ width: 28, alignment: "leading" }}>签收</Text><Text font={props.size} foregroundStyle={C.sub} lineLimit={1} frame={{ maxWidth: "infinity", alignment: "leading" }}>{props.d.name}</Text><Text font={props.size - 1} foregroundStyle={C.sub} lineLimit={1} fixedSize>{whenOf(props.d.t)}</Text></HStack>
)
export function TableM(p: P) {
  const { list, done } = p.data.tiles, n = Math.min(5, list.length)
  if (!n) return <EmptyM data={p.data} />
  return <Sheet inset={11}>{list.slice(0, 5).map((x, i) => <Cols key={x.id} x={x} i={i} high={27} size={13} />)}{done.slice(0, 5 - n).map((d, i) => <Past key={`d${i}`} d={d} i={n + i} high={27} size={13} />)}</Sheet>
}
export function TableS(p: P) {
  const { list, done } = p.data.tiles, n = Math.min(5, list.length)
  if (!n) return <Nothing data={p.data} />
  return <Sheet inset={11}>
    {list.slice(0, 5).map((x, i) => <HStack key={x.id} spacing={6} padding={{ horizontal: 6 }} frame={tall(27)} {...band(i)}><Pic url={x.pic} size={18} /><Text font={13} fontWeight="bold" fontDesign="rounded" lineLimit={1} minScaleFactor={0.55}>{x.head}</Text><Spacer minLength={0} /><When x={x} size={11} /></HStack>)}
    {done.slice(0, 5 - n).map((d, i) => <HStack key={`d${i}`} spacing={6} padding={{ horizontal: 6 }} frame={tall(27)} {...band(n + i)}><Pic url={d.pic} size={18} /><Text font={12} foregroundStyle={C.sub} lineLimit={1}>{d.name}</Text><Spacer minLength={0} /><Text font={11} foregroundStyle={C.sub} fixedSize>{whenOf(d.t)}</Text></HStack>)}
  </Sheet>
}
export function DenseL(p: P) {
  const { list, done } = p.data.tiles, max = low() ? 10 : 11, n = PART.map((name, k) => [name, list.filter(x => x.part === k).length] as const).filter(([, c]) => c)
  if (!list.length) return <Nothing data={p.data} big />
  const rows = list.slice(0, max)
  return (
    <Sheet inset={11}>
      <HStack padding={{ horizontal: 8, top: 3, bottom: 5 }}><Text font={14} fontWeight="bold">{`全部 ${list.length} 件`}</Text><Spacer /><Note text={dots(...n.map(([name, c]) => `${name} ${c}`))} size={11} /></HStack>
      <HStack spacing={8} padding={{ horizontal: 8, bottom: 2 }}>{([["状态", { width: 28, alignment: "leading" }], ["取件码 / 位置", { maxWidth: "infinity", alignment: "leading" }], ["商品", { width: 88, alignment: "leading" }], ["快递", { width: 28, alignment: "leading" }], ["时间", { width: 38, alignment: "trailing" }]] as [string, any][]).map(([t, f]) => <Text key={t} font={10} foregroundStyle={C.sub} frame={f}>{t}</Text>)}</HStack>
      {rows.map((x, i) => <Cols key={x.id} x={x} i={i} high={25} size={12} />)}
      {done.slice(0, max - rows.length).map((d, i) => <Past key={`d${i}`} d={d} i={rows.length + i} high={25} size={12} />)}
    </Sheet>
  )
}

/** 物流里的套话去掉, 一行才写得下 */
const brief = (s: string) => s.replace(/^\s*(您的|您)?(订单|快件|包裹)(已经?)?/, "").replace(/^[，,:：\s]+/, "").replace(/[【】[\]]/g, "") || s
export function FlowL(p: P) {
  const { list, done } = p.data.tiles
  const all = [
    ...list.flatMap(x => x.part || !x.code || !x.t ? x.steps.map(s => ({ t: s.t, name: goods(x), text: brief(s.text), k: x.part, code: false })) : [{ t: x.t, name: goods(x), text: `${x.code} ${shop(x.place)}`, k: 0, code: true }, ...x.steps.filter(s => s.t && s.t < x.t!).map(s => ({ t: s.t, name: goods(x), text: brief(s.text), k: 2, code: false }))]),
    ...done.map(d => ({ t: d.t, name: d.name, text: "已签收", k: 3, code: false })),
  ].filter(e => e.t).sort((a, b) => b.t! - a.t!)
  if (!all.length) return <Nothing data={p.data} big />
  // 一行 27 高, 每换一天多一行日期
  const rows: any[] = []; let room = low() ? 276 : 304, day = NaN
  for (const [i, e] of all.entries()) {
    const d = days(e.t), fresh = d !== day
    if ((room -= 27 + (fresh ? i ? 33 : 26 : 0)) < 0) break
    if (fresh) rows.push(<VStack key={`h${i}`} alignment="leading" spacing={0} padding={{ top: i ? 6 : 0 }}>{i ? <Line /> : null}<HStack frame={{ height: 26 }}><Text font={14} fontWeight="bold">{dayOf(e.t!)}</Text><Spacer minLength={0} />{i ? null : <Again data={p.data} text={p.data.parcelsAt ? `更新于 ${whenOf(p.data.parcelsAt)}` : ""} />}</HStack></VStack>)
    day = d
    rows.push(<HStack key={String(i)} spacing={8} frame={tall(27)}><Text font={12} monospacedDigit foregroundStyle={C.sub} frame={{ width: 36, alignment: "leading" }}>{clockOf(e.t!)}</Text><Circle fill={partColor(e.k)} frame={{ width: 7, height: 7 }} /><Text font={13} fontWeight="semibold" lineLimit={1} frame={{ maxWidth: 84, alignment: "leading" }} fixedSize={{ horizontal: e.name.length < 7, vertical: false }}>{e.name}</Text><Text font={13} fontWeight={e.code ? "semibold" : "regular"} foregroundStyle={e.code ? C.accent : C.sub} lineLimit={1}>{e.text}</Text><Spacer minLength={0} /></HStack>)
  }
  return <Sheet inset={16}>{rows}</Sheet>
}
