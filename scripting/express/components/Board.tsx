// 包裹页的看板: 待取按驿站一张卡, 派送中一张大卡, 在路上的是长条, 待发货的是矮一点的一行, 已签收左右划. 点哪件都进详情
import { Button, Circle, HStack, Image, Menu, RoundedRectangle, ScrollView, Spacer, Text, VStack, useState } from 'scripting'
import { FONT, GAP } from '../design'
import { hideOnLock, onLock, showOnLock } from '../live_activity'
import { changed, useFeed } from '../feed'
import { ACCENT, Card, Cells, Rows, Rule, Soft, Stack, Title, useCells } from '../kit'
import { byStation, stage, stay, timeMs } from '../parcels'
import type { Item } from '../parcels'
import { seenTrace } from '../shops'
import { stationOf } from '../stations'
import { whereOf } from '../tiles'
import { dayOf, guessOf, momentOf, noHotline, openNow } from '../words'
import { Picture, Progress, copy, idOf, more, nameOf, showCodes, take } from './Looks'
import { callUp, goTo } from './go'
import { unlock } from './Unlock'

/** 整页共用一份, 不会变, 传给卡片不会引起重画 */
export type Act = { open: (x: Item) => void; all: () => void; station: (id: string) => void }
export const endedAt = (x: Item) => x.pickedAt ?? timeMs(x.time || x.ordered) ?? 0
const whenOf = (x: Item) => endedAt(x) ? dayOf(endedAt(x)) : ''
export const sortOut = (items: Item[]) => {
  const all = items.filter(x => x.group === 'moving'), move = all.filter(x => stage(x) !== 1)
  return { wait: items.filter(x => x.group === 'pickup'), move, now: move.filter(x => stage(x) === 4), rest: move.filter(x => stage(x) !== 4), unsent: all.filter(x => stage(x) === 1), done: items.filter(x => x.group === 'done').sort((a, b) => endedAt(b) - endedAt(a)) }
}

/** 待取的一行. 打勾只动这一行, 停一下看清楚再收走 */
function Pickup(props: { x: Item; act: Act; station: string }) {
  const { x, act } = props, [gone, setGone] = useState(false)
  const done = () => { if (gone) return; HapticFeedback.notificationSuccess(); setGone(true); setTimeout(() => take([x]), 380) }
  return (
    <HStack spacing={12} padding={{ horizontal: 14, vertical: 9 }} contentShape="rect">
      <Button buttonStyle="plain" action={() => act.open(x)}><Picture item={x} size={56} /></Button>
      <Button buttonStyle="plain" action={() => x.code ? showCodes(props.station, [x]) : act.open(x)}>
        <HStack contentShape="rect"><VStack alignment="leading" spacing={0}>
          <Text font={x.code ? 36 : FONT.big} fontWeight="bold" fontDesign="rounded" lineLimit={1} minScaleFactor={0.5}>{x.code || '没给取件码'}</Text>
          <Text font={FONT.label} foregroundStyle="secondaryLabel" lineLimit={1}>{x.from === 'sms' ? x.last || '来自短信' : nameOf(x)}</Text>
        </VStack><Spacer minLength={0} /></HStack>
      </Button>
      <Button buttonStyle="plain" action={done} accessibilityLabel="取到了"><Image systemName={gone ? 'checkmark.circle.fill' : 'circle'} font={28} foregroundStyle={gone ? 'systemGreen' : 'tertiaryLabel'} contentTransition="symbolEffectReplace" frame={{ width: 44, height: 44 }} contentShape="rect" /></Button>
    </HStack>
  )
}

