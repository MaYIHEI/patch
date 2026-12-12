// sanwang / styles/many.tsx
// 同屏 2-4 个号: 宫格、分列 (多号对照三四个号的大号、中号) / Y 多号表格 / Z 主号优先

import { VStack, HStack, Text, Spacer, Rectangle } from 'scripting'
import type { DynamicShapeStyle } from 'scripting'

import {
  Root, Logo, NameTag, Num, Label, Cell, Bar, MeterStack, ErrorBox, errorText, metersOf, shortAmount, forecast,
  balanceColor, RED, type Ctx, type Key, type Slot,
} from '../ui'
import { NoData } from './basic'
import { ManyTop, SlotFail, SlotPanel, MeterCol, MeterMini, topTwo, feeLine, planShort, RowLine } from './board'

const dyn = (x: any) => x as DynamicShapeStyle
const MAX = 4
const NEED_TWO = '导入两个号后可用, 或在参数里填 2-4 个尾号'

// ─────────────────────────────────────────────────────────────
// 宫格: 两行两列, 三个号时第四格放合计
// ─────────────────────────────────────────────────────────────
function GridCell(props: { ctx: Ctx; s: Slot }) {
  const { ctx, s } = props
  const a = s.account
  if (!a) return <Cell ctx={ctx} fill><NameTag ctx={ctx} slot={s} strong /><SlotFail ctx={ctx} slot={s} bare /></Cell>
  const fee = feeLine(a)
  const ms = metersOf(a)
  return (
    <Cell ctx={ctx} fill gap={2}>
      <HStack spacing={4}>
        <NameTag ctx={ctx} slot={s} strong />
        <Spacer minLength={2} />
        <Text font={10} foregroundStyle={ctx.th.t3} lineLimit={1} minScaleFactor={0.8}>{a.user?.brand ?? ''}</Text>
      </HStack>
      <Num value={a.balance.toFixed(2)} size={24} color={balanceColor(ctx, a)} />
      <Text font={10} foregroundStyle={fee.bad ? dyn(RED) : ctx.th.t3} lineLimit={1}>{fee.text}</Text>
      <Spacer minLength={2} />
      <MeterStack ctx={ctx} ms={ms} />
    </Cell>
  )
}

function SumCell(props: { ctx: Ctx; slots: Slot[] }) {
  const { ctx } = props
  const { th } = ctx
  const ok = props.slots.filter(s => s.account)
  const fees = ok.map(s => s.account!.monthFee).filter((v): v is number => v !== undefined)
  const first = ok.flatMap(s => metersOf(s.account!).map(m => ({ s, m, t: forecast(m, s.hist).runOut })))
    .filter(x => x.t !== null).sort((a, b) => a.t! - b.t!)[0]
  const line = (label: string, value: string, bad = false) => (
    <HStack spacing={4}>
      <Label ctx={ctx} text={label} />
      <Spacer minLength={2} />
      <Num value={value} size={12} color={bad ? dyn(RED) : th.t1} />
    </HStack>
  )
  return (
    <Cell ctx={ctx} fill gap={2}>
      <Text font={12} fontWeight="semibold" foregroundStyle={th.t1}>合计</Text>
      <Num value={ok.reduce((n, s) => n + s.account!.balance, 0).toFixed(2)} size={24} color={th.t1} />
      <Text font={10} foregroundStyle={th.t3} lineLimit={1}>{`余额 · ${ok.length} 个号`}</Text>
      <Spacer minLength={2} />
      {fees.length ? line('本月消费', `¥${fees.reduce((n, v) => n + v, 0).toFixed(2)}`) : null}
      {first ? line('最早用完', `${new Date(first.t!).getDate()}日`, true) : null}
      {first ? <Text font={10} foregroundStyle={th.t3} lineLimit={1} frame={{ maxWidth: 'infinity', alignment: 'trailing' }}>{`${first.s.name} · ${first.m.label}`}</Text> : null}
    </Cell>
  )
}

export function GridLarge(props: { ctx: Ctx; slots: Slot[] }) {
  const { ctx, slots } = props
  const cells = slots.map(s => <GridCell ctx={ctx} s={s} />)
  if (slots.length === 3) cells.push(<SumCell ctx={ctx} slots={slots} />)
  return (
    <Root ctx={ctx} spacing={8}>
      <ManyTop ctx={ctx} slots={slots} />
      <HStack spacing={8} frame={{ maxHeight: 'infinity' }}>{cells.slice(0, 2)}</HStack>
      <HStack spacing={8} frame={{ maxHeight: 'infinity' }}>{cells.slice(2)}</HStack>
    </Root>
  )
}

