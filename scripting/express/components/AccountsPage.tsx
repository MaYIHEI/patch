// 账号: 每家一行, 登录、更新和退出都在这里. 手机号、密码、验证码都由用户自己填
import { Button, Circle, HStack, Image, Menu, NavigationLink, ProgressView, Rectangle, Spacer, Text, TextField, VStack, useState } from 'scripting'
import { BRANDS, SOON, accounts } from '../accounts'
import type { Account } from '../accounts'
import { getAvatar } from '../avatar'
import { FONT, STATE, ink } from '../design'
import { dyLogout } from '../douyin'
import { fcLogout, sendCode } from '../fengchao'
import type { FcCode } from '../fengchao'
import { left, load, loadOne, useFeed } from '../feed'
import type { Source } from '../feed'
import { ACCENT, ActionRow, Card, Group, Note, Page, Rows, Tag, Title, Wide } from '../kit'
import { sfLogout } from '../sf'
import { importPdd, shopLogout } from '../shops'
import type { ShopId } from '../shops'
import { logout } from '../taobao'
import { AvatarPage } from './AvatarPage'
import { DouyinPage } from './DouyinLogin'
import { LoginPage } from './LoginPage'
import { Face, Head, Logo } from './Logo'
import { openInPage, openSfInPage, verifyOf } from './Official'

const leaveOf = (id: Source) => id === 'taobao' ? logout() : id === 'dy' ? dyLogout() : id === 'sf' ? sfLogout() : id === 'fc' ? fcLogout() : shopLogout(id)

/** 丰巢没有网页登录, 用手机号收验证码 */
function FengchaoPage(props: { onDone: () => void }) {
  const [phone, setPhone] = useState(''), [code, setCode] = useState(''), [sent, setSent] = useState<FcCode | null>(null), [busy, setBusy] = useState(false), [note, setNote] = useState('')
  async function run(work: () => Promise<void>) {
    setBusy(true)
    setNote('')
    try { await work() } catch (e) { setNote((e as Error).message) }
    setBusy(false)
  }
  const send = () => run(async () => { const next = await sendCode(phone.trim()); setSent(next); setNote('验证码已发送') })
  const login = () => run(async () => { await sent!.login(code.trim()); props.onDone() })
  return (
    <Page title="登录丰巢">
      <Head a={BRANDS.fc} />
      <Card inner={18}><VStack spacing={14}>
        <TextField title="手机号" value={phone} onChanged={setPhone} prompt="收快递用的手机号" keyboardType="numberPad" textContentType="telephoneNumber" font={FONT.title} frame={{ minHeight: 40 }} />
        {sent ? <TextField title="短信验证码" value={code} onChanged={setCode} prompt="短信验证码" keyboardType="numberPad" textContentType="oneTimeCode" font={FONT.title} frame={{ minHeight: 40 }} /> : null}
        {sent ? <Wide text="登录" act={login} disabled={busy || !/^\d{4,8}$/.test(code.trim())} /> : <Wide text="发送验证码" act={send} disabled={busy || !/^1\d{10}$/.test(phone.trim())} />}
        {sent ? <Button title="重新发送验证码" action={send} disabled={busy} /> : null}
      </VStack></Card>
      {busy ? <ProgressView /> : null}
      <Note text={note || '手机号和验证码只发给丰巢，不保存。'} />
    </Page>
  )
}

function PddPage(props: { onDone: () => void }) {
  const [note, setNote] = useState('')
  const run = (work: () => Promise<void>) => async () => { setNote(''); try { await work(); props.onDone() } catch (e) { setNote((e as Error).message) } }
  return (
    <Page title="登录拼多多">
      <Head a={BRANDS.pdd} />
      <Wide text="用官方网页登录" act={run(() => openInPage('pdd', '看到订单后点右上角'))} />
      <Note text="页面里点「手机登录」，填手机号和验证码，看到订单后点右上角「完成」。「打开拼多多APP」只会跳过去，登录不了这里。手机上的拼多多 App 可能会被退出登录，重新登录就好。" />
      <Group note="会抓包的人用，不会把 App 顶下线。代理软件里装好 BoxJS 和 paperclip 的拼多多签到脚本，打开一次拼多多 App，再点这里。脚本每天自动续期，换了新的登录这里会跟着换；过期了就打开一次 App。登录信息只存在这台设备的钥匙串里。">
        <ActionRow icon="square.and.arrow.down" title="从 BoxJS 导入" action={run(importPdd)} />
      </Group>
      {note ? <Note text={note} color={ink(STATE.warn)} /> : null}
    </Page>
  )
}