// 驿站资料、锁屏、快递员和物流不在件里, 要自己听更新, 不然件没变就不重画
function Station(props: { s: ReturnType<typeof byStation>[number]; act: Act }) {
  useFeed()
  const { s, act } = props, info = stationOf(s.id ?? s.name), coded = s.items.filter(x => x.code), boxes = s.items.filter(x => x.box), locked = onLock() === s.name
  const late = s.items.map(stay).filter(v => v !== null).sort((a, b) => b.days - a.days)[0], shop = openNow(info.hours || s.hours) ?? (boxes.length ? { text: '24 小时', shut: false } : null)
  const share = [s.name, info.address, ...coded.map(x => `取件码 ${x.code}`)].filter(Boolean).join('\n')
  async function lock() {
    try { await (locked ? hideOnLock() : showOnLock(s.name)); changed() } catch (e) { Dialog.alert({ title: '没放到锁屏', message: (e as Error).message }) }
  }
  async function takeAll() {
    if (await Dialog.confirm({ title: `${s.items.length} 件都取走了？`, message: s.name, confirmLabel: '都取走了', cancelLabel: '取消' })) take(s.items)
  }
  const head = (
    <HStack spacing={8} padding={{ leading: 14, trailing: 6, top: 8, bottom: 3 }}>
      <Image systemName={boxes.length ? 'cabinet.fill' : 'storefront.fill'} font={16} foregroundStyle={ACCENT} />
      <VStack alignment="leading" spacing={1}>
        <Text font={FONT.text} fontWeight="semibold" lineLimit={1}>{s.name}</Text>
        <HStack spacing={5} font={FONT.note}>
          {late ? <Text fontWeight="medium" foregroundStyle={late.color}>{late.days ? `放了 ${late.days} 天` : '今天到'}</Text> : null}
          {late && shop ? <Text foregroundStyle="tertiaryLabel">·</Text> : null}
          {shop ? <Text foregroundStyle={shop.shut ? 'systemOrange' : 'secondaryLabel'} lineLimit={1}>{shop.text}</Text> : null}
        </HStack>
      </VStack>
      <Spacer minLength={4} />
      <Menu menuStyle="button" buttonStyle="plain" fixedSize label={<Image systemName="ellipsis" font={17} foregroundStyle="secondaryLabel" frame={{ width: 44, height: 40 }} contentShape="rect" />}>
        {coded.length ? <Button title={locked ? '从锁屏拿掉' : '放到锁屏'} systemImage="lock.iphone" action={lock} /> : null}
        {coded.length ? <Button title="复制取件码" systemImage="doc.on.doc" action={() => copy(coded.map(x => x.code).join('、'))} /> : null}
        {s.id ? <Button title="驿站资料" systemImage="storefront" action={() => act.station(s.id!)} /> : null}
        <Button title="全部已取" systemImage="checkmark" action={takeAll} />
      </Menu>
    </HStack>
  )
  const foot = (
    <HStack spacing={8} padding={{ horizontal: 14, top: 7, bottom: 14 }}>
      {boxes.length === 1 && s.items.length === 1 && !boxes[0].box!.fee ? <Soft icon="lock.open.fill" name="远程打开柜门" full main act={() => { unlock(boxes[0]) }} />
        : coded.length ? <Soft icon="rectangle.stack.fill" name={coded.length > 1 ? '一起出示' : '出示取件码'} full main act={() => { showCodes(s.name, coded) }} /> : <Spacer />}
      {s.id ? <Soft icon="location.fill" name="导航" act={() => goTo(info)} /> : null}
      {info.tel ? <Soft icon="phone.fill" name="打给驿站" act={() => callUp(info.tel!)} /> : null}
      {coded.length ? <Soft icon="square.and.arrow.up" name="发给家人" act={() => { ShareSheet.present([share]) }} /> : null}
    </HStack>
  )
  // 只有一件时整张卡一起滑, 有几件时滑哪件走哪件
  const rows = s.items.map(x => ({ key: idOf(x), also: more(x), view: <Pickup x={x} act={act} station={s.name} /> }))
  if (rows.length === 1) return <Card inner={0} also={rows[0].also}>{head}{rows[0].view}{foot}</Card>
  return <Stack parts={[{ key: 'head', view: head }, ...rows, { key: 'foot', view: foot }]} />
}

