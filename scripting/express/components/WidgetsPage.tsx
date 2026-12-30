// 桌面小组件: 样式库 + 外观. 预览用自己的包裹, 没有时用示例
import { Button, Circle, ColorPicker, HStack, Image, NavigationLink, Picker, Slider, Spacer, Text, VStack, Widget, ZStack, useRef, useState } from 'scripting'
import type { Color } from 'scripting'
import { FONT } from '../design'
import { ACCENT, Group, NavRow, Note, Page, Panel, Rows, Title, ToggleRow, Wide } from '../kit'
import { ACCENTS, BACKS, PHOTO_KEY, getLook, hex, paintOf, pickPhoto, setDefault, setLook } from '../look'
import type { Family, Look } from '../look'
import { STYLES, defaultOf, draw, stylesFor } from '../styles'
import type { Kind, Style } from '../styles'
import { sample } from '../styles/sample'
import { loadWidgetData } from '../widgetData'
import type { WidgetDataCache } from '../widgetData'

const SIZE: Record<Family, [string, number, number]> = {
  systemSmall: ['小', 158, 158], systemMedium: ['中', 338, 158], systemLarge: ['大', 338, 354],
  systemExtraLargePortrait: [Device.isiPhone ? '超大' : '竖的超大', 338, 550], systemExtraLarge: ['超大', 715, 338],
  accessoryCircular: ['锁屏圆形', 76, 76], accessoryRectangular: ['锁屏长条', 172, 76], accessoryInline: ['锁屏一行字', 240, 26],
}
type SizeTab = 'systemSmall' | 'systemMedium' | 'systemLarge' | 'huge' | 'lock'
/** iPhone 只有竖的 */
const HUGE: Family[] = Device.isiPhone ? ['systemExtraLargePortrait'] : ['systemExtraLarge', 'systemExtraLargePortrait']
const LOCK: Family[] = ['accessoryRectangular', 'accessoryCircular', 'accessoryInline'], KINDS: Kind[] = ['全景', '美观', '数据', '单一用途']
export const lookName = (l = getLook()) => l.mode === 'plain' ? '素净' : l.back === 'image' ? '自定义图片' : '自定义颜色'

/** 按真实大小画, 再整体缩小. 预览里不能点 */
function Preview(props: { style: Style; family: Family; data: WidgetDataCache; look?: Look; scale?: number }) {
  const [, w, h] = SIZE[props.family], k = props.scale ?? (w > 400 ? 0.48 : 1), lock = props.family.startsWith('accessory')
  return (
    <ZStack frame={{ width: w * k, height: h * k }} allowsHitTesting={false}>
      <VStack frame={{ width: w, height: h }} padding={lock ? 4 : 0} scaleEffect={k}>{draw(props.style, props.family, paintOf(props.look ?? getLook(), true), { data: props.data, view: {}, slot: '' })}</VStack>
    </ZStack>
  )
}
const SizePicker = (props: { value: SizeTab; full?: boolean; pick: (v: SizeTab) => void }) => (
  <Picker title="尺寸" labelsHidden pickerStyle="segmented" value={props.value} onChanged={(v: any) => props.pick(v as SizeTab)}>
    <Text tag="systemSmall">小</Text><Text tag="systemMedium">中</Text><Text tag="systemLarge">大</Text>{props.full ? <Text tag="huge">超大</Text> : null}{props.full ? <Text tag="lock">锁屏</Text> : null}
  </Picker>
)

