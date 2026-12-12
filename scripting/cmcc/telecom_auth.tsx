// cmcc / telecom_auth.tsx
// 添加电信号: 在手机上完成电信的新设备授权
//
// 手机号 → 电信下发的滑块 (用户自己拖) → 短信验证码 → 服务密码
// - 滑块不做识别, 只把用户拖动的位置和轨迹原样交给电信; 没通过就换一张重新拖
// - 设备 ID 每次授权随机生成, 短信登录成功后被电信记为信任设备, 之后用它 + 服务密码登录
// - 只请求 189.cn, 滑块网页是本地 HTML, 不联网

import { Button, Navigation, SecureField, Text, TextField, WebView, useEffect, useState } from 'scripting'
import { addTelecomAccount } from './api'
import { _e } from './crypto'
import { Page, Panel } from './kit'
import { base64, post, rsa, shift, stamp } from './telecom'
import { CmccError } from './types'

type Session = { tel: string; device: string; key: string; isct: string; slider: { key: string; extra: string } }
type Drag = { distance: number; track: string; start: number; end: number }

// ────────────────────────────────────────────────────────────
// 接口
// ────────────────────────────────────────────────────────────
async function call(code: string, fieldData: Record<string, string>, head: Record<string, string> = {}): Promise<any> {
  const res = await post(`https://appgologinsz.189.cn/login/client/${code}`, {
    headerInfos: {
      code, clientType: '#13.4.0#channel50#iPhone 11 Pro Max#', timestamp: stamp(),
      shopId: '20004', source: '120002', sourcePassword: 'TiqmIZ',
      userLoginName: '', token: '', provinceCode: '', broadAccount: '', broadToken: '', fixedLineAccount: '', fixedLineToken: '',
      ...head,
    },
    content: { attach: 'iPhone', fieldData },
  }, { 'User-Agent': 'P216010901' })
  if (!res?.responseData) throw new CmccError('schema', '电信返回的格式不对')
  return res.responseData
}

const fail = (what: string, r: any) =>
  new CmccError('auth', `${what}: ${[r?.resultCode, r?.resultDesc].filter(Boolean).join(' ') || '电信没有说明原因'}`)

const randomCode = (s: Session, sign: string) => call('getLoginRandomCode', {
  deviceUid: s.device, imsi: '', key: s.key, payType: '', phoneNum: shift(s.tel), salesProdId: '', scene: '55',
  signSignatureString: sign, validationCode: '',
})

function keep(s: Session, data: any): void {
  if (data?.key) s.key = String(data.key)
  if (data?.isChinatelecom != null) s.isct = String(data.isChinatelecom)
}

/** 取一张滑块, 这一步不发短信 */
async function getSlider(s: Session): Promise<{ bg: string; piece: string }> {
  keep(s, (await randomCode(s, '')).data)
  const r = await call('getSliderVerificationPicture', { account: shift(s.tel), clientType: '1', deviceUid: shift(s.device), scene: '1' })
  const d = r.data
  const bg = d?.backgroundImg ?? d?.bigImg, piece = d?.sliderImg ?? d?.smallImg
  if (!bg || !piece || !d.key || !d.extra) throw fail('没拿到滑块', r)
  s.slider = { key: String(d.key), extra: String(d.extra) }
  return { bg: image(bg), piece: image(piece) }
}

/** 提交用户的拖动结果, 通过后发一条短信. 返回 false 表示滑块没通过 */
async function sendSms(s: Session, drag: Drag): Promise<boolean> {
  const key = Data.fromBase64String(s.slider.extra)?.toUint8Array()
  if (key?.length !== 16) throw new CmccError('schema', '电信滑块的格式变了')
  const check = await call('verificationSliderPicture', {
    account: shift(s.tel), clientType: '1', deviceUid: shift(s.device), key: s.slider.key, scene: '1', shopId: '20002',
    distance: ecb(drag.distance.toFixed(4), key), slidingTrack: ecb(drag.track, key),
    startTime: ecb(String(drag.start), key), endTime: ecb(String(drag.end), key),
  })
  const sign = check.data?.signSignatureString
  if (!sign) return false
  const r = await randomCode(s, String(sign))
  keep(s, r.data)
  if (!['0', '0000'].includes(String(r.resultCode)) && !/成功|60s|重复获取/.test(String(r.resultDesc))) throw fail('短信没发出', r)
  return true
}