/** 今天送的 */
function Now(props: { x: Item; act: Act }) {
  useFeed()
  const { x, act } = props, t = seenTrace(x), at = whereOf(x), guess = guessOf(x.eta), man = t?.courier || t?.tel
  return (
    <Card also={more(x)}>
      <VStack alignment="leading" spacing={14}>
        <Button buttonStyle="plain" action={() => act.open(x)}>
          <VStack alignment="leading" spacing={14} contentShape="rect">
            <HStack spacing={12}>
              <VStack alignment="leading" spacing={2}>
                <Text font={28} fontWeight="bold" fontDesign="rounded" lineLimit={1} minScaleFactor={0.6}>{at.head}</Text>
                <Text font={FONT.label} foregroundStyle="secondaryLabel" lineLimit={1}>{[nameOf(x), t?.track?.live && t.track.distance].filter(Boolean).join(' · ')}</Text>
                {guess ? <Text font={FONT.note} foregroundStyle="secondaryLabel">{guess}</Text> : null}
              </VStack>
              <Spacer minLength={0} />
              <Picture item={x} size={60} />
            </HStack>
            <Progress item={x} />
            {man ? null : x.last ? <Text font={FONT.label} foregroundStyle="secondaryLabel" lineLimit={2} multilineTextAlignment="leading">{noHotline(x.last)}</Text> : null}
          </VStack>
        </Button>
        {man ? <Rule /> : null}
        {man ? <HStack spacing={12}>
          <VStack alignment="leading" spacing={2}><Text font={FONT.text} fontWeight="semibold" lineLimit={1}>{t!.courier || '快递员'}</Text>{t!.left ? <Text font={FONT.label} foregroundStyle="secondaryLabel">{`手上还有 ${t!.left} 件`}</Text> : null}</VStack><Spacer />
          {t!.sign ? <VStack spacing={0}><Text font={FONT.tag} foregroundStyle="secondaryLabel">签收码</Text><Text font={22} fontWeight="bold" fontDesign="rounded">{t!.sign}</Text></VStack> : null}
          {t!.tel ? <Soft icon="phone.fill" name="打给快递员" act={() => callUp(t!.tel!)} /> : null}
        </HStack> : null}
      </VStack>
    </Card>
  )
}

/** 没有要取的, 第一件当主角. 样子和派送中那张一样, 时间更大, 多两条最新物流 */
function Star(props: { x: Item; act: Act }) {
  useFeed()
  const { x, act } = props, [copied, setCopied] = useState(false), t = seenTrace(x), at = whereOf(x), guess = t?.guess || guessOf(x.eta)
  const all = x.steps?.length ? x.steps : t?.steps ?? [], steps = all.length ? all.slice(0, 2) : x.last ? [{ time: x.time ?? '', text: x.last }] : []
  return (
    <Card inner={18} also={more(x)}>
      <VStack alignment="leading" spacing={16}>
        <Button buttonStyle="plain" action={() => act.open(x)}>
          <VStack alignment="leading" spacing={16} contentShape="rect">
            <HStack spacing={12}>
              <VStack alignment="leading" spacing={1}>
                <Text font={34} fontWeight="bold" fontDesign="rounded" lineLimit={1} minScaleFactor={0.5} fixedSize={{ horizontal: false, vertical: true }}>{at.head}</Text>
                {at.place !== at.head ? <Text font={FONT.title} fontWeight="semibold" lineLimit={1}>{at.place}</Text> : null}
                {guess ? <Text font={FONT.label} foregroundStyle="secondaryLabel" lineLimit={2}>{guess}</Text> : null}
              </VStack>
              <Spacer minLength={0} />
              <Picture item={x} size={104} />
            </HStack>
            <Text font={FONT.title} fontWeight="semibold" lineLimit={1}>{nameOf(x)}</Text>
            <Progress item={x} />
          </VStack>
        </Button>
        {steps.length ? <Rule /> : null}
        {steps.length ? <VStack alignment="leading" spacing={12}>
          {steps.map((s, i) => (
            <HStack key={String(i)} spacing={10} alignment="top">
              <Circle fill={i ? 'tertiaryLabel' : ACCENT} frame={{ width: 8, height: 8 }} padding={{ top: 6 }} />
              <VStack alignment="leading" spacing={1}><Text font={FONT.text} foregroundStyle={i ? 'secondaryLabel' : 'label'} lineLimit={2}>{noHotline(s.text)}</Text>{s.time ? <Text font={FONT.note} foregroundStyle="secondaryLabel">{momentOf(s.time)}</Text> : null}</VStack>
            </HStack>
          ))}
        </VStack> : null}
        {x.no ? <HStack spacing={8}>
          <VStack alignment="leading" spacing={1}><Text font={FONT.text} fontWeight="medium" lineLimit={1}>{x.company}</Text><Text font={FONT.label} foregroundStyle="secondaryLabel" lineLimit={1}>{x.no}</Text></VStack><Spacer />
          <Soft icon={copied ? 'checkmark' : 'doc.on.doc'} name="复制单号" act={() => { copy(x.no); setCopied(true) }} />
          {t?.phone ? <Soft icon="headphones" name="联系客服" act={() => callUp(t.phone!)} /> : null}
        </HStack> : null}
      </VStack>
    </Card>
  )
}

