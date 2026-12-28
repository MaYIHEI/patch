// 取件短信: 怎么自动导入, 从短信里认出的取件码
import { Button, Group as MenuGroup, HStack, Image, Menu, Script, Spacer, Text, VStack, useEffect, useState } from 'scripting'
import { clearPickedInStore, deleteHomePickupInStore, getHomePickupsFromStore, markPickedInStore, unmarkPickedInStore } from '../dataStore'
import { FONT } from '../design'
import { changed, useFeed } from '../feed'
import { ACCENT, ActionRow, Card, Empty, Group, Page, Title, Note } from '../kit'
import type { Also } from '../swipe'
import type { PickupInfo } from '../types'
import { ago } from '../utils'
import { ADDERS } from './addSms'

const SHORTCUT = `${Script.directory}/识别取件码.shortcut`
const STEPS = [
  '打开「快捷指令」→ 自动化 → 新建 → 信息',
  '「信息包含」填：取件，选「立即运行」',
  '添加操作：Scripting 的「运行脚本」，脚本选「快递取件」，参数选「快捷指令输入」',
  '有的短信写「取货」或「提货」，照样再建一个',
]

type RowProps = { item: PickupInfo; toggle: () => void; remove: () => void }
const slideOf = ({ item: x, toggle, remove }: RowProps): Also => ({
  full: true,
  swipe: [
    { name: x.picked ? '还没取' : '已取走', icon: x.picked ? 'arrow.uturn.backward' : 'checkmark', tint: x.picked ? 'systemOrange' : 'systemGreen', go: toggle, leave: true },
    { name: '删除', icon: 'trash', tint: 'systemRed', go: remove },
  ],
  contextMenu: { menuItems: (
    <MenuGroup>
      <Button title="复制取件码" systemImage="doc.on.doc" action={() => { Pasteboard.setString(x.code) }} />
      <Button title="删除" systemImage="trash" role="destructive" action={remove} />
    </MenuGroup>
  ) },
})
function Row(props: RowProps) {
  const x = props.item
  return (
    <HStack spacing={12} padding={{ horizontal: 14, vertical: 11 }} contentShape="rect">
      <VStack alignment="leading" spacing={3}>
        <Text font={24} fontWeight="bold" fontDesign="rounded" foregroundStyle={x.picked ? 'tertiaryLabel' : 'label'} lineLimit={1}>{x.code}</Text>
        <Text font={13} foregroundStyle="secondaryLabel" lineLimit={2}>{[x.courier || '快递包裹', x.snippet].filter(Boolean).join(' · ')}</Text>
        <Text font={12} foregroundStyle="tertiaryLabel">{ago(x.date || x.importedAt)}</Text>
      </VStack>
      <Spacer minLength={0} />
      <Button buttonStyle="plain" action={props.toggle}>
        <Image systemName={x.picked ? 'checkmark.circle.fill' : 'circle'} font={28} foregroundStyle={x.picked ? 'systemGreen' : 'tertiaryLabel'} frame={{ width: 44, height: 44 }} contentShape="rect" />
      </Button>
    </HStack>
  )
}

export function SmsPage() {
  const { items: feed } = useFeed(), [items, setItems] = useState<PickupInfo[]>([])
  useEffect(() => { getHomePickupsFromStore().then(setItems) }, [feed])
  const act = (job: () => Promise<unknown>) => async () => { await job(); changed() }, pending = items.filter(x => !x.picked), picked = items.filter(x => x.picked && !(x.pickedAt && Date.now() - x.pickedAt > 3600_000))
  const propsOf = (x: PickupInfo): RowProps => ({ item: x, toggle: act(() => (HapticFeedback.notificationSuccess(), x.picked ? unmarkPickedInStore : markPickedInStore)(x.code)), remove: act(() => deleteHomePickupInStore(x.code)) })
  const rows = (list: PickupInfo[]) => list.map(x => <Row key={x.code} {...propsOf(x)} />), slides = (list: PickupInfo[]) => list.map(x => slideOf(propsOf(x)))
  return (
    <Page title="取件短信" bar={{ topBarTrailing: <Menu title="添加" systemImage="plus">{ADDERS.map(([title, icon, run]) => <Button key={title} title={title} systemImage={icon} action={() => { run() }} />)}</Menu> }}>
      {pending.length ? <Group title="待取" more={`${pending.length} 件`} inset={14} slide={slides(pending)}>{rows(pending)}</Group> : null}
      {picked.length ? <Group title="刚取走" inset={14} slide={slides(picked)} note="一小时后从这里收走，在「已签收」里还能找到，也能放回来。点「现在就清掉」的不会留在「已签收」。">{[...rows(picked), <ActionRow key="clear" icon="trash" title="现在就清掉" action={act(clearPickedInStore)} />]}</Group> : null}
      {pending.length || picked.length ? null : <Empty icon="message" title="没有短信取件码" text="按下面设好以后，收到取件短信会自动进来，不用打开这里。" />}
      <Title text="自动导入" />
      <Card inner={18}><VStack alignment="leading" spacing={14}>{STEPS.map((s, i) => (
        <HStack key={String(i)} spacing={12} alignment="top"><Text font={FONT.title} fontWeight="bold" fontDesign="rounded" foregroundStyle={ACCENT} frame={{ width: 18 }}>{String(i + 1)}</Text><Text font={FONT.text} fixedSize={{ horizontal: false, vertical: true }}>{s}</Text></HStack>
      ))}</VStack></Card>
      <Group title="截屏认取件码" note="点一下，选「快捷指令」导入。之后在别的 App 里看到取件码，运行「识别取件码」就会截屏并记下来，图片不上传。可以在「设置 › 辅助功能 › 触控 › 轻点背面」里绑成敲两下手机背面。">
        <ActionRow icon="camera.viewfinder" title="添加快捷指令" action={() => { DocumentInteraction.openInMenu(SHORTCUT).catch((e: Error) => Dialog.alert({ title: '没打开快捷指令', message: e.message })) }} />
      </Group>
      <Note text="只存取件码、地点和时间，不存短信原文。" />
    </Page>
  )
}
