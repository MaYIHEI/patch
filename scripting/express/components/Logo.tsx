import { Circle, HStack, Image, SVG, Spacer, Text, VStack, ZStack, useEffect, useMemo, useState } from 'scripting'
import type { Color } from 'scripting'
import { iconOf } from '../accounts'
import { facePhoto, figure } from '../avatar'
import type { Avatar, Mood } from '../avatar'
import { FONT } from '../design'
import { Card } from '../kit'
import { bright } from '../look'

/** 各家的 App 图标 */
export const Logo = (props: { a: { icon: string }; size: number }) => (
  <Image filePath={iconOf(props.a.icon)} resizable scaleToFill frame={{ width: props.size, height: props.size }} clipShape="circle" overlay={<Circle stroke={{ shapeStyle: 'separator', strokeStyle: { lineWidth: 0.5 } }} />} />
)
/** 头像. live 时自己眨眼; on 是选中的圈 */
export function Face(props: { avatar: Avatar; size: number; mood?: Mood; live?: boolean; on?: boolean }) {
  const { avatar: a, size, mood = 'happy', live } = props, photo = useMemo(() => a.id === 'photo' ? facePhoto() : null, [a]), [shut, setShut] = useState(false)
  const drawn = a.id !== 'photo' && a.id !== 'text'
  useEffect(() => {
    if (!live || !drawn || mood === 'sleep') return
    let later: any
    const wait = () => { later = setTimeout(() => { setShut(true); later = setTimeout(() => { setShut(false); wait() }, 130) }, 2500 + Math.random() * 3000) }
    wait()
    return () => { clearTimeout(later); setShut(false) }
  }, [live, drawn, mood])
  return (
    <ZStack frame={{ width: size, height: size }} overlay={props.on ? <Circle stroke={{ shapeStyle: 'label', strokeStyle: { lineWidth: 3 } }} padding={-4} /> : undefined}>
      {photo ? <Image image={photo} resizable scaleToFill frame={{ width: size, height: size }} clipShape="circle" />
        : <Circle fill={a.color as Color} />}
      {photo ? null : drawn ? <ZStack>{/* 睁眼闭眼两张都放着, 只换透明度: 换图会空一下 */}
          {(live ? [false, true] : [false]).map(x => <SVG key={String(x)} code={figure(a.id, mood, x)} resizable frame={{ width: size, height: size }} opacity={x === shut ? 1 : 0} />)}
        </ZStack>
        : <Text font={size * (/^[\u4e00-\u9fff]{2}$/.test(a.text ?? '') ? 0.34 : 0.46)} fontWeight="bold" fontDesign="rounded" foregroundStyle={bright(a.color) > 0.75 ? 'black' : 'white'} lineLimit={1} minScaleFactor={0.5}>{a.text ?? ''}</Text>}
    </ZStack>
  )
}
/** 登录页最上面: 是哪家, 登录了能看到什么 */
export const Head = (props: { a: { icon: string; name: string; has: string } }) => (
  <Card inner={18}><HStack spacing={14}><Logo a={props.a} size={52} /><VStack alignment="leading" spacing={2}><Text font={FONT.big} fontWeight="bold">{props.a.name}</Text><Text font={FONT.label} foregroundStyle="secondaryLabel">{props.a.has}</Text></VStack><Spacer minLength={0} /></HStack></Card>
)
