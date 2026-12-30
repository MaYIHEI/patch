// kit.tsx — 页面共用的零件: 顶上很淡的颜色 + 圆角白卡 + 行. 蓝色只给能点的和进度, 红绿橙只表示状态
// 只给 App 页面用, 不进小组件. 颜色字号间距都从 design.ts 取
import {
  Button, Capsule, Circle, HStack, Image, LazyVStack, NavigationLink, Picker, Rectangle, RoundedRectangle, ScrollView, ScrollViewReader, Spacer, Text, Toggle, UnevenRoundedRectangle, VStack, ZStack, gradient, useObservable, useRef, useState,
} from 'scripting'
import type { Color } from 'scripting'
import { FONT, GAP, MOTION, PAD, RADIUS, STATE } from './design'
import { GAP_TOP } from './sink'
import { Swipe, shut } from './swipe'
import type { Also } from './swipe'

export const ACCENT = 'systemBlue'
export const SIDE = 16
const HAS_GLASS = Number((Device.systemVersion || '0').split('.')[0]) >= 26
const list = (children: any): any[] => (Array.isArray(children) ? children : [children]).flat().filter(Boolean)

/** 顶上一层很淡的颜色, 往下化进底色. 铺满全屏, 液态玻璃底栏才透得出内容 */
export function Backdrop(props: { hue?: string }) {
  return (
    <ZStack ignoresSafeArea allowsHitTesting={false}>
      <Rectangle fill="systemGroupedBackground" />
      <VStack spacing={0}>
        <Rectangle fill={gradient('linear', { colors: [(props.hue ?? '#0A84FF') as any, 'rgba(0,0,0,0)'], startPoint: 'top', endPoint: 'bottom' })} opacity={0.2} frame={{ height: 380 }} />
        <Spacer minLength={0} />
      </VStack>
    </ZStack>
  )
}
/** 宽屏上按手机宽度居中 */
export const Fit = (props: { children?: any }) => <VStack frame={{ maxWidth: 'infinity' }}><VStack frame={{ maxWidth: 440 }}>{props.children}</VStack></VStack>

type PageScroll = { more: any; onPhase: (next: string) => void; reader: (to: (id: string) => void) => void }
/** 页面: 淡色底 + 可滚动内容. behind 放只管跳转的东西, over 盖在内容上面, float 固定在顶上、内容从它下面滑过, scroll 是要跟着滚动变的页用的 */
// 注意: 自定义组件上的 padding、toolbar、frame 这类属性名, Scripting 会再当修饰符应用一次, 这里的属性都避开这些名字
const FLOAT = 50          // 列表只给 float 留空位. 横滑的条放进 safeAreaInset 里, iOS 会多往下挪一个顶栏
export function Page(props: { title: string; hue?: string; bar?: any; reload?: () => Promise<void>; find?: { value: string; onChanged: (v: string) => void; prompt: string }; onClose?: () => void; behind?: any; over?: any; float?: any; scroll?: PageScroll; children?: any }) {
  // 底栏的三页没有返回键, 左上角放一个关闭
  const bar = props.onClose ? { ...props.bar, topBarLeading: <Button title="关闭" systemImage="xmark" action={props.onClose} /> } : props.bar
  return (
    <ZStack navigationTitle={props.title} navigationBarTitleDisplayMode="inline" toolbarVisibility="visible" toolbar={bar}>
      <Backdrop hue={props.hue} />
      {props.behind ?? null}
      <ScrollViewReader>{to => { props.scroll?.reader(id => to.scrollTo(id, 'top')); return <ScrollView
        scrollIndicator="hidden"
        onScrollPhaseChange={(_, now) => { if (now === 'interacting') shut(); props.scroll?.onPhase(now) }}
        {...props.scroll?.more}
        {...(props.float !== undefined ? { safeAreaInset: { top: { spacing: 0, content: <VStack frame={{ height: props.float ? FLOAT : 0 }} /> } } } : {})}
        {...(props.reload ? { refreshable: props.reload } : {})}
        {...(props.find ? { searchable: { ...props.find, placement: 'navigationBarDrawerAlwaysDisplay' }, scrollDismissesKeyboard: 'immediately' } as any : {})}
      >
        <Fit key="top"><VStack alignment="leading" spacing={GAP} padding={{ horizontal: SIDE, top: GAP_TOP, bottom: 30 }}>{props.children}</VStack></Fit>
      </ScrollView> }}</ScrollViewReader>
      {props.float ? <VStack spacing={0}><VStack frame={{ height: FLOAT }}>{props.float}</VStack><Spacer minLength={0} /></VStack> : null}
      {props.over ?? null}
    </ZStack>
  )
}

