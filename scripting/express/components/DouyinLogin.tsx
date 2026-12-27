// 登录抖音商城. 手机号、验证码和滑块都在中间那块抖音官方的登录面板里, 由用户自己填. 登录好了自动往下走
import { Button, HStack, Navigation, NavigationStack, ProgressView, RoundedRectangle, Text, WebView, useEffect, useRef, useState } from 'scripting'
import { BRANDS } from '../accounts'
import { FONT, RADIUS, STATE, ink } from '../design'
import { LOGIN_URL, acceptDy, freshDy, loggedIn } from '../douyin'
import { Card, Note, Page, Wide } from '../kit'
import { trail } from '../log'
import { ParcelError, UA } from '../taobao'
import { Head } from './Logo'

export function DouyinPage(props: { onDone: () => void; bar?: any }) {
  const [web, setWeb] = useState<WebViewController | null>(null), [busy, setBusy] = useState(false), [note, setNote] = useState('')
  const alive = useRef(true)
  /** 登录好了, 看能不能查到订单 */
  async function finish(w: WebViewController) {
    setBusy(true)
    setNote('')
    try {
      await acceptDy(await w.getAllCookies())
      if (alive.current) props.onDone()
    } catch (e) { if (alive.current) { setNote((e as Error).message); setBusy(false) } }
  }
  useEffect(() => {
    alive.current = true
    freshDy()
    const w = new WebViewController({ ephemeral: true, settings: { customUserAgent: UA } }), way = trail('抖音官方登录')
    // 不让网页自己跳去别的 App
    w.shouldAllowRequest = async r => { way.go(r.url); return /^(https?|about|data|blob):/i.test(r.url) }
    // 官方页面四周是灰的, 换成和卡片一样的白底
    w.addUserScript({ source: `var x = document.createElement('style'); x.textContent = 'body{background:#fff!important}'; document.documentElement.appendChild(x)`, injectionTime: 'documentStart' }).then(() => { if (alive.current) { w.loadURL(LOGIN_URL); setWeb(w) } })
    const look = async () => {
      if (!alive.current) return
      if (loggedIn(await w.getAllCookies())) { if (alive.current) finish(w); return }
      setTimeout(look, 1000)
    }
    look()
    return () => { alive.current = false; way.end(w.url); w.dispose() }
  }, [])
  return (
    <Page title="登录抖音商城" bar={props.bar}>
      <Head a={BRANDS.dy} />
      {busy ? <Card inner={18}><HStack spacing={10}><ProgressView /><Text font={FONT.text}>登录好了，正在读订单…</Text></HStack></Card>
        : note && web ? <Wide text="再试一次" act={() => { finish(web) }} />
          : web ? <WebView controller={web} frame={{ maxWidth: 'infinity', height: 420 }} clipShape={{ type: 'rect', cornerRadius: RADIUS, style: 'continuous' }} background={<RoundedRectangle cornerRadius={RADIUS} style="continuous" fill="secondarySystemGroupedBackground" />} /> : <ProgressView />}
      <Note text={note || '上面是抖音官方的登录面板，填手机号和验证码，要滑块验证时也在里面完成，登录好了会自动读订单。登录信息只存在这台设备的钥匙串里，只发给抖音。抖音、极速版和头条用同一个账号买的都能看到。'} color={note ? ink(STATE.warn) : undefined} />
    </Page>
  )
}

function Sheet() {
  const dismiss = Navigation.useDismiss()
  return <NavigationStack><DouyinPage onDone={() => dismiss(true)} bar={{ topBarLeading: <Button title="关闭" systemImage="xmark" action={() => dismiss(false)} /> }} /></NavigationStack>
}
/** 从物流页和订单页重新登录 */
export async function openDyInPage() {
  if (!await Navigation.present<boolean>({ element: <Sheet /> })) throw new ParcelError('login', '还没登录成功，再试一次')
}