/** 在路上的一条 */
export function Way(props: { x: Item; open: (x: Item) => void }) {
  const { x } = props, at = whereOf(x), guess = guessOf(x.eta)
  return (
    <Button buttonStyle="plain" action={() => props.open(x)}>
      <VStack spacing={12} padding={14} contentShape="rect">
        <HStack spacing={14} alignment="top">
          <Picture item={x} size={60} />
          <VStack alignment="leading" spacing={2} frame={{ maxWidth: 'infinity', alignment: 'leading' }}>
            <Text font={FONT.big} fontWeight="bold" fontDesign="rounded" lineLimit={1} minScaleFactor={0.7}>{at.head}</Text>
            <Text font={FONT.text} lineLimit={1}>{nameOf(x)}</Text>
            <Text font={FONT.label} foregroundStyle="secondaryLabel" lineLimit={2} multilineTextAlignment="leading">{(x.last && noHotline(x.last)) || [x.company, x.no && `尾号 ${x.no.slice(-4)}`].filter(Boolean).join(' · ')}</Text>
            {guess ? <Text font={FONT.note} foregroundStyle="secondaryLabel">{guess}</Text> : null}
          </VStack>
        </HStack>
        <Progress item={x} short />
      </VStack>
    </Button>
  )
}
/** 列表里的一行: 全部已签收、搜索用 */
export function Line(props: { x: Item; open: (x: Item) => void }) {
  const { x } = props
  return (
    <Button buttonStyle="plain" action={() => props.open(x)}>
      <HStack spacing={12} padding={{ horizontal: 14, vertical: 11 }} contentShape="rect">
        <Picture item={x} size={48} />
        <VStack alignment="leading" spacing={2}><Text font={FONT.text} fontWeight="medium" lineLimit={1}>{nameOf(x)}</Text><Text font={FONT.label} foregroundStyle="secondaryLabel" lineLimit={1}>{[x.group === 'pickup' && x.code, x.status, x.company].filter(Boolean).join(' · ')}</Text></VStack>
        <Spacer minLength={4} /><Text font={FONT.label} foregroundStyle="secondaryLabel" fixedSize>{x.group === 'moving' ? '' : whenOf(x)}</Text>
      </HStack>
    </Button>
  )
}

