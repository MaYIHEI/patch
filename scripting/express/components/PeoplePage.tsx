// 家人和代取: 每人一行, 下面是添加号码和代取授权
import { Button, HStack, Image, Spacer, Text, VStack } from 'scripting'
import { FONT } from '../design'
import { changed, stateOf, useFeed } from '../feed'
import { ACCENT, Empty, Group, NavRow, Page, Rows, Note } from '../kit'
import { people, setPerson } from '../people'
import { HelpersPage, PhonesPage } from './FamilyPage'
import { PddPhonesPage } from './PddPhonesPage'

export function PeoplePage() {
  const { items } = useFeed(), list = people(items), has = (id: 'taobao' | 'pdd') => stateOf(id) === 'ok' ? undefined : '要先登录'
  async function rename(tail: string, name?: string) {
    const text = await Dialog.prompt({ title: `尾号 ${tail}`, message: '只存在这台设备上，清空就不显示。', defaultValue: name ?? '', placeholder: '例如：妈妈', cancelLabel: '取消', confirmLabel: '保存' })
    if (text === null) return
    setPerson(tail, text)
    changed()
  }
  const row = (x: typeof list[number]) => {
    const wait = items.filter(y => y.to === x.tail && y.group === 'pickup').length
    return (
      <Button key={x.tail} buttonStyle="plain" action={() => { rename(x.tail, x.name) }}>
        <HStack spacing={12} padding={{ horizontal: 14, vertical: 11 }} contentShape="rect">
          <Image systemName="person.crop.circle.fill" font={38} foregroundStyle={x.name ? ACCENT : 'tertiaryLabel'} />
          <VStack alignment="leading" spacing={2}><Text font={FONT.title} fontWeight="semibold" lineLimit={1}>{x.name || '还没起名字'}</Text><Text font={FONT.label} foregroundStyle="secondaryLabel">{`尾号 ${x.tail} · 共 ${x.n} 件`}</Text></VStack>
          <Spacer minLength={4} />
          {wait ? <VStack spacing={0}><Text font={24} fontWeight="bold" fontDesign="rounded" foregroundStyle={ACCENT}>{String(wait)}</Text><Text font={FONT.note} foregroundStyle="secondaryLabel">件待取</Text></VStack> : <Image systemName="pencil" font={15} foregroundStyle="tertiaryLabel" />}
        </HStack>
      </Button>
    )
  }
  return (
    <Page title="家人和代取">
      {list.length ? <Rows left={64}>{list.map(row)}</Rows> : <Empty icon="person.2" title="还没有收件号码" text="有包裹后，收件手机号会出现在这里，起个名字就知道是谁的。" />}
      {list.length ? <Note text="点一下起名字，包裹上会写是谁的。只有淘宝和丰巢会给出收件号码。" /> : null}
      <Group title="添加家人的号码" note="要用对方手机收验证码。加好后，对方的包裹会和你的一起出现。">
        <NavRow icon="shippingbox" title="淘宝和菜鸟" value={has('taobao')} destination={<PhonesPage />} />
        <NavRow icon="bag" title="拼多多" value={has('pdd')} destination={<PddPhonesPage />} />
      </Group>
      <Group title="让别人帮你取" note="对方用自己的身份码就能取走你名下的包裹，只给信得过的人。主要是校园驿站支持。">
        <NavRow icon="person.crop.circle.badge.checkmark" title="代取授权" value={has('taobao')} destination={<HelpersPage />} />
      </Group>
    </Page>
  )
}
