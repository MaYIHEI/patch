// 验证码的格子, 一般六个. 真正的输入框铺在上面看不见, 键盘上方的短信验证码照样能一点就填. 填的不是验证码时用 name 写明是什么
import { HStack, RoundedRectangle, Text, TextField, ZStack } from 'scripting'
import { ACCENT } from '../kit'

export function CodeBox(props: { value: string; onChanged: (code: string) => void; bad?: boolean; len?: number; name?: string }) {
  const { value, len = 6, name } = props
  return (
    <ZStack>
      <HStack spacing={8} accessibilityHidden>
        {Array.from({ length: len }, (_, i) => (
          <Text key={i} font={24} fontWeight="semibold" monospacedDigit frame={{ maxWidth: 'infinity', minHeight: 54, maxHeight: 54 }}
            background={<RoundedRectangle cornerRadius={14} style="continuous" fill="tertiarySystemFill" />}
            overlay={<RoundedRectangle cornerRadius={14} style="continuous" stroke={{ shapeStyle: props.bad ? 'systemRed' : i === value.length ? ACCENT : 'clear', strokeStyle: { lineWidth: 2 } }} />}>{value[i] ?? ' '}</Text>
        ))}
      </HStack>
      <TextField title={name ?? '验证码'} labelsHidden value={value} onChanged={v => props.onChanged(v.replace(/\D/g, '').slice(0, len))} autofocus keyboardType="numberPad" textContentType={name ? undefined : 'oneTimeCode'} textFieldStyle="plain" opacity={0.02} frame={{ maxWidth: 'infinity', minHeight: 54 }} />
    </ZStack>
  )
}