// ─────────────────────────────────────────────────────────────
// 分列: 中号多号对照三四个号, 一个号一列
// ─────────────────────────────────────────────────────────────
export function ColumnsMedium(props: { ctx: Ctx; slots: Slot[] }) {
  const { ctx, slots } = props
  const { th } = ctx
  return (
    <Root ctx={ctx} spacing={6}>
      <ManyTop ctx={ctx} slots={slots} />
      <HStack alignment="top" spacing={7} frame={{ maxHeight: 'infinity' }}>
        {slots.map((s, i) => {
          const a = s.account
          const fee = a ? feeLine(a) : undefined
          return [
            i ? <Rectangle fill={th.track} frame={{ width: 0.5, maxHeight: 'infinity' }} /> : null,
            <VStack alignment="leading" spacing={4} frame={{ maxWidth: 'infinity', maxHeight: 'infinity', alignment: 'topLeading' }}>
              <NameTag ctx={ctx} slot={s} />
              {a ? [
                <Num value={a.balance.toFixed(2)} size={16} color={balanceColor(ctx, a)} />,
                <Text font={10} foregroundStyle={fee!.bad ? dyn(RED) : th.t3} lineLimit={1} minScaleFactor={0.7}>{fee!.text}</Text>,
                <Spacer minLength={0} />,
                ...topTwo(metersOf(a), s).map(m => <MeterMini ctx={ctx} m={m} slot={s} font={11} />),
              ] : <Text font={10} foregroundStyle={th.t2} lineLimit={4}>{`${errorText(s.error, s.carrier).title}, 打开 Scripting 查看`}</Text>}
            </VStack>,
          ]
        })}
      </HStack>
    </Root>
  )
}

// ─────────────────────────────────────────────────────────────
// Z 主号优先: 第一个号用完整卡片, 其余每个一行
// ─────────────────────────────────────────────────────────────
export function FocusStyle(props: { ctx: Ctx }) {
  const { ctx } = props
  const slots = ctx.slots.slice(0, MAX)
  if (!slots.some(s => s.account)) return <NoData ctx={ctx} />
  if (slots.length < 2) return <Root ctx={ctx}><ErrorBox ctx={ctx} error={new Error(NEED_TWO)} /></Root>
  const rest = slots.slice(1)
  if (ctx.size === 'm') return <FocusMedium ctx={ctx} slots={slots} />
  return (
    <Root ctx={ctx} spacing={6}>
      <ManyTop ctx={ctx} slots={slots} />
      <SlotPanel ctx={ctx} s={slots[0]} roomy={rest.length === 1} fill={false} />
      {rest.map((s, i) => [
        i ? <RowLine ctx={ctx} /> : null,
        <FocusRow ctx={ctx} s={s} tight={rest.length > 2} />,
      ])}
    </Root>
  )
}

/** 中号里完整显示一个号 */
function FocusPanel(props: { ctx: Ctx; s: Slot; width?: number }) {
  const { ctx, s } = props
  const a = s.account
  const fee = a ? feeLine(a) : undefined
  return (
    <VStack alignment="leading" spacing={2} frame={{ width: props.width, maxWidth: props.width ? undefined : 'infinity', maxHeight: 'infinity', alignment: 'topLeading' }}>
      <HStack spacing={4}>
        <NameTag ctx={ctx} slot={s} strong />
        <Spacer minLength={2} />
        {fee ? <Text font={10} foregroundStyle={fee.bad ? dyn(RED) : ctx.th.t3} lineLimit={1} minScaleFactor={0.7}>{fee.text}</Text> : null}
      </HStack>
      {a ? [
        <Num value={a.balance.toFixed(2)} size={25} color={balanceColor(ctx, a)} />,
        <Spacer minLength={0} />,
        <MeterStack ctx={ctx} ms={metersOf(a)} />,
      ] : <SlotFail ctx={ctx} slot={s} bare />}
    </VStack>
  )
}

