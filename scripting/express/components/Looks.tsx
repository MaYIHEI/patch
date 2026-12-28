// 各页共用的样子: 商品图、进度条、大字取件码, 和一件能做的事 (左滑、长按)
import { iconOf } from '../accounts'
import { signOf } from '../brand'
import { Button, Group, HStack, Image, Navigation, RoundedRectangle, ScrollView, Spacer, Text, VStack, ZStack } from 'scripting'
import { deleteHomePickupInStore, markPickedInStore, refreshWidgetDataCacheFromStore, unmarkPickedInStore } from '../dataStore'
import { FONT, MOTION } from '../design'
import { changed, reread } from '../feed'
import { ACCENT, Backdrop, Wide } from '../kit'
import { STAGES, keyOf, setMark, stage } from '../parcels'
import type { Item } from '../parcels'
import { personOf } from '../people'
import type { Also, Do } from '../swipe'
import { plain } from '../words'

/** 短信里的没有编号, 用取件码 */
export const idOf = (x: Item) => keyOf(x) || `sms:${x.code}`
/** 列表里的名字: 有备注用备注. 起了名字的家人写在前面 */
export const nameOf = (x: Item) => [personOf(x.to), x.note || plain(x.title)].filter(Boolean).join(' · ')

/** 有商品图用商品图, 没有就用快递公司图标. 图标是透明底的, 垫一块白底, 深色模式也看得清 */
export function Picture(props: { item?: Item; size: number }) {
  const { item: x, size } = props, r = size * 0.26, box = { width: size, height: size }
  const sign = signOf(x) ?? ''
  if (sign.startsWith('icon:')) return <Image filePath={iconOf(sign.slice(5))} resizable scaleToFill frame={box} clipShape={{ type: 'rect', cornerRadius: r, style: 'continuous' }} overlay={<RoundedRectangle cornerRadius={r} style="continuous" stroke={{ shapeStyle: 'separator', strokeStyle: { lineWidth: 0.5 } }} />} />
  const symbol = <Image systemName={sign ? sign.slice(3) : 'shippingbox.fill'} font={size * 0.36} foregroundStyle={sign ? ACCENT : 'tertiaryLabel'} />
  const tile = (inside: any) => (
    <ZStack frame={box}>
      <RoundedRectangle cornerRadius={r} style="continuous" fill="tertiarySystemFill" />
      {inside}
    </ZStack>
  )
  if (x?.pic) return <Image imageUrl={x.pic} resizable scaleToFill placeholder={tile(symbol)} frame={box} clipShape={{ type: 'rect', cornerRadius: r, style: 'continuous' }} />
  if (!x?.logo) return tile(symbol)
  const mark = size * 0.7
  return (
    <ZStack frame={box}>
      <RoundedRectangle cornerRadius={r} style="continuous" fill="white" stroke={{ shapeStyle: 'separator', strokeStyle: { lineWidth: 0.5 } }} />
      <Image imageUrl={x.logo} resizable scaleToFit frame={{ width: mark, height: mark }} />
    </ZStack>
  )
}

/** 五段进度, 走到哪段亮到哪段, 下面是五步的名字. short 只在右边写现在这一步, 字宽固定, 上下几条才一样长 */
export function Progress(props: { item: { group: Item['group']; status: string; last?: string }; short?: boolean }) {
  const now = stage(props.item)
  const bar = <HStack spacing={4}>{STAGES.map((s, i) => <RoundedRectangle key={s} cornerRadius={3} fill={i < now ? ACCENT : 'tertiarySystemFill'} frame={{ maxWidth: 'infinity', height: 6 }} />)}</HStack>
  if (props.short) return <HStack spacing={10}>{bar}<Text font={FONT.note} fontWeight="semibold" foregroundStyle={ACCENT} lineLimit={1} frame={{ width: 48, alignment: 'trailing' }}>{STAGES[now - 1]}</Text></HStack>
  return (
    <VStack spacing={6}>
      {bar}
      <HStack spacing={4}>{STAGES.map((s, i) => <Text key={s} font={FONT.tag} fontWeight={i === now - 1 ? 'semibold' : 'regular'} foregroundStyle={i === now - 1 ? ACCENT : 'tertiaryLabel'} frame={{ maxWidth: 'infinity' }}>{s}</Text>)}</HStack>
    </VStack>
  )
}

