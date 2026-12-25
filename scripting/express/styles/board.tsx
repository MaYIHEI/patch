// 全景看板, 默认的那款. 上面四个数, 下面先放最该看的. 点数字换一类, 点一件展开它, 都在桌面上换, 不联网
import { Capsule, HStack, Image, RoundedRectangle, Spacer, Text, VStack } from "scripting"
import { PARTS } from "../tiles"
import type { Tile } from "../tiles"
import type { View } from "../widgetData"
import { dayOf } from "../words"
import { Again, Big, C, Foot, IdCode, Lately, Line, More, Note, Old, OpenL, OpenM, Pic, Road, Row, Steps, Taken, Tap, dots, hoursOf, linkTo, listed, low, opened, pageOf, shop, stayOf, whenOf } from "./parts"
import type { P } from "./parts"

/** 上面四个数. 点了看那一类, 再点一次回来 */
function Tabs({ data, view, slot }: P) {
  const n = PARTS.map((_, k) => data.tiles.list.filter(x => x.part === k).length), first = n.findIndex(Boolean)
  return <HStack spacing={4}>{PARTS.map((name, k) => {
    const on = view.part === k, color = !n[k] ? C.dim : on || (view.part === undefined && k === first) ? C.accent : C.label
    const cell = (
      <VStack spacing={0} frame={{ maxWidth: "infinity", minHeight: 44, maxHeight: 44 }} background={<RoundedRectangle cornerRadius={13} style="continuous" fill={on ? C.fill : "clear"} />} contentShape="rect">
        <Text font={21} fontWeight="bold" fontDesign="rounded" foregroundStyle={color}>{String(n[k])}</Text>
        <Text font={11} fontWeight="medium" foregroundStyle={color === C.label ? C.sub : color}>{name}</Text>
      </VStack>
    )
    return n[k] ? <Tap key={name} slot={slot} to={on ? {} : { part: k }}>{cell}</Tap> : <VStack key={name} spacing={0}>{cell}</VStack>
  })}</HStack>
}
/** 中号的四个数, 一行 */
function MiniTabs(props: P & { more?: any }) {
  const { data, view, slot } = props, n = PARTS.map((_, k) => data.tiles.list.filter(x => x.part === k).length), first = n.findIndex(Boolean)
  return <HStack spacing={0}>
    {["待取", "派送", "运输", "待发"].map((name, k) => {
      const on = view.part === k, color = !n[k] ? C.dim : on || (view.part === undefined && k === first) ? C.accent : C.label
      const cell = (
        <HStack spacing={3} padding={{ horizontal: 8 }} frame={{ height: 28 }} background={<Capsule fill={on ? C.fill : "clear"} />} contentShape="rect">
          <Text font={14} fontWeight="bold" fontDesign="rounded" foregroundStyle={color}>{String(n[k])}</Text><Text font={11} fontWeight="medium" foregroundStyle={color === C.label ? C.sub : color}>{name}</Text>
        </HStack>
      )
      return n[k] ? <Tap key={name} slot={slot} to={on ? {} : { part: k }}>{cell}</Tap> : <HStack key={name} spacing={0}>{cell}</HStack>
    })}
    <Spacer minLength={0} />{props.more ?? <Again at={data.parcelsAt} />}
  </HStack>
}

