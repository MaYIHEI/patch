// 美观版: 取件票、大片、路线图
import { Canvas, Capsule, Circle, HStack, Image, Rectangle, Spacer, Text, VStack, Widget, ZStack, gradient } from "scripting"
import { fit, mapOf, shotOf } from "../map"
import type { Route } from "../map"
import type { Tile } from "../tiles"
import { Big, C, Cover, Detail, EmptyM, IdCode, Lately, Line, More, Note, Nothing, OpenL, OpenM, PART, Pic, Road, Sheet, Steps, Taken, Tap, dots, hoursOf, linkTo, low, opened, partColor, shop, stayOf, turn, whenOf } from "./parts"
import type { P } from "./parts"

const PAD = 18
/** 撕线. 小组件的底挖不透, 两边的缺口只能填颜色, 不好看, 所以只画虚线 */
const Tear = (props: { inset: number; n: number }) => (
  <HStack spacing={5} padding={{ horizontal: -props.inset }}>
    {Array.from({ length: props.n }, (_, i) => <Rectangle key={String(i)} fill={C.dim} frame={{ maxWidth: "infinity", minHeight: 1, maxHeight: 1 }} />)}
  </HStack>
)
const Field = (props: { k: string; v: string; color?: any }) => <VStack alignment="leading" spacing={2} frame={{ maxWidth: "infinity", alignment: "leading" }}><Note text={props.k} size={11} /><Text font={14} fontWeight="semibold" foregroundStyle={props.color ?? C.label} lineLimit={1} minScaleFactor={0.8}>{props.v}</Text></VStack>
/** 票上的三格. 没有的那格不写 */
function Fields({ x }: { x: Tile }) {
  const s = stayOf(x), all: [string, string, any?][] = x.part
    ? [x.place === x.head || x.place === x.company ? ["尾号", x.tail ?? ""] : x.place.startsWith("从") ? ["出发地", x.place.slice(1, -2)] : [x.head.startsWith("发往") && x.place.includes((x.mini ?? x.head).slice(2)) ? "下一站" : "现在", x.place], ["更新", whenOf(x.t)], ["快递", x.company]]
    : [["取件点", shop(x.place)], ["营业", hoursOf(x, true).replace("营业到 ", "到 ")], ["放了", s.text.replace("放了 ", ""), s.late ? s.color : undefined]]
  return <HStack spacing={10}>{all.filter(f => f[1]).map(([k, v, c]) => <Field key={k} k={k} v={v} color={c} />)}</HStack>
}
const Left = (props: { n: number; slot: string; next: { n: number } }) => props.n > 0 ? <Tap slot={props.slot} to={props.next}><Text font={13} fontWeight="semibold" foregroundStyle={C.accent} frame={{ height: 30 }} contentShape="rect" fixedSize>{`还有 ${props.n} 件`}</Text></Tap> : null

