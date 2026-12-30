// 物流详情. 有路线才有地图, 派送时才有快递员, 没有的不占地方
import { Annotation, Button, Circle, HStack, Image, Map, MapPolyline, Marker, Menu, Navigation, NavigationLink, ProgressView, Rectangle, ScrollView, Spacer, Text, VStack, ZStack, useEffect, useRef, useState } from 'scripting'
import { BRANDS } from '../accounts'
import { FONT, GAP, MOTION } from '../design'
import { changed as tell, toError } from '../feed'
import type { Source } from '../feed'
import { refreshWidgetDataCacheFromStore } from '../dataStore'
import { ACCENT, Backdrop, Card, Chevron, Fit, Fix, Rule, SIDE, Soft, Title } from '../kit'
import { allItems, follow, fromTrace, keyOf, markOf, noTrace, setMark, stage, stay, timeMs } from '../parcels'
import type { Item } from '../parcels'
import { personOf } from '../people'
import { briefOrder, detailOf, hasOrder, loadOrder, seenOrder } from '../order'
import { sketchOf } from '../roads'
import { around, citiesOf, regionOf } from '../route'
import { dyParcels, dyTrace } from '../douyin'
import { stationOf } from '../stations'
import { sfKeep, sfMan, sfParcels, sfTrace, sfTrack } from '../sf'
import { SHOP_IDS, catchUp, hide, jdMan, jdMore, jdPhoto, keepOpened, orderPage, pickCode, seenTrace, shopParcels, shopTrace, stationIn, stationsRead } from '../shops'
import { isStore } from '../stores'
import { UNSENT, delivering, loadTrace, manIn, postOf } from '../taobao'
import type { Lock, Pack, Parcel, ParcelError, Step, Trace, Track } from '../taobao'
import { OrderPage } from './OrderPage'
import { dayOf, guessOf, momentOf, openNow, plain } from '../words'
import { whereOf } from '../tiles'
import { CodeBox } from './CodeBox'
import { Picture, Progress, copy, putBack, showCodes, take, writeNote } from './Looks'
import { openInPage } from './Official'
import { openSignIn } from './SiteLogin'
import { Trouble } from './Trouble'
import { unlock } from './Unlock'
import { callUp, goTo } from './go'

const LIFT = 300          // 地图往屏幕上边外多画的一截, 下拉时露出来的是地图, 不是空白
/** 平台给的真实路线, 或者按城市查的示意路线. 灰线是还没走的. 页面推完再画地图, 不然推的时候会卡.
 * 示意路线把现在这站放正中, 派送和签收了的只看这个城市 */
function Road(props: { track: Track; low: boolean; at?: '派送中' | '已签收' }) {
  const { path, ahead, here, live, sketch } = props.track, cities = sketch?.cities ?? [], now = cities.findIndex(c => c === here), stop = cities[now]?.name, state = live ? undefined : props.at, line = { lineWidth: 5, lineCap: 'round', lineJoin: 'round' } as const, tall = (props.low ? 300 : 400) + LIFT
  // 有实时位置时只看现在到终点这一段, 不然离得太远看不清
  const seen = live && ahead.length ? [here, ...ahead] : [...path, ...ahead, here]
  const region = sketch ? around(here, [cities[now - 1], cities[now + 1]].filter(Boolean), !!state) : regionOf(seen, 0.02)
  const [ready, setReady] = useState(false)
  useEffect(() => { const t = setTimeout(() => withAnimation(MOTION.fade(), () => setReady(true)), 450); return () => clearTimeout(t) }, [])
  if (!ready) return <Rectangle fill="secondarySystemBackground" frame={{ height: tall }} padding={{ top: -LIFT }} />
  return (
    <Map key={`${here.latitude},${here.longitude},${!!sketch && !!state}`} transition={Transition.opacity()} initialCameraPosition={MapCameraPosition.region(region)} mapStyle={{ style: 'standard', elevation: 'flat' }} safeAreaPadding={{ top: LIFT, bottom: 44 }} frame={{ height: tall }} padding={{ top: -LIFT }}>
      {ahead.length > 1 ? <MapPolyline coordinates={ahead} strokeColor="systemGray" strokeStyle={line} /> : null}
      {[path, ...(sketch?.roads ?? [])].map((p, i) => p.length > 1 ? <MapPolyline key={`road${i}`} coordinates={p} strokeColor={ACCENT} strokeStyle={line} /> : null)}
      {cities.map((c, i) => c.name === stop ? null : <Annotation key={`city${i}`} title={c.name} coordinate={{ latitude: c.latitude, longitude: c.longitude }}><Circle fill="white" frame={{ width: 11, height: 11 }} overlay={<Circle stroke={{ shapeStyle: 'systemGray', strokeStyle: { lineWidth: 3 } }} />} /></Annotation>)}
      <Marker title={state ?? (live ? '现在在这' : stop ? `最近到${stop}` : '最近到这')} coordinate={here} systemImage={state === '已签收' ? 'checkmark' : 'truck.box.fill'} tint={state === '已签收' ? 'systemGreen' : ACCENT} />
    </Map>
  )
}

