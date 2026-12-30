// 全景看板的超大号: iPhone 上是竖的一整页, iPad 和 Mac 还有横的. 最该看的一件写细, 其他的一行一件, 放不下才两列
import { HStack, Image, Rectangle, Spacer, Text, VStack, Widget } from "scripting"
import type { Tile } from "../tiles"
import type { View } from "../widgetData"
import { Face, Grid, Top, When, cut, moving, partOf, where } from "./board"
import type { One } from "./board"
import { Again, Big, C, Facts, IdCode, Lately, Line, Note, Old, OpenL, Pic, Road, Steps, Taken, Tap, dots, goods, opened } from "./parts"
import type { P } from "./parts"

/** 一行最矮多高 */
const ROW = 46
const highOf = (inApp: number) => (C.inApp ? 0 : Widget.displaySize?.height) || inApp
const button = (x: Tile) => x.part ? null : <VStack spacing={0} padding={{ top: 8 }}>{x.sms && x.code ? <Taken code={x.code} /> : <IdCode tall />}</VStack>
const Warn = ({ n }: { n: number }) => n ? <VStack spacing={0} padding={{ top: 4 }}><Note text={`${n} 个账号要重新登录`} size={11} color={C.tone("systemOrange")} bold /></VStack> : null

/** 图和字下面接着写 n 行: 在路上的先画路线, 再写物流 */
const More = ({ x, n }: { x: Tile; n: number }) => moving(x) ? <VStack spacing={9}><Road x={x} bare />{n > 1 && x.steps.length ? <Steps x={x} n={n - 1} /> : null}</VStack>
  : x.steps.length ? <Steps x={x} n={n} /> : n > 2 ? <Facts x={x} /> : <Note text={dots(x.company !== where(x) && x.company, x.tail && `尾号 ${x.tail}`)} />
const Part = ({ x, slot, to, n, size }: One & { n: number; size?: "row" }) => (
  <Tap slot={slot} to={{ ...to, id: x.id }}><VStack alignment="leading" spacing={9} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "leading" }} contentShape="rect"><Face x={x} size={size ?? "hero"} /><More x={x} n={n} /></VStack></Tap>
)
/** 一行一件: 左边码和商品, 右边放了几天和在哪. 在路上的画路线 */
const Full = ({ x, slot, to, high }: One & { high: number }) => (
  <Tap slot={slot} to={{ ...to, id: x.id }}>
    <HStack spacing={12} frame={{ height: high }} contentShape="rect">
      {moving(x) ? <Road x={x} pic /> : <>
        <Pic url={x.pic} size={high > 52 ? 44 : 38} />
        <VStack alignment="leading" spacing={1}><Big text={x.head} size={high > 52 ? 20 : 18} /><Note text={goods(x)} /></VStack>
        <Spacer minLength={6} />
        <VStack alignment="trailing" spacing={2}><When x={x} size={12} /><Note text={where(x)} /></VStack>
      </>}
    </HStack>
  </Tap>
)
/** 主角以外的, 排满 high 这么高. 放得下就一行一件; 多了改两列, 在路上的尽量还占一整行. 还空着写最近签收的 */
function Rest(props: { list: Tile[]; high: number; left: number; next?: View; slot: string; to: View; data: P["data"] }) {
  const { list, high, left, next, slot, to } = props, { done } = props.data.tiles, fit = Math.floor(high / ROW), over = list.length + +!!next > fit
  const full = !over ? list : list.filter(moving).slice(0, Math.max(0, 2 * fit - list.length - +!!next)), cells = list.filter(x => !full.includes(x)), pairs = Math.ceil((cells.length + +!!next) / 2), rows = pairs + full.length
  const n = Math.min(done.length, 8, Math.floor((high - rows * 58 - 34) / 31)), old = n > 1 ? n : 0, each = Math.min(84, (high - (old ? old * 31 + 34 : 0)) / Math.max(1, rows))
  return <VStack alignment="leading" spacing={0} frame={{ height: high, alignment: "topLeading" }}>
    {cells.length ? <VStack spacing={0} frame={{ height: each * pairs }}><Grid list={cells} left={left} next={next} slot={slot} to={to} size={each > 56 ? 44 : 36} old={to.part === undefined && !old ? done[0] : undefined} /></VStack> : null}
    {full.flatMap((x, i) => [i || cells.length ? <Line key={`l${i}`} left={56} /> : null, <Full key={x.id} x={x} slot={slot} to={to} high={each - 0.5} />])}
    {!rows ? done.length ? <VStack spacing={0} padding={{ top: 12 }}><Old done={done} n={Math.floor((high - 36) / 52)} gap={14} /></VStack> : null
      : old ? <><Line /><Spacer minLength={0} /><Lately done={done} n={old} /><Spacer minLength={0} /></> : null}
  </VStack>
}

/** 没有在等的: 标题, 和占住空地方的盒子 */
const Title = ({ data }: { data: P["data"] }) => <>
  <HStack><Text font={24} fontWeight="bold">没有在等的快递</Text><Spacer minLength={4} /><Again data={data} /></HStack>
  <Note text={dots("新下单的会自动出现", data.tiles.month > 0 && `本月收了 ${data.tiles.month} 件`)} size={13} />
</>
const Box = () => <><Spacer minLength={0} /><HStack><Spacer /><Image systemName="shippingbox" font={84} fontWeight="light" foregroundStyle={C.dim} /><Spacer /></HStack><Spacer minLength={0} /></>

