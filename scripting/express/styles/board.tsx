// 全景看板, 默认的那款. 上面是有件的几类, 下面按件数换排法: 一件写细, 几件时一件大的带一列小的, 再多就两列. 点上面换一类, 点一件展开它, 都在桌面上换, 不联网
import { HStack, Image, Rectangle, RoundedRectangle, Spacer, Text, VStack, Widget } from "scripting"
import type { Tile } from "../tiles"
import type { View } from "../widgetData"
import { clockOf, dayOf } from "../words"
import { Again, Big, C, EmptyM, Facts, IdCode, Lately, Line, More, Note, Old, OpenL, OpenM, PART, Pic, Road, Row, Steps, Taken, Tap, days, dots, goods, hoursOf, linkTo, listed, low, opened, pageOf, shop, stayOf, whenOf } from "./parts"
import type { P } from "./parts"

const count = (list: Tile[]) => PART.map((_, k) => list.filter(x => x.part === k).length)
/** 全部、有件的几类和刷新, 正在看的是强调色. 只有一类时不用写全部, 四类都有时字小一点, 时间才放得下. 往左让出两边的空, 字才和下面的图对齐 */
export function Top({ data, view, slot, big }: P & { big?: boolean }) {
  const n = count(data.tiles.list), kinds = n.filter(Boolean).length, high = big ? 32 : 28, many = kinds > 3, gap = many ? 5 : 7, num = !big ? 13 : many ? 15 : 16, word = big && !many ? 13 : 12
  const item = (name: string, on: boolean, to: View, n?: number) => (
    <Tap key={name} slot={slot} to={to}>
      <HStack spacing={word === 13 ? 4 : 3} padding={{ horizontal: gap }} frame={{ height: high }} contentShape="rect">
        {n ? <Text font={num} fontWeight="bold" fontDesign="rounded" foregroundStyle={on ? C.accent : C.label} fixedSize>{String(n)}</Text> : null}<Text font={word} fontWeight={on && !n ? "bold" : "medium"} foregroundStyle={on ? C.accent : C.sub} fixedSize>{name}</Text>
      </HStack>
    </Tap>
  )
  return <HStack spacing={0} padding={{ leading: -gap }} frame={{ height: high }}>
    {kinds > 1 ? item("全部", view.part === undefined, {}) : null}
    {PART.map((name, k) => n[k] ? item(name, kinds < 2 || view.part === k, view.part === k ? {} : { part: k }, n[k]) : null)}
    <Spacer minLength={4} /><Again data={data} text={data.said && kinds > (big ? 3 : 2) ? "" : undefined} />
  </HStack>
}

export const moving = (x: Tile) => x.part === 1 || x.part === 2
/** 在哪: 驿站, 或者最新到的地方 */
export const where = (x: Tile) => !x.part ? shop(x.place) : x.place === x.head ? x.company : x.place
const late = (x: Tile) => !x.part && stayOf(x).late
/** 待取写放了几天, 在路上写几点有的动静. 地方窄时去掉「放了」 */
export function When({ x, size, short }: { x: Tile; size: number; short?: boolean }) {
  const n = days(x.t), text = x.part ? whenOf(x.t) : !short ? stayOf(x).text : n > 0 ? `${n} 天` : n === 0 ? "今天" : ""
  return text ? <Text font={size} fontWeight={late(x) ? "semibold" : "regular"} foregroundStyle={late(x) ? stayOf(x).color : C.sub} fixedSize>{text}</Text> : null
}
export type One = { x: Tile; slot: string; to: View }

