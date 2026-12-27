// 身份码: 一张票一样的卡, 条码和二维码在白底上, 点条码横过来放大. 没登录或读不到时才打开官方页面
import { Button, HStack, Image, Navigation, NavigationLink, NavigationStack, ProgressView, QRImage, Rectangle, Spacer, Text, TimerIntervalLabel, UnevenRoundedRectangle, VStack, ZStack, useEffect, useState } from 'scripting'
import { BRANDS } from '../accounts'
import { authorize, authorized, unauthorize } from '../cainiao'
import { code128 } from '../code128'
import { FONT, MOTION, RADIUS } from '../design'
import { loadOne, useFeed } from '../feed'
import { sourcesOf } from '../history'
import { ACCENT, ActionRow, Group, InfoRow, NavRow, Note, Page, Panel, Pills, Rows, SIDE, Tag, Title } from '../kit'
import { CODES, CODE_KINDS, codeNow, onCode, startCode, stopCode, stopCodes } from '../identity'
import type { Code, CodeKind } from '../identity'
import { stationName } from '../stations'
import { HelpersPage, PhonesPage } from './FamilyPage'
import { Picture, idOf, nameOf } from './Looks'
import { openInPage, openTaobao } from './Official'
import { PddPhonesPage } from './PddPhonesPage'

const HUES: Record<CodeKind, string> = { cainiao: '#0A84FF', taobao: BRANDS.taobao.hue, pdd: BRANDS.pdd.hue, jd: BRANDS.jd.hue }

const LAST_KEY = 'express.idcode'
const TERMS = [['服务协议', 'https://pages.56xiniao.com/wow/z/xn/default/546rxca46ynf63r8nw84'], ['隐私政策', 'https://page.cainiao.com/cn/docs#/content/wodeyizhan_privacy_250414']]
function useCode(kind: CodeKind) {
  const [, redraw] = useState(0)
  useEffect(() => onCode(() => redraw(n => n + 1)), [])
  return codeNow(kind)
}

/** 条码. 每条的宽度取整到像素, 边上留白, 不然机器扫不出 */
function Bars(props: { x: Code; wide: number; tall: number }) {
  if (props.x.image) return <Image image={props.x.image} resizable scaleToFit interpolation="high" frame={{ width: props.wide, height: props.tall }} />
  const w = code128(props.x.text ?? ''), n = w.reduce((a, b) => a + b, 0) + 20, scale = Device.screen.scale || 2, unit = Math.max(1, Math.floor(props.wide / n * scale)) / scale
  return <HStack spacing={0} frame={{ width: props.wide, height: props.tall }}>{w.map((v, i) => <Rectangle key={String(i)} fill={i % 2 ? 'white' : 'black'} frame={{ width: v * unit, height: props.tall }} />)}</HStack>
}

/** 还有多久换新码. 系统自己走字, 不用脚本每秒重画 */
function Left(props: { x: Code }) {
  const until = props.x.until ?? 0
  return until > Date.now() ? (
    <HStack spacing={4} font={FONT.label} foregroundStyle="gray" monospacedDigit>
      <Image systemName="clock" font={12} />
      <TimerIntervalLabel from={new Date()} to={new Date(until)} showsHours={false} />
      <Text>后自动换新码 · 点条码放大</Text>
    </HStack>
  ) : null
}

/** 整屏横放, 条码更长更好扫. 官方换了新码这里也跟着换 */
function BigCode(props: { kind: CodeKind }) {
  const dismiss = Navigation.useDismiss(), x = useCode(props.kind), long = Device.screen.height * 0.85, short = Device.screen.width * 0.5
  return (
    <ZStack frame={{ maxWidth: 'infinity', maxHeight: 'infinity' }} background="white" contentShape="rect" onTapGesture={dismiss}>
      {x.state === 'ok' ? (
        <VStack spacing={12} rotationEffect={90} foregroundStyle="black">
          <Bars x={x} wide={long} tall={short} />
          {x.text ? <Text font={20} fontDesign="monospaced">{x.text}</Text> : null}
          {x.until ? <Left x={x} /> : null}
        </VStack>
      ) : <ProgressView />}
    </ZStack>
  )
}