export function Huge(p: P) {
  const { data, slot } = p, { list, done, relogin } = data.tiles, open = opened(p), part = partOf(list, p.view), view: View = { part, page: p.view.page }, high = highOf(550), mine = part === undefined ? list : list.filter(x => x.part === part)
  const body = high - 60 - (relogin ? 18 : 0)          // 上下留的空和第一行去掉以后
  const page = (children: any) => <VStack alignment="leading" spacing={0} padding={{ horizontal: 16, top: 12, bottom: 16 }} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "topLeading" }}>{list.length ? <Top {...p} view={view} big /> : null}{children}<Warn n={relogin} /></VStack>
  if (open) {
    const top = Math.round(high * 0.56), under = high - top - 16
    return <VStack alignment="leading" spacing={0} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "topLeading" }}>
      <VStack spacing={0} frame={{ height: top }}><OpenL x={open} slot={slot} back={view} /></VStack>
      <VStack spacing={0} padding={{ horizontal: 16 }}><Line /><Rest list={mine.filter(x => x !== open).slice(0, Math.floor(under / 56))} high={under} left={0} slot={slot} to={view} data={data} /></VStack>
    </VStack>
  }
  if (!list.length) return page(<><Title data={data} />{done.length ? <VStack spacing={0} padding={{ top: 20 }}><Old done={done} n={Math.floor((high - 130) / 54)} gap={16} /></VStack> : null}{done.length < 5 ? <Box /> : <Spacer minLength={0} />}</>)
  const { here, left, next } = cut(mine, view, 1 + 2 * Math.floor((body - 170) / ROW)), [hero, ...rest] = here, n = here.length, free = body - (hero.part ? 0 : 50)
  if (n === 1) {
    const steps = hero.steps.length, old = Math.floor((free - 84 - (moving(hero) ? 28 : 0) - (steps ? 66 : 0) - 66 - 110) / 31)
    return page(<>
      <Spacer minLength={6} /><Tap slot={slot} to={{ ...view, id: hero.id }}><Face x={hero} size="lone" /></Tap><Spacer minLength={6} />
      {moving(hero) ? <><Road x={hero} bare /><Spacer minLength={6} /></> : null}
      <Line /><Spacer minLength={6} />{steps ? <><Steps x={hero} n={3} /><Spacer minLength={6} /><Line /><Spacer minLength={6} /></> : null}<Facts x={hero} /><Spacer minLength={6} />
      {old > 0 && done.length ? <><Line /><Spacer minLength={6} /><Lately done={done} n={Math.min(5, old)} /><Spacer minLength={6} /></> : null}{button(hero)}
    </>)
  }
  // 两到四件: 每件一段, 都写细
  if (n < 5) {
    const low = high < 540, old = Math.min(3, Math.floor((free - n * 160 - 34) / 31))
    return page(<>
      {here.flatMap((x, i) => [i ? <Line key={`l${i}`} /> : null, <Part key={x.id} x={x} slot={slot} to={view} n={n === 2 ? 3 : n === 3 && !low ? 2 : 1} size={high < 580 && n === 4 ? "row" : undefined} />])}
      {old > 1 && done.length ? <><Line /><VStack spacing={0} padding={{ vertical: 9 }}><Lately done={done} n={old} /></VStack></> : null}{button(hero)}
    </>)
  }
  const fine = rest.length < 6 ? 2 : 1
  return page(<>
    <Part x={hero} slot={slot} to={view} n={fine} /><Line />
    <Rest list={rest} high={free - (fine > 1 ? 144 : 120)} left={left} next={next} slot={slot} to={view} data={data} />{button(hero)}
  </>)
}

/** 横的: 左边一件写细, 右边是其他的. 点右边哪件就换到左边 */
export function Wide(p: P) {
  const { data, slot } = p, { list, done, relogin } = data.tiles, open = opened(p), part = partOf(list, p.view), view: View = { part, page: p.view.page }, high = highOf(338), body = high - 25 - (relogin ? 18 : 0)
  const page = (left: any, right: any) => <HStack spacing={16} frame={{ maxHeight: "infinity" }}>
    <VStack alignment="leading" spacing={0} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "topLeading" }}>{left}</VStack>
    <Rectangle fill={C.line} frame={{ width: 0.5 }} padding={{ vertical: 6 }} />
    <VStack alignment="leading" spacing={0} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "topLeading" }}>{right}</VStack>
  </HStack>
  const sheet = (children: any) => <VStack alignment="leading" spacing={0} padding={{ horizontal: 16, top: 11, bottom: 14 }} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "topLeading" }}>{children}<Warn n={relogin} /></VStack>
  if (!list.length) return sheet(done.length ? page(<><Title data={data} /><Box /></>, <Old done={done} n={Math.floor((body - 10) / 52)} gap={14} />) : <><Title data={data} /><Box /></>)
  const room = body - 32, { here, left, next } = cut(part === undefined ? list : list.filter(x => x.part === part), view, 1 + 2 * Math.floor(room / ROW)), hero = open ?? here[0], tall = open ? body : room
  const other = <Rest list={here.filter(x => x !== hero)} high={tall} left={left} next={next} slot={slot} to={view} data={data} />
  if (open) return sheet(page(<VStack spacing={0} padding={-14} frame={{ maxHeight: "infinity" }}><OpenL x={open} slot={slot} back={view} /></VStack>, other))
  return sheet(<><Top {...p} view={view} big />{page(<>
    <Spacer minLength={4} /><Tap slot={slot} to={{ ...view, id: hero.id }}><Face x={hero} size="lone" /></Tap><Spacer minLength={4} />
    {moving(hero) ? <><Road x={hero} bare /><Spacer minLength={4} /></> : null}
    <Line /><Spacer minLength={4} />{hero.steps.length ? <Steps x={hero} n={3} /> : <Facts x={hero} />}<Spacer minLength={4} />{button(hero)}
  </>, other)}</>)
}