/** 每一段几件, 点了滚过去 */
export function Counts(props: { items: Item[]; go: (id: string) => void }) {
  const { wait, now, rest, unsent, done } = sortOut(props.items), all: [string, number, string][] = [['待取', wait.length, 'wait'], ['派送中', now.length, 'now'], ['在路上', rest.length, 'rest'], ['待发货', unsent.length, 'unsent'], ['已签收', done.length, 'done']]
  return <HStack spacing={7}>{all.map(([name, n, id]) => (
    <Button buttonStyle="plain" disabled={!n} action={() => { HapticFeedback.selection(); props.go(id) }}>
      <VStack spacing={0} padding={{ vertical: 9 }} frame={{ maxWidth: 'infinity' }} background={<RoundedRectangle cornerRadius={18} style="continuous" fill="secondarySystemGroupedBackground" />} contentShape="rect">
        <Text font={24} fontWeight="bold" fontDesign="rounded" foregroundStyle={!n ? 'tertiaryLabel' : id === 'wait' ? ACCENT : 'label'} contentTransition="numericText">{String(n)}</Text><Text font={FONT.note} foregroundStyle="secondaryLabel">{name}</Text>
      </VStack>
    </Button>
  ))}</HStack>
}
/** 已签收: 看图和日期就够, 一排方块左右划. 全部在另一页 */
function Done(props: { items: Item[]; act: Act }) {
  const { cells } = useCells()
  return <VStack alignment="leading" spacing={12}>
    <Button buttonStyle="plain" action={props.act.all}>
      <HStack spacing={4} padding={{ horizontal: 4, top: 10 }} contentShape="rect"><Text font={FONT.big} fontWeight="bold">已签收</Text><Spacer /><Text font={FONT.text} foregroundStyle="secondaryLabel">{`全部 ${props.items.length} 件`}</Text><Image systemName="chevron.right" font={12} fontWeight="semibold" foregroundStyle="tertiaryLabel" /></HStack>
    </Button>
    <ScrollView axes="horizontal" scrollIndicator="hidden" scrollClipDisabled scrollTargetBehavior="viewAligned">
      <HStack spacing={12} alignment="top" scrollTargetLayout>
        {cells(props.items.slice(0, 10).map(x => ({ key: idOf(x), view: (
          <Button buttonStyle="plain" action={() => props.act.open(x)} contextMenu={more(x).contextMenu}>
            <VStack alignment="leading" spacing={2} frame={{ width: 92 }} contentShape="rect">
              <Picture item={x} size={92} />
              <Text font={FONT.label} fontWeight="medium" lineLimit={1} padding={{ top: 5 }}>{nameOf(x)}</Text><Text font={FONT.note} foregroundStyle="secondaryLabel">{x.picked ? `${whenOf(x)}取走` : whenOf(x)}</Text>
            </VStack>
          </Button>
        ) })))}
      </HStack>
    </ScrollView>
  </VStack>
}

/** 驿站改了名字要重新分组. 只有这一段听更新, 不然每次更新在路上的也全都重画 */
function Stations(props: { wait: Item[]; act: Act }) {
  useFeed()
  return <Cells parts={byStation(props.wait).map(s => ({ key: s.name, view: <Station s={s} act={props.act} /> }))} />
}

export function Board(props: { items: Item[]; act: Act }) {
  const { act } = props, { wait, done, now, rest, unsent } = sortOut(props.items), star = !wait.length && !now.length ? rest[0] : undefined, way = star ? rest.slice(1) : rest
  return <Cells parts={[
    wait.length && { key: 'wait', view: <Stations wait={wait} act={act} /> },
    now.length && { key: 'now', view: <Cells parts={now.map(x => ({ key: idOf(x), view: <Now x={x} act={act} /> }))} /> },
    rest.length && { key: 'rest', view: <Cells parts={[
      { key: 'title', view: <Title text="在路上" more={`${rest.length} 件`} /> },
      star && { key: `star-${idOf(star)}`, view: <Star x={star} act={act} /> },
      way.length && { key: 'way', view: <Rows left={14} slide={way.map(more)}>{way.map(x => <Way key={idOf(x)} x={x} open={act.open} />)}</Rows> },
    ]} /> },
    unsent.length && { key: 'unsent', view: <Cells parts={[
      { key: 'title', view: <Title text="待发货" more={`${unsent.length} 件`} /> },
      { key: 'rows', view: <Rows left={74} slide={unsent.map(more)}>{unsent.map(x => <Line key={idOf(x)} x={x} open={act.open} />)}</Rows> },
    ]} /> },
    done.length && { key: 'done', view: <Done items={done} act={act} /> },
  ]} />
}