/** 卡片. also 是整张卡的左滑和长按 */
export function Card(props: { inner?: number; also?: Also; children?: any }) {
  const card = (
    <VStack alignment="leading" spacing={0} padding={props.inner ?? PAD} frame={{ maxWidth: 'infinity', alignment: 'topLeading' }}
      background={<RoundedRectangle cornerRadius={RADIUS} style="continuous" fill="secondarySystemGroupedBackground" />}>{props.children}</VStack>
  )
  return props.also ? <Swipe also={props.also}>{card}</Swipe> : card
}
// Scripting 里带编号的东西, 内容变一点就整块重画, 正在挪位置时看着是新旧两份叠在一起, 连每次新写的函数都算变了.
// 所以会增减的一组, 外面只放不变的格子, 内容放在格子里, 变了由格子自己重画, 这样才会真的滑过去
export type Part = { key: string; view: any }
type Slot = { view: any; n: number; again?: () => void }
// 不用 useState: 它的 set 会先读一次旧值, 外面画的时候一调, 就变成任何一格变了外面都整个重画
function Cell(props: { slot: Slot }) {
  const { slot } = props, turn = useObservable(0)
  turn.value          // 读了才会跟着重画
  slot.again = () => turn.setValue(++slot.n)
  return slot.view
}
export function useCells() {
  const [slots] = useState(() => new Map<string, Slot>())
  const put = (key: string, view: any) => { const s = slots.get(key); if (s) { s.view = view; s.again?.() } }
  const cells = (parts: (Part | null | false | undefined | 0)[]) => {
    const all = parts.filter(Boolean) as Part[], keys = new Set(all.map(p => p.key))
    for (const k of [...slots.keys()]) if (!keys.has(k)) slots.delete(k)
    return all.map(p => { slots.has(p.key) ? put(p.key, p.view) : slots.set(p.key, { view: p.view, n: 0 }); return <Cell key={p.key} slot={slots.get(p.key)!} /> })
  }
  return { cells, put }
}
/** 竖着排的几段, 有的会来有的会走 */
export function Cells(props: { parts: (Part | null | false | undefined | 0)[]; gap?: number }) {
  const { cells } = useCells()
  return <VStack alignment="leading" spacing={props.gap ?? GAP}>{cells(props.parts)}</VStack>
}