/** 图和三行字. 最大的给只有一件时用 */
const SIZES = { lone: [84, 36, 16, 13], hero: [66, 30, 14, 12], row: [52, 22, 13, 12] }
export function Face({ x, size }: { x: Tile; size: keyof typeof SIZES }) {
  const [pic, big, mid, small] = SIZES[size]
  return (
    <HStack spacing={13} contentShape="rect">
      <Pic url={x.pic} size={pic} />
      <VStack alignment="leading" spacing={1}>
        <HStack spacing={5}><Big text={x.head} size={big} />{size === "row" ? null : <More />}</HStack>
        <Text font={mid} fontWeight="semibold" lineLimit={1}>{x.part ? where(x) : x.place}</Text>
        <HStack spacing={4}><When x={x} size={small} /><Note text={dots(!x.part ? hoursOf(x) : size === "lone" && where(x) !== x.company && x.company, size !== "lone" && goods(x))} size={small} /></HStack>
        {size === "lone" ? <Note text={goods(x)} size={small} /> : null}
      </VStack>
      <Spacer minLength={0} />
    </HStack>
  )
}
const Lead = ({ x, slot, to, size }: One & { size: keyof typeof SIZES }) => <Tap slot={slot} to={{ ...to, id: x.id }}><Face x={x} size={size} /></Tap>
/** 中号就一件 */
const Only = ({ x, slot, to, tight }: One & { tight: boolean }) => (
  <Tap slot={slot} to={{ ...to, id: x.id }}>
    <VStack alignment="leading" spacing={0} frame={{ maxHeight: "infinity" }} contentShape="rect">
      <Spacer minLength={0} />
      <HStack spacing={13}>
        <Pic url={x.pic} size={tight ? 54 : 64} />
        <VStack alignment="leading" spacing={1}>
          <Big text={x.head} size={tight ? 25 : 29} />
          <HStack spacing={4}><When x={x} size={13} /><Note text={dots(where(x), !x.part && hoursOf(x, true))} size={13} /></HStack>
          <Note text={moving(x) ? dots(goods(x), where(x) !== x.company && x.company) : goods(x)} />
        </VStack>
        <Spacer minLength={0} />
      </HStack>
      <Spacer minLength={2} />
      {moving(x) ? <Road x={x} bare /> : <VStack alignment="leading" spacing={2}>
        {x.steps[0] ? <Note text={dots(whenOf(x.steps[0].t), x.steps[0].text)} color={C.label} /> : null}
        <Note text={dots(x.company !== where(x) && x.company, x.tail && `尾号 ${x.tail}`) || (x.t ? `${dayOf(x.t)} ${clockOf(x.t)} 更新` : "")} />
      </VStack>}
      <Spacer minLength={0} />
    </VStack>
  </Tap>
)
/** 中号两到四件时的一栏: 图旁边写放了几天, 下面是大字 */
function Focus({ x, slot, to, tight }: One & { tight: boolean }) {
  const hours = !x.part && hoursOf(x, true)
  return (
    <Tap slot={slot} to={{ ...to, id: x.id }}>
      <VStack alignment="leading" spacing={0} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "leading" }} contentShape="rect">
        <Spacer minLength={0} />
        <HStack spacing={9}><Pic url={x.pic} size={tight ? 40 : 46} /><VStack alignment="leading" spacing={1}><When x={x} size={12} /><Note text={hours || goods(x)} /></VStack><Spacer minLength={0} /></HStack>
        <Spacer minLength={4} />
        <Big text={x.head} size={tight ? 23 : 27} /><Note text={dots(where(x), !!hours && goods(x))} />
        <Spacer minLength={0} />
      </VStack>
    </Tap>
  )
}
/** 小的一格: 图、码、几天和哪里. 在路上的大字已经写了地方, 下面写商品 */
const Tiny = ({ x, slot, to, size }: One & { size: number }) => (
  <Tap slot={slot} to={{ ...to, id: x.id }}>
    <HStack spacing={9} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "leading" }} contentShape="rect">
      <Pic url={x.pic} size={size} />
      <VStack alignment="leading" spacing={0}><Big text={x.head.length > 7 && x.mini || x.head} size={size > 40 ? 18 : 16} /><HStack spacing={4}><When x={x} size={size > 40 ? 12 : 11} short /><Note text={x.part && goods(x) || where(x)} size={size > 40 ? 12 : 11} /></HStack></VStack>
      <Spacer minLength={0} />
    </HStack>
  </Tap>
)
/** 占一整行的一格, 地方和商品都写. main: 中号里最该看的那件, 图和码大一点, 小屏放不下就不放大 */
const Wide = ({ x, slot, to, size, main }: One & { size: number; main?: boolean }) => (
  <Tap slot={slot} to={{ ...to, id: x.id }}>
    <HStack spacing={main ? 11 : 9} padding={{ bottom: main ? 3 : 0 }} frame={{ maxWidth: "infinity", maxHeight: main ? undefined : "infinity", alignment: "leading" }} contentShape="rect">
      <Pic url={x.pic} size={main ? size + 9 : size} />
      <VStack alignment="leading" spacing={0}><Big text={x.head} size={main ? 21 : size > 40 ? 18 : 16} /><HStack spacing={4}><When x={x} size={12} /><Note text={dots(where(x), goods(x))} /></HStack></VStack>
      <Spacer minLength={0} />
    </HStack>
  </Tap>
)
/** 件多: 两列, 单数时第一件占一整行. 放不下时最后一格往后翻 */
export function Grid(props: { list: Tile[]; left?: number; next?: View; slot: string; to: View; size: number; main?: boolean }) {
  const { list, slot, to, size, next, left, main } = props
  const slab = (icon: any, text: string, note: string) => <HStack spacing={9} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "leading" }} contentShape="rect">{icon}<VStack alignment="leading" spacing={0}><Text font={14} fontWeight="semibold" foregroundStyle={C.sub} lineLimit={1}>{text}</Text><Note text={note} size={11} /></VStack><Spacer minLength={0} /></HStack>
  const cells = list.map(x => <Tiny key={x.id} x={x} slot={slot} to={to} size={size} />)
  if (next) cells.push(<Tap key="next" slot={slot} to={next}>{slab(
    <HStack spacing={0} frame={{ width: size, height: size }} background={<RoundedRectangle cornerRadius={size * 0.24} style="continuous" fill={C.fill} />} foregroundStyle={C.accent}>{left ? <Text font={14} fontWeight="bold" fontDesign="rounded">{`+${left}`}</Text> : <Image systemName="arrow.uturn.left" font={13} fontWeight="semibold" />}</HStack>,
    left ? `还有 ${left} 件` : "看完了", left ? "点一下往后翻" : "点一下回到开头")}</Tap>)
  const odd = cells.length % 2, pairs = cells.slice(odd)
  return <VStack spacing={0} frame={{ maxHeight: "infinity" }}>
    {odd ? <Wide key={list[0].id} x={list[0]} slot={slot} to={to} size={size} main={main} /> : null}
    {Array.from({ length: pairs.length / 2 }, (_, i) => <HStack key={String(i)} spacing={14}>{pairs[i * 2]}{pairs[i * 2 + 1]}</HStack>)}
  </VStack>
}
/** 一面放得下 most 件. 放不下时让出一格翻页, 最后一面往前补满 */
export function cut(all: Tile[], view: View, most: number): { here: Tile[]; left: number; next?: View } {
  if (all.length <= most) return { here: all, left: 0 }
  const page = view.page ?? 0, size = most - 1, start = Math.min(page * size, all.length - size), left = all.length - start - size
  return { here: all.slice(start, start + size), left, next: left ? { part: view.part, page: page + 1 } : { part: view.part } }
}
/** 选中的那一类没件了就回到全部 */
export const partOf = (list: Tile[], view: View) => view.part !== undefined && list.some(x => x.part === view.part) ? view.part : undefined