/** 中号: 左边主号; 右边其余每个一行, 只有一个时也完整显示 */
function FocusMedium(props: { ctx: Ctx; slots: Slot[] }) {
  const { ctx, slots } = props
  const { th } = ctx
  const rest = slots.slice(1)
  const tight = rest.length > 2
  return (
    <Root ctx={ctx} spacing={6}>
      <ManyTop ctx={ctx} slots={slots} />
      <HStack spacing={12} frame={{ maxHeight: 'infinity' }}>
        <FocusPanel ctx={ctx} s={slots[0]} width={rest.length > 1 ? 138 : undefined} />
        <Rectangle fill={th.track} frame={{ width: 0.5, maxHeight: 'infinity' }} />
        {rest.length === 1 ? <FocusPanel ctx={ctx} s={rest[0]} /> : (
          <VStack spacing={4} frame={{ maxWidth: 'infinity', maxHeight: 'infinity' }}>
            {rest.map((s, i) => {
              const a = s.account
              const ms = a ? topTwo(metersOf(a), s) : []
              return [
                i ? <RowLine ctx={ctx} /> : null,
                <VStack spacing={4} frame={{ maxWidth: 'infinity', maxHeight: 'infinity' }}>
                  <HStack spacing={4}>
                    <NameTag ctx={ctx} slot={s} />
                    <Spacer minLength={2} />
                    {a
                      ? <Num value={a.balance.toFixed(2)} size={tight ? 14 : 16} color={balanceColor(ctx, a)} />
                      : <Text font={10} foregroundStyle={dyn(RED)} lineLimit={1}>{errorText(s.error, s.carrier).title}</Text>}
                    {tight && ms[0] ? <HStack frame={{ width: 34 }}><Spacer minLength={0} /><Num value={shortAmount(ms[0].key, ms[0].remain)} size={11} color={planShort(ms[0], s).bad ? dyn(RED) : th.t2} /></HStack> : null}
                  </HStack>
                  {!ms[0] ? null : tight
                    ? <Bar ctx={ctx} percent={ms[0].percent} height={4} />
                    : <HStack spacing={8}>{ms.map(m => <MeterMini ctx={ctx} m={m} slot={s} font={11} />)}</HStack>}
                </VStack>,
              ]
            })}
          </VStack>
        )}
      </HStack>
    </Root>
  )
}

function FocusRow(props: { ctx: Ctx; s: Slot; tight: boolean }) {
  const { ctx, s, tight } = props
  const { th } = ctx
  const a = s.account
  const fee = a ? feeLine(a) : undefined
  return (
    <HStack spacing={12} padding={{ horizontal: 10 }} frame={{ maxWidth: 'infinity', maxHeight: 'infinity' }}>
      <VStack alignment="leading" spacing={1} frame={{ width: 86, alignment: 'leading' }}>
        <NameTag ctx={ctx} slot={s} />
        {a ? <Num value={a.balance.toFixed(2)} size={tight ? 18 : 21} color={balanceColor(ctx, a)} /> : null}
        {fee && !tight ? <Text font={10} foregroundStyle={fee.bad ? dyn(RED) : th.t3} lineLimit={1} minScaleFactor={0.8}>{fee.text}</Text> : null}
      </VStack>
      {a ? metersOf(a).map(m => {
        if (!tight) return <MeterCol ctx={ctx} m={m} slot={s} />
        return <MeterMini ctx={ctx} m={m} slot={s} />
      }) : <SlotFail ctx={ctx} slot={s} bare />}
    </HStack>
  )
}

