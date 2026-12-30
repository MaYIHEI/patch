// 加单号, 还有自己加取件码的几种办法
import { Button, HStack, Image, Text, TextField, VStack, useState } from 'scripting'
import { FONT } from '../design'
import { reread, useFeed } from '../feed'
import { ACCENT, ActionRow, Card, Group, Page, Rows, Title, Wide } from '../kit'
import { keyOf, setMark } from '../parcels'
import { cleanNo, isNo } from '../taobao'
import { Line } from './Board'
import { Door, newHold, opener } from './Door'
import { idOf, more } from './Looks'
import { ADDERS } from './addSms'

export function AddPage() {
  const { items } = useFeed(), [hold] = useState(newHold), [open] = useState(() => opener(hold)), [text, setText] = useState(''), mine = items.filter(x => x.from === 'follow'), ok = isNo(text)
  const ask = () => { if (ok) hold.go({ no: cleanNo(text) }); else Dialog.alert({ title: '单号不对', message: '运单号是 8 到 30 位的字母和数字。' }) }
  async function paste() {
    const v = (await Pasteboard.getString())?.match(/[A-Za-z]{0,4}\d{8,26}/)?.[0]
    if (v) { HapticFeedback.selection(); setText(v) } else Dialog.alert({ title: '剪贴板里没有单号', message: '先复制运单号。' })
  }
  return (
    <Page title="添加" behind={<Door hold={hold} />}>
      <Card inner={18}>
        <VStack alignment="leading" spacing={14}>
          <Text font={FONT.big} fontWeight="bold">查一个单号</Text>
          <HStack spacing={10}>
            <TextField title="运单号" prompt="输入或粘贴运单号" value={text} onChanged={setText} font={FONT.title} keyboardType="asciiCapable" autocorrectionDisabled textInputAutocapitalization="characters" submitLabel="search" onSubmit={ask} frame={{ minHeight: 44 }} />
            <Button buttonStyle="plain" action={paste} accessibilityLabel="粘贴"><Image systemName="doc.on.clipboard" font={17} foregroundStyle={ACCENT} frame={{ width: 44, height: 44 }} contentShape="rect" /></Button>
          </HStack>
          <Wide text="查询" act={ask} disabled={!text.trim()} />
          <Text font={FONT.label} foregroundStyle="secondaryLabel" fixedSize={{ horizontal: false, vertical: true }}>不用登录，大多数快递都能查。顺丰的要先登录顺丰，不是自己的件再填手机号后四位。查到后点「关注」，会一直在包裹页更新。</Text>
        </VStack>
      </Card>
      <Group title="加取件码" note="从短信、截图和照片里认，都在手机上完成，图片不上传。">
        {ADDERS.map(([title, icon, run]) => <ActionRow key={title} icon={icon} title={title} action={() => { run() }} />)}
      </Group>
      {mine.length ? <VStack spacing={8}><Title text="关注的单号" more={`${mine.length} 件`} /><Rows left={74} slide={mine.map(x => ({ ...more(x), swipe: more(x).swipe.map(d => ({ ...d, leave: false })) }))}>{mine.map(x => <Line key={idOf(x)} x={x} open={open} />)}</Rows></VStack> : null}
      {mine.some(x => x.group === 'done') ? <Rows><ActionRow icon="trash" title="去掉已签收的" action={() => { for (const x of mine) if (x.group === 'done') setMark(keyOf(x), { follow: false }); reread() }} /></Rows> : null}
    </Page>
  )
}
