// 丰巢柜里待取的件. 接口移植自 leizh25/fengchao (MIT, 见 LICENSE)
// - 手机号和短信验证码由用户填, 不保存; 登录凭证只存 Keychain, 只发给丰巢
// - 丰巢要求滑块验证时就停下, 不绕过
import { fetch } from 'scripting'
import { ParcelError, webImage } from './taobao'
import type { Parcel } from './taobao'

const HOST = 'https://consumer.fcbox.com'
const OP = '30b2718363204beeae98b7d03a75c3a4'
const KEY = 'express.fc'              // Keychain 存登录, Storage 存待取的件
const TTL = 10 * 60_000
const AppStorage = Storage as unknown as { get<T>(k: string): T | null; set(k: string, v: unknown): void; remove(k: string): void }
type Login = { auth: string; state: 'ok' | 'expired' }
type Boxes = { t: number; items: Parcel[]; shape: string }

const readLogin = (): Login | null => { const raw = Keychain.get(KEY); return raw ? JSON.parse(raw) as Login : null }
const saveLogin = (x: Login) => { if (!Keychain.set(KEY, JSON.stringify(x))) throw new ParcelError('net', '登录信息没能存进钥匙串') }
export const fcState = () => readLogin()?.state ?? 'none'
export function fcLogout() { Keychain.remove(KEY); AppStorage.remove(KEY) }

