// 换头像: 自带的小形象、底色、自己的照片、文字或表情符号
import { Button, Circle, ColorPicker, HStack, LazyVGrid, Text, VStack, useState } from 'scripting'
import type { Color } from 'scripting'
import { COLORS, FIGURES, getAvatar, pickFace, setAvatar } from '../avatar'
import type { Avatar, Mood } from '../avatar'
import { FONT, MOTION } from '../design'
import { ACCENT, ActionRow, Card, Group, Note, Page, Title } from '../kit'
import { hex } from '../look'
import { Face } from './Logo'

const MOODS: [Mood, string][] = [['happy', '有件待取'], ['go', '在路上'], ['sleep', '没有包裹'], ['worry', '要重新登录']]

export function AvatarPage(props: { onChanged: (a: Avatar) => void }) {
  const [now, setNow] = useState(getAvatar), [big, setBig] = useState(true), mine = FIGURES.some(([id]) => id === now.id)
  function use(next: Partial<Avatar>, quiet = false) {
    const a = { ...now, ...next }
    setAvatar(a); setNow(a); props.onChanged(a)
    if (!quiet) HapticFeedback.selection()
  }
  /** 换了就弹一下 */
  const pop = () => { setBig(false); setTimeout(() => { withAnimation(MOTION.wobble(), () => setBig(true)) }, 30) }
  async function photo() { if (await pickFace()) { use({ id: 'photo' }); pop() } }
  async function words() {
    const text = (await Dialog.prompt({ title: '文字或表情', message: '一两个字，或一个表情符号', defaultValue: now.text ?? '', placeholder: '例如：陶、📦', cancelLabel: '取消', confirmLabel: '用这个' }))?.trim()
    if (text) { use({ id: 'text', text: [...new Intl.Segmenter().segment(text)].slice(0, 2).map(s => s.segment).join('') }); pop() }
  }
  return (
    <Page title="头像">
      <VStack padding={{ top: 8, bottom: 6 }} frame={{ maxWidth: 'infinity' }} scaleEffect={big ? 1 : 0.82}><Face avatar={now} size={132} live /></VStack>
      {mine ? <HStack>{MOODS.map(([m, name]) => <VStack key={m} spacing={6} frame={{ maxWidth: 'infinity' }}><Face avatar={now} size={46} mood={m} /><Text font={FONT.note} foregroundStyle="secondaryLabel">{name}</Text></VStack>)}</HStack> : null}
      <Title text="选一个" />
      <Card>
        <LazyVGrid columns={[0, 1, 2, 3].map(() => ({ size: { type: 'flexible' as const } }))} spacing={14}>
          {FIGURES.map(([id, name, color]) => (
            <Button key={id} buttonStyle="plain" action={() => { use({ id, color }); pop() }}>
              <VStack spacing={5} contentShape="rect">
                <Face avatar={{ id, color }} size={62} on={now.id === id} />
                <Text font={FONT.note} fontWeight={now.id === id ? 'semibold' : 'regular'} foregroundStyle={now.id === id ? ACCENT : 'secondaryLabel'} lineLimit={1} minScaleFactor={0.8}>{name}</Text>
              </VStack>
            </Button>
          ))}
        </LazyVGrid>
      </Card>
      <Group title="用自己的">
        <ActionRow icon="photo" title={now.id === 'photo' ? '换一张照片' : '从相册选照片'} action={() => { photo() }} />
        <ActionRow icon="face.smiling" title="文字或表情" value={now.id === 'text' ? now.text : undefined} action={() => { words() }} />
      </Group>
      {now.id === 'photo' ? null : <Title text="底色" />}
      {now.id === 'photo' ? null : <Card inner={16}><VStack spacing={14}>
        {[COLORS.slice(0, 5), COLORS.slice(5)].map((row, i) => (
          <HStack key={String(i)}>{row.map(c => (
            <Button key={c} buttonStyle="plain" action={() => use({ color: c })} accessibilityLabel={`颜色 ${c}`} frame={{ maxWidth: 'infinity' }}>
              <Circle fill={c as Color} frame={{ width: 36, height: 36 }} overlay={<Circle stroke={{ shapeStyle: c === now.color ? 'label' : 'separator', strokeStyle: { lineWidth: c === now.color ? 3 : 0.5 } }} />} />
            </Button>
          ))}</HStack>
        ))}
        <ColorPicker title="自己选颜色" value={now.color as Color} supportsOpacity={false} onChanged={(c: Color) => use({ color: hex(c) }, true)} />
      </VStack></Card>}
      <Note text="头像只存在这台设备。" />
    </Page>
  )
}