/** 标记已取: 有取件码的连同短信一起标 */
export async function markPicked(x: Item) {
  if (keyOf(x)) setMark(keyOf(x), { picked: Date.now(), code: x.code })
  if (x.code) await markPickedInStore(x.code)
  else await refreshWidgetDataCacheFromStore()
}
const move = (work: () => void) => { withAnimation(MOTION.move(), work) }
/** 取走几件. 先记下马上收走, 桌面和提醒随后跟上 */
export async function take(items: Item[]) {
  HapticFeedback.notificationSuccess()
  const rest = Promise.all(items.map(markPicked))
  await reread(move)
  await rest
  await changed()
}
/** 自己标的已取放回待取 */
export async function putBack(x: Item) {
  HapticFeedback.selection()
  if (keyOf(x)) setMark(keyOf(x), { picked: undefined })
  const rest = x.code ? unmarkPickedInStore(x.code) : refreshWidgetDataCacheFromStore()
  await reread(move)
  await rest
  await changed()
}
export async function writeNote(key: string, now?: string) {
  const text = await Dialog.prompt({ title: '备注', message: '只存在这台设备上', defaultValue: now ?? '', placeholder: '例如：给妈妈买的', cancelLabel: '取消', confirmLabel: '保存' })
  if (text === null) return
  setMark(key, { note: text.trim() || undefined })
  await refreshWidgetDataCacheFromStore()
  await changed()
}
export const copy = (text: string) => { HapticFeedback.selection(); Pasteboard.setString(text) }

/** 一件能做的事. 左滑和长按用同一份, 第一个是主要的 */
const cans = (x: Item): Do[] => {
  const all: Do[] = []
  if (x.group === 'done') { if (x.picked) all.push({ name: '还没取', icon: 'arrow.uturn.backward', tint: 'systemOrange', go: () => { putBack(x) }, leave: true }) }
  else all.push({ name: x.group === 'pickup' ? '已取走' : '已收到', icon: 'checkmark', tint: 'systemGreen', go: () => { take([x]) }, leave: true })
  if (x.group === 'pickup' && x.code) all.push({ name: '复制码', icon: 'doc.on.doc', tint: 'systemBlue', go: () => copy(x.code!) })
  else if (x.no) all.push({ name: '复制单号', icon: 'doc.on.doc', tint: 'systemBlue', go: () => copy(x.no) })
  if (x.from === 'sms' && x.group === 'done') all.push({ name: '删除', icon: 'trash', tint: 'systemRed', go: () => { deleteHomePickupInStore(x.code!).then(changed) }, leave: true })
  if (keyOf(x)) all.push({ name: '备注', icon: 'square.and.pencil', tint: 'systemGray', go: () => { writeNote(keyOf(x), x.note) } })
  return all
}
/** 左滑和长按. 划到底等于取走, 已签收的不让一下划到底, 免得误放 */
export const more = (x: Item): Also => ({
  swipe: cans(x), full: x.group !== 'done',
  contextMenu: { menuItems: <Group>{cans(x).map(d => <Button key={d.name} title={d.name} systemImage={d.icon} action={d.go} />)}</Group> },
})

/** 整屏大字, 给店员看. 一个驿站有几件就一起列出来 */
function CodePage(props: { station: string; items: Item[]; onTaken: () => void }) {
  const dismiss = Navigation.useDismiss(), one = props.items.length === 1, taken = props.items.every(x => x.picked)
  return (
    <ZStack>
      <Backdrop />
      <VStack spacing={14} padding={{ horizontal: 24, vertical: 20 }}>
        <HStack>
          <Text font={FONT.big} fontWeight="bold" lineLimit={2}>{props.station}</Text>
          <Spacer />
          <Button buttonStyle="plain" action={dismiss} accessibilityLabel="关闭"><Image systemName="xmark.circle.fill" font={30} foregroundStyle="tertiaryLabel" frame={{ width: 44, height: 44 }} contentShape="rect" /></Button>
        </HStack>
        <ScrollView frame={{ maxHeight: 'infinity' }} scrollIndicator="hidden">
          <VStack spacing={30} padding={{ vertical: one ? 110 : 24 }} frame={{ maxWidth: 'infinity' }}>
            {props.items.map(x => (
              <VStack key={idOf(x)} spacing={4}>
                <Text font={one ? 88 : 64} fontWeight="bold" fontDesign="rounded" lineLimit={1} minScaleFactor={0.4}>{x.code ?? ''}</Text>
                <Text font={FONT.text} foregroundStyle="secondaryLabel" lineLimit={1}>{[x.from === 'sms' ? x.last : x.company, x.no && `尾号 ${x.no.slice(-4)}`].filter(Boolean).join(' · ')}</Text>
              </VStack>
            ))}
          </VStack>
        </ScrollView>
        <Wide text={taken ? '还没取，放回去' : one ? '取到了' : `${props.items.length} 件都取到了`} act={() => { dismiss(); props.onTaken() }} />
      </VStack>
    </ZStack>
  )
}
/** 等整屏收起来再收走那几件, 看得见它们离开 */
export const showCodes = (station: string, items: Item[], onTaken: () => void = () => { if (items.every(x => x.picked)) items.forEach(putBack); else take(items) }) => Navigation.present({
  element: <CodePage station={station} items={items} onTaken={() => { setTimeout(onTaken, 380) }} />, modalPresentationStyle: 'fullScreen',
})