type Turning = { pull: boolean; read: boolean; draw: (on: boolean) => void }
/** 有地图时系统的刷新圈被地图挡住, 自己在地图上画一个. 单独一块, 出现和消失时不用重画整页 */
function Turn(props: { turning: Turning }) {
  const [on, setOn] = useState(false)
  props.turning.draw = now => { if (now !== on) withAnimation(MOTION.fade(), () => setOn(now)) }
  return on ? <ProgressView frame={{ width: 40, height: 40 }} background={{ style: 'regularMaterial', shape: 'circle' }} padding={{ top: 8 }} transition={Transition.scale(0.5).combined(Transition.opacity())} accessibilityLabel="正在更新" /> : null
}

/** 快递员: 照片、评分、手上还剩几件. 签收以后也显示 */
function Courier(props: { name?: string; face?: string; stars?: number; left?: number; tel?: string; sign?: string }) {
  // 顺丰给的可能是图片本身, 不是网址
  const { name, face, stars, left } = props, photo = face?.startsWith('data:') ? UIImage.fromBase64String(face.slice(5)) : null, sub = [stars && `${stars} 星`, left && `手上还有 ${left} 件`].filter(Boolean).join(' · ')
  return (
    <Card>
      <HStack spacing={12}>
        {photo ? <Image image={photo} resizable scaleToFill frame={{ width: 46, height: 46 }} clipShape="circle" /> : face && !face.startsWith('data:') ? <Image imageUrl={face} resizable scaleToFill frame={{ width: 46, height: 46 }} clipShape="circle" /> : <Image systemName="person.crop.circle.fill" resizable scaleToFit foregroundStyle="tertiaryLabel" frame={{ width: 46, height: 46 }} />}
        <VStack alignment="leading" spacing={2}>
          <Text font={FONT.title} fontWeight="semibold" lineLimit={1}>{name || '快递员'}</Text>
          {sub ? <Text font={FONT.label} foregroundStyle="secondaryLabel" lineLimit={1}>{sub}</Text> : null}
        </VStack>
        <Spacer minLength={0} />
        {props.sign ? <Sign code={props.sign} /> : null}
        {props.tel ? <Button buttonStyle="plain" action={() => callUp(props.tel!)} accessibilityLabel="打给快递员"><Image systemName="phone.fill" font={19} foregroundStyle="white" frame={{ width: 46, height: 46 }} background={<Circle fill="systemGreen" />} contentShape="circle" /></Button> : null}
      </HStack>
    </Card>
  )
}
const Sign = (props: { code: string }) => <VStack spacing={0}><Text font={FONT.tag} foregroundStyle="secondaryLabel">签收码</Text><Text font={24} fontWeight="bold" fontDesign="rounded">{props.code}</Text></VStack>

/** 一行小图加文字, 商品和包裹清单用 */
function Piece(props: { name: string; sub?: string; pic?: string }) {
  return (
    <HStack spacing={12} alignment="top" padding={{ horizontal: 14, vertical: 11 }} contentShape="rect">
      {props.pic ? <Image imageUrl={props.pic} resizable scaleToFill frame={{ width: 48, height: 48 }} clipShape={{ type: 'rect', cornerRadius: 12, style: 'continuous' }} /> : null}
      <VStack alignment="leading" spacing={3} frame={{ maxWidth: 'infinity', alignment: 'leading' }}>
        <Text font={FONT.text} fontWeight="medium" lineLimit={2} multilineTextAlignment="leading">{props.name}</Text>
        {props.sub ? <Text font={FONT.label} foregroundStyle="secondaryLabel" lineLimit={3} multilineTextAlignment="leading">{props.sub}</Text> : null}
      </VStack>
    </HStack>
  )
}

/** 照片放大看, 点一下关掉 */
function Photo(props: { url: string }) {
  const dismiss = Navigation.useDismiss()
  return <VStack frame={{ maxWidth: 'infinity', maxHeight: 'infinity' }} background="black" contentShape="rect" onTapGesture={dismiss}><Image imageUrl={props.url} resizable scaleToFit /></VStack>
}
const look = (url: string) => { Navigation.present({ element: <Photo url={url} />, modalPresentationStyle: 'fullScreen' }) }

