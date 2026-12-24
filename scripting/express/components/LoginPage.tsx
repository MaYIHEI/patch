// 登录淘宝: 官方网页登录为主, 扫码备用. 手机号、密码、验证码都由用户在淘宝的页面里填, 这里只收登录后的 Cookie
import { Button, Image, VStack, useEffect, useRef, useState } from 'scripting'
import { BRANDS } from '../accounts'
import { ActionRow, Card, Group, Note, Page, Wide } from '../kit'
import { ParcelError, startQr } from '../taobao'
import { Head } from './Logo'
import { webLogin } from './Official'

export function LoginPage(props: { onDone: () => void }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [qr, setQr] = useState<UIImage | null>(null)
  const run = useRef(0)           // 离开页面或重新出码时加一, 旧的轮询就停
  useEffect(() => () => { run.current++ }, [])

  const say = (e: unknown) => setNote(e instanceof ParcelError && e.kind === 'login' ? '还没登录成功，再试一次' : (e as Error).message)

  async function byWeb() {
    run.current++
    setQr(null)
    setBusy(true)
    setNote('')
    try {
      await webLogin()
      props.onDone()
    } catch (e) { say(e) }
    setBusy(false)
  }

  async function byQr() {
    const me = ++run.current
    setBusy(true)
    setNote('正在申请二维码…')
    try {
      const s = await startQr(), image = await QRCode.generate(s.content)
      if (!image) throw new Error('二维码没画出来，改用网页登录')
      if (me !== run.current) return
      setQr(image)
      setBusy(false)
      setNote('等待扫码…')
      const end = Date.now() + 5 * 60_000
      // 先查再看时间: 去淘宝确认时脚本会暂停, 回来要再查一次
      for (;;) {
        let st: Awaited<ReturnType<typeof s.poll>> = 'NEW'
        try { st = await s.poll() } catch (e) { if (e instanceof ParcelError) throw e }
        if (me !== run.current) return
        if (st === 'CONFIRMED') return props.onDone()
        if (st === 'EXPIRED' || Date.now() > end) throw new Error('二维码过期了，重新申请一张')
        setNote(st === 'SCANED' ? '已扫码，在淘宝里点「确认登录」' : '等待扫码…')
        await new Promise<void>(ok => { setTimeout(ok, 2000) })
      }
    } catch (e) {
      if (me !== run.current) return
      setQr(null)
      setBusy(false)
      say(e)
    }
  }

  async function saveQr() {
    const png = qr?.toPNGData()
    setNote(png && await Photos.savePhoto(png) ? '已存到相册。打开淘宝的扫一扫，从相册选这张图，确认后回到这里' : '没存进相册，检查一下照片权限')
  }

  return (
    <Page title="登录淘宝">
      <Head a={BRANDS.taobao} />
      <Wide text="用官方网页登录" act={byWeb} disabled={busy} />
      <Note text="就用这台手机时选这个。在淘宝官方页面里用短信或密码登录，登录好了点右上角「完成」。登录信息只存在这台设备的钥匙串里。" />
      <Group note="有另一台设备时，用登录着淘宝的手机扫。">
        <ActionRow icon="qrcode" title={qr ? '换一张二维码' : '用淘宝扫码登录'} action={byQr} disabled={busy} />
      </Group>
      {note ? <Note text={note} color="label" /> : null}
      {qr ? (
        <Card inner={18}><VStack spacing={12} frame={{ maxWidth: 'infinity' }}>
          <Image image={qr} resizable scaleToFit frame={{ width: 220, height: 220 }} padding={12} background="white" />
          <Button title="存到相册" action={saveQr} />
        </VStack></Card>
      ) : null}
    </Page>
  )
}