export function Large(p: P) {
  const { data, slot } = p, { list, done, relogin } = data.tiles, open = opened(p), part = partOf(list, p.view), view: View = { part, page: p.view.page }
  const page = (children: any) => <VStack alignment="leading" spacing={0} padding={{ horizontal: 16, top: 11, bottom: 14 }} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "topLeading" }}>
    {list.length ? <Top {...p} view={view} big /> : null}{children}
    {relogin ? <Note text={`${relogin} 个账号要重新登录`} size={11} color={C.tone("systemOrange")} bold /> : null}
  </VStack>
  if (open) return <OpenL x={open} slot={slot} back={view} />
  if (!list.length) return page(<>
    <HStack><Text font={22} fontWeight="bold">没有在等的快递</Text><Spacer minLength={4} /><Again data={data} /></HStack>
    <Note text={dots("新下单的会自动出现", data.tiles.month > 0 && `本月收了 ${data.tiles.month} 件`)} size={13} />
    <Spacer minLength={8} />{done.length ? <Old done={done} n={low() ? 4 : 5} /> : <HStack><Spacer /><Image systemName="shippingbox" font={64} fontWeight="light" foregroundStyle={C.dim} /><Spacer /></HStack>}<Spacer minLength={0} />
  </>)
  const mine = part === undefined ? list : list.filter(x => x.part === part)
  const { here, left, next } = cut(mine, view, 9), [hero, ...rest] = here, n = here.length
  const button = hero.part ? null : <VStack spacing={0} padding={{ top: 6 }}>{hero.sms && hero.code ? <Taken code={hero.code} /> : <IdCode tall />}</VStack>
  if (n === 1) return page(<>
    <Spacer minLength={4} /><Lead x={hero} slot={slot} to={view} size="lone" /><Spacer minLength={4} />
    {moving(hero) ? <><Road x={hero} bare /><Spacer minLength={4} /></> : null}
    <Line /><Spacer minLength={4} />{hero.steps.length ? <Steps x={hero} n={3} /> : <Facts x={hero} />}<Spacer minLength={4} />
    {hero.part === 3 && !hero.steps.length ? <Lately done={done} n={2} /> : null}{button}
  </>)
  // 两件: 上下各一半, 都写细
  if (n === 2) return page(<>
    {here.flatMap((x, i) => [i ? <Line key="line" /> : null, <VStack key={x.id} alignment="leading" spacing={9} frame={{ maxHeight: "infinity" }}><Lead x={x} slot={slot} to={view} size="hero" />{moving(x) ? <Road x={x} bare /> : x.steps.length ? <Steps x={x} n={low() ? 1 : 2} /> : null}</VStack>])}
    {button}
  </>)
  // 三件起: 最该看的一件写大, 别的先占一行, 放不下了再两列. 留一条路线
  const way = moving(hero), roads = next ? [] : rest.filter(moving).slice(0, n === 3 ? 2 : way ? +(n < 6) : +(n < 9)), cells = rest.filter(x => !roads.includes(x)), rows = n === 3
  return page(<>
    <Spacer minLength={4} /><Lead x={hero} slot={slot} to={view} size="hero" />
    {way && n < 7 ? <VStack spacing={0} padding={{ top: 9 }}><Road x={hero} bare /></VStack> : null}
    <Spacer minLength={6} /><Line />
    {rows ? cells.flatMap((x, i) => [i ? <Line key={`r${i}`} left={65} /> : null, <VStack key={x.id} spacing={0} frame={{ maxHeight: "infinity" }}><Lead x={x} slot={slot} to={view} size="row" /></VStack>])
      : <Grid list={cells} left={left} next={next} slot={slot} to={view} size={low() ? 34 : cells.length < 5 ? 44 : 38} />}
    {roads.flatMap((x, i) => [i || cells.length ? <Line key={`l${i}`} /> : null, <Tap key={x.id} slot={slot} to={{ ...view, id: x.id }}><VStack spacing={0} frame={n < 5 ? { maxHeight: "infinity" } : { height: 54 }} contentShape="rect"><Road x={x} pic /></VStack></Tap>])}
    {n === 3 || (cells.length < 5 && !low()) ? button : null}
  </>)
}