/** 几段拼成的一张卡. lazy: 很长的列表用, 快露出来的才画. also 有值的那段能单独左滑走, 滑的时候它自己长出圆角, 上下两段跟着让开 */
export function Stack(props: { parts: { key: string; also?: Also; line?: number; view: any }[]; lazy?: boolean }) {
  const { parts } = props, Box = props.lazy ? LazyVStack : VStack, { cells, put } = useCells(), now = useRef({ parts, up: '' }).current
  now.parts = parts
  const near = (i: number, key: string) => !!key && [now.parts[i - 1], now.parts[i], now.parts[i + 1]].some(p => p?.key === key)
  const lift = (key: string) => (on: boolean) => {
    const was = now.up, next = on ? key : was === key ? '' : was
    if (next === was) return
    now.up = next
    withAnimation(MOTION.swap(), () => now.parts.forEach((p, i) => { if (near(i, was) || near(i, next)) put(p.key, draw(i)) }))          // 只动它和上下两行
  }
  const draw = (i: number) => {
    const all = now.parts, p = all[i], { up } = now, mine = up === p.key, a = !i || mine || up === all[i - 1].key ? RADIUS : 0, b = i === all.length - 1 || mine || up === all[i + 1].key ? RADIUS : 0
    const slab = (
      <VStack alignment="leading" spacing={0} frame={{ maxWidth: 'infinity', alignment: 'topLeading' }}
        background={<UnevenRoundedRectangle topLeadingRadius={a} topTrailingRadius={a} bottomLeadingRadius={b} bottomTrailingRadius={b} style="continuous" fill="secondarySystemGroupedBackground" />}
        overlay={{ alignment: 'top', content: <VStack spacing={0} opacity={p.line === undefined || a ? 0 : 1} allowsHitTesting={false}><Rule left={p.line} /></VStack> }}>{p.view}</VStack>
    )
    return p.also ? <Swipe also={p.also} lift={lift(p.key)}>{slab}</Swipe> : slab
  }
  return <Box spacing={0}>{cells(parts.map((p, i) => ({ key: p.key, view: draw(i) })))}</Box>
}
export const Rule = (props: { left?: number }) => <Rectangle fill="separator" frame={{ height: 0.5 }} padding={{ leading: props.left ?? 0 }} />
/** 一行一行的卡, 中间自动加线. slide 是每一行的左滑和长按 */
export function Rows(props: { left?: number; slide?: (Also | undefined)[]; lazy?: boolean; children?: any }) {
  const rows = list(props.children), left = props.left ?? 52, seen = new Set<string>()
  // 编号在 props 里, 不在 row.key. 用第几行当编号的话, 拿走一行后下一行会接着它的样子: 跟着看不见两秒半
  const keyAt = (row: any, i: number) => { let k = String(row.props?.key ?? i); if (seen.has(k)) k += `#${i}`; seen.add(k); return k }
  if (props.slide) return <Stack lazy={props.lazy} parts={rows.map((row, i) => ({ key: keyAt(row, i), also: props.slide![i], line: left, view: { ...row, props: { ...row.props, key: undefined } } }))} />
  return <Card inner={0}>{rows.flatMap((row, i) => i ? [<Rule key={`rule${i}`} left={left} />, row] : [row])}</Card>
}
export const Title = (props: { text: string; more?: string }) => (
  <HStack padding={{ horizontal: 4, top: 10 }}><Text font={FONT.big} fontWeight="bold">{props.text}</Text><Spacer />{props.more ? <Text font={FONT.label} foregroundStyle="secondaryLabel" lineLimit={1}>{props.more}</Text> : null}</HStack>
)
export const Note = (props: { text: string; color?: Color }) => <Text font={FONT.note} foregroundStyle={props.color ?? 'secondaryLabel'} padding={{ horizontal: 4 }} frame={{ maxWidth: 'infinity', alignment: 'leading' }} fixedSize={{ horizontal: false, vertical: true }}>{props.text}</Text>
/** 标题 + 一张卡的行 + 说明 */
export function Group(props: { title?: string; more?: string; note?: string; inset?: number; slide?: (Also | undefined)[]; children?: any }) {
  return (
    <VStack alignment="leading" spacing={8}>
      {props.title ? <Title text={props.title} more={props.more} /> : null}
      <Rows left={props.inset} slide={props.slide}>{props.children}</Rows>
      {props.note ? <Note text={props.note} /> : null}
    </VStack>
  )
}
/** 标题 + 一张带内边距的卡, 放图表和控件 */
export function Panel(props: { title?: string; more?: string; note?: string; children?: any }) {
  return (
    <VStack alignment="leading" spacing={8}>
      {props.title ? <Title text={props.title} more={props.more} /> : null}
      <Card inner={16}><VStack alignment="leading" spacing={12} frame={{ maxWidth: 'infinity', alignment: 'leading' }}>{props.children}</VStack></Card>
      {props.note ? <Note text={props.note} /> : null}
    </VStack>
  )
}

/** 名字和值 */
export function KV(props: { k: string; v: string }) {
  return (
    <HStack spacing={12} padding={{ horizontal: 16, vertical: 12 }}>
      <Text font={FONT.text} foregroundStyle="secondaryLabel">{props.k}</Text>
      <Spacer />
      <Text font={FONT.text} fontWeight="medium" lineLimit={2} multilineTextAlignment="trailing">{props.v}</Text>
    </HStack>
  )
}

