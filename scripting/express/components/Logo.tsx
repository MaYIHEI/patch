import { Circle, HStack, Image, Spacer, Text, VStack } from 'scripting'
import { iconOf } from '../accounts'
import { FONT } from '../design'
import { ACCENT, Card } from '../kit'

/** 各家的 App 图标 */
export const Logo = (props: { a: { icon: string }; size: number }) => (
  <Image filePath={iconOf(props.a.icon)} resizable scaleToFill frame={{ width: props.size, height: props.size }} clipShape="circle" overlay={<Circle stroke={{ shapeStyle: 'separator', strokeStyle: { lineWidth: 0.5 } }} />} />
)
/** 头像. 没选就是快递盒 */
export const Face = (props: { image: UIImage | null; size: number }) => props.image
  ? <Image image={props.image} resizable scaleToFill frame={{ width: props.size, height: props.size }} clipShape="circle" />
  : <Image systemName="shippingbox.fill" font={props.size * 0.42} foregroundStyle="white" frame={{ width: props.size, height: props.size }} background={<Circle fill={ACCENT} />} />
/** 登录页最上面: 是哪家, 登录了能看到什么 */
export const Head = (props: { a: { icon: string; name: string; has: string } }) => (
  <Card inner={18}><HStack spacing={14}><Logo a={props.a} size={52} /><VStack alignment="leading" spacing={2}><Text font={FONT.big} fontWeight="bold">{props.a.name}</Text><Text font={FONT.label} foregroundStyle="secondaryLabel">{props.a.has}</Text></VStack><Spacer minLength={0} /></HStack></Card>
)