/** 短信登录, 成功后这个设备 ID 就是信任设备 */
async function smsLogin(s: Session, code: string): Promise<void> {
  const ts = stamp()
  const r = await call('userLoginNormal', {
    accountType: '', authentication: base64([...shift(code)].map(c => c.charCodeAt(0))), clientType: '1', deviceUid: s.device,
    isChinatelecom: s.isct, loginAuthCipherAsymmertric: rsa(`iPhone 11 16.1.${s.device.slice(0, 12)}${s.tel}${ts}${code}0$$$0.`),
    loginType: '2', phoneNum: shift(s.tel), signSignatureString: '', systemVersion: '16.1.1',
  }, { userLoginName: shift(s.tel), timestamp: ts })
  if (!r.data?.loginSuccessResult?.token) throw fail('短信登录失败', r)
}

/** AES-128-ECB + PKCS7: crypto.ts 只有 CBC, 逐块用全 0 IV 加密取第一块, 结果相同 */
function ecb(text: string, key: Uint8Array): string {
  const iv = new Uint8Array(16)
  const out: number[] = []
  for (let i = 0; i <= text.length; i += 16) {
    out.push(...Data.fromBase64String(_e(text.slice(i, i + 16), key, iv))!.toUint8Array()!.slice(0, 16))
  }
  return base64(out)
}

/** 只收 base64 图片: 内容会拼进本地网页 */
function image(v: unknown): string {
  const b64 = String(v).replace(/^data:image\/(png|jpeg);base64,/, '').replace(/\s/g, '')
  if (!/^[A-Za-z0-9+/=]+$/.test(b64)) throw new CmccError('schema', '电信滑块图片的格式变了')
  return `data:image/png;base64,${b64}`
}

// ────────────────────────────────────────────────────────────
// 滑块网页. 位置 = 拼图可见部分左边缘 / 可移动范围 (0~1), 轨迹每项「位置#0.000#毫秒」
// ────────────────────────────────────────────────────────────
const sliderHtml = (bg: string, piece: string) => `<!doctype html>
<meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no">
<style>
:root{color-scheme:light dark}
body{margin:0;-webkit-user-select:none;user-select:none}
#box{position:relative;overflow:hidden;border-radius:10px}
#bg{display:block;width:100%}
#piece{position:absolute;top:0;left:0}
#bar{width:100%;margin:18px 0 10px;height:32px;touch-action:none}
</style>
<div id="box"><img id="bg" src="${bg}"><img id="piece" src="${piece}"></div>
<input id="bar" type="range" min="0" max="1" step="any" value="0">
<script>
const $ = id => document.getElementById(id), send = m => webkit.messageHandlers.slider.postMessage(m)
const bg = $('bg'), piece = $('piece'), bar = $('bar')
let start = 0, end = 0, track = [], left = 0, travel = 0
function place() {
  const k = bg.clientWidth / bg.naturalWidth
  piece.style.width = piece.naturalWidth * k + 'px'
  piece.style.left = (bar.value * travel - left) * k + 'px'
}
Promise.all([bg.decode(), piece.decode()]).then(() => {
  // 拼图四周可能有透明边, 找出可见部分的左右边界
  const c = document.createElement('canvas'), w = c.width = piece.naturalWidth, h = c.height = piece.naturalHeight
  const g = c.getContext('2d')
  g.drawImage(piece, 0, 0)
  const px = g.getImageData(0, 0, w, h).data
  let right = -1
  left = w
  for (let i = 0; i < w * h; i++) if (px[i * 4 + 3] > 128) { const x = i % w; if (x < left) left = x; if (x > right) right = x }
  travel = bg.naturalWidth - (right - left + 1)
  if (right < 0 || travel <= 0) throw new Error('滑块图片尺寸不对')
  // 网页可能在显示之前就加载好, 宽度定下来后再摆一次拼图
  new ResizeObserver(() => { place(); send({ height: Math.ceil(bar.getBoundingClientRect().bottom) + 10 }) }).observe($('box'))
}).catch(e => send({ error: String(e.message || e) }))
bar.addEventListener('pointerdown', () => { start = start || Date.now() })
bar.addEventListener('input', () => {
  end = Date.now()
  start = start || end
  track.push(Number(bar.value).toFixed(3) + '#0.000#' + end)
  place()
})
bar.addEventListener('change', () => { if (track.length) send({ drag: { distance: Number(bar.value), track: track.join('%'), start, end } }) })
</script>`