type Label = { icon: string; color?: Color; title: string; sub?: string; pro?: boolean }       // pro: 要 Scripting PRO 才能用
const Value = (props: { text?: string }) => props.text ? <Text font={FONT.text} foregroundStyle="secondaryLabel" lineLimit={1}>{props.text}</Text> : null
export const Chevron = () => <Image systemName="chevron.right" font={12} fontWeight="semibold" foregroundStyle="tertiaryLabel" />
function Line(props: Label & { children?: any }) {
  return (
    <HStack spacing={12} padding={{ horizontal: 14, vertical: 9 }} frame={{ maxWidth: 'infinity', minHeight: 52 }} contentShape="rect">
      <Image systemName={props.icon} font={17} fontWeight="medium" foregroundStyle={props.color ?? ACCENT} frame={{ width: 26 }} />
      <VStack alignment="leading" spacing={2}>
        <HStack spacing={6}><Text font={FONT.text} fontWeight="medium" lineLimit={1}>{props.title}</Text>{props.pro ? <Text font={11} fontWeight="bold" foregroundStyle="black" fixedSize padding={{ horizontal: 7, vertical: 2 }} background={<Capsule fill="systemYellow" />}>Pro</Text> : null}</HStack>
        {props.sub ? <Text font={FONT.note} foregroundStyle="secondaryLabel" lineLimit={2} multilineTextAlignment="leading">{props.sub}</Text> : null}
      </VStack>
      <Spacer minLength={8} />
      {props.children}
    </HStack>
  )
}
/** 只显示信息 */
export const InfoRow = (props: Label & { value?: string }) => <Line {...props}><Value text={props.value} /></Line>
/** 进下一页 */
export const NavRow = (props: Label & { value?: string; destination: any }) => (
  <NavigationLink destination={props.destination} buttonStyle="plain"><Line {...props}><Value text={props.value} /><Chevron /></Line></NavigationLink>
)
/** 点一下执行 */
export const ActionRow = (props: Label & { value?: string; action: () => void; disabled?: boolean; more?: boolean; dot?: boolean }) => (
  <Button action={props.action} buttonStyle="plain" disabled={props.disabled}><Line {...props}>{props.dot ? <Circle fill="systemRed" frame={{ width: 8, height: 8 }} /> : null}<Value text={props.value} />{props.more ? <Image systemName="ellipsis" font={17} foregroundStyle="secondaryLabel" /> : null}</Line></Button>
)
export const ToggleRow = (props: Label & { value: boolean; onChanged: (v: boolean) => void }) => (
  <Line {...props}><Toggle title={props.title} labelsHidden value={props.value} onChanged={props.onChanged} /></Line>
)
/** 下拉选择: options 是 [值, 显示文字] */
export function PickerRow<T extends string | number>(props: Label & { value: T; options: [T, string][]; onChanged: (v: T) => void }) {
  return (
    <Line {...props}>
      <Picker title={props.title} labelsHidden pickerStyle="menu" value={props.value as any} onChanged={(v: any) => props.onChanged(v as T)}>
        {props.options.map(([v, text]) => <Text key={String(v)} tag={v}>{text}</Text>)}
      </Picker>
    </Line>
  )
}

