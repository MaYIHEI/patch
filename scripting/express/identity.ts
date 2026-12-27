// 身份码. 码只留在内存里, 不存不记
// - 用存着的登录直接向平台要码, 自己画
// - 拼多多、京东直接要不到时, 在后台打开官方的身份码网页, 把画好的条码原样拿出来
// 网址、页面上的位置和拼多多的处理来自 xianhe51920/handycode (MIT, 见 LICENSE)
import { kdCode } from './jdexpress'
import { authorized } from './cainiao'
import { log, place } from './log'
import { SHOPS, jdCookie, pddCode, pddCodeIn, openHidden, shopState } from './shops'
import { ParcelError, identityCode, loginState } from './taobao'
import type { IdInfo } from './taobao'

export type CodeKind = 'cainiao' | 'taobao' | 'pdd' | 'jd'
type Site = { name: string; use: string; url: string; every: number; login: RegExp; state: () => 'none' | 'ok' | 'expired'; image: string; phone: string; text: string }
export const CODES: Record<CodeKind, Site> = {
  cainiao: { name: '菜鸟', use: '菜鸟驿站', every: 10, state: loginState, login: /^$/, url: 'https://page.cainiao.com/cn-app-web/identity-code/index.html#/', image: '', phone: '', text: '' },
  taobao: {
    name: '淘宝', use: '菜鸟驿站和淘宝合作的代收点', every: 3, state: loginState, login: /^$/,
    url: 'https://pages-fast.m.taobao.com/wow/z/uniapp/1011717/last-mile-fe/end-collect-platform/identity-code',
    image: '', phone: '', text: '',
  },
  pdd: {
    name: '拼多多', use: '多多驿站和合作的代收点', every: 10, state: () => shopState('pdd'), login: SHOPS.pdd.login,
    url: 'https://mobile.yangkeduo.com/mdkd/package?tab=ID_CODE',
    image: '.identification-code-img,.identification-qr-code-svg', phone: '.identification-code-mobile-info', text: '.identification-code-content-code',
  },
  jd: {
    name: '京东', use: '京东快递服务站', every: 20, state: () => shopState('jd'), login: SHOPS.jd.login,
    url: 'https://convenient-h5.jd.com/identityCode?channel=xueshengjirukou',
    image: '#root .qr svg', phone: '#root .font-18', text: '',
  },
}
export const CODE_KINDS = Object.keys(CODES) as CodeKind[]

/** 在官方页面里跑. 条码是图片的直接拿; 是 svg 的先画成图片, 画好要等下一次来拿 */
export const probeOf = (x: Pick<Site, 'image' | 'phone' | 'text'>) => `(function(){
  function textOf(q){ var e = q && document.querySelector(q); return e ? e.textContent.trim() : '' }
  var out = { image: '', phone: (textOf(${JSON.stringify(x.phone)}).match(/1\\d{2}[*＊•\\d]{4}\\d{4}/) || [''])[0].replace(/^(\\d{3}).{4}/, '$1****'), text: textOf(${JSON.stringify(x.text)}), login: false }
  out.login = Array.from(document.querySelectorAll('iframe')).some(function(f){ return /^https:\\/\\/(login|passport)\\./.test(f.src) && f.getBoundingClientRect().height > 100 })
  var e = document.querySelector(${JSON.stringify(x.image)})
  if (!e) return JSON.stringify(out)
  if (e.tagName.toLowerCase() === 'img') { if (e.complete && e.naturalWidth && /^data:image/.test(e.src)) out.image = e.src; return JSON.stringify(out) }
  if (e.childElementCount < 1 || document.querySelector('.van-loading')) return JSON.stringify(out)
  var s = new XMLSerializer().serializeToString(e), was = window.__expressCode || {}
  if (was.s === s) { out.image = was.image; return JSON.stringify(out) }
  var now = window.__expressCode = { s: s, image: '' }, box = e.getBoundingClientRect(), view = e.viewBox && e.viewBox.baseVal
  var w = Math.round(box.width || view && view.width || 300), h = Math.round(box.height || view && view.height || 100), copy = e.cloneNode(true)
  if (!e.getAttribute('viewBox') && +e.getAttribute('width')) copy.setAttribute('viewBox', '0 0 ' + parseFloat(e.getAttribute('width')) + ' ' + parseFloat(e.getAttribute('height')))
  copy.removeAttribute('style'); copy.setAttribute('width', w * 4); copy.setAttribute('height', h * 4)
  var i = new Image()
  i.onload = function(){ var c = document.createElement('canvas'), g = c.getContext('2d'); c.width = w * 4; c.height = h * 4; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0, c.width, c.height); now.image = c.toDataURL('image/png') }
  i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy))
  return JSON.stringify(out)
})()`

/** off: 淘宝没授权, 要用户先同意 */
export type Code = { state: 'loading' | 'login' | 'off' | 'ok' | 'failed'; image?: UIImage; phone?: string; text?: string; until?: number; info?: IdInfo; why?: string }
type Open = { web: WebViewController | null; now: Code; closed: boolean }
const opened: Partial<Record<CodeKind, Open>> = {}
const listeners = new Set<() => void>()
export const codeNow = (kind: CodeKind): Code => opened[kind]?.now ?? { state: CODES[kind].state() === 'ok' ? 'loading' : 'login' }
export function onCode(f: () => void) { listeners.add(f); return () => { listeners.delete(f) } }
const sleep = (ms: number) => new Promise<void>(ok => { setTimeout(ok, ms) })

