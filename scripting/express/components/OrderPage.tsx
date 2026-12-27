// 订单信息, 内容照官方订单详情页. 没有订单的件是运单信息
import { Button, HStack, Image, ProgressView, Spacer, Text, VStack, useEffect, useState } from 'scripting'
import { Card, Group, KV, Page, Panel, Soft } from '../kit'
import { toError } from '../feed'
import { briefOrder, canAskTo, loadDetail, loadTo, seenOrder } from '../order'
import type { Detail, Goods, OrderInfo, Person } from '../order'
import { SHOPS, orderPage } from '../shops'
import type { ShopId } from '../shops'
import type { ParcelError } from '../taobao'
import { openInPage, openSfInPage } from './Official'
import { openDyInPage } from './DouyinLogin'
import { copy } from './Looks'
import { Trouble } from './Trouble'

function Line(props: { x: Goods }) {
  const x = props.x
  return (
    <HStack spacing={12} alignment="top">
      {x.pic ? <Image imageUrl={x.pic} resizable scaleToFill frame={{ width: 72, height: 72 }} clipShape={{ type: 'rect', cornerRadius: 12, style: 'continuous' }} /> : null}
      <VStack alignment="leading" spacing={4} frame={{ maxWidth: 'infinity', alignment: 'leading' }}>
        <Text font={15} lineLimit={3} fixedSize={{ horizontal: false, vertical: true }}>{x.name}</Text>
        {x.spec ? <Text font={12} foregroundStyle="secondaryLabel" lineLimit={2}>{x.spec}</Text> : null}
        {x.price || x.num ? <HStack><Text font={15} fontWeight="semibold" monospacedDigit>{x.price ?? ''}</Text><Spacer /><Text font={13} foregroundStyle="secondaryLabel">{x.num ?? ''}</Text></HStack> : null}
      </VStack>
    </HStack>
  )
}

/** 姓名、电话、地址默认整块模糊, 点一下全显示, 再点收起. 离开页面后又是模糊的. 模糊时下面垫的是假字, 不是真的信息. 还没有时点了才去查 */
function Who(props: { heading: string; note?: string; p?: Person; ask?: () => Promise<boolean> }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [why, setWhy] = useState('')
  const show = open && !!props.p, p = show ? props.p! : { name: '收货人', tel: '13800000000', address: '某某省某某市某某区某某街道某某小区 1 号楼 1 单元 101' }
  async function tap() {
    if (props.p) return setOpen(!open)
    if (busy || !props.ask) return
    setBusy(true)
    setWhy('')
    try { if (await props.ask()) setOpen(true); else setWhy('平台没给') } catch (e) { setWhy((e as Error).message) }
    setBusy(false)
  }
  return (
    <Panel title={props.heading} note={props.note}>
      <Button buttonStyle="plain" action={() => { tap() }}>
        <HStack spacing={12} contentShape="rect">
          <VStack alignment="leading" spacing={6} frame={{ maxWidth: 'infinity', alignment: 'leading' }} blur={show ? 0 : 7} accessibilityHidden={!show}>
            {p.name || p.tel ? <HStack spacing={10}><Text font={15} fontWeight="semibold">{p.name}</Text><Text font={14} foregroundStyle="secondaryLabel">{p.tel}</Text></HStack> : null}
            {p.address ? <Text font={14} foregroundStyle="secondaryLabel" fixedSize={{ horizontal: false, vertical: true }}>{p.address}</Text> : null}
          </VStack>
          {show ? null : <Text font={13} foregroundStyle="secondaryLabel">{busy ? '正在查…' : why || '点一下查看'}</Text>}
          {busy ? <ProgressView /> : <Image systemName={show ? 'eye' : 'eye.slash'} font={15} foregroundStyle="tertiaryLabel" />}
        </HStack>
      </Button>
    </Panel>
  )
}

export function OrderPage(props: { detail: Detail }) {
  const { x, key, title, trade } = props.detail, bill = key.startsWith('bill:'), shop = !bill && !trade && x.shop !== 'dy' ? x.shop as ShopId : null, name = shop ? SHOPS[shop].name : trade ? '淘宝' : bill ? x.company : '抖音商城'
  const [data, setData] = useState<OrderInfo | null>(seenOrder(key))
  const [error, setError] = useState<ParcelError | null>(null)
  const [copied, setCopied] = useState(false)
  async function load(force = false) {
    setError(null)
    try { setData(await loadDetail(props.detail, force)) } catch (e) { setError(toError(e)) }
  }
  useEffect(() => { load() }, [])
  async function ask() {
    const to = await loadTo(props.detail)
    if (to) setData(d => d && { ...d, to })
    return !!to
  }
  // 详情没到时先显示列表里就有的
  const info = data ?? briefOrder(x), goods = info?.goods.length ? info.goods : [{ name: x.title, pic: x.pic }], no = info?.rows.find(([k]) => /订单(编号|号)/.test(k))?.[1]
  return (
    <Page title={title} reload={() => load(true)}>
      <Panel title={info?.shop || name}>{goods.map((g, i) => <Line key={String(i)} x={g} />)}</Panel>
      {data?.note ? <Card inner={18}><Text font={14} foregroundStyle="secondaryLabel" fixedSize={{ horizontal: false, vertical: true }}>{data.note}</Text></Card> : null}
      {data?.failed && data.failed.kind !== 'net' ? <Trouble error={data.failed} retry={() => { load(true) }} /> : data?.part ? <Card inner={18}><HStack><Text font={14} foregroundStyle="secondaryLabel">{`淘宝订单这次没读到，先看运单的。${data.part}`}</Text><Spacer /><Button title="再试一次" action={() => { load(true) }} /></HStack></Card> : null}
      {error?.kind === 'net' && info ? <Card inner={18}><HStack><Text font={14} foregroundStyle="secondaryLabel">价格明细这次没读到</Text><Spacer /><Button title="再试一次" action={() => { load() }} /></HStack></Card>
        : error ? <Trouble name={name} error={error} onLogin={x.shop && !trade ? () => { (x.shop === 'sf' ? openSfInPage() : x.shop === 'dy' ? openDyInPage() : openInPage(x.shop as ShopId, '看到订单后点右上角')).then(() => load(), e => setError(toError(e))) } : undefined} onVerify={shop ? () => openInPage(shop, '好了点右上角', orderPage(x)) : undefined} retry={() => load()} /> : data ? null : <Card inner={18}><HStack spacing={10}><ProgressView /><Text font={14} foregroundStyle="secondaryLabel">{info ? '正在读价格明细…' : `正在问${name}…`}</Text></HStack></Card>}
      {info?.prices.length ? <Group title="价格" inset={14}>{info.prices.map(([k, v], i) => <KV key={String(i)} k={k} v={v} />)}</Group> : null}
      {info?.from ? <Who heading="寄件人" p={info.from} /> : null}
      {info?.to || (data && canAskTo(props.detail, data)) ? <Who heading={bill ? '收件人' : '收货信息'} note="只在这里显示，不保存。" p={info?.to} ask={ask} /> : null}
      {info?.rows.length ? <Group title={bill ? '运单' : '订单'} inset={14}>{info.rows.map(([k, v], i) => <KV key={String(i)} k={k} v={v} />)}</Group> : null}
      {no ? <Soft icon={copied ? 'checkmark' : 'doc.on.doc'} name={copied ? '已复制' : '复制订单编号'} full act={() => { copy(no); setCopied(true) }} /> : null}
    </Page>
  )
}