export function TicketL(p: P) {
  const open = opened(p), { list, x, next, left } = turn(p), { slot, view } = p
  if (open) return <OpenL x={open} slot={slot} back={{ n: view.n }} />
  if (!x) return <Nothing data={p.data} big />
  const road = x.part ? x.part < 3 ? x : undefined : list.find(y => y.part === 1 || y.part === 2)
  return (
    <Sheet inset={PAD}>
      <HStack><Note text={x.part ? "快递票" : "取件票"} size={13} color={C.accent} bold /><Spacer /><Left n={left} slot={slot} next={next} /></HStack>
      <Spacer minLength={2} />
      <Tap slot={slot} to={{ n: view.n, id: x.id }}>
        <HStack spacing={12} contentShape="rect"><VStack alignment="leading" spacing={2}><Big text={x.head} size={44} /><Note text={x.sms ? "短信里的件" : x.name} size={14} bold /></VStack><Spacer minLength={0} /><Pic url={x.pic} size={76} /></HStack>
      </Tap>
      <Spacer minLength={6} /><Fields x={x} /><Spacer minLength={6} />
      <Tear inset={PAD} n={28} />
      <Spacer minLength={6} />
      {road ? <Road x={road} bare /> : x.steps.length ? <Steps x={x} n={2} /> : <Lately done={p.data.tiles.done} n={low() ? 1 : 2} />}
      <Spacer minLength={4} />
      {road && road !== x ? <Tap slot={slot} to={{ n: view.n, id: road.id }}><HStack spacing={11} contentShape="rect"><Pic url={road.pic} size={42} /><VStack alignment="leading" spacing={1}><Text font={15} fontWeight="semibold" lineLimit={1}>{dots(road.head, road.place !== road.head && road.place)}</Text><Note text={dots(road.name, whenOf(road.t))} /></VStack><Spacer minLength={0} /><More /></HStack></Tap>
        : x.part && x.steps.length ? <Steps x={x} n={2} /> : x.part === 3 ? <Detail x={x} main /> : x.part ? <Lately done={p.data.tiles.done} n={low() ? 1 : 2} /> : x.sms && x.code ? <Taken code={x.code} /> : <IdCode tall />}
    </Sheet>
  )
}
export function TicketM(p: P) {
  const open = opened(p), { x, next, left } = turn(p), { slot, view } = p
  if (open) return <OpenM x={open} slot={slot} back={{ n: view.n }} />
  if (!x) return <EmptyM data={p.data} />
  return (
    <Sheet inset={0}>
      <HStack spacing={0} frame={{ maxWidth: "infinity", maxHeight: "infinity" }}>
        <Tap slot={slot} to={{ n: view.n, id: x.id }}>
          <VStack alignment="leading" spacing={0} padding={{ leading: PAD, trailing: 10, vertical: 15 }} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "topLeading" }} contentShape="rect">
            <Note text={x.part ? "快递票" : "取件票"} size={12} color={C.accent} bold /><Spacer minLength={0} />
            <Big text={x.head} size={32} /><Note text={x.sms ? "短信里的件" : x.name} bold /><Spacer minLength={0} /><Fields x={x} />
          </VStack>
        </Tap>
        <VStack spacing={5} frame={{ width: 18, maxHeight: "infinity" }}>
          {Array.from({ length: 14 }, (_, i) => <Rectangle key={String(i)} fill={C.dim} frame={{ minWidth: 1, maxWidth: 1, maxHeight: "infinity" }} />)}
        </VStack>
        <Tap slot={slot} to={left > 0 ? next : { id: x.id }}><VStack spacing={8} frame={{ width: 96, maxHeight: "infinity" }} contentShape="rect"><Pic url={x.pic} size={64} />{left > 0 ? <Note text={`还有 ${left} 件`} color={C.accent} bold /> : x.part ? null : <Note text={x.company} />}</VStack></Tap>
      </HStack>
    </Sheet>
  )
}
export function TicketS(p: P) {
  const { x, next, left } = turn(p)
  if (!x) return <Nothing data={p.data} />
  const s = stayOf(x)
  return (
    <Sheet inset={15} url={linkTo({ x: x.id })}>
      <Big text={x.head} size={28} /><Note text={x.part ? x.place !== x.head ? x.place : x.name : dots(shop(x.place), hoursOf(x).replace(/，.*/, ""))} />
      <Spacer minLength={4} /><Tear inset={15} n={13} /><Spacer minLength={4} />
      <Tap slot={p.slot} to={left > 0 ? next : {}}><HStack spacing={8} contentShape="rect"><Pic url={x.pic} size={36} /><VStack alignment="leading" spacing={1}><Text font={13} fontWeight="semibold" lineLimit={1}>{x.sms ? "短信" : x.name}</Text><Note text={x.part ? whenOf(x.t) : s.text} color={x.part ? C.sub : s.color} bold /></VStack><Spacer minLength={0} />{left > 0 ? <More /> : null}</HStack></Tap>
    </Sheet>
  )
}

