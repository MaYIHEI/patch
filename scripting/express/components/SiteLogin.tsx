// 京东、拼多多、小米、顺丰、淘宝、抖音的登录页. 手机号、密码、验证码都在这一页填, 官方登录页在下面跟着走.
// 要滑块时只露出那一块. 要选账号、验身份时先说一声, 用户点了才显示官方页面. 别的时候都不露
import { Button, HStack, Image, Navigation, NavigationStack, ProgressView, RoundedRectangle, SecureField, Spacer, Text, TextField, VStack, WebView, useEffect, useRef, useState } from 'scripting'
import { BRANDS } from '../accounts'
import { FONT, GAP, MOTION, RADIUS, STATE, ink } from '../design'
import { ActionRow, Card, Group, Note, Page, Pills, Wide } from '../kit'
import { importPdd, pastePdd } from '../shops'
import { SITES, drive } from '../signin'
import type { Act, Now, SiteId, Way } from '../signin'
import { ParcelError, startQr } from '../taobao'
import { CodeBox } from './CodeBox'
import { HuaweiPage } from './HuaweiLogin'
import { Head } from './Logo'
import { openDyInPage, openInPage, openSfInPage, signInWith, signedIn, webLogin } from './Official'

const WAY: Record<Way, string> = { sms: '短信验证码', pwd: '账号密码', qr: '扫码' }
const TALL = 460
const HINT: Partial<Record<SiteId, string>> = {
  pdd: '用手机号登录后，手机上的拼多多 App 可能会被退出登录，不想这样就用下面的「从 BoxJS 导入」或「粘贴 Cookie」。',
  dy: '抖音、极速版和头条用同一个账号买的都能看到。',
}

/** 二维码, 能存到相册. 只有一台手机的人从相册里选 */
function Scan(props: { image: UIImage; app: string; again: () => void; why?: string }) {
  const [saved, setSaved] = useState('')
  async function save() {
    const png = props.image.toPNGData()
    setSaved(png && await Photos.savePhoto(png) ? '已存到相册' : '没存进相册，检查一下照片权限')
  }
  return (
    <Card inner={18}><VStack spacing={14} frame={{ maxWidth: 'infinity' }}>
      {props.why ? <Text font={FONT.title} fontWeight="semibold">{props.why}</Text> : null}
      <Image image={props.image} resizable scaleToFit frame={{ width: 220, height: 220 }} padding={12} background="white" />
      <Text font={FONT.label} foregroundStyle="secondaryLabel" multilineTextAlignment="center">{`用登录着的${props.app}扫一扫。只有这一台手机时，先存到相册，再到${props.app}的扫一扫里从相册选它。`}</Text>
      <HStack spacing={24}><Button title={saved || '存到相册'} action={save} /><Button title="换一张" action={() => { setSaved(''); props.again() }} /></HStack>
    </VStack></Card>
  )
}

/** 淘宝的二维码有自己的接口, 不用网页 */
function TaobaoScan(props: { onDone: () => void }) {
  const [image, setImage] = useState<UIImage | null>(null), [note, setNote] = useState(''), run = useRef(0)
  async function start() {
    const me = ++run.current
    setImage(null)
    setNote('')
    try {
      const s = await startQr(), pic = await QRCode.generate(s.content)
      if (me !== run.current) return
      if (!pic) throw new Error('二维码没画出来，换别的方式登录')
      setImage(pic)
      const end = Date.now() + 5 * 60_000
      // 先查再看时间: 去淘宝确认时脚本会暂停, 回来要再查一次
      for (;;) {
        let st: Awaited<ReturnType<typeof s.poll>> = 'NEW'
        try { st = await s.poll() } catch (e) { if (e instanceof ParcelError) throw e }
        if (me !== run.current) return
        if (st === 'CONFIRMED') return props.onDone()
        if (st === 'EXPIRED' || Date.now() > end) throw new Error('二维码过期了，点「换一张」')
        setNote(st === 'SCANED' ? '已扫码，在淘宝里点「确认登录」' : '')
        await new Promise<void>(ok => { setTimeout(ok, 2000) })
      }
    } catch (e) { if (me === run.current) setNote((e as Error).message) }
  }
  useEffect(() => { start(); return () => { run.current++ } }, [])
  return (
    <VStack spacing={12}>
      {image ? <Scan image={image} app="淘宝" again={start} /> : note ? <Wide text="换一张" act={start} /> : <ProgressView />}
      {note ? <Note text={note} color="label" /> : null}
    </VStack>
  )
}