export function Medium(p: P) {
  const { data, slot } = p, { list } = data.tiles, open = opened(p), part = partOf(list, p.view), view: View = { part, page: p.view.page }, tight = !C.inApp && (Widget.displaySize?.height ?? 158) < 156
  if (open) return <OpenM x={open} slot={slot} back={view} />
  if (!list.length) return <EmptyM data={data} />
  const { here, left, next } = cut(part === undefined ? list : list.filter(x => x.part === part), view, 6), [hero, ...rest] = here
  return (
    <VStack alignment="leading" spacing={0} padding={{ horizontal: 16, top: tight ? 7 : 9, bottom: tight ? 10 : 12 }} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "topLeading" }}>
      <Top {...p} view={view} />
      {here.length > 4 ? <Grid list={here} left={left} next={next} slot={slot} to={view} size={tight ? 30 : next || here.length > 5 ? 34 : 31} main={!tight} />
        : !rest.length ? <Only x={hero} slot={slot} to={view} tight={tight} />
        : <HStack spacing={14} frame={{ maxHeight: "infinity" }}>
          <Focus x={hero} slot={slot} to={view} tight={tight} />
          <Rectangle fill={C.line} frame={{ width: 0.5 }} padding={{ vertical: 8 }} />
          {rest.length === 1 ? <Focus x={rest[0]} slot={slot} to={view} tight={tight} /> : <VStack spacing={0} frame={{ maxWidth: "infinity", maxHeight: "infinity" }}>{rest.map(x => <Tiny key={x.id} x={x} slot={slot} to={view} size={rest.length === 2 ? tight ? 32 : 36 : tight ? 28 : 32} />)}</VStack>}
        </HStack>}
    </VStack>
  )
}