/** 下面一排别的件, 点了换到它 */
function Others(props: { p: P; x: Tile; max: number; size: number }) {
  const { list } = props.p.data.tiles, rest = list.map((y, n) => ({ y, n })).filter(o => o.y !== props.x)
  return <HStack spacing={9}>{rest.slice(0, props.max).map(({ y, n }) => <Tap key={y.id} slot={props.p.slot} to={{ n }}><Pic url={y.pic} size={props.size} /></Tap>)}<Spacer minLength={0} />{rest.length > props.max ? <Left n={rest.length - props.max} slot={props.p.slot} next={turn(props.p).next} /> : null}</HStack>
}
const under = (x: Tile) => x.part ? dots(x.place !== x.head && x.place, whenOf(x.t)) : dots(hoursOf(x), stayOf(x).text)
export function FilmL(p: P) {
  const open = opened(p), { x, list } = turn(p), { slot, view } = p
  if (open) return <OpenL x={open} slot={slot} back={{ n: view.n }} />
  if (!x) return <Nothing data={p.data} big />
  const lone = list.length === 1, tall = (low() ? 126 : 150) + (lone && x.sms ? 26 : 0)
  return (
    <Sheet inset={0}>
      <Tap slot={slot} to={{ n: view.n, id: x.id }}>
        <VStack alignment="leading" spacing={0} contentShape="rect">
          <ZStack frame={{ maxWidth: "infinity", minHeight: tall, maxHeight: tall }} clipped mask={<Rectangle fill={gradient("linear", { stops: [{ color: "black", location: 0 }, { color: "black", location: 0.68 }, { color: "rgba(0,0,0,0)", location: 1 }], startPoint: "top", endPoint: "bottom" })} />}><Cover url={x.pic} font={76} side={low() ? 84 : 100} up={tall * 0.14} /></ZStack>
          <VStack alignment="leading" spacing={2} padding={{ horizontal: PAD }} frame={{ maxWidth: "infinity", alignment: "leading" }}><Big text={x.head} size={46} /><Text font={15} fontWeight="semibold" lineLimit={1}>{x.part ? x.name : x.place}</Text><Note text={under(x)} size={13} /></VStack>
        </VStack>
      </Tap>
      <Spacer minLength={4} />
      {x.part === 1 || x.part === 2 ? <VStack padding={{ horizontal: PAD }}><Road x={x} bare /></VStack> : null}
      {x.steps.length && (lone || !x.part) ? <VStack padding={{ horizontal: PAD, top: x.part ? 12 : 0 }}><Steps x={x} n={x.part ? 2 : 1} /></VStack> : null}
      {lone && !x.sms && !x.steps.length ? <VStack padding={{ horizontal: PAD, top: 8 }}><Lately done={p.data.tiles.done} n={x.part === 3 && !low() ? 2 : 1} /></VStack> : null}
      <Spacer minLength={4} />
      <VStack padding={{ horizontal: PAD, bottom: 16 }}>{!lone ? <Others p={p} x={x} max={4} size={42} /> : x.sms && x.code ? <Taken code={x.code} /> : x.part ? null : <IdCode />}</VStack>
    </Sheet>
  )
}
export function FilmM(p: P) {
  const open = opened(p), { x } = turn(p), { slot, view } = p
  if (open) return <OpenM x={open} slot={slot} back={{ n: view.n }} />
  if (!x) return <EmptyM data={p.data} />
  const s = stayOf(x)
  return (
    <Sheet inset={0}>
      <HStack spacing={0} frame={{ maxWidth: "infinity", maxHeight: "infinity" }}>
        <Tap slot={slot} to={{ n: view.n, id: x.id }}><ZStack frame={{ minWidth: 146, maxWidth: 146, minHeight: 0, maxHeight: "infinity" }} clipped contentShape="rect"><Cover url={x.pic} font={60} side={92} /></ZStack></Tap>
        <VStack alignment="leading" spacing={0} padding={{ leading: 16, trailing: 12, vertical: 15 }} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "topLeading" }}>
          <Tap slot={slot} to={{ n: view.n, id: x.id }}><VStack alignment="leading" spacing={2} contentShape="rect"><Note text={x.part ? !x.head.startsWith(PART[x.part]) ? PART[x.part] : x.place !== x.company ? x.company : x.tail ? `尾号 ${x.tail}` : PART[x.part] : s.text || "待取"} color={x.part ? partColor(x.part) : s.late ? s.color : C.accent} bold /><Big text={x.head} size={30} /><Note text={x.part ? dots(x.place !== x.head && x.place, whenOf(x.t)) : dots(shop(x.place), hoursOf(x))} /></VStack></Tap>
          <Spacer minLength={4} />
          {p.data.tiles.list.length > 1 ? <Others p={p} x={x} max={2} size={30} /> : <Note text={x.sms ? "短信里的件" : x.name} />}
        </VStack>
      </HStack>
    </Sheet>
  )
}