export function WidgetsPage() {
  const [tab, setTab] = useState<SizeTab>('systemMedium'), [, redraw] = useState(0), again = () => redraw(n => n + 1)
  const mine = loadWidgetData(), has = mine.tiles.list.length > 0, [demo, setDemo] = useState(!has), data = demo ? sample() : mine
  const card = (style: Style, family: Family) => {
    const on = defaultOf(family) === style
    return (
      <NavigationLink key={style.name} buttonStyle="plain" destination={<StylePage style={style} family={family} data={data} onChanged={again} />}>
        <VStack spacing={7} frame={{ maxWidth: 'infinity' }} contentShape="rect">
          <Preview style={style} family={family} data={data} />
          <HStack spacing={5}>{on ? <Image systemName="checkmark.circle.fill" font={14} foregroundStyle={ACCENT} /> : null}<Text font={FONT.label} fontWeight="semibold">{style.name}</Text>{on ? <Text font={FONT.note} foregroundStyle="secondaryLabel">正在用</Text> : null}</HStack>
        </VStack>
      </NavigationLink>
    )
  }
  const shelf = (family: Family, all: Style[]) => SIZE[family][1] > 200
    ? <VStack spacing={18}>{all.map(s => card(s, family))}</VStack>
    : <VStack spacing={18}>{all.filter((_, i) => i % 2 === 0).map((s, i) => <HStack key={s.name} spacing={12} alignment="top">{card(s, family)}{all[i * 2 + 1] ? card(all[i * 2 + 1], family) : <Spacer />}</HStack>)}</VStack>
  return (
    <Page title="桌面小组件">
      <VStack onAppear={again}><Rows><NavRow icon="paintpalette" title="外观" sub="背景、模糊、强调色、文字颜色" value={lookName()} destination={<LookPage data={data} />} /></Rows></VStack>
      <VStack padding={{ top: 6 }}><SizePicker value={tab} full pick={setTab} /></VStack>
      {tab === 'lock' ? LOCK.map(f => <VStack key={f} alignment="leading" spacing={12}><Title text={SIZE[f][0].slice(2)} />{shelf(f, stylesFor(f))}</VStack>)
        : tab === 'huge' ? HUGE.map(f => <VStack key={f} spacing={12}>{shelf(f, stylesFor(f))}</VStack>)
        : KINDS.map(k => ({ k, all: stylesFor(tab).filter(s => s.kind === k) })).filter(g => g.all.length).map(({ k, all }) => <VStack key={tab + k} alignment="leading" spacing={12}><Title text={k} />{shelf(tab, all)}</VStack>)}
      <Group note={`共 ${STYLES.length} 款。点一款可以设成这个尺寸默认的。${tab === 'lock' ? '锁屏的颜色由系统决定，不跟着外观变。' : tab === 'huge' ? '超大号目前只有这一款，iPhone 要 iOS 27 才能添加。' : ''}`}>
        <ToggleRow icon="shippingbox" title="用示例包裹预览" value={demo} onChanged={setDemo} />
      </Group>
      <Note text="加到桌面：长按桌面空白处，点左上角的「编辑」→「添加小组件」，搜 Scripting，选好尺寸放上去，再长按它点「编辑小组件」，脚本选「快递取件」。" />
    </Page>
  )
}

function StylePage(props: { style: Style; family: Family; data: WidgetDataCache; onChanged: () => void }) {
  const { style, family } = props, [on, setOn] = useState(defaultOf(family) === style), [copied, setCopied] = useState(false), size = SIZE[family][0]
  function use() {
    setDefault(family, style.name)
    Widget.reloadAll()
    HapticFeedback.notificationSuccess()
    setOn(true)
    props.onChanged()
  }
  async function copy() {
    await Pasteboard.setString(style.name)
    HapticFeedback.notificationSuccess()
    setCopied(true)
  }
  return (
    <Page title={style.name}>
      <VStack padding={{ vertical: 10 }} frame={{ maxWidth: 'infinity' }}><Preview style={style} family={family} data={props.data} /></VStack>
      <Text font={FONT.text} foregroundStyle="secondaryLabel" multilineTextAlignment="center" frame={{ maxWidth: 'infinity' }} fixedSize={{ horizontal: false, vertical: true }}>{style.text}</Text>
      <Wide text={on ? `${size}号正在用这款`.replace(/^(锁屏.*)号/, '$1') : `设为${size}号默认`.replace(/(锁屏.*)号/, '$1')} disabled={on} act={use} />
      <Panel title="只给某一个用" note="不填的用这个尺寸默认的那款。">
        <Text font={FONT.text} fixedSize={{ horizontal: false, vertical: true }}>{`桌面上想放两个不一样的，就长按其中一个，点「编辑小组件」，在 Parameter 里填「${style.name}」。`}</Text>
        <Button title={copied ? '已复制' : `复制「${style.name}」`} systemImage={copied ? 'checkmark' : 'doc.on.doc'} action={() => { copy() }} />
      </Panel>
    </Page>
  )
}