async function call(path: string, query: Record<string, string>, init: { method?: string; auth?: string; body?: unknown } = {}) {
  const res = await fetch(`${HOST}${path}?${Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`, {
    method: init.method ?? 'GET', timeout: 20,
    // 原项目开柜时正文是 JSON, 类型却写表单, 照着来
    headers: { ...(init.auth ? { Authorization: init.auth } : {}), ...(init.body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, ...(init.body ? { body: JSON.stringify(init.body) } : {}),
  } as any)
  if (res.status === 401) throw new ParcelError('login', '丰巢登录已过期，请重新登录')
  let body: any
  try { body = JSON.parse(await res.text()) } catch { throw new ParcelError('net', '丰巢返回的内容看不懂，稍后再试') }
  return { body, auth: res.headers.get('Authorization') ?? '' }
}
const why = (r: any) => String(r?.msg || r?.message || '没有说明原因')

// ── 登录 ────────────────────────────────────────────────
/** RSA 公钥加密 (PKCS#1 v1.5). Scripting 的 Crypto 没有这个, 用 BigInt 算 */
export function rsa(key: string, text: string): string {
  const der = Data.fromBase64String(key.replace(/-----[^-]+-----|\s/g, ''))?.toUint8Array()
  if (!der) throw new ParcelError('net', '丰巢给的公钥看不懂')
  // 公钥里有两个大整数: 模数和指数. 一层层拆开取出来
  const numbers: bigint[] = []
  const walk = (from: number, to: number) => {
    for (let i = from; i < to;) {
      const tag = der[i++]
      let len = der[i++]
      if (len > 127) { const n = len & 127; len = 0; for (let k = 0; k < n; k++) len = len * 256 + der[i++] }
      if (tag === 0x30) walk(i, i + len)
      else if (tag === 0x03) walk(i + 1, i + len)
      else if (tag === 0x02) numbers.push(BigInt('0x' + hex(der.slice(i, i + len))))
      i += len
    }
  }
  walk(0, der.length)
  const [mod, exp] = numbers
  if (!mod || !exp) throw new ParcelError('net', '丰巢给的公钥看不懂')
  const size = Math.ceil(mod.toString(16).length / 2), msg = [...text].map(c => c.charCodeAt(0)), pad: number[] = []
  while (pad.length < size - 3 - msg.length) pad.push(...Crypto.generateSymmetricKey(256).toUint8Array()!.filter(b => b))
  let base = BigInt('0x' + hex([0, 2, ...pad.slice(0, size - 3 - msg.length), 0, ...msg])), e = exp, out = BigInt(1)
  for (const two = BigInt(2), zero = BigInt(0); e > zero; e /= two) { if (e % two) out = out * base % mod; base = base * base % mod }
  return Data.fromIntArray(out.toString(16).padStart(size * 2, '0').match(/../g)!.map(h => parseInt(h, 16))).toBase64String()
}
const hex = (bytes: ArrayLike<number>) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
const md5 = (t: string) => Crypto.md5(Data.fromRawString(t, 'utf-8')!).toHexString()

export type FcCode = { login: (code: string) => Promise<void> }
/** 发短信验证码, 返回的 login 用收到的验证码登录 */
export async function sendCode(mobile: string): Promise<FcCode> {
  const same = { mobile, opCode: OP, nationCode: '86' }
  const first = (await call('/v1/account/secureCheckMobile', { ...same, type: '11' })).body, d = first.data
  if (!d?.keyOrder) throw new ParcelError('net', `丰巢没接受：${why(first)}`)
  if (String(d.needSliderCode) === 'true') throw new ParcelError('busy', '丰巢要求滑块验证，这里做不了。过几个小时再试，或者先用丰巢 App')
  const key = String(d.keyOrder).split(',').map(i => d[`key${i.trim()}`]).join('')
  const tail = `${d.timestamp}${d.clientIp}${d.requestCode}${OP}`
  const sign = (middle: string) => rsa(key, `86${mobile}${md5(`86${mobile}${middle}${tail}`)}`)
  const sent = (await call('/v1/account/secureSendCode', { ...same, type: '11', sliderTicket: '', sliderRandstr: '', sign: sign('11') }, { method: 'POST' })).body
  if (sent.success !== true && sent.code !== first.code) throw new ParcelError('net', `验证码没发出来：${why(sent)}`)
  return {
    async login(code) {
      const r = await call('/v1/account/secureLoginByPhone', { ...same, verifyCode: code, channel: '0', type: '1', weiXinUser: '', sign: sign(`${code}01`) }, { method: 'POST' })
      if (!r.auth) throw new ParcelError('net', `没登录成功：${why(r.body)}`)
      AppStorage.remove(KEY)
      saveLogin({ auth: r.auth, state: 'ok' })
    },
  }
}

// ── 待取的件 ────────────────────────────────────────────
const s = (v: unknown) => typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : ''
export function fromCabinets(cabinets: any[]): Parcel[] {
  return cabinets.flatMap(c => (Array.isArray(c?.boxes) ? c.boxes : []).flatMap((b: any) => (Array.isArray(b?.packages) ? b.packages : []).map((p: any): Parcel => {
    const id = s(p.expressId), address = s(c.address)
    return {
      no: /^[A-Za-z0-9]{8,30}$/.test(id) ? id.toUpperCase() : '', order: `fc:${id || s(p.code)}`, shop: 'fc', company: s(p.companyName) || '快递', logo: webImage(s(p.companyLogoUrl)), title: `${s(p.companyName) || '快递'}的包裹`,
      group: 'pickup', status: s(p.pickStatusDesc) || '待取件', code: s(p.code) || undefined, station: /丰巢/.test(address) ? address : `丰巢 ${address}`.trim(), time: s(p.sendTm) || undefined, to: s(p.clientMobile).match(/\d{4}$/)?.[0],
      box: id ? { id, spot: s(b.location) || undefined, courier: s(p.staffMobile) || undefined, fee: Number(p.totalCustodyFee) > 0 || undefined } : undefined,
    }
  })))
}

export const fcAt = () => AppStorage.get<Boxes>(KEY)?.t ?? 0
export const fcParcels = () => AppStorage.get<Boxes>(KEY)?.items ?? []

const waiting = (auth: string) => call('/post/mobilePick/queryWaitPick', { channelCode: 'ANDROID_FC_APP' }, { auth }).then(r => r.body)
/** 凭证过期了就记下来 */
function expire(e: unknown, login: Login) {
  if (e instanceof ParcelError && e.kind === 'login' && readLogin()?.auth === login.auth) saveLogin({ ...login, state: 'expired' })
}

/** 真的会打开柜门, 只在用户确认后调用, 不重试. 先重新查一次, 确认件还在柜里、不用付保管费 */
export async function openBox(id: string): Promise<void> {
  const login = readLogin()
  if (login?.state !== 'ok') throw new ParcelError('login', '丰巢登录已过期，请重新登录')
  let r: any
  try { r = await waiting(login.auth) } catch (e) { expire(e, login); throw e }
  const all = (Array.isArray(r.data?.cabinets) ? r.data.cabinets : []).flatMap((c: any) => (c?.boxes ?? []).flatMap((b: any) => (b?.packages ?? []).map((p: any) => ({ c, b, p }))))
  const hit = all.find((x: any) => s(x.p.expressId) === id)
  if (!hit) throw new ParcelError('net', '丰巢里已经没有这件了，可能取走了')
  const { c, b, p } = hit
  if (Number(p.totalCustodyFee) > 0) throw new ParcelError('net', '这件有保管费，要先在丰巢 App 里付')
  const same = { companyLogoUrl: s(p.companyLogoUrl), companyName: s(p.companyName), expressId: p.expressId, postId: p.postId ?? '' }
  let done: any
  try {
    done = (await call('/post/clientGet/openBox', {}, { method: 'POST', auth: login.auth, body: {
      cabinetCode: s(c.cabinetCode), channel: 'APP-ANDRIOD', clientMobile: s(p.clientMobile), cmdkType: '1', expressId: p.expressId, localActivityId: '', localAddress: s(c.address), localAllBoxIdList: b.boxId, localBoxGlobalRow: p.boxGlobalRow ?? '',
      localCode: s(p.code), localCurrBoxId: b.boxId, localDigitizationStatus: 0, localFromSource: '2', localOneClickOpenCabinetValidTime: '', localOrderId: '', localPopupTimeout: 120,
      localRefusePackages: [{ ...same, expressType: p.expressType ?? 1, localSelected: true, staffMobile: s(p.staffMobile) }],
      localRefuseSessionTokenTime: 120, localScanFirst: true, localScanTotal: 0, localSource: '0', localSupportVisual: false, mobilePickType: 'APP-ANDRIOD', pickType: 'ANDROID_PICK_MOBILE_APP', postId: p.postId ?? '',
    } })).body
  } catch (e) {
    expire(e, login)
    throw e instanceof ParcelError && e.kind === 'login' ? e : new ParcelError('net', '没收到丰巢的结果，柜门可能已经开了。先看一眼柜子，别连着点')
  }
  if (done.success !== true) throw new ParcelError('net', `柜门没开：${why(done)}`)
}

export async function loadBoxes(force = false): Promise<void> {
  const old = AppStorage.get<Boxes>(KEY), login = readLogin()
  if (login?.state !== 'ok' || (old && Date.now() - old.t < (force ? 60_000 : TTL))) return
  let r: any
  try { r = await waiting(login.auth) } catch (e) { expire(e, login); throw e }
  if (!r.data) throw new ParcelError('net', `丰巢没返回结果：${why(r)}`)
  if (readLogin()?.auth !== login.auth) return       // 查的途中退出了
  const list = Array.isArray(r.data.cabinets) ? r.data.cabinets : [], items = fromCabinets(list), one = list[0]?.boxes?.[0]?.packages?.[0]
  AppStorage.set(KEY, { t: Date.now(), items, shape: [`待取 ${items.length} 件, 有取件码 ${items.filter(x => x.code).length}`, `字段: ${Object.keys(r.data).join(' ')}`, `每件: ${Object.keys(one ?? {}).join(' ') || '没有'}`, `时间: ${s(one?.sendTm).replace(/\d/g, '0') || '没有'}`].join('\n') })
}
export const fcReport = () => fcState() === 'none' ? '' : `【丰巢】\n${AppStorage.get<Boxes>(KEY)?.shape ?? '还没有查到过'}`