export function IdPage(props: { onClose: () => void; active: boolean }) {
  const [kind, setKind] = useState<CodeKind>(() => { const last = Storage.get(LAST_KEY) as CodeKind | null; return last && last in CODES ? last : CODE_KINDS.find(k => CODES[k].state() === 'ok') ?? 'cainiao' })
  const [note, setNote] = useState(''), [busy, setBusy] = useState(false), { items } = useFeed(), x = useCode(kind), site = CODES[kind as CodeKind], hue = HUES[kind as CodeKind] as any
  const wide = Math.min(Device.screen.width, 440) - SIDE * 2 - 36
  // 看这一页时才要码, 离开就停. 登录变了也要重新出码
  const state = site.state()
  useEffect(() => { if (props.active) startCode(kind); else stopCodes() }, [kind, state, props.active])
  useEffect(() => stopCodes, [])
  const info = x.state === 'ok' ? x.info : undefined, who = info?.name || x.phone, wait = items.filter(y => y.group === 'pickup' && sourcesOf(y).includes(kind === 'cainiao' ? 'taobao' : kind))

  function pick(next: CodeKind) { setNote(''); Storage.set(LAST_KEY, next); withAnimation(MOTION.swap(), () => setKind(next)) }
  function again() { setNote(''); stopCode(kind); startCode(kind) }
  /** 淘宝的授权. 先看授权过没有, 授权过就问要不要解除, 没有就问要不要授权 */
  async function auth() {
    if (busy) return
    setBusy(true)
    try {
      if (await authorized()) {
        if (await Dialog.confirm({ title: '解除授权？', message: '解除后这里不出淘宝身份码，也不能用淘宝扫码自助取件，取件码和号码管理也可能用不了。之后可以在这里重新授权。', confirmLabel: '解除授权', cancelLabel: '取消' })) {
          await unauthorize()
          again()
          await Dialog.alert({ title: '已解除授权', message: '' })
        }
      } else {
        // 授权就是同意协议, 要用户自己点
        for (;;) {
          const at = await Dialog.actionSheet({ title: '授权淘宝身份码', message: '要同意菜鸟的《服务协议》和《隐私政策》', actions: [{ label: '同意并授权' }, ...TERMS.map(([label]) => ({ label: `看《${label}》` }))] })
          if (at === null) break
          if (at) { await Safari.present(TERMS[at - 1][1]); continue }
          await authorize()
          again()
          await Dialog.alert({ title: '已授权', message: '' })
          break
        }
      }
    } catch (e) { await Dialog.alert({ title: '没做成', message: (e as Error).message }) }
    setBusy(false)
  }
  /** 在官方页面里登录、开通或验证, 回来重新读 */
  async function official() {
    setNote('')
    const was = site.state()
    try { await (kind === 'taobao' || kind === 'cainiao' ? openTaobao(site.url, '好了点右上角') : openInPage(kind, '好了点右上角', site.url)) } catch (e) { setNote((e as Error).message) }
    if (site.state() !== was) loadOne(kind === 'cainiao' ? 'taobao' : kind)
    again()
  }
  const say = (text: string) => <Text font={FONT.text} foregroundStyle="gray" multilineTextAlignment="center" fixedSize={{ horizontal: false, vertical: true }}>{text}</Text>
  const button = (title: string, action: () => void) => <Button buttonStyle="plain" action={action}><Tag text={title} main /></Button>
  return (
    <NavigationStack>
      <Page title="身份码" hue={HUES[kind as CodeKind]} onClose={props.onClose} bar={{ topBarTrailing: <Button title="换新码" systemImage="arrow.clockwise" disabled={x.state === 'loading' || x.state === 'login'} action={again} /> }}>
        <Pills all={CODE_KINDS.map(k => [k, CODES[k].name] as [CodeKind, string])} now={kind} pick={pick} />
        <VStack key={kind} spacing={0} padding={{ top: 4 }} transition={Transition.scale(0.94).combined(Transition.opacity())}>
          <HStack padding={18} background={<UnevenRoundedRectangle topLeadingRadius={RADIUS} topTrailingRadius={RADIUS} bottomLeadingRadius={0} bottomTrailingRadius={0} style="continuous" fill={hue} />} foregroundStyle="white">
            <VStack alignment="leading" spacing={2}><Text font={FONT.big} fontWeight="bold">{site.name}</Text><Text font={FONT.label} opacity={0.85} lineLimit={1}>{`在${site.use}扫一下出库`}</Text></VStack>
            <Spacer />
            {who ? <VStack alignment="trailing" spacing={2}><Text font={FONT.text} fontWeight="semibold" monospacedDigit>{who}</Text>{info?.certified ? <HStack spacing={3}><Image systemName="checkmark.seal.fill" font={11} /><Text font={FONT.note}>已认证</Text></HStack> : null}</VStack> : null}
          </HStack>
          <VStack spacing={16} padding={{ horizontal: 18, vertical: 20 }} frame={{ maxWidth: 'infinity', minHeight: 360 }} foregroundStyle="black" background={<UnevenRoundedRectangle topLeadingRadius={0} topTrailingRadius={0} bottomLeadingRadius={RADIUS} bottomTrailingRadius={RADIUS} style="continuous" fill="white" />}>
            {x.state === 'ok' ? [
              <Button key="code" buttonStyle="plain" action={() => { Navigation.present({ element: <BigCode kind={kind} />, modalPresentationStyle: 'fullScreen' }) }}><VStack spacing={8}><Bars x={x} wide={wide} tall={96} />{x.text ? <Text font={FONT.title} fontWeight="medium" fontDesign="monospaced" lineLimit={1} minScaleFactor={0.6}>{x.text}</Text> : null}</VStack></Button>,
              x.text ? <QRImage key="qr" data={x.text} size={170} /> : null,
              <Left key="left" x={x} />,
            ] : x.state === 'loading' ? [<ProgressView key="p" tint="gray" />, <VStack key="t">{say('正在出码…')}</VStack>]
              : x.state === 'login' ? [<Image key="i" systemName="barcode" font={54} foregroundStyle="gray" />, <VStack key="t">{say(`登录${kind === 'cainiao' ? '淘宝' : site.name}后，这里直接显示条码`)}</VStack>, <VStack key="b">{button('登录', () => { official() })}</VStack>]
                : x.state === 'off' ? [<Image key="i" systemName="lock" font={54} foregroundStyle="gray" />, <VStack key="t">{say('淘宝身份码还没授权，授权后这里直接显示条码。')}</VStack>, <VStack key="b">{button(busy ? '请稍等…' : '授权', () => { auth() })}</VStack>]
                : [<Image key="i" systemName="exclamationmark.triangle" font={44} foregroundStyle="gray" />, <VStack key="t">{say(x.why ? `${x.why}。` : '没读到条码，先再试一次。还是没有的话，可能要在官方页面里开通或验证。')}</VStack>, <VStack key="b" spacing={14}>{button('再试一次', again)}
                  {kind === 'pdd' && /绑定/.test(x.why ?? '') ? <NavigationLink destination={<PddPhonesPage />} buttonStyle="plain"><Text font={FONT.text} foregroundStyle={ACCENT}>去绑定</Text></NavigationLink> : null}
                  {!x.why || /开通|验证/.test(x.why) ? <Button buttonStyle="plain" action={() => { official() }}><Text font={FONT.text} foregroundStyle={ACCENT}>{kind === 'pdd' && !x.why ? '打开官方页面看' : '去开通或验证'}</Text></Button> : null}</VStack>]}
          </VStack>
        </VStack>
        {note ? <Note text={note} color="systemOrange" /> : null}
        {info?.notice ? <Panel>{info.notice.title ? <Text font={FONT.text} fontWeight="semibold">{info.notice.title}</Text> : null}<Text font={FONT.label} foregroundStyle="secondaryLabel" fixedSize={{ horizontal: false, vertical: true }}>{info.notice.text}</Text></Panel> : null}
        {wait.length ? <Title text="能用这个码取" more={`${wait.length} 件`} /> : null}
        {wait.length ? <Rows left={74}>{wait.map(y => <HStack key={idOf(y)} spacing={12} padding={{ horizontal: 14, vertical: 11 }}><Picture item={y} size={48} /><VStack alignment="leading" spacing={2}><Text font={FONT.text} fontWeight="medium" lineLimit={1}>{nameOf(y)}</Text><Text font={FONT.label} foregroundStyle="secondaryLabel" lineLimit={1}>{y.station ? stationName(y.station) : y.company}</Text></VStack><Spacer minLength={4} /><Text font={FONT.big} fontWeight="bold" fontDesign="rounded" lineLimit={1}>{y.code ?? ''}</Text></HStack>)}</Rows> : null}
        {info && (info.name || info.idCard || info.certified !== undefined) ? (
          <Group title="身份信息" note="由菜鸟返回，只在这里显示，不保存。">
            {[info.idCard ? <InfoRow key="id" icon="person.text.rectangle" title="证件号" value={info.idCard} /> : null,
              x.phone ? <InfoRow key="phone" icon="phone" title="手机号" value={x.phone} /> : null,
              info.certified !== undefined ? <InfoRow key="ok" icon="checkmark.seal" title="实名认证" value={info.certified ? '已认证' : '未认证'} /> : null,
              info.bound === false ? <ActionRow key="bind" icon="exclamationmark.triangle" title="还没绑定手机号" value="去绑定" action={() => { official() }} /> : null]}
          </Group>
        ) : null}
        {kind === 'cainiao' || kind === 'taobao' ? (
          <Group title="管理">
            <NavRow icon="phone" title="号码管理" sub="添加家人的号码，查 TA 的快递" destination={<PhonesPage />} />
            <NavRow icon="person.2" title="代取授权" sub="让家人用自己的码帮你取" destination={<HelpersPage />} />
            {kind === 'taobao' ? <ActionRow icon="checkmark.shield" title="解除授权" sub={busy ? '请稍等…' : '没授权时，点这里授权'} disabled={busy || state !== 'ok'} action={() => { auth() }} /> : null}
          </Group>
        ) : null}
        {kind === 'pdd' ? <Group title="管理"><NavRow icon="phone" title="号码管理" sub="添加家人的号码，查 TA 的快递" destination={<PddPhonesPage />} /></Group> : null}
        {kind === 'jd' ? null : <Note text="一个账号只有一个码，不按手机号分。加了家人的号码，也先用这个码试；扫不出就报取件码。" />}
        <Note text="扫不上时把屏幕调亮。身份码能取走你名下的快递，别发给不认识的人。" />
      </Page>
    </NavigationStack>
  )
}