/** 时间线. 先只列换了状态的几条, 点了看全部 */
function Steps(props: { steps: Step[] }) {
  const all = props.steps, [more, setMore] = useState(false), keys = all.filter((s, i) => !i || s.pics || (s.status && s.status !== all[i - 1].status)), list = more ? all : keys.length > 1 ? keys : all.slice(0, 5)
  return (
    <Card inner={18}>
      {list.map((s, i) => (
        <HStack key={`${s.time}${s.text}`} alignment="top" spacing={14}>
          <VStack spacing={4} padding={{ top: 5 }} frame={{ width: 12, maxHeight: 'infinity' }}>
            <Circle fill={i ? 'tertiaryLabel' : ACCENT} frame={{ width: i ? 8 : 12, height: i ? 8 : 12 }} />
            {i < list.length - 1 ? <Rectangle fill="separator" frame={{ width: 1.5, maxHeight: 'infinity' }} /> : null}
          </VStack>
          <VStack alignment="leading" spacing={3} padding={{ bottom: i < list.length - 1 ? 18 : 0 }} frame={{ maxWidth: 'infinity', alignment: 'leading' }}>
            <HStack spacing={8}>{s.status && s.status !== list[i - 1]?.status ? <Text font={FONT.text} fontWeight="semibold" foregroundStyle={i ? 'label' : ACCENT}>{s.status}</Text> : null}<Text font={FONT.note} foregroundStyle="secondaryLabel">{momentOf(s.time)}</Text></HStack>
            <Text font={FONT.text} foregroundStyle={i ? 'secondaryLabel' : 'label'} fixedSize={{ horizontal: false, vertical: true }}>{s.text}</Text>
            {s.pics ? [0, 3, 6].filter(n => n < s.pics!.length).map(n => <HStack key={String(n)} spacing={8} padding={{ top: 4 }}>{s.pics!.slice(n, n + 3).map(url => <Button key={url} buttonStyle="plain" action={() => look(url)}><Image imageUrl={url} resizable scaleToFill frame={{ width: 76, height: 76 }} contentShape="rect" clipShape={{ type: 'rect', cornerRadius: 14, style: 'continuous' }} /></Button>)}</HStack>) : null}
          </VStack>
        </HStack>
      ))}
      {all.length > list.length || more ? <Button key="more" buttonStyle="plain" action={() => withAnimation(MOTION.move(), () => setMore(!more))}><HStack spacing={4} padding={{ top: 16 }} frame={{ maxWidth: 'infinity' }} contentShape="rect"><Text font={FONT.text} fontWeight="medium" foregroundStyle={ACCENT}>{more ? '收起' : `看全部 ${all.length} 条`}</Text><Image systemName="chevron.down" font={12} fontWeight="bold" foregroundStyle={ACCENT} rotationEffect={more ? 180 : 0} /></HStack></Button> : null}
    </Card>
  )
}
/** 一行信息: 左边是什么, 中间内容, 右边一个小图标 */
function Fact(props: { name: string; text: string; icon?: string; act?: () => void }) {
  const row = (
    <HStack spacing={12} padding={{ horizontal: 14, vertical: 12 }} frame={{ minHeight: 48 }} contentShape="rect">
      <Text font={FONT.text} foregroundStyle="secondaryLabel" frame={{ width: 64, alignment: 'leading' }}>{props.name}</Text>
      <Text font={FONT.text} fontWeight="medium" lineLimit={3} multilineTextAlignment="leading">{props.text}</Text><Spacer minLength={0} />
      {props.icon ? <Image systemName={props.icon} font={15} fontWeight="medium" foregroundStyle={ACCENT} contentTransition="symbolEffectReplace" /> : null}
    </HStack>
  )
  return props.act ? <Button buttonStyle="plain" action={props.act}>{row}</Button> : row
}
/** 几块东西放一张卡, 中间加线. 没有的跳过 */
const Stack = (props: { all: any[] }) => <Card inner={0}>{props.all.filter(Boolean).flatMap((v, i) => i ? [<Rule key={`rule${i}`} left={14} />, v] : [v])}</Card>

/** 没记在自己顺丰账号下的件: 填手机号后四位, 填满就查 */
function Tail(props: { bad: boolean; ask: (tail: string) => Promise<void> }) {
  const [code, setCode] = useState(''), [asking, setAsking] = useState(false), bad = props.bad && !code
  const type = async (v: string) => {
    if (asking) return
    setCode(v)
    if (v.length < 4) return
    setAsking(true)
    await props.ask(v)
    setCode('')
    setAsking(false)
  }
  return (
    <Card inner={22}>
      <VStack spacing={18} frame={{ maxWidth: 'infinity' }}>
        <VStack spacing={6}>
          <Text font={FONT.big} fontWeight="bold">手机号后四位</Text>
          <Text font={FONT.text} foregroundStyle="secondaryLabel" multilineTextAlignment="center" fixedSize={{ horizontal: false, vertical: true }}>收件人或寄件人的都行，顺丰对上了才给物流</Text>
        </VStack>
        <VStack frame={{ maxWidth: 264 }}><CodeBox name="手机号后四位" len={4} value={code} onChanged={type} bad={bad} /></VStack>
        {asking ? <HStack spacing={8} frame={{ minHeight: 34 }}><ProgressView controlSize="small" /><Text font={FONT.label} foregroundStyle="secondaryLabel">正在查…</Text></HStack>
          : <Text font={FONT.label} foregroundStyle={bad ? 'systemRed' : 'secondaryLabel'} multilineTextAlignment="center" fixedSize={{ horizontal: false, vertical: true }} frame={{ minHeight: 34 }}>{bad ? '没对上，换另一方的号码再试' : '网购的件可能要填平台给的隐私号后四位'}</Text>}
      </VStack>
    </Card>
  )
}