// ────────────────────────────────────────────────────────────
// 页面
// ────────────────────────────────────────────────────────────
export function TelecomAuthPage(props: { onAdded: () => Promise<void> }) {
  const dismiss = Navigation.useDismiss()
  const [web] = useState(() => new WebViewController())
  const [step, setStep] = useState<'phone' | 'slider' | 'sms' | 'password'>('phone')
  const [session, setSession] = useState<Session | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [height, setHeight] = useState(260)
  const [tel, setTel] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    web.addScriptMessageHandler('slider', (m?: { height?: number; drag?: Drag; error?: string }) => {
      if (m?.height) setHeight(m.height)
      if (m?.drag) setDrag(m.drag)
      if (m?.error) setNote(`滑块显示失败: ${m.error}`)
      return true
    })
    return () => web.dispose()
  }, [])

  async function run(text: string, job: () => Promise<void>) {
    setBusy(true)
    setNote(text)
    try {
      await job()
    } catch (e) {
      setNote((e as Error).message)
    }
    setBusy(false)
  }

  async function showSlider(s: Session, text: string) {
    setDrag(null)
    const img = await getSlider(s)
    await web.loadHTML(sliderHtml(img.bg, img.piece))
    setSession(s)
    setStep('slider')
    setNote(text)
  }

  const begin = () => run('正在获取滑块...', async () => {
    const phone = tel.trim()
    if (!/^1\d{10}$/.test(phone)) throw new CmccError('schema', '手机号格式不对')
    const device = Crypto.generateSymmetricKey(128).toHexString()
    await showSlider({ tel: phone, device, key: '', isct: '0', slider: { key: '', extra: '' } }, '拖动滑块, 让拼图对准缺口')
  })

  const refresh = () => run('正在换一张...', () => showSlider(session!, '拖动滑块, 让拼图对准缺口'))

  const submitSlider = () => run('正在验证...', async () => {
    if (!(await sendSms(session!, drag!))) return showSlider(session!, '没对准, 换了一张, 请重新拖动')
    setStep('sms')
    setNote('短信已发送, 请输入 6 位验证码')
  })

  const submitSms = () => run('正在登录...', async () => {
    await smsLogin(session!, code.trim())
    setStep('password')
    setNote('这台设备已授权, 最后输入服务密码')
  })

  const finish = () => run('正在验证服务密码...', async () => {
    await addTelecomAccount(session!.tel, password.trim(), session!.device)
    await props.onAdded()
    dismiss()
  })

  return (
    <Page title="添加电信号">
      {step === 'phone' ? (
        <Panel title="手机号" note="电信要求新设备先授权: 自己拖一次滑块、收一条短信, 再输入服务密码。全程只连中国电信。">
          <TextField title="手机号" prompt="11 位手机号" value={tel} onChanged={setTel} keyboardType="numberPad" />
          <Button title="获取滑块" action={begin} disabled={busy || !tel.trim()} />
        </Panel>
      ) : null}
      {step === 'slider' ? (
        <Panel title="拖动滑块" note="松手后可以继续微调, 对准了再发短信。">
          <WebView controller={web} frame={{ maxWidth: 'infinity', height }} />
          <Button title="发送短信验证码" action={submitSlider} disabled={busy || !drag} />
          <Button title="换一张" action={refresh} disabled={busy} />
        </Panel>
      ) : null}
      {step === 'sms' ? (
        <Panel title="短信验证码">
          <TextField title="验证码" prompt="6 位数字" value={code} onChanged={setCode} keyboardType="numberPad" textContentType="oneTimeCode" />
          <Button title="下一步" action={submitSms} disabled={busy || !/^\d{6}$/.test(code.trim())} />
          <Button title="没收到, 重新拖滑块" action={refresh} disabled={busy} />
        </Panel>
      ) : null}
      {step === 'password' ? (
        <Panel title="服务密码" note="电信营业厅的服务密码, 只存在本机 Keychain。忘了可以在中国电信 App 里用短信重置; 输错不用重新收短信, 但不要连续试错。">
          <SecureField title="服务密码" prompt="服务密码" value={password} onChanged={setPassword} />
          <Button title="添加" action={finish} disabled={busy || !password.trim()} />
        </Panel>
      ) : null}
      {note ? <Text font={13} foregroundStyle="secondaryLabel">{note}</Text> : null}
    </Page>
  )
}