/** 走过的实线, 没走的虚线. 货车在正中, 画到外面的城市不标. 离得太近的只留两头和现在这站的名字 */
function Roads(props: { map: Route; w: number; high: number }) {
  const { path, end } = props.map, { w, high } = props, all = end ? [...path, end] : path, shot = shotOf(props.map, w, high), now = path.length - 1, at = shot?.at ?? fit(all, now, w, high)
  const order = [now, ...(end ? [all.length - 1] : []), ...(now ? [now - 1] : []), 0, ...(shot ? [] : all.map((_, i) => i))].filter((v, i, a) => a.indexOf(v) === i), named: number[] = []
  for (const i of order) if (at[i].x > 24 && at[i].x < w - 24 && at[i].y > 12 && at[i].y < high - 12 && named.every(j => Math.abs(at[i].x - at[j].x) > 46 || Math.abs(at[i].y - at[j].y) > 28)) named.push(i)
  // 真实地图上本来就有城市名, 只标起点、现在和终点
  // 名字放在右、左、下、上里离两边的线最远的那侧
  const beside = (i: number) => {
    const c = at[i], r = i === now ? 16 : 6, half = all[i].name.replace(/市$/, "").length * (i === now ? 7 : 6), near = [at[i - 1], at[i + 1]].filter(Boolean).map(p => { const d = Math.hypot(p.x - c.x, p.y - c.y) || 1; return { x: (p.x - c.x) / d, y: (p.y - c.y) / d } })
    const [x, y] = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => ({ v: [x, y], bad: Math.max(...near.map(n => n.x * x + n.y * y)) + (c.x + x * (r + 6 + half * 2) > w || c.x + x * (r + 6 + half * 2) < 0 || c.y + y * (r + 19) > high || c.y + y * (r + 19) < 0 ? 9 : 0) })).sort((a, b) => a.bad - b.bad)[0].v
    return { x: c.x + x * (r + 5 + half), y: c.y + y * (r + 11) }
  }
  return (
    <ZStack frame={{ width: w, height: high }} clipped>
      {shot ? <Image image={C.custom ? C.night ? shot.dark : shot.light : { light: shot.light, dark: shot.dark }} resizable scaleToFill frame={{ width: w, height: high }} clipped /> : <Rectangle fill={C.fill} />}
      <Canvas opaque={false} frame={{ width: w, height: high }} draw={ctx => {
        ctx.fillStyle = C.line
        if (!shot) for (let x = 13; x < w; x += 26) for (let y = 13; y < high; y += 26) { ctx.beginPath(); ctx.arc(x, y, 1.2, 0, Math.PI * 2); ctx.fill() }
        const line = (from: number, to: number) => { ctx.beginPath(); ctx.moveTo(at[from].x, at[from].y); for (let i = from + 1; i <= to; i++) ctx.lineTo(at[i].x, at[i].y); ctx.stroke() }
        ctx.lineCap = "round"; ctx.lineJoin = "round"
        if (end) { ctx.strokeStyle = shot ? C.accent : C.dim; ctx.lineWidth = shot ? 4 : 3; ctx.setLineDash([1, 7]); line(now, now + 1); ctx.setLineDash([]) }
        if (now) { ctx.strokeStyle = C.accent; ctx.lineWidth = 5; line(0, now) }
      }} />
      {all.map((c, i) => i === now ? null : <Circle key={`c${i}`} fill={i > now ? C.sub : C.accent} frame={{ width: 11, height: 11 }} padding={shot ? 2 : 0} background={shot ? <Circle fill="white" /> : undefined} position={at[i]} />)}
      <Image systemName="box.truck.fill" font={14} foregroundStyle={C.on} frame={{ width: 32, height: 32 }} background={<Circle fill={C.accent} />} position={at[now]} />
      {named.map(i => <Text key={`n${i}`} font={i === now ? 14 : 12} fontWeight="semibold" foregroundStyle={i === now ? C.label : C.sub} fixedSize padding={shot ? { horizontal: 6, vertical: 2 } : 0} background={shot ? <Capsule fill={C.custom ? C.night ? "#1C1C1E" : "#FFFFFF" : "systemBackground"} opacity={0.92} /> : undefined} position={beside(i)}>{all[i].name.replace(/市$/, "")}</Text>)}
    </ZStack>
  )
}
export function MapL(p: P) {
  const { list } = p.data.tiles, map = p.view.id ? null : mapOf(list)
  if (!map) return <TicketL {...p} />
  const { x } = map, wait = list.filter(y => !y.part), tall = low() ? 160 : 186, wide = C.inApp ? 338 : Widget.displaySize?.width ?? 338
  return (
    <Sheet inset={0}>
      <Roads map={map} w={wide} high={tall} />
      <Spacer minLength={4} />
      <VStack padding={{ horizontal: PAD }}><Tap slot={p.slot} to={{ id: x.id }}><HStack spacing={12} contentShape="rect"><VStack alignment="leading" spacing={1}><Big text={x.head} size={30} /><Note text={dots(x.place !== x.head && x.place, whenOf(x.t))} color={C.accent} bold /><Note text={x.name} /></VStack><Spacer minLength={0} /><Pic url={x.pic} size={56} /></HStack></Tap></VStack>
      <Spacer minLength={4} />
      <VStack padding={{ horizontal: PAD }}><Line /></VStack>
      <Spacer minLength={4} />
      <VStack padding={{ horizontal: PAD, bottom: 14 }}>{wait[0] ? <Tap slot={p.slot} to={{ id: wait[0].id }}><HStack spacing={11} contentShape="rect"><Pic url={wait[0].pic} size={40} /><VStack alignment="leading" spacing={1}><Big text={wait[0].head} size={18} /><Note text={dots(shop(wait[0].place), hoursOf(wait[0]))} /></VStack><Spacer minLength={4} /><Note text={`待取 ${wait.length} 件`} size={13} color={C.accent} bold /></HStack></Tap> : <Note text={dots("没有待取的", list.length > 1 && `还有 ${list.length - 1} 件在路上`)} size={13} />}</VStack>
    </Sheet>
  )
}