/** id 是 keyOf 的编号; 手动查单号时就是运单号 */
export function TracePage(props: { id: string; item?: Item }) {
  const id = props.id
  const find = () => { const all = allItems([]); return all.find(x => keyOf(x) === id) ?? all.find(x => x.keys?.includes(id)) }
  const [x, setX] = useState<Item | undefined>(() => props.item ?? find())
  const [data, setData] = useState<Trace | null>(() => { const y = props.item ?? find(); return y ? seenTrace(y) : null })
  const [error, setError] = useState<ParcelError | null>(null)
  const [busy, setBusy] = useState(true)          // 先显示着上次的, 新的还在读
  const [copied, setCopied] = useState(false)
  const [opening, setOpening] = useState(false)
  const [pack, setPack] = useState<number | null>(null)
  const [sketch, setSketch] = useState<Track>()
  const [road, setRoad] = useState<'reading' | 'failed' | null>(null)
  const [mark, setLocal] = useState(() => markOf(id))
  const sf4 = useRef<{ tail?: string }>({ tail: mark.tail }).current          // 查别人的顺丰件用的手机号后四位
  const shop = SHOP_IDS.find(s => x?.order && s === x.shop) ?? null, no = x ? x.no : id, dy = x?.shop === 'dy'

  const bought = () => [...shopParcels(), ...dyParcels()]
  /** 在京东、拼多多、抖音、官方商城里的那一条. 合并成菜鸟、顺丰的也找得到 */
  const ownOf = () => shop || dy ? x : no ? bought().find(p => p.no === no) : undefined

  async function load(force = false) {
    setError(null)
    if (x?.shop === 'fc') { if (no) await loadTrace(no, force).then(setData, () => { /* 丰巢的编号不一定是运单号, 查不到就只看取件 */ }); return }
    // 菜鸟里也有的件会合并成菜鸟那条, 也要用京东、拼多多的地图
    const own = ownOf()
    if (x && !own && !no) return setData({ company: x.company, group: x.group, status: x.status, steps: [] })          // 淘宝没发货的
    // 官方商城发顺丰的, 顺丰里也有就直接问顺丰
    async function ofShop(p: Parcel): Promise<Trace> {
      if (p.shop === 'dy') return dyTrace(p, force)
      const inSf = (code: string) => isStore(p.shop) && code ? sfParcels().find(q => q.no === code) : undefined
      let sf = inSf(p.no)
      if (sf) return sfTrace(sf, force)
      const t = await shopTrace(p, force)
      sf = t.steps.length ? undefined : inSf(shopParcels().find(q => q.order === p.order)?.no ?? '')
      return sf ? sfTrace(sf, force) : t
    }
    // 京东的订单信息要读几秒, 和物流一起开始读, 点进去就有
    if (own?.shop === 'jd' && hasOrder(own)) loadOrder(own).catch(() => { /* 点进去时会再读 */ })
    try {
      const ask = (now: boolean) => own ? ofShop(own) : x?.shop === 'sf' ? sfTrace(x, now) : noTrace(no, now, sf4.tail)
      let got = await ask(force)
      // 十几分钟内查过的会直接拿来用, 列表里已经有更新的就真的再问一次
      if (!own && !force && x?.last && (x.time ? catchUp(got, x) !== got : x.group === 'moving' && !got.steps.some(p => hide(p.text) === hide(x.last!)))) got = await ask(true).catch(() => got)
      const t = catchUp(got, find())
      if (t.lock === 'wrong') sf4.tail = undefined          // 下拉时别拿错的再问
      const mine = !!t.steps.length && markOf(id).follow && !markOf(id).picked          // 自己标了已收到的不存, 不然放不回来
      if (mine) setMark(id, { seen: fromTrace(no, t), ...(sf4.tail ? { tail: sf4.tail } : {}) })
      // 京东只给了没走的那条时, 更全的路线和快递员位置可能后到, 先不换
      const thin = t.track && !t.track.live && t.track.path.length < 2 ? t.track : undefined
      // 这次没查到的, 原来显示的留着. 路线后到, 先留着原来的, 不然地图会没了又出来
      setData(old => ({ ...t, ...(t.steps.length ? {} : old?.steps.length ? old : {}), track: thin ? old?.track ?? thin : t.track ?? old?.track }))
      let man = false
      const kept = [!own && keepOpened(no, t), sfKeep(no, t.steps)].some(Boolean)
      if (own || mine || kept) changed()
      // 时间线先显示, 要在后台打开官网才有的后到
      const more = own?.shop === 'jd' ? jdMore(own).then(m => { if (m) { setData(d => d && { ...d, ...m, track: man ? d.track : m.track ?? d.track }); changed() } return m?.track }) : undefined
      // 商城的运单号可能是刚查到的
      const code = (own && bought().find(q => q.order === own.order && !own.part)?.no) || no, inSf = sfParcels().some(q => q.no === code)
      if (t.group !== 'moving' || (t.steps.length && stage({ group: t.group, status: t.status, last: t.steps[0].text }) === 4)) (inSf ? sfMan(code) : jdMan(code)).then(m => { if (m) setData(d => d && { ...d, ...m }) }).catch(e => console.error(e))
      // 物流里没写电话时, 看菜鸟有没有单独给
      if (no && !t.post && !t.tel && t.steps.length) postOf(no).then(post => { if (post) setData(d => d && { ...d, post }) }).catch(e => console.error(e))
      /** 这次没再给的实时位置不能接着写「现在在这」, 路线可以留着 */
      const still = (old?: Track) => old?.live ? undefined : old
      // 官方没给路线的才画示意路线, 官方的后到也会换成官方的. 待取的不画
      const guess = () => { if (t.group !== 'pickup' && x?.group !== 'pickup') sketchOf(t.steps).then(setSketch).catch(e => console.error(e)) }
      if (!t.track && inSf) { setRoad('reading'); sfTrack(code, t.group === 'done', force).then(track => { if (!man) setData(d => d && { ...d, track: track ?? still(d.track) }); if (!track) guess(); setRoad(null) }).catch(e => { console.error(e); setRoad('failed'); guess() }) }
      // 京东快递的签收照片, 签收那条已经有照片的不用
      if (t.group === 'done' && t.steps.length && !t.steps[0].pics) jdPhoto(code).then(url => { if (url) setData(d => d && { ...d, steps: d.steps.map((p, i) => i ? p : { ...p, pics: [url] }) }) }).catch(e => console.error(e))
      // 派送中的再问一次快递员到哪了. 平台已经给了实时位置的不用
      if (no && !t.track?.live && t.group === 'moving' && t.steps.length && stage({ group: t.group, status: t.status, last: t.steps[0].text }) === 4) {
        const d = await delivering(no).catch(() => null)
        man = !!d?.man
        if (d?.left || d?.man) setData(old => old && { ...old, left: d.left, track: d.man ? { path: old.track?.path ?? [], ahead: [], here: d.man, live: true, note: d.seenAt && `${d.seenAt.slice(5, 16)} 的位置` } : old.track })
      }
      // 地图慢的话让它自己读, 下拉不用等它
      Promise.resolve(more).then(line => { if (line || man) return; if (thin) setData(d => d && { ...d, track: thin }); else if (!t.track && !inSf) { setData(d => d && { ...d, track: still(d.track) }); guess() } }).catch(e => setError(toError(e)))
    } catch (e) { setError(toError(e)) }
  }
  const turning = useRef<Turning>({ pull: false, read: false, draw: () => {} }).current
  const turn = (now: Partial<Turning>) => { Object.assign(turning, now); turning.draw(turning.pull || turning.read) }
  const again = (force = false) => { setBusy(true); return load(force).finally(() => setBusy(false)) }
  useEffect(() => { again() }, [])
  async function openPack(i: number, p: Pack) {
    if (pack === i) return setPack(null)
    if (!p.steps) {
      try {
        const { steps } = await loadTrace(p.no!)
        if (!steps.length) { await Dialog.alert({ title: '还没有物流', message: '这个包裹还没查到物流，晚点再看。' }); return }
        setData(d => d && { ...d, packages: d.packages?.map((q, k) => k === i ? { ...q, steps } : q) })
      } catch (e) { await Dialog.alert({ title: '没查到', message: (e as Error).message }); return }
    }
    setPack(i)
  }

  async function changed() {
    setLocal(markOf(id))
    setX(old => {
      const now = find()
      return now ? { ...now, code: now.code ?? old?.code, sms: now.sms ?? old?.sms } : old?.from === 'follow' ? undefined : old    // 取件码可能是短信补上的
    })
    await refreshWidgetDataCacheFromStore()
    await tell()
  }
  const editNote = async () => { await writeNote(id, mark.note); changed() }

  /** 平台没给取件码时自己填. 短信里同一个码的会归到这件 */
  async function typeCode() {
    const text = await Dialog.prompt({ title: '填取件码', message: '照取件短信或驿站告诉你的填', defaultValue: mark.typed?.code ?? '', placeholder: '例如 5-2-3018', cancelLabel: '取消', confirmLabel: '保存' })
    if (text === null) return
    const code = text.trim().toUpperCase()
    if (code && !/^[A-Z0-9-]{3,20}$/.test(code)) return void Dialog.alert({ title: '取件码不对', message: '只能有字母、数字和短横线，3 到 20 位。' })
    setMark(id, { typed: code ? { code, t: Date.now() } : undefined })
    // 清掉时, 页面上留着的那个也要去掉
    if (!code) setX(old => old && { ...old, code: undefined })
    changed()
  }

  async function open() {
    setOpening(true)
    const done = await unlock(x!)
    setOpening(false)
    if (done) changed()
  }

  // 查到的新物流比列表里的准; 列表说已经到站、自己标了已取的除外
  const newer = !!data?.steps.length && !x?.picked && !(x?.group === 'pickup' && data.group === 'moving') && !(x?.group === 'done' && data.group !== 'done') && !(x?.group === 'moving' && UNSENT.test(data.status) && !UNSENT.test(x.status))
  const now = newer ? { group: data.group, status: data.status, last: data.steps[0].text } : x, eta = now?.group === 'moving' ? data?.eta ?? x?.eta : undefined
  const due = x && stay(x), phone = data?.phone
  // 平台没单独给快递员时, 用物流文字里写的. 揽件的那个不算
  const said = data?.steps.find(s => s.tel && !/揽收|已揽|揽件|已收件|上门收件/.test(s.text)), man = data?.tel ?? x?.box?.courier ?? said?.tel ?? data?.post, who = data?.courier ?? (data?.tel ? undefined : manIn(said?.text ?? ''))
  // 平台没单独给驿站时, 用官方的取件点或物流文字里写的
  const stop = x?.station ?? data?.spot?.name ?? data?.steps.map(p => stationIn(p.text)).find(Boolean), place = stop ? stationOf(stop) : undefined, tel = place?.tel || x?.tel || data?.spot?.tel, hours = place?.hours || x?.hours
  const waiting = !!x && now?.group === 'pickup', detail = detailOf(x, ownOf()), spot = data?.spot, code = x?.code ?? (waiting && x?.group !== 'pickup' && data ? pickCode(data.steps[0]?.text ?? '') : undefined), shown = x && { ...x, code }
  const used = now?.group === 'done' ? x?.code ?? x?.oldCode : undefined, goods = x?.goods ?? ownOf()?.brief?.goods
  const packs = data?.packages, list = (pack !== null && packs?.[pack]?.steps) || data?.steps || []
  // 顺丰没给物流的, 说明为什么. 刚输的单号什么都还没有, 只显示这一张
  const lock: Lock | undefined = list.length ? undefined : data?.lock, bare = !!lock && !x
  const why = lock === 'need' || lock === 'wrong' ? <Tail bad={lock === 'wrong'} ask={tail => { sf4.tail = tail; return again(true) }} />
    : lock === 'login' ? <Fix title="顺丰没登录" sub="顺丰的单号要登录顺丰才能查" button="去登录" act={() => { back(() => openSignIn('sf'))() }} />
      : lock ? <Fix title="查得太频繁了" sub="顺丰让过一会儿再查" button="再试一次" act={() => { again(true) }} /> : null
  const back = (work: () => Promise<void>) => async () => { try { await work(); await again(true) } catch (e) { setError(toError(e)) } }
  const pick = waiting && !!x, done = now?.group === 'done', where = now?.group === 'moving' ? whereOf({ no: no ?? '', company: data?.company ?? '', title: '', from: 'account', ...x, ...now, ...(data ? { steps: data.steps } : {}) }) : undefined, shop_ = openNow(hours ?? spot?.hours), track = pick ? undefined : data?.track ?? sketch, state = now?.status || x?.status || data?.status || (error || !busy ? '没查到' : '查询中…')
  const at = done ? x?.pickedAt ?? timeMs(newer ? data!.steps[0].time : x?.time) : undefined, stopName = place?.name || spot?.name || '', address = place?.address || x?.address || spot?.address
  const title = x ? plain(x.title) : no ? `尾号 ${no.slice(-4)}` : '', info = detail && (seenOrder(detail.key) ?? briefOrder(detail.x)), first = info?.goods[0], paid = info?.prices.find(([k]) => /实付|合计|总/.test(k))?.[1] ?? first?.price
  const big = pick ? code || '没给取件码' : done ? at ? `${dayOf(at)}${x?.picked ? x.code ? '取走' : '收到' : /签收/.test(state) ? '签收' : ''}` : state : where?.head ?? state
  const small = pick ? [stopName, due && (due.days ? `放了 ${due.days} 天` : '今天到站'), shop_?.text].filter(Boolean).join(' · ') : done ? stopName || data?.company || x?.company || '' : [where && where.place !== where.head && where.place !== state && where.place, data?.guess || guessOf(eta), track?.live && track.distance].filter(Boolean).join(' · ')
  const goThere = place || spot?.at || spot?.address ? () => goTo({ name: stopName, address: address, at: place?.at ?? spot?.at }) : undefined
  const takeIt = async () => { await take([shown!]); await changed() }, show = () => { showCodes(stopName || x!.company, [shown!], takeIt) }
  const share = [title, state, no && `${data?.company ?? x?.company ?? ''} ${no}`, pick && code && `取件码 ${code}`, pick && stopName, pick && address].filter(Boolean).join('\n')
  // 没有官方路线时只写经过哪些城市, 不拿连线冒充路线
  const cities = citiesOf(data?.steps ?? []).map(c => c.name.replace(/市$/, ''))
  // 合并到菜鸟那条里的, 也可能是抖音没问成
  const fromDy = dy || (!shop && !!error && /^抖音/.test(error.message))
  const body = (
    <Fit><VStack alignment="leading" spacing={GAP} padding={{ horizontal: SIDE, top: 6, bottom: 30 }}>
      {bare ? why : <Card inner={18}>
        <VStack alignment="leading" spacing={16}>
          <HStack spacing={12}>
            <VStack alignment="leading" spacing={3}>
              {big === state ? null : <Text font={FONT.label} fontWeight="semibold" foregroundStyle={done ? 'systemGreen' : ACCENT}>{state}</Text>}
              <Text font={pick && code ? 44 : 28} fontWeight="bold" fontDesign="rounded" lineLimit={1} minScaleFactor={0.5}>{big}</Text>
              {small ? <Text font={FONT.label} foregroundStyle={pick && due && due.days > 1 ? due.color : 'secondaryLabel'} lineLimit={2} fixedSize={{ horizontal: false, vertical: true }}>{small}</Text> : null}
            </VStack>
            <Spacer minLength={0} />
            <Picture item={x} size={60} />
          </HStack>
          {now?.group === 'moving' && now.status ? <Progress item={now} /> : null}
          {track ? <Text font={FONT.note} foregroundStyle="secondaryLabel">{track.live ? [track.note, '下拉更新位置'].filter(Boolean).join(' · ') : track.note ?? '平台给出的路线'}</Text> : road === 'reading' ? <Text font={FONT.note} foregroundStyle="secondaryLabel">正在读官方路线…</Text> : road === 'failed' ? <Text font={FONT.note} foregroundStyle="secondaryLabel">官方路线这次没读到，下拉可以再试</Text> : !pick && cities.length > 1 ? <Text font={FONT.note} foregroundStyle="secondaryLabel" lineLimit={2}>{cities.join(' → ')}</Text> : null}
          {pick && !code ? <Text font={FONT.label} foregroundStyle="secondaryLabel" fixedSize={{ horizontal: false, vertical: true }}>{x.shop === 'pdd' ? (stationsRead() ? '拼多多没给这件的取件码。收件号码要先在「我的 → 家人和代取」里绑定。' : '这次没读到拼多多的驿站页，回到包裹页下拉再试一次。') : `${x.shop ? '平台' : '淘宝'}没有返回这件的取件码，看一下取件短信。`}</Text> : null}
          {pick && x.box?.fee ? <Text font={FONT.label} foregroundStyle="systemOrange">有保管费，先在丰巢 App 里付</Text> : null}
          {pick ? <HStack spacing={8}>
            {x.box && !x.box.fee ? <Soft icon="lock.open.fill" name={opening ? '正在打开…' : '远程打开柜门'} full main disabled={opening} act={open} /> : null}
            {code ? <Soft icon="arrow.up.left.and.arrow.down.right" name="出示给店员" full={!x.box || !!x.box.fee} main={!x.box || !!x.box.fee} act={show} /> : <Soft icon="square.and.pencil" name="填取件码" full main act={typeCode} />}
            {goThere ? <Soft icon="location.fill" name="导航" act={goThere} /> : null}
            {tel ? <Soft icon="phone.fill" name="打给驿站" act={() => callUp(tel)} /> : null}
          </HStack> : null}
          {!done && data?.signPic ? <Soft icon="qrcode" name="看签收码图片" full act={() => look(data.signPic!)} /> : null}
        </VStack>
      </Card>}
      {who || man || data?.left || data?.face ? <Courier name={who} face={data?.face} stars={data?.stars} left={now?.group === 'moving' ? data?.left : undefined} tel={man} sign={done ? undefined : data?.sign} /> : !done && data?.sign ? <Card><HStack><Text font={FONT.text} foregroundStyle="secondaryLabel">收到货再告诉快递员</Text><Spacer /><Sign code={data.sign} /></HStack></Card> : null}
      {pick && (address || spot?.text || x.sms || x.box?.spot) ? <Stack all={[
        address ? <Fact key="address" name="地址" text={address} icon={goThere ? 'location' : undefined} act={goThere} /> : null,
        x.box?.spot ? <Fact key="spot" name="格口" text={x.box.spot} /> : null,
        spot?.text ? <Fact key="text" name="说明" text={spot.text} /> : null,
        x.sms ? <Fact key="sms" name="短信" text={x.sms} /> : null,
      ]} /> : null}
      {error ? <Trouble name={fromDy ? '抖音' : shop || x?.shop === 'sf' ? x!.company : undefined} error={error} retry={() => again()}
        onLogin={shop ? back(() => openSignIn(shop)) : fromDy ? back(() => openSignIn('dy')) : x?.shop === 'sf' ? back(() => openSignIn('sf')) : undefined} onVerify={shop && x ? () => openInPage(shop, '好了点右上角', orderPage(x)) : undefined} /> : null}
      {packs ? <Title text={`分成 ${packs.length} 个包裹`} /> : null}
      {packs ? <Stack all={packs.map((p, i) => { const row = <Piece key={String(i)} name={p.name || `包裹 ${i + 1}`} sub={[p.status, p.text, (p.steps || p.no) && (pack === i ? '下面是这个包裹的物流' : '点一下看它的物流')].filter(Boolean).join('\n')} pic={p.pic} />; return p.steps || p.no ? <Button key={String(i)} buttonStyle="plain" action={() => { openPack(i, p) }}>{row}</Button> : row })} /> : null}
      {bare ? null : <HStack padding={{ horizontal: 4, top: 10 }} spacing={8}><Text font={FONT.big} fontWeight="bold" lineLimit={1}>{pack !== null && packs?.[pack]?.steps ? `${packs[pack].name || `包裹 ${pack + 1}`}的物流` : '物流动态'}</Text>{busy && data?.steps.length ? <ProgressView controlSize="mini" /> : null}<Spacer /><Text font={FONT.label} foregroundStyle="secondaryLabel" lineLimit={1}>{no ? data?.company ?? x?.company ?? '' : ''}</Text></HStack>}
      {list.length ? <Steps key={String(pack)} steps={list} /> : lock ? bare ? null : why : <Card inner={18}>{busy && !error ? <HStack spacing={10}><ProgressView /><Text font={FONT.text} foregroundStyle="secondaryLabel">正在读物流…</Text></HStack>
        : <Text font={FONT.text} foregroundStyle="secondaryLabel" fixedSize={{ horizontal: false, vertical: true }}>{x && now?.group === 'moving' && UNSENT.test(now.status) ? '还没发货，发货后这里会显示物流。' : shop || dy ? '平台还没有这件的物流，下拉再查一次。' : '还没有物流信息。可能还没揽收，也可能单号不对。'}</Text>}</Card>}
      <Title text={detail ? '订单' : '包裹'} more={info?.shop || (x && x.from !== 'follow' ? x.shop ? BRANDS[x.shop as Source].name : x.from === 'account' ? '淘宝和菜鸟' : '' : '')} />
      <Stack all={[
        detail ? <NavigationLink key="order" buttonStyle="plain" destination={<OrderPage detail={detail} />}>
          <HStack spacing={12} padding={14} contentShape="rect"><VStack alignment="leading" spacing={3}><Text font={FONT.text} fontWeight="medium" lineLimit={2} multilineTextAlignment="leading">{title || detail.title}</Text><Text font={FONT.label} foregroundStyle="secondaryLabel" lineLimit={1}>{[first?.spec, paid].filter(Boolean).join(' · ') || `看${detail.title}`}</Text></VStack><Spacer minLength={4} /><Chevron /></HStack>
        </NavigationLink> : x ? <Fact key="name" name="名称" text={title} /> : null,
        ...(goods && (x?.goods || goods.length > 1) ? goods.map((g: { name: string; pic?: string; spec?: string; num?: string }, i) => <Piece key={`g${i}`} name={g.name} sub={[g.spec, g.num].filter(Boolean).join(' · ') || undefined} pic={g.pic} />) : []),
        no ? <Fact key="no" name="运单号" text={no} icon={copied ? 'checkmark' : 'doc.on.doc'} act={() => { copy(no); setCopied(true) }} /> : null,
        personOf(x?.to) ? <Fact key="to" name="给谁的" text={personOf(x?.to)!} /> : null,
        done && stopName ? <Fact key="stop" name="取件点" text={[stopName, address].filter(Boolean).join('\n')} icon={goThere ? 'location' : undefined} act={goThere} /> : null,
        done && used ? <Fact key="used" name="取件码" text={`${used}（用过了）`} /> : null,
        mark.note ? <Fact key="note" name="备注" text={mark.note} icon="square.and.pencil" act={editNote} /> : null,
      ]} />
      {bare ? null : x && x.from !== 'account' && !mark.follow || !x ? <Soft icon="star" name="关注，一直更新它" full main={!x} disabled={!data?.steps.length} act={() => { if (data) { follow(no, data, sf4.tail); HapticFeedback.notificationSuccess(); changed() } }} /> : null}
      {x?.picked ? <Soft icon="arrow.uturn.backward" name="还没取，放回去" full act={async () => { await putBack(x); changed() }} /> : x && !done ? <Soft icon="checkmark" name={pick ? '已取走' : '已收到'} full act={takeIt} /> : null}
    </VStack></Fit>
  )
  return (
    <ZStack alignment="top" navigationTitle={track ? '' : x ? mark.note || title : '查单号'} navigationBarTitleDisplayMode="inline" toolbarVisibility="visible" toolbar={{ topBarTrailing: <Menu label={<Image systemName="ellipsis" />}>
      <Button title="写备注" systemImage="square.and.pencil" action={editNote} />
      {pick && code && mark.typed ? <Button title="改取件码" systemImage="number" action={typeCode} /> : null}
      {phone ? <Button title="联系快递客服" systemImage="headphones" action={() => callUp(phone)} /> : null}
      <Button title="分享" systemImage="square.and.arrow.up" action={() => { ShareSheet.present([share]) }} />
      {mark.follow ? <Button title="不再关注" systemImage="star.slash" action={() => { setMark(no, { follow: false }); changed() }} /> : null}
    </Menu> }}>
      <Backdrop />
      <ScrollView scrollIndicator="hidden" refreshable={() => { turn({ read: true }); return again(true).finally(() => turn({ read: false })) }} ignoresSafeArea={track ? { edges: 'top' } : undefined}
        onScrollGeometryChange={{ of: 'geometry', onChanged: (_, g) => { const pull = g.contentOffset.y + g.contentInsets.top < -24; if (pull !== turning.pull) turn({ pull }) } }}>
        {/* 宽度定死: 三倍屏上几段字宽加起来会多出一点点零头, 系统就当内容比屏幕宽, 整页能左右拖 */}
        <VStack spacing={track ? -44 : 0} frame={{ minWidth: 0, maxWidth: 'infinity' }}>{track ? <Road track={track} low={!!done} at={done ? '已签收' : now && stage(now) === 4 ? '派送中' : undefined} /> : null}{body}</VStack>
      </ScrollView>
      {track ? <Turn turning={turning} /> : null}
    </ZStack>
  )
}