// ─────────────────────────────────────────────────────────────
// Y 多号表格: 一个号一列, 同一项横着比; 所有号都没有的项目不占行
// ─────────────────────────────────────────────────────────────
/** 中号: 只有数字, 不画进度条; 撑不到月底的标红 */
function TableMedium(props: { ctx: Ctx; slots: Slot[] }) {
  const { ctx, slots } = props
  const { th } = ctx
  const none = <Text font={11} foregroundStyle={th.t3}>—</Text>
  const row = (label: string, cell: (s: Slot) => any) => (
    <HStack spacing={6} frame={{ maxWidth: 'infinity', maxHeight: 'infinity' }}>
      <Text font={10} foregroundStyle={th.t3} lineLimit={1} frame={{ width: 24, alignment: 'leading' }}>{label}</Text>
      {slots.map(s => <HStack frame={{ maxWidth: 'infinity' }}>{cell(s)}</HStack>)}
    </HStack>
  )
  return (
    <Root ctx={ctx} spacing={2}>
      <ManyTop ctx={ctx} slots={slots} />
      {row('', s => <NameTag ctx={ctx} slot={{ ...s, name: s.name.replace(/^尾号 /, '') }} />)}
      <RowLine ctx={ctx} />
      {row('余额', s => (s.account
        ? <Num value={s.account.balance.toFixed(2)} size={14} color={balanceColor(ctx, s.account)} />
        : <Text font={10} foregroundStyle={dyn(RED)} lineLimit={1} minScaleFactor={0.8}>{errorText(s.error, s.carrier).title}</Text>))}
      {row('本月', s => (s.account?.monthFee !== undefined ? <Num value={`¥${s.account.monthFee.toFixed(0)}`} size={12} color={th.t1} /> : none))}
      {usedKeys(slots).map(([k, label]) => row(label, s => {
        const m = s.account ? metersOf(s.account).find(x => x.key === k) : undefined
        return m ? <Num value={shortAmount(m.key, m.remain)} size={12} color={planShort(m, s).bad ? dyn(RED) : th.t1} /> : none
      }))}
    </Root>
  )
}

const KEYS: [Key, string][] = [['gen', '通用'], ['tgt', '定向'], ['voice', '语音']]
const usedKeys = (slots: Slot[]) => KEYS.filter(([k]) => slots.some(s => s.account && metersOf(s.account).some(m => m.key === k)))

export function TableStyle(props: { ctx: Ctx }) {
  const { ctx } = props
  const { th } = ctx
  const slots = ctx.slots.slice(0, MAX)
  if (!slots.some(s => s.account)) return <NoData ctx={ctx} />
  if (slots.length < 2) return <Root ctx={ctx}><ErrorBox ctx={ctx} error={new Error(NEED_TWO)} /></Root>
  const small = slots.length === MAX
  if (ctx.size === 'm') return <TableMedium ctx={ctx} slots={slots} />
  const none = <Text font={11} foregroundStyle={th.t3}>—</Text>
  const row = (label: string, cell: (s: Slot) => any, head = false) => (
    <HStack spacing={8} frame={{ maxWidth: 'infinity', maxHeight: head ? undefined : 'infinity' }}>
      <Text font={11} foregroundStyle={th.t2} lineLimit={1} frame={{ width: 26, alignment: 'leading' }}>{label}</Text>
      {slots.map(s => <VStack spacing={3} frame={{ maxWidth: 'infinity' }}>{cell(s)}</VStack>)}
    </HStack>
  )
  return (
    <Root ctx={ctx} spacing={5}>
      <ManyTop ctx={ctx} slots={slots} />
      {row('', s => [
        <Logo size={20} carrier={s.carrier} />,
        <Text font={11} fontWeight="semibold" foregroundStyle={th.t1} lineLimit={1} minScaleFactor={0.7}>{s.name.replace(/^尾号 /, '')}</Text>,
      ], true)}
      <RowLine ctx={ctx} />
      {row('余额', s => (s.account
        ? <Num value={s.account.balance.toFixed(2)} size={small ? 15 : 18} color={balanceColor(ctx, s.account)} />
        : <Text font={10} foregroundStyle={dyn(RED)} lineLimit={2} multilineTextAlignment="center">{errorText(s.error, s.carrier).title}</Text>))}
      <RowLine ctx={ctx} />
      {row('本月', s => (s.account?.monthFee !== undefined ? <Num value={`¥${s.account.monthFee.toFixed(small ? 0 : 2)}`} size={small ? 12 : 14} color={th.t1} /> : none))}
      {usedKeys(slots).map(([k, label]) => [
        <RowLine ctx={ctx} />,
        row(label, s => {
          const m = s.account ? metersOf(s.account).find(x => x.key === k) : undefined
          if (!m) return none
          const plan = planShort(m, s)
          return [
            <Num value={shortAmount(m.key, m.remain)} size={small ? 12 : 14} color={plan.bad ? dyn(RED) : th.t1} />,
            <Bar ctx={ctx} percent={m.percent} height={4} />,
            <Text font={10} foregroundStyle={plan.bad ? dyn(RED) : th.t3} lineLimit={1} minScaleFactor={0.7}>{plan.text}</Text>,
          ]
        }),
      ])}
    </Root>
  )
}
