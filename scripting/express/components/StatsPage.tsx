// 收件统计. 平台只给最近的包裹, 所以从第一次用开始越攒越全
import { Capsule, HStack, RoundedRectangle, Spacer, Text, VStack } from 'scripting'
import { BRANDS } from '../accounts'
import { FONT } from '../design'
import { SOURCE_NAMES, statsOf } from '../history'
import { ACCENT, Card, Empty, Note, Page, Title } from '../kit'
import { stationName } from '../stations'

const TALL = 120
/** 用名字找回那家的颜色 */
const hueOf = (name: string) => Object.entries(BRANDS).find(([id]) => SOURCE_NAMES[id] === name)?.[1].hue ?? '#8E8E93'
const Big = (props: { n: number; unit: string; text: string }) => (
  <VStack alignment="leading" spacing={0} frame={{ maxWidth: 'infinity', alignment: 'leading' }}>
    <Text font={FONT.label} foregroundStyle="secondaryLabel">{props.text}</Text>
    <HStack spacing={3} alignment="firstTextBaseline"><Text font={32} fontWeight="bold" fontDesign="rounded" lineLimit={1} minScaleFactor={0.6}>{String(props.n)}</Text><Text font={FONT.label} fontWeight="semibold" foregroundStyle="secondaryLabel">{props.unit}</Text></HStack>
  </VStack>
)
/** 名字、一条长短、件数 */
function Share(props: { name: string; n: number; most: number; all: number; hue: string }) {
  const { name, n, most, all, hue } = props, wide = Math.min(Device.screen.width, 440) - 32 - 36
  return (
    <VStack alignment="leading" spacing={6}>
      <HStack><Text font={FONT.text} fontWeight="medium" lineLimit={1}>{name}</Text><Spacer minLength={8} /><Text font={FONT.text} fontWeight="semibold" monospacedDigit>{`${n} 件`}</Text><Text font={FONT.label} foregroundStyle="secondaryLabel" monospacedDigit frame={{ width: 42, alignment: 'trailing' }}>{`${Math.round(n / all * 100)}%`}</Text></HStack>
      <Capsule fill={hue as any} frame={{ width: Math.max(8, wide * n / most), height: 8 }} />
    </VStack>
  )
}
export function StatsPage() {
  const s = statsOf(stationName), most = Math.max(1, ...s.months.map(m => m.n)), d = new Date(s.since ?? 0)
  if (!s.total) return <Page title="统计"><Empty icon="chart.bar" title="还没有记录" text="登录账号读到已签收的包裹，或者标记取走几件之后再来看。" /></Page>
  return (
    <Page title="统计">
      <Card inner={18}>
        <VStack alignment="leading" spacing={20}>
          <HStack><Big text="这个月" n={s.month} unit="件" /><Big text="平均每月" n={s.perMonth} unit="件" /><Big text="一共" n={s.total} unit="件" /></HStack>
          <HStack spacing={12} alignment="bottom">
            {s.months.map((m, i) => (
              <VStack key={m.name} spacing={5} frame={{ maxWidth: 'infinity' }}>
                <Text font={FONT.note} fontWeight="semibold" foregroundStyle={i === 5 ? ACCENT : 'secondaryLabel'} monospacedDigit>{String(m.n)}</Text>
                <RoundedRectangle cornerRadius={8} style="continuous" fill={m.n ? ACCENT : 'tertiarySystemFill'} opacity={i === 5 || !m.n ? 1 : 0.28} frame={{ maxWidth: 'infinity', height: Math.max(6, TALL * m.n / most) }} />
                <Text font={FONT.note} foregroundStyle={i === 5 ? ACCENT : 'secondaryLabel'} lineLimit={1}>{m.name}</Text>
              </VStack>
            ))}
          </HStack>
        </VStack>
      </Card>
      <Title text="从哪家来" />
      <Card inner={18}><VStack alignment="leading" spacing={16}>{s.sources.map(([name, n]) => <Share key={name} name={name} n={n} most={s.sources[0][1]} all={s.total} hue={hueOf(name)} />)}</VStack></Card>
      {s.places.length ? <Title text="常去的驿站" /> : null}
      {s.places.length ? <Card inner={18}><VStack alignment="leading" spacing={16}>{s.places.map(([name, n]) => <Share key={name} name={name} n={n} most={s.places[0][1]} all={s.total} hue="#0A84FF" />)}</VStack></Card> : null}
      <Note text={`从 ${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} 的第一件算起。平台只给最近的包裹，用得越久越准。`} />
    </Page>
  )
}