/** 最该看的一件 */
function Hero(props: { x: Tile; slot: string; size: number; pic: number; lone?: boolean }) {
  const { x, slot } = props, s = stayOf(x)
  const top = x.part ? x.place : props.lone ? dots("就这一件", s.text) : dots("先取这件", s.text)
  return (
    <Tap slot={slot} to={{ id: x.id }}>
      <HStack spacing={10} contentShape="rect">
        <VStack alignment="leading" spacing={1}>
          <Note text={top} color={!x.part && s.late ? s.color : C.accent} bold />
          <HStack spacing={5}><Big text={x.head} size={props.size} /><More /></HStack>
          <Text font={15} fontWeight="semibold" lineLimit={1}>{x.part ? x.name : x.place}</Text>
          <Note text={x.part ? dots(x.place !== x.company ? x.company : x.tail && `尾号 ${x.tail}`, whenOf(x.t)) : dots(hoursOf(x), x.sms ? "短信" : x.name)} />
        </VStack>
        <Spacer minLength={0} />
        <Pic url={x.pic} size={props.pic} />
      </HStack>
    </Tap>
  )
}
const Cell = (props: { x: Tile; slot: string }) => (
  <Tap slot={props.slot} to={{ id: props.x.id }}>
    <HStack spacing={9} frame={{ maxWidth: "infinity", alignment: "leading" }} contentShape="rect">
      <Pic url={props.x.pic} size={40} />
      <VStack alignment="leading" spacing={1}><Big text={props.x.head} size={16} /><Note text={stayOf(props.x).late ? dots(stayOf(props.x).text, props.x.place) : props.x.place} size={11} color={stayOf(props.x).late ? stayOf(props.x).color : C.sub} /></VStack>
      <Spacer minLength={0} />
    </HStack>
  </Tap>
)
const Rest = (props: { n: number; slot: string }) => (
  <Tap slot={props.slot} to={{ part: 0 }}>
    <HStack spacing={9} frame={{ maxWidth: "infinity", alignment: "leading" }} contentShape="rect">
      <Text font={15} fontWeight="bold" fontDesign="rounded" frame={{ width: 40, height: 40 }} background={<RoundedRectangle cornerRadius={9.6} style="continuous" fill={C.fill} />}>{`+${props.n}`}</Text>
      <VStack alignment="leading" spacing={1}><Text font={14} fontWeight="semibold">{`还有 ${props.n} 件`}</Text><Note text="看全部取件码" size={11} /></VStack>
      <Spacer minLength={0} />
    </HStack>
  </Tap>
)

export function Large(p: P) {
  const { data, slot } = p, { list, done } = data.tiles, open = opened(p)
  const part = p.view.part !== undefined && list.some(x => x.part === p.view.part) ? p.view.part : undefined, view: View = { part, page: p.view.page }
  const page = (children: any) => <VStack alignment="leading" spacing={0} padding={14} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "topLeading" }}>{children}</VStack>
  if (open) return <OpenL x={open} slot={slot} back={view} />
  if (part !== undefined) {
    const mine = list.filter(x => x.part === part), wide = part > 0 && part < 3 && mine.length < 3, { pages, page: at, here } = pageOf(mine, view, low() ? 4 : 5)
    const turn = (text: string, to: number, ok: boolean) => ok ? <Tap slot={slot} to={{ part, page: to }}><Text font={13} fontWeight="semibold" foregroundStyle={C.accent} frame={{ height: 30 }} contentShape="rect">{text}</Text></Tap> : <Text font={13} fontWeight="semibold" foregroundStyle={C.dim}>{text}</Text>
    return page(<>
      <VStack padding={{ bottom: 10 }}><Tabs {...p} view={view} /></VStack>
      {wide ? mine.flatMap((x, i) => [i ? <VStack key={`r${i}`} padding={{ vertical: 14 }}><Line /></VStack> : null,
        <Tap key={x.id} slot={slot} to={{ part, id: x.id }}><VStack alignment="leading" spacing={3} padding={{ top: i ? 0 : 8 }} contentShape="rect"><Road x={x} pic /><HStack spacing={0} padding={{ leading: 52 }}><Note text={dots(x.name, x.place !== x.company && x.company)} /></HStack></VStack></Tap>])
        : listed(here.map(x => <Row key={x.id} x={x} slot={slot} view={{ part, page: at }} />))}
      {wide && mine.length === 1 && mine[0].steps.length ? <VStack spacing={12} padding={{ top: 16 }}><Line /><Steps x={mine[0]} n={3} /></VStack> : null}
      <Spacer minLength={2} />
      {pages > 1 ? <HStack>{turn("上一页", at - 1, at > 0)}<Spacer /><Note text={`${at + 1} / ${pages}`} bold /><Spacer />{turn("下一页", at + 1, at < pages - 1)}</HStack> : <Foot data={data} />}
    </>)
  }
  if (!list.length) return page(<>
    <Tabs {...p} view={{}} />
    <Spacer minLength={4} />
    <Text font={24} fontWeight="bold">没有在等的快递</Text><Text font={13} foregroundStyle={C.sub}>新下单的会自动出现</Text>
    <Spacer minLength={4} />
    {done.length ? <Old done={done} /> : null}
    <Spacer minLength={4} /><Foot data={data} />
  </>)
  // 默认这面: 主角、别的取件码、最近有动静的在路上的
  const hero = list[0], wait = list.filter(x => !x.part && x !== hero), move = list.filter(x => x.part && x.part < 3 && x !== hero), lone = list.length === 1
  const roads = move.slice(0, wait.length ? 1 : 2), later = !hero.part || roads.length ? [] : list.filter(x => x !== hero).slice(0, 2)
  return page(<>
    <Tabs {...p} view={{}} />
    <Spacer minLength={4} />
    <Hero x={hero} slot={slot} size={lone || !wait.length ? 40 : 38} pic={74} lone={lone} />
    <Spacer minLength={4} />
    {wait.length ? <HStack spacing={10}><Cell x={wait[0]} slot={slot} />{wait.length > 2 ? <Rest n={wait.length - 1} slot={slot} /> : wait[1] ? <Cell x={wait[1]} slot={slot} /> : null}</HStack> : null}
    {!wait.length && !hero.part && roads.length < 2 ? hero.sms && hero.code ? <Taken code={hero.code} /> : <IdCode tall /> : null}
    {hero.part && hero.part < 3 ? <Road x={hero} bare /> : null}
    {roads.flatMap((x, i) => [<Spacer key={`s${i}`} minLength={4} />, <Line key={`l${i}`} />, <Spacer key={`t${i}`} minLength={4} />, <Tap key={x.id} slot={slot} to={{ id: x.id }}><VStack contentShape="rect"><Road x={x} pic /></VStack></Tap>])}
    {!roads.length && hero.steps.length && !wait.length ? <VStack spacing={10} padding={{ top: 12 }}><Line /><Steps x={hero} n={later.length ? 2 : 3} /></VStack> : null}
    {later.map(x => <Row key={x.id} x={x} slot={slot} view={{}} />)}
    {lone && !hero.steps.length ? <><Spacer minLength={4} /><Lately done={done} n={hero.part === 3 ? 3 : 2} /></> : null}
    <Spacer minLength={4} /><Foot data={data} />
  </>)
}

