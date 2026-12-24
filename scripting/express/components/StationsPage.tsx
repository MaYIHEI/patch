// 驿站: 每个站一张卡, 写地址、几点关门、有几件在等. 自动收集, 可以改名、补资料、设位置
import { Button, HStack, NavigationLink, Spacer, Text, VStack, useState } from 'scripting'
import { refreshWidgetDataCacheFromStore } from '../dataStore'
import { FONT, STATE, ink } from '../design'
import { changed, useFeed } from '../feed'
import { ACCENT, ActionRow, Card, Chevron, Empty, Group, Page, Soft } from '../kit'
import { settings } from '../remind'
import { editStation, removeStation, stationOf, stations } from '../stations'
import type { Station } from '../stations'
import { openNow } from '../words'
import { callUp, goTo } from './go'

const FIELDS = [
  { key: 'alias', title: '名字', icon: 'tag', hint: '例如：楼下菜鸟' },
  { key: 'address', title: '地址', icon: 'mappin.and.ellipse', hint: '例如：3 号楼底商' },
  { key: 'hours', title: '营业时间', icon: 'clock', hint: '例如：9:00-21:00' },
  { key: 'tel', title: '电话', icon: 'phone', hint: '驿站的电话' },
  { key: 'note', title: '备注', icon: 'square.and.pencil', hint: '例如：周日不开门' },
] as const

/** 站名、开没开门、地址、几件在等, 下面是导航和电话. 资料页最上面也用它 */
function Shop(props: { x: Station; n: number; page?: any }) {
  const { x, n } = props, open = openNow(x.hours) ?? (/丰巢|快递柜|智能柜/.test(x.id) ? { text: '24 小时', shut: false } : null)
  const head = (
    <HStack spacing={12} contentShape="rect">
      <VStack alignment="leading" spacing={3}>
        <Text font={FONT.title} fontWeight="semibold" lineLimit={1}>{x.name}</Text>
        <Text font={FONT.label} foregroundStyle={open?.shut ? ink(STATE.warn) : 'secondaryLabel'} lineLimit={1}>{open?.text ?? '没写营业时间'}</Text>
        {x.address ? <Text font={FONT.label} foregroundStyle="secondaryLabel" lineLimit={2} multilineTextAlignment="leading">{x.address}</Text> : null}
        {x.note ? <Text font={FONT.label} foregroundStyle="secondaryLabel" lineLimit={2} multilineTextAlignment="leading">{x.note}</Text> : null}
      </VStack>
      <Spacer minLength={4} />
      {n ? <VStack spacing={0}><Text font={28} fontWeight="bold" fontDesign="rounded" foregroundStyle={ACCENT}>{String(n)}</Text><Text font={FONT.note} foregroundStyle="secondaryLabel">件待取</Text></VStack> : null}
      {props.page ? <Chevron /> : null}
    </HStack>
  )
  return (
    <Card inner={16}>
      <VStack alignment="leading" spacing={14}>
        {props.page ? <NavigationLink destination={props.page} buttonStyle="plain">{head}</NavigationLink> : head}
        <HStack spacing={8}>
          <Soft icon="location.fill" name="导航" full main={!!n} act={() => goTo(x)} />
          {x.tel ? <Soft icon="phone.fill" name="打电话" full act={() => callUp(x.tel!)} /> : null}
        </HStack>
      </VStack>
    </Card>
  )
}
const useWaiting = () => { const { items } = useFeed(); return (id: string) => items.filter(x => x.group === 'pickup' && x.station === id).length }

export function StationPage(props: { id: string }) {
  const count = useWaiting(), [x, setX] = useState(() => stationOf(props.id)), [gone, setGone] = useState(false)
  async function save(change: Parameters<typeof editStation>[1]) {
    editStation(props.id, change)
    setX(stationOf(props.id))
    await refreshWidgetDataCacheFromStore()
    changed()
  }
  const valueOf = (key: typeof FIELDS[number]['key']) => key === 'alias' ? x.name : x[key]
  async function edit(f: typeof FIELDS[number]) {
    const text = await Dialog.prompt({ title: f.title, message: f.key === 'alias' ? '两个驿站起同样的名字，包裹会归在一起。清空就用平台给的名字。' : '清空就用平台给的。', defaultValue: valueOf(f.key) ?? '', placeholder: f.hint, cancelLabel: '取消', confirmLabel: '保存' })
    if (text !== null) save({ [f.key]: text.trim() || undefined })
  }
  async function pick() {
    const at = await Location.pickFromMap()
    if (at) save({ at: { latitude: at.latitude, longitude: at.longitude } })
  }
  async function remove() {
    if (!await Dialog.confirm({ title: '删除这个驿站的资料？', message: '你填的名字、地址和位置会清掉，包裹不受影响。', confirmLabel: '删除', cancelLabel: '取消' })) return
    removeStation(props.id)
    setGone(true)
    setX(stationOf(props.id))
    await refreshWidgetDataCacheFromStore()
    changed()
  }
  return (
    <Page title="驿站资料">
      <Shop x={x} n={count(props.id)} />
      <Group title="资料" note={x.name !== props.id ? `平台给的名字：${props.id}` : undefined}>
        {FIELDS.map(f => <ActionRow key={f.key} icon={f.icon} title={f.title} value={valueOf(f.key) || '未填'} action={() => { edit(f) }} />)}
      </Group>
      <Group title="位置" note={settings().nearby ? '有待取的，走到 200 米内会提醒。' : '设好位置后，到「我的 → 每天提醒」里打开「走到驿站附近时」就会提醒。'}>
        {[<ActionRow key="set" icon="map" title={x.at ? '换个位置' : '在地图上选'} value={x.at ? '已设置' : ''} action={() => { pick() }} />,
          x.at ? <ActionRow key="clear" icon="xmark.circle" title="清掉位置" action={() => { save({ at: undefined }) }} /> : null]}
      </Group>
      <Group note={gone ? '已删除。再有包裹到这里会重新出现。' : undefined}>
        <ActionRow icon="trash" color="systemRed" title="删除这个驿站的资料" disabled={gone} action={() => { remove() }} />
      </Group>
    </Page>
  )
}

export function StationsPage() {
  const count = useWaiting(), list = stations().sort((a, b) => count(b.id) - count(a.id))
  async function add() {
    const name = await Dialog.prompt({ title: '添加驿站', message: '和取件短信或包裹里写的名字一样，才能对上。', placeholder: '驿站名字', cancelLabel: '取消', confirmLabel: '添加' })
    if (!name?.trim()) return
    editStation(name.trim(), {})
    changed()
  }
  return (
    <Page title="驿站" bar={{ topBarTrailing: <Button title="添加驿站" systemImage="plus" action={() => { add() }} /> }}>
      {list.length ? list.map(x => <Shop key={x.id} x={x} n={count(x.id)} page={<StationPage id={x.id} />} />)
        : <Empty icon="storefront" title="还没有驿站" text="有待取的包裹后会自动出现，也可以点右上角加号先添加。" />}
    </Page>
  )
}