/** 直接向平台要码, 到时间换新的. 返回 false 是要不到, 可以换网页试 */
async function direct(kind: CodeKind, me: Open, set: (now: Code) => void): Promise<boolean> {
  while (!me.closed) {
    let got: IdInfo | null
    try { got = await (kind === 'jd' ? kdCode(jdCookie()) : kind === 'pdd' ? pddCode() : identityCode(kind)) } catch (e) {
      if (me.closed) return true
      log(`身份码 ${kind}: ${(e as Error).message}`)
      if (kind === 'jd') return false
      if (e instanceof ParcelError && e.kind === 'login') { set({ state: 'login' }); return true }
      let why = (e as Error).message
      // 没给码时看一眼是不是没授权. 是就停下等用户点, 不再去要
      if (kind === 'taobao' && e instanceof ParcelError && e.kind === 'net') {
        const on = await authorized().catch(() => null)
        if (me.closed) return true
        if (on === false) { log(`身份码 ${kind}: 没授权`); set({ state: 'off' }); return true }
        why = on ? '已经授权，但平台这次没给码，过一会儿再试' : '平台没给码，也没查到有没有授权，稍后再试'
      }
      set({ state: 'failed', why })
      return true
    }
    if (me.closed) return true
    if (!got) return false
    const until = Date.now() + got.seconds * 1000 - 5000
    log(`身份码 ${kind}: 出码了`)
    set({ state: 'ok', text: got.code, phone: got.phone, until, info: got })
    while (Date.now() < until && !me.closed) await sleep(1000)
  }
  return true
}

const WAIT = 25_000
/** 打开着的就接着用, 官方页面会自己换新码 */
export async function startCode(kind: CodeKind) {
  const site = CODES[kind]
  if (opened[kind] || site.state() !== 'ok') return
  const me: Open = opened[kind] = { web: null, now: { state: 'loading' }, closed: false }
  const set = (now: Code) => { me.now = now; listeners.forEach(f => f()) }
  set(me.now)
  if (await direct(kind, me, set)) return
  if (me.closed) return
  if (kind === 'cainiao' || kind === 'taobao') return
  log(`身份码 ${kind}: 改用隐藏的官方页面`)
  try {
    const { web, extra } = await openHidden(kind, site.url)
    if (me.closed) return web.dispose()
    me.web = web
    let last = '', atLogin = 0
    for (const since = Date.now(); !me.closed;) {
      await sleep(last ? 1500 : 300)
      if (me.closed) return
      const got = JSON.parse(String(await web.evaluateJavaScript<any>(probeOf(site)).catch(() => null) || 'null'))
      if (me.closed) return
      atLogin = got?.login || site.login.test(web.url ?? '') ? atLogin + 1 : 0
      if (atLogin > 5) { log(`身份码 ${kind}: 官方页面要登录, 停在 ${place(web.url ?? '')}`); stopCode(kind); opened[kind] = { ...me, web: null, now: { state: 'login' } }; listeners.forEach(f => f()); return }
      const code = kind === 'pdd' ? pddCodeIn(extra) : null
      if (code) {
        if (!last) log(`身份码 ${kind}: 从官方页面拿到了`)
        if (code.code !== last) set({ state: 'ok', text: code.code, phone: code.phone, until: Date.now() + code.seconds * 1000 })
        last = code.code
      } else if (got?.image && got.image !== last) {
        const data = Data.fromBase64String(got.image.slice(got.image.indexOf(',') + 1)), image = data && UIImage.fromData(data)
        if (!image) throw new Error('条码图片打不开')
        if (!last) log(`身份码 ${kind}: 从官方页面拿到了`)
        last = got.image
        set({ state: 'ok', image, phone: got.phone, text: got.text, until: Date.now() + site.every * 60_000 })
      }
      if (!last && Date.now() - since > WAIT) throw new Error('页面上没有条码')
    }
  } catch (e) {
    console.error(e)
    const saw = String(await me.web?.evaluateJavaScript<any>(`return ['identification-code-generating', 'identification-code-img', 'identification-code-content-code', 'guide-bind-phone-wrapper'].filter(function(c){ return document.querySelector('.' + c) }).join(' ')`).catch(() => '') ?? '')
    log(`身份码 ${kind}: ${(e as Error).message}, 停在 ${place(me.web?.url ?? '')}${saw && `, 页面上有 ${saw}`}`)
    if (!me.closed) { me.web?.dispose(); me.web = null; me.closed = true; set({ state: 'failed' }) }
  }
}
export function stopCode(kind: CodeKind) {
  const x = opened[kind]
  if (!x) return
  x.closed = true
  x.web?.dispose()
  delete opened[kind]
}
/** 正看着身份码时重新要一次. 没在看就不要 */
export const retryCode = (kind: CodeKind) => { if (opened[kind]) { stopCode(kind); startCode(kind) } }
export const stopCodes = () => CODE_KINDS.forEach(stopCode)