export function Small({ data, view, slot }: P) {
  const { list, done, relogin } = data.tiles, k = list.length ? (view.n ?? 0) % list.length : 0, x = list[k], tight = !C.inApp && (Widget.displaySize?.height ?? 158) < 156
  const page = (children: any, url?: string) => <VStack alignment="leading" spacing={0} padding={tight ? 12 : 13} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "topLeading" }} widgetURL={url ?? linkTo()}>{children}</VStack>
  // 账号要重新登录、还没登录的, 不能说都收完了
  const [icon, tint, title, more] = relogin ? ["exclamationmark.circle.fill", C.tone("systemOrange"), "要重新登录", `${relogin} 个账号，点开登录`] : done[0]?.t ? ["checkmark.circle.fill", C.tone("systemGreen"), "都收完了", `${dayOf(done[0].t)}收了最近一件`] : ["shippingbox", C.dim, "还没有快递", data.parcelsAt ? "新下单的会自动出现" : "登录后会自动出现"]
  if (!x) return page(<><Image systemName={icon} font={30} foregroundStyle={tint} /><Spacer minLength={0} /><Text font={18} fontWeight="bold">{title}</Text><Note text={more} /></>)
  const lone = list.length === 1, after = [k + 1, k + 2].slice(0, list.length - 1)
  return page(<>
    <HStack spacing={8}>
      <Pic url={x.pic} size={lone ? tight ? 42 : 50 : tight ? 32 : 36} />
      <VStack alignment="leading" spacing={1}>
        <HStack spacing={2}><When x={x} size={12} short={tight && !lone} /><Spacer minLength={0} />{lone ? null : <Text font={11} foregroundStyle={C.sub} lineLimit={1} minScaleFactor={0.7}>{`共 ${list.length} 件`}</Text>}</HStack>
        <Note text={lone ? hoursOf(x, true) || x.company : where(x)} size={lone ? 12 : 11} />
      </VStack>
    </HStack>
    <Spacer minLength={2} />
    <Big text={x.head} size={lone ? 28 : 23} />
    {lone ? <><Note text={where(x)} /><Note text={goods(x)} /></> : null}
    {lone ? null : <><Spacer minLength={2} /><Line /><Spacer minLength={2} /></>}
    {/* 接着的两件, 点了换到上面 */}
    {after.map(i => { const y = list[i % list.length]; return <Tap key={y.id} slot={slot} to={{ n: i % list.length }}><HStack spacing={7} frame={{ height: tight ? 23 : 26 }} contentShape="rect"><Pic url={y.pic} size={20} /><Big text={y.mini ?? y.head} size={14} /><Spacer minLength={0} /><When x={y} size={11} short /></HStack></Tap> })}
  </>, linkTo({ x: x.id }))
}