/** 一排玻璃胶囊, 选中的那个填色 */
/** tight: 固定在顶上的那排, 窄一点, 六个常用的一屏放得下 */
export function Pills<T extends string>(props: { all: [T, string][]; now: T; pick: (v: T) => void; tight?: boolean }) {
  const { tight } = props
  return (
    <ScrollView axes="horizontal" scrollIndicator="hidden" scrollClipDisabled>
      <HStack spacing={tight ? 6 : 8} padding={tight ? { horizontal: SIDE, vertical: 6 } : 0}>
        {props.all.map(([v, name]) => {
          const on = v === props.now
          return (
            <Button key={v} buttonStyle="plain" action={() => { HapticFeedback.selection(); props.pick(v) }}>
              <Text font={FONT.text} fontWeight="semibold" foregroundStyle={on ? 'white' : 'label'} padding={{ horizontal: tight ? 12 : 16, vertical: 9 }} {...(on ? { background: <Capsule fill={ACCENT} /> } : HAS_GLASS ? { glassEffect: 'capsule' } : { background: <Capsule fill={tight ? 'regularMaterial' : 'secondarySystemGroupedBackground'} /> })} contentShape="capsule">{name}</Text>
            </Button>
          )
        })}
      </HStack>
    </ScrollView>
  )
}
/** 一页里最主要的那个按钮 */
export const Wide = (props: { text: string; act: () => void; disabled?: boolean }) => (
  <Button buttonStyle={HAS_GLASS ? 'glassProminent' : 'borderedProminent'} controlSize="large" tint={ACCENT} action={props.act} disabled={props.disabled}><Text font={FONT.title} fontWeight="semibold" frame={{ maxWidth: 'infinity' }}>{props.text}</Text></Button>
)
/** 卡片里的按钮: 有字的占满剩下的宽, 没字的是圆的 */
export function Soft(props: { icon: string; name: string; act: () => void; full?: boolean; main?: boolean; disabled?: boolean }) {
  const { icon, name, full, main } = props
  return (
    <Button buttonStyle="plain" action={props.act} disabled={props.disabled} accessibilityLabel={name} frame={full ? { maxWidth: 'infinity' } : undefined}>
      <HStack spacing={6} foregroundStyle={main ? 'white' : ACCENT} frame={full ? { maxWidth: 'infinity', minHeight: 44, maxHeight: 44 } : { width: 44, height: 44 }} contentShape="capsule"
        background={<Capsule fill={ACCENT} opacity={main ? 1 : 0.12} />}>
        <Image systemName={icon} font={16} fontWeight="semibold" contentTransition="symbolEffectReplace" />{full ? <Text font={FONT.text} fontWeight="semibold" lineLimit={1}>{name}</Text> : null}
      </HStack>
    </Button>
  )
}
/** 行尾的小胶囊 */
export const Tag = (props: { text: string; main?: boolean }) => <Text font={FONT.label} fontWeight="semibold" foregroundStyle={props.main ? 'white' : ACCENT} padding={{ horizontal: 14, vertical: 8 }} background={<Capsule fill={ACCENT} opacity={props.main ? 1 : 0.12} />} contentShape="capsule">{props.text}</Text>
/** 要处理的事: 出了什么、为什么、按哪里 */
export const Fix = (props: { title: string; sub: string; button: string; act: () => void }) => (
  <Card>
    <HStack spacing={12}>
      <Image systemName="exclamationmark.circle.fill" font={26} foregroundStyle={STATE.warn} />
      <VStack alignment="leading" spacing={1}><Text font={FONT.text} fontWeight="semibold">{props.title}</Text><Text font={FONT.label} foregroundStyle="secondaryLabel" lineLimit={3} multilineTextAlignment="leading" fixedSize={{ horizontal: false, vertical: true }}>{props.sub}</Text></VStack>
      <Spacer minLength={4} />
      <Button buttonStyle="plain" action={props.act}><Tag text={props.button} main /></Button>
    </HStack>
  </Card>
)
/** 没有内容时: 一个图标, 一句话, 怎么才会有 */
export const Empty = (props: { icon: string; title: string; text: string; color?: Color; children?: any }) => (
  <Card inner={24}>
    <VStack spacing={10} frame={{ maxWidth: 'infinity' }}>
      <Image systemName={props.icon} font={44} foregroundStyle={props.color ?? 'tertiaryLabel'} padding={{ top: 6 }} />
      <Text font={FONT.big} fontWeight="bold">{props.title}</Text>
      <Text font={FONT.text} foregroundStyle="secondaryLabel" multilineTextAlignment="center" fixedSize={{ horizontal: false, vertical: true }}>{props.text}</Text>
      {props.children}
    </VStack>
  </Card>
)