export function Medium(p: P) {
  const { data, slot } = p, { list, done } = data.tiles, open = opened(p)
  const part = p.view.part !== undefined && list.some(x => x.part === p.view.part) ? p.view.part : undefined, view: View = { part, page: p.view.page }
  const page = (children: any) => <VStack alignment="leading" spacing={0} padding={13} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "topLeading" }}>{children}</VStack>
  if (open) return <OpenM x={open} slot={slot} back={view} />
  if (part !== undefined) {
    const mine = list.filter(x => x.part === part), { pages, page: at, here } = pageOf(mine, view, 2)
    const turn = pages > 1 ? <Tap slot={slot} to={{ part, page: (at + 1) % pages }}><HStack spacing={3} frame={{ height: 28 }} contentShape="rect"><Note text={`${at + 1}/${pages}`} bold /><More /></HStack></Tap> : undefined
    const road = part > 0 && part < 3 && here.length === 1
    return page(<>
      <MiniTabs {...p} view={view} more={turn} /><Spacer minLength={0} />
      {road ? <Tap slot={slot} to={{ part, page: at, id: here[0].id }}><VStack alignment="leading" spacing={5} contentShape="rect"><Road x={here[0]} pic /><Note text={dots(here[0].name, here[0].place !== here[0].company && here[0].company)} /></VStack></Tap> : listed(here.map(x => <Row key={x.id} x={x} slot={slot} view={{ part, page: at }} size={44} />))}
      <Spacer minLength={0} />
    </>)
  }
  if (!list.length) return page(<>
    <MiniTabs {...p} view={{}} /><Spacer minLength={2} />
    <Text font={20} fontWeight="bold">没有在等的快递</Text>
    <Spacer minLength={2} />
    {done[0] ? <HStack spacing={9}><Pic url={done[0].pic} size={36} /><VStack alignment="leading" spacing={1}><Text font={13} fontWeight="medium" lineLimit={1}>{done[0].name}</Text><Note text={dots(!!done[0].t && `${dayOf(done[0].t)}签收`, done[0].place)} /></VStack><Spacer minLength={0} /></HStack> : <Note text="新下单的会自动出现" />}
  </>)
  const hero = list[0], wait = list.filter(x => !x.part && x !== hero), next = list.find(x => x.part && x !== hero), s = stayOf(hero)
  const mini = (x: Tile, extra?: string) => <Tap key={x.id} slot={slot} to={{ id: x.id }}><HStack spacing={7} frame={{ maxWidth: "infinity", alignment: "leading" }} contentShape="rect"><Pic url={x.pic} size={24} /><Big text={x.head} size={14} />{extra ? <Note text={extra} /> : null}<Spacer minLength={0} /></HStack></Tap>
  return page(<>
    <MiniTabs {...p} view={{}} /><Spacer minLength={0} />
    <Tap slot={slot} to={{ id: hero.id }}>
      <HStack spacing={10} contentShape="rect">
        <VStack alignment="leading" spacing={1}>
          <HStack spacing={5}><Big text={hero.head} size={29} /><More /></HStack>
          <HStack spacing={4}>{!hero.part && s.late ? <Note text={s.text} color={s.color} bold /> : null}<Note text={hero.part ? dots(hero.place, whenOf(hero.t)) : dots(shop(hero.place), hoursOf(hero), !s.late && s.text)} /></HStack>
        </VStack>
        <Spacer minLength={0} /><Pic url={hero.pic} size={50} />
      </HStack>
    </Tap>
    <Spacer minLength={0} /><Line /><Spacer minLength={0} />
    {wait.length ? <HStack spacing={8}>{mini(wait[0])}{wait.length > 2 ? <Tap slot={slot} to={{ part: 0 }}><HStack spacing={4} frame={{ maxWidth: "infinity", alignment: "leading" }} contentShape="rect"><Text font={13} fontWeight="semibold" foregroundStyle={C.accent}>{`还有 ${wait.length - 1} 件`}</Text><Spacer minLength={0} /></HStack></Tap> : wait[1] ? mini(wait[1]) : null}</HStack>
      : next ? mini(next, next.name) : hero.part && hero.part < 3 ? <Road x={hero} bare /> : <Note text={dots(hero.name, hero.company)} />}
  </>)
}