export function SiteLoginPage(props: { id: SiteId; onDone: () => void; bar?: any }) {
  const { id } = props, site = SITES[id], brand = BRANDS[id]
  const [way, setWay] = useState<Way>(site.ways[0]), [phone, setPhone] = useState(''), [user, setUser] = useState(''), [password, setPassword] = useState(''), [code, setCode] = useState('')
  const [web, setWeb] = useState<WebViewController | null>(null), [now, setNow] = useState<Now | null>(null), [busy, setBusy] = useState(false), [checking, setChecking] = useState(false), [open, setOpen] = useState(false), [saved, setSaved] = useState(''), [note, setNote] = useState(''), [over, setOver] = useState(false), [fine, setFine] = useState(false), [qr, setQr] = useState<UIImage | null>(null)
  const next = useRef<Act | null>(null), here = useRef(true), sent = useRef(false), drawn = useRef(''), whole = useRef(false), checked = useRef(false), step = useRef(''), turn = useRef(0)

  /** 打开官方登录页, 一直等到登录好 */
  async function start() {
    const me = ++turn.current, mine = () => here.current && me === turn.current
    setOver(false); setFine(false); setNote(''); setNow(null); setBusy(false); setChecking(false); setCode(''); setOpen(false); whole.current = false; checked.current = false; step.current = ''; setQr(null)
    // 新开的官方页是空的. 边填边写的那种, 把已经填好的再写进去
    drawn.current = ''; next.current = !site.tap ? null : way === 'pwd' ? { way, user: user.trim(), password } : phone ? { way: 'sms', phone } : null; sent.current = false
    try {
      await signInWith(id, async w => {
        if (!mine()) throw new Error('先不登了')
        setWeb(w)
        try {
          await drive(id, w, {
            whole: () => whole.current,
            got: () => { if (mine()) { whole.current = false; withAnimation(MOTION.swap(), () => { setOpen(false); setFine(true) }) } },
            take: () => { if (!mine()) return 'stop'; const x = next.current; next.current = null; return x },
            now: n => {
              if (!mine()) return
              const kind = `${!!n.cut} ${n.face} ${n.code} ${!!n.tap} ${n.ask} ${!!n.qr}`, done = checked.current && !n.cut && !n.code
              const put = () => { setNow(n); if (n.code || n.face || n.bad || n.qr) setBusy(false); else if (done) setBusy(true) }
              checked.current = !!n.cut
              if (kind === step.current) put(); else { step.current = kind; withAnimation(MOTION.swap(), put) }
              // 填错了就清空重填
              if (n.bad && sent.current && !site.tap) { sent.current = false; setChecking(false); setCode(''); HapticFeedback.notificationError() }
              if (n.qr && n.qr !== drawn.current) { drawn.current = n.qr; setQr(UIImage.fromBase64String(n.qr.replace(/^data:[^,]*,/, ''))) }
            },
          }, signedIn(id))
          if (mine()) setFine(true)
        } finally {
          // 网页马上要关掉, 先从页面上拿走
          if (here.current && me === turn.current) setWeb(null)
          await new Promise<void>(ok => { setTimeout(ok, 50) })
        }
      })
      if (mine()) props.onDone()
    } catch (e) { if (mine()) { setNote((e as Error).message); setBusy(false); setOver(true) } }
  }
  useEffect(() => { here.current = true; start(); return () => { here.current = false } }, [])

  const show = (on: boolean) => { whole.current = on; withAnimation(MOTION.swap(), () => setOpen(on)) }
  const go = (act: Act) => { next.current = act; setNote(''); setBusy(true) }
  // 按钮要用户自己点的, 边填边写进官方页面
  const sync = (act: Act) => { if (site.tap) next.current = act }
  const type = (v: string) => { setCode(v); if (site.tap) { sync({ code: v }); sent.current = v.length === (now?.len ?? 6) } else if (v.length === (now?.len ?? 6) && v !== code) { next.current = { code: v }; sent.current = true; setChecking(true) } }
  const pick = (w: Way) => { setWay(w); setNote(''); setBusy(false); if (w !== 'qr') sync(w === 'sms' ? { way: w, phone } : { way: w, user: user.trim(), password }); if (w === 'qr' && id !== 'taobao') { setQr(null); drawn.current = ''; go({ way: 'qr' }) } }
  const run = (work: () => Promise<unknown>) => async () => { setNote(''); try { await work(); if (here.current) props.onDone() } catch (e) { if (here.current) setNote((e as Error).message) } }
  const coded = !!now?.code && way !== 'qr', ask = !open && !!now?.face && !(way === 'qr' && id === 'taobao'), cut = ask && !fine ? now!.cut : undefined, tap = !fine && !open && !ask ? now?.tap : undefined, face = !fine && (open || !!cut || !!tap), moving = !!site.tap && !!now && !now.tap && !now.form, tall = id === 'dy' ? 560 : TALL, ready = !!web && !busy
  const field = { font: FONT.title, frame: { minHeight: 40 } } as const

  return (
    <Page title={`登录${brand.name}`} bar={props.bar}>
      {/* 分成固定的三块: 网页前后增减东西会把它重建, 就画不出来了 */}
      <VStack key="top" alignment="leading" spacing={GAP}>
        <Head a={brand} />
        {over ? <Wide text="再试一次" act={() => { start() }} /> : fine ? <Card inner={18}><HStack spacing={10}><ProgressView /><Text font={FONT.text}>登录好了，正在读包裹…</Text></HStack></Card> : cut || open ? null : ask ? (
          <Card inner={18}><VStack alignment="leading" spacing={14}>
            <Text font={FONT.title} fontWeight="semibold">还差一步</Text>
            <Text font={FONT.label} foregroundStyle="secondaryLabel">{`${brand.name}要你在官方页面里再确认一下，比如选账号、验证身份。`}</Text>
            <Wide text="去确认" act={() => show(true)} />
            <Button title="重新填手机号或账号" action={() => { start() }} />
          </VStack></Card>
        ) : site.tap && now?.qr && qr ? (
          <VStack spacing={14}>
            <Scan image={qr} app="抖音" why="扫码确认是你本人" again={() => { next.current = 'fresh' }} />
            <Button title="重新填手机号或账号" action={() => { start() }} />
          </VStack>
        ) : now?.ask ? (
          <Card inner={18}><VStack alignment="leading" spacing={6}>
            <Text font={FONT.title} fontWeight="semibold">身份验证</Text>
            <Text font={FONT.label} foregroundStyle="secondaryLabel">{now.ask.length ? `${brand.name}要确认是你本人，在下面选一种。选好会出一个二维码，用抖音扫。` : '正在取二维码…'}</Text>
            {now.ask.length ? null : <ProgressView />}
          </VStack></Card>
        ) : coded ? (
          <Card inner={18}><VStack alignment="leading" spacing={14}>
            <HStack><Text font={FONT.title} fontWeight="semibold">输入验证码</Text><Spacer />{now!.again && !site.tap ? <Button title={now!.again} action={() => { next.current = 'again' }} disabled={/\d/.test(now!.again)} /> : null}</HStack>
            <Text font={FONT.label} foregroundStyle="secondaryLabel">{now!.again && !/\d/.test(now!.again) ? `没收到就点「${now!.again}」` : phone ? `验证码已发到 ${phone.slice(0, 3)}****${phone.slice(-4)}` : '验证码已发出'}</Text>
            <CodeBox value={code} onChanged={type} len={now!.len} bad={!!now!.bad && !code} />
            {checking || moving ? <HStack spacing={8}><ProgressView controlSize="small" /><Text font={FONT.label} foregroundStyle="secondaryLabel">正在验证…</Text></HStack> : <Button title="重新填手机号或账号" action={() => { start() }} />}
          </VStack></Card>
        ) : (
          <VStack spacing={14}>
            {site.ways.length > 1 ? <Pills all={site.ways.map(w => [w, WAY[w]] as [Way, string])} now={way} pick={pick} /> : null}
            {moving ? <ProgressView /> : null}
            {way === 'sms' ? <Card inner={18}><VStack spacing={14}>
              <TextField title="手机号" value={phone} onChanged={v => { const p = v.replace(/\D/g, '').slice(0, 11); setPhone(p); sync({ way: 'sms', phone: p }) }} prompt="手机号" keyboardType="numberPad" textContentType="telephoneNumber" {...field} />
              {site.tap ? null : <Wide text={busy ? '正在发送…' : '获取验证码'} act={() => go({ way: 'sms', phone })} disabled={!ready || !/^1\d{10}$/.test(phone)} />}
            </VStack></Card> : way === 'pwd' ? <Card inner={18}><VStack spacing={14}>
              <TextField title="账号" value={user} onChanged={v => { setUser(v); sync({ way: 'pwd', user: v.trim(), password }) }} prompt={site.tap ? '手机号' : '手机号、邮箱或账号名'} textContentType="username" autocorrectionDisabled textInputAutocapitalization="never" {...field} />
              <SecureField title="密码" value={password} onChanged={v => { setPassword(v); sync({ way: 'pwd', user: user.trim(), password: v }) }} prompt="密码" textContentType="password" {...field} />
              {site.tap ? null : <Wide text={busy ? '正在登录…' : '登录'} act={() => go({ way: 'pwd', user: user.trim(), password })} disabled={!ready || !user.trim() || !password} />}
            </VStack></Card> : id === 'taobao' ? <TaobaoScan onDone={props.onDone} /> : qr ? <Scan image={qr} app={brand.name} again={() => pick('qr')} /> : <ProgressView />}
          </VStack>
        )}
        {note || now?.bad ? <Note text={note || now!.bad} color={ink(STATE.warn)} /> : null}
        {web && open && !fine ? <Note text={`下面是${brand.name}官方的页面，弄好了会自动往下走。`} color="label" /> : null}
      </VStack>
      {/* 验证和标题在同一张卡里. 标题盖在上面, 不和网页排在一起, 免得网页重建 */}
      {web ? <VStack key={`web${turn.current}`} spacing={0} padding={{ top: cut ? 58 : 0, bottom: cut ? 18 : 0 }} frame={{ maxWidth: 'infinity' }}
        background={<RoundedRectangle cornerRadius={RADIUS} style="continuous" fill="secondarySystemGroupedBackground" opacity={cut ? 1 : 0} />}
        overlay={{ alignment: 'top', content: <VStack>{cut ? <VStack alignment="leading" spacing={3} padding={{ top: 18, horizontal: cut.x + 18 }} frame={{ maxWidth: 'infinity', alignment: 'leading' }}>
          <HStack><Text font={FONT.title} fontWeight="semibold">安全验证</Text><Spacer />{site.fresh ? <Button title="换一张" action={() => { next.current = 'fresh' }} /> : null}</HStack>
          <Text font={FONT.label} foregroundStyle="secondaryLabel">{`${brand.name}要确认是你本人`}</Text>
        </VStack> : null}</VStack> }}>
        <VStack spacing={0} frame={{ maxWidth: 'infinity', height: cut?.h ?? tap?.h ?? (face ? tall : 1), alignment: 'top' }} clipShape={{ type: 'rect', cornerRadius: cut ? 0 : tap && !now?.ask ? 25 : RADIUS, style: 'continuous' }} contentShape="rect">
          <WebView controller={web} frame={{ maxWidth: 'infinity', height: tall }} offset={{ x: 0, y: -(cut?.y ?? tap?.y ?? 0) }} opacity={tap && !tap.ready ? 0.4 : face ? 1 : 0.002} allowsHitTesting={face && tap?.ready !== false} accessibilityHidden={!face} />
        </VStack>
      </VStack> : null}
      <VStack key="end" alignment="leading" spacing={GAP}>
        {cut ? <Button title="重新填手机号或账号" action={() => { start() }} /> : null}
        {over || fine || coded || ask || open || way === 'qr' ? null : <Note text={`点按钮就表示你同意${site.terms}。没注册过的手机号，平台可能会直接新建账号。`} />}
        <Note text={`手机号、密码和验证码只填进${brand.name}官方登录页，不保存。登录信息只存在这台设备的钥匙串里。${HINT[id] ?? ''}`} />
        {id === 'pdd' ? <Group note="会抓包的人用，不会把 App 顶下线。装了 paperclip 拼多多签到脚本的，打开一次拼多多 App 再点「从 BoxJS 导入」，脚本每天续期，这里跟着换。没装脚本的，把抓到的带 PDDAccessToken 和 pdd_user_id 的整段 Cookie 复制下来，点「粘贴 Cookie」，组件每天自己续期一次。这段 Cookie 等于你的登录，别发给别人。">
          <ActionRow icon="square.and.arrow.down" title="从 BoxJS 导入" action={run(importPdd)} />
          <ActionRow icon="doc.on.clipboard" title="粘贴 Cookie" action={run(async () => pastePdd(await Pasteboard.getString() ?? ''))} />
        </Group> : null}
        {id === 'dy' && web && face && now?.scan ? <Group note="有另一台登录着抖音的手机就直接扫。只有这一台时先存到相册，去抖音的扫一扫里从相册选它，确认后回到这里。">
          <ActionRow icon="square.and.arrow.down" title={saved || '把二维码存到相册'} action={async () => { const png = (await web.takeSnapshot())?.toPNGData(); setSaved(png && await Photos.savePhoto(png) ? '已存到相册' : '没存进相册，检查一下照片权限') }} />
        </Group> : null}
        <Group note="上面走不通时用。">
          {web && !fine ? <ActionRow icon={open ? 'chevron.up' : 'chevron.down'} title={open ? '收起官方页面' : '在这里显示官方页面'} action={() => show(!open)} /> : null}
          <ActionRow icon="safari" title="用官方网页登录" action={run(() => id === 'taobao' ? webLogin() : id === 'sf' ? openSfInPage() : id === 'dy' ? openDyInPage() : openInPage(id, '看到订单后点右上角'))} />
        </Group>
      </VStack>
    </Page>
  )
}

function Sheet({ id }: { id: SiteId | 'hw' }) {
  const dismiss = Navigation.useDismiss(), done = () => dismiss(true), bar = { topBarLeading: <Button title="关闭" systemImage="xmark" action={() => dismiss(false)} /> }
  return <NavigationStack>{id === 'hw' ? <HuaweiPage onDone={done} bar={bar} /> : <SiteLoginPage id={id} onDone={done} bar={bar} />}</NavigationStack>
}
/** 从物流页、订单页这些地方重新登录 */
export async function openSignIn(id: SiteId | 'hw') {
  if (!await Navigation.present<boolean>({ element: <Sheet id={id} /> })) throw new ParcelError('login', '还没登录成功，再试一次')
}