const Swatches = (props: { all: Color[]; now: Color; pick: (c: Color) => void }) => (
  <HStack spacing={10}>{props.all.map(c => (
    <Button key={c} buttonStyle="plain" action={() => { HapticFeedback.selection(); props.pick(c) }} accessibilityLabel={`颜色 ${c}`}>
      <Circle fill={c} frame={{ width: 30, height: 30 }} overlay={<Circle stroke={{ shapeStyle: c === props.now ? 'label' : 'separator', strokeStyle: { lineWidth: c === props.now ? 3 : 1 } }} />} />
    </Button>
  ))}</HStack>
)
const Own = (props: { title: string; value: Color; pick: (c: Color) => void }) => <ColorPicker title={props.title} value={props.value} supportsOpacity={false} onChanged={(c: Color) => props.pick(hex(c))} />
const Choose = (props: { title: string; value: string; all: [string, string][]; pick: (v: string) => void }) => (
  <Picker title={props.title} labelsHidden pickerStyle="segmented" value={props.value} onChanged={(v: any) => props.pick(String(v))}>{props.all.map(([v, name]) => <Text key={v} tag={v}>{name}</Text>)}</Picker>
)
const Drag = (props: { name: string; text: string; max: number; value: number; pick: (v: number) => void }) => (
  <VStack alignment="leading" spacing={2}><HStack><Text font={FONT.text}>{props.name}</Text><Spacer /><Text font={FONT.text} foregroundStyle="secondaryLabel" monospacedDigit>{props.text}</Text></HStack><Slider min={0} max={props.max} value={props.value} onChanged={props.pick} /></VStack>
)

export function LookPage(props: { data?: WidgetDataCache }) {
  const [look, set] = useState(getLook), [tab, setTab] = useState<SizeTab>('systemMedium'), [hasPhoto, setHas] = useState(Storage.contains(PHOTO_KEY)), later = useRef<any>(null), family = tab as Family
  // 拖滑块时每一下都会叫, 停下来再让桌面重画
  const soon = () => { clearTimeout(later.current); later.current = setTimeout(() => Widget.reloadAll(), 500) }
  function update(next: Partial<Look>) { const l = { ...look, ...next }; set(l); setLook(l); soon() }
  async function photo() { if (await pickPhoto()) { setHas(true); update({ back: 'image' }) } }
  const own = look.mode === 'custom'
  return (
    <Page title="外观">
      <VStack spacing={12} padding={{ vertical: 6 }} frame={{ maxWidth: 'infinity' }}>
        <Preview style={defaultOf(family)} family={family} data={props.data ?? sample()} look={look} scale={tab === 'systemLarge' ? 0.8 : 1} />
        <SizePicker value={tab} pick={setTab} />
      </VStack>
      <Panel note={own ? undefined : '浅色时白底，深色时深灰底，跟着系统变。'}>
        <Choose title="外观" value={look.mode} all={[['plain', '素净'], ['custom', '自定义']]} pick={v => update({ mode: v as Look['mode'] })} />
      </Panel>
      {own ? <Panel title="背景">
        <Choose title="背景" value={look.back} all={[['color', '颜色'], ['image', '图片']]} pick={v => { if (v === 'image' && !hasPhoto) photo(); else update({ back: v as Look['back'] }) }} />
        {look.back === 'color' ? <><Swatches all={BACKS} now={look.color} pick={c => update({ color: c })} /><Own title="自己选" value={look.color} pick={c => update({ color: c })} /></> : <>
          <Button title="换一张图片" systemImage="photo" action={() => { photo() }} />
          <Drag name="模糊" text={String(Math.round(look.blur))} max={20} value={look.blur} pick={v => update({ blur: v })} />
          <Drag name="变暗" text={`${Math.round(look.dim * 100)}%`} max={0.7} value={look.dim} pick={v => update({ dim: v })} />
        </>}
      </Panel> : null}
      {own ? <Panel title="强调色" note="取件码上面的小字、进度条和按钮用这个颜色。">
        <Swatches all={ACCENTS} now={look.accent} pick={c => update({ accent: c })} /><Own title="自己选" value={look.accent} pick={c => update({ accent: c })} />
      </Panel> : null}
      {own ? <Panel title="文字颜色" note="自动：颜色背景按深浅选黑字或白字，图片背景用白字。">
        <Choose title="文字颜色" value={look.text} all={[['auto', '自动'], ['white', '白'], ['black', '黑'], ['own', '自选']]} pick={v => update({ text: v as Look['text'] })} />
        {look.text === 'own' ? <Own title="文字颜色" value={look.ownText} pick={c => update({ ownText: c })} /> : null}
      </Panel> : null}
    </Page>
  )
}