function One(props: { a: Account; busy: boolean; enter: () => void; leave: () => void; again: () => void }) {
  const { a } = props, tag = <Tag text={a.verify ? '去验证' : a.state === 'bad' ? '重新登录' : '登录'} main={a.state === 'bad'} />
  return (
    <HStack spacing={12} padding={{ horizontal: 14, vertical: 11 }}>
      <Logo a={a} size={42} />
      <VStack alignment="leading" spacing={2}>
        <Text font={FONT.text} fontWeight="semibold">{a.name}</Text>
        <Text font={FONT.label} foregroundStyle={a.state === 'bad' ? ink(STATE.warn) : 'secondaryLabel'} lineLimit={2}>{a.state === 'ok' && props.busy ? '正在更新…' : a.say}</Text>
      </VStack>
      <Spacer minLength={4} />
      {a.state !== 'ok' ? null : props.busy ? <ProgressView controlSize="small" frame={{ width: 36, height: 40 }} />
        : <Button buttonStyle="plain" action={props.again} accessibilityLabel={`更新${a.name}`}><Image systemName="arrow.clockwise" font={15} fontWeight="semibold" foregroundStyle={ACCENT} frame={{ width: 36, height: 40 }} contentShape="rect" /></Button>}
      {a.state === 'off' ? null : <Menu menuStyle="button" buttonStyle="plain" fixedSize label={<Image systemName="ellipsis" font={17} foregroundStyle="secondaryLabel" frame={{ width: 40, height: 40 }} contentShape="rect" />}><Button title="退出登录" systemImage="rectangle.portrait.and.arrow.right" role="destructive" action={props.leave} /></Menu>}
      {a.state === 'ok' ? null : <Button buttonStyle="plain" action={props.enter}>{tag}</Button>}
    </HStack>
  )
}

export function AccountsPage() {
  const { errors, loading, asking } = useFeed(), [note, setNote] = useState(''), [avatar, setOwn] = useState(getAvatar)
  // 有自己登录页的几家. 登录好了自动退回这一页
  const [to, setTo] = useState<Source | null>(null), [open, setOpen] = useState(false)
  const order = { bad: 0, ok: 1, off: 2 }, all = accounts(errors).sort((a, b) => order[a.state] - order[b.state])
  const done = (id: Source) => { HapticFeedback.notificationSuccess(); loadOne(id) }
  async function enter(a: Account) {
    setNote('')
    // 要验证时重新登录没有用
    if (a.verify) { try { await verifyOf(a.id as ShopId | 'taobao', errors[a.id]?.url); return done(a.id) } catch (e) { return setNote(`${a.name}：${(e as Error).message}`) } }
    if (a.id === 'taobao' || a.id === 'pdd' || a.id === 'dy' || a.id === 'fc') { setTo(a.id); return setOpen(true) }
    try { await (a.id === 'sf' ? openSfInPage() : openInPage(a.id, '看到订单后点右上角')); done(a.id) } catch (e) { setNote(`${a.name}：${(e as Error).message}`) }
  }
  async function leave(a: Account) {
    if (!await Dialog.confirm({ title: `退出${a.name}？`, message: `会清掉这台设备上的${a.name}登录信息和包裹，不影响别的。`, confirmLabel: '退出', cancelLabel: '取消' })) return
    leaveOf(a.id)
    left()
  }
  const within = () => { setOpen(false); done(to!) }
  const inside = <Rectangle fill="rgba(0,0,0,0)" frame={{ width: 0, height: 0 }} navigationDestination={{ isPresented: open, onChanged: (v: boolean) => setOpen(v), content: to === 'pdd' ? <PddPage onDone={within} /> : to === 'dy' ? <DouyinPage onDone={within} /> : to === 'fc' ? <FengchaoPage onDone={within} /> : to ? <LoginPage onDone={within} /> : <Text>{''}</Text> }} />
  return (
    <Page title="账号" behind={inside} bar={{ topBarTrailing: <Button title="全部更新" systemImage="arrow.clockwise" disabled={loading} action={() => { load(true) }} /> }}>
      <NavigationLink destination={<AvatarPage onChanged={setOwn} />} buttonStyle="plain">
        <VStack spacing={10} padding={{ bottom: 4 }} frame={{ maxWidth: 'infinity' }} contentShape="rect"><Face avatar={avatar} size={84} /><Tag text="换头像" /></VStack>
      </NavigationLink>
      <Rows left={68}>{all.map(a => <One key={a.id} a={a} busy={asking.includes(a.id)} enter={() => { enter(a) }} leave={() => { leave(a) }} again={() => { loadOne(a.id) }} />)}</Rows>
      <Note text={note || '登录信息只存在这台设备的钥匙串里，只发给各自的平台。'} color={note ? ink(STATE.warn) : undefined} />
      <Title text="即将支持" />
      <Card inner={18}><HStack spacing={0}>
        {[...SOON.map(s => ({ name: s.name, view: <Logo a={s} size={50} /> })),
          { name: '更多', view: <Image systemName="ellipsis" font={20} fontWeight="semibold" foregroundStyle="secondaryLabel" frame={{ width: 50, height: 50 }} background={<Circle fill="tertiarySystemFill" />} /> },
        ].map(s => <VStack key={s.name} spacing={7} frame={{ maxWidth: 'infinity' }}>{s.view}<Text font={FONT.label} fontWeight="medium" foregroundStyle="secondaryLabel">{s.name}</Text></VStack>)}
      </HStack></Card>
    </Page>
  )
}