export function Small({ data, view, slot }: P) {
  const { list, done } = data.tiles, k = list.length ? (view.n ?? 0) % list.length : 0, x = list[k]
  const page = (children: any, url?: string) => <VStack alignment="leading" spacing={0} padding={14} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "topLeading" }} widgetURL={url ?? linkTo()}>{children}</VStack>
  if (!x) return page(<><Image systemName="checkmark.circle.fill" font={30} foregroundStyle={C.tone("systemGreen")} /><Spacer minLength={0} /><Text font={18} fontWeight="bold">都收完了</Text><Note text={done[0]?.t ? `${dayOf(done[0].t)}收了最近一件` : "没有在等的快递"} /></>)
  const s = stayOf(x), n = list.filter(y => y.part === x.part).length
  return page(<>
    <HStack alignment="top" spacing={4}>
      <Text font={24} fontWeight="bold" fontDesign="rounded" foregroundStyle={C.accent}>{String(n)}</Text><Text font={12} fontWeight="semibold" foregroundStyle={C.sub} padding={{ top: 9 }}>{PARTS[x.part]}</Text>
      <Spacer minLength={0} /><Pic url={x.pic} size={36} />
    </HStack>
    <Spacer minLength={0} />
    <Big text={x.head} size={28} />
    <Note text={x.part ? x.place === x.head ? x.name : x.place : x.place} />
    <HStack spacing={4} frame={{ height: 28 }}>
      <Note text={x.part ? whenOf(x.t) : s.text} color={x.part ? C.sub : s.color} bold /><Spacer minLength={0} />
      {list.length > 1 ? <Tap slot={slot} to={{ n: k + 1 }}><HStack spacing={3} padding={{ horizontal: 9 }} frame={{ height: 28 }} background={<Capsule fill={C.fill} />} contentShape="rect"><Text font={12} fontWeight="semibold" fontDesign="rounded" fixedSize>{`${k + 1}/${list.length}`}</Text><Image systemName="chevron.right" font={10} fontWeight="semibold" /></HStack></Tap> : null}
    </HStack>
  </>, linkTo({ x: x.id }))
}
