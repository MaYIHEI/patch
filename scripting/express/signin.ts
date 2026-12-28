// 在各家官方登录页里替用户填手机号、密码和验证码, 看页面走到哪一步. 京东、拼多多、小米、顺丰、淘宝、抖音共用
// - 只填用户刚输入的, 不存, 不进日志
// - 滑块、选账号、身份验证这些不替用户做. 只有滑块那一块会自动露出来, 整页要用户点了才显示
import { log } from './log'
import { UA } from './taobao'

export type SiteId = 'jd' | 'pdd' | 'mi' | 'sf' | 'taobao' | 'dy'
export type Way = 'sms' | 'pwd' | 'qr'
const GEETEST = `[class*=geetest]{-webkit-tap-highlight-color:transparent;-webkit-touch-callout:none;-webkit-user-select:none}
.geetest_submit:active{opacity:.7!important}
.geetest_popup_ghost{background:none!important}
.geetest_box{box-shadow:none!important;border:0!important}
.geetest_status_bar,.geetest_close,.geetest_close_tips,.geetest_box_layer{display:none!important}
.geetest_text_tips{font:600 14px/24px -apple-system,sans-serif!important;white-space:nowrap}
.geetest_window,.geetest_bg{border-radius:14px!important;overflow:hidden}
.geetest_submit{border-radius:26px!important;background:#007aff!important}
.geetest_submit_tips{font:600 17px/24px -apple-system,sans-serif!important;color:#fff!important}
@media(prefers-color-scheme:dark){body,.geetest_box,.geetest_header,.geetest_container,.geetest_footer{background:#1c1c1e!important}
.geetest_text_tips{color:#fff!important}.geetest_ques_tips,.geetest_refresh,.geetest_voice{filter:invert(1) hue-rotate(180deg)}}`
const TAP = `html[data-tap] body *{visibility:hidden!important}
html[data-tap] [data-tap],html[data-tap] [data-tap] *{visibility:visible!important}
html[data-tap] [data-tap]{position:fixed!important;left:0!important;width:100vw!important;height:50px!important;margin:0!important;padding:0!important;border-radius:0!important;background:#007aff!important;color:#fff!important;font:600 17px/50px -apple-system,sans-serif!important;text-align:center!important;display:block!important;opacity:1!important;z-index:2147483647!important;-webkit-tap-highlight-color:transparent;-webkit-user-select:none}
html[data-tap] [data-tap] *{color:#fff!important;font:inherit!important}
html[data-tap] [data-tap]:active{opacity:.7!important}
html[data-tap] [data-up]{transform:none!important;animation:none!important;filter:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important;will-change:auto!important;overflow:visible!important;contain:none!important}
html[data-tap] [data-tap=row]{height:52px!important;line-height:52px!important;background:#fff!important;color:#007aff!important;font-weight:400!important;box-shadow:inset 0 -.5px #c6c6c8!important}
html[data-tap] [data-tap=row] *{color:#007aff!important}
@media(prefers-color-scheme:dark){html[data-tap] [data-tap=row]{background:#1c1c1e!important;box-shadow:inset 0 -.5px #38383a!important}}`
/** 页面上的东西怎么找. 有几个的取第一个看得见的. text: 开头的按写的字找 */
type Site = {
  home: string              // 官方域名. 网页被带去别处时不填
  ways: Way[]; terms: string
  first?: string            // 要先点开手机登录
  phone: string; next?: string; send: string; code: string; go?: string; again: string
  user?: string; password?: string; enter?: string; toPwd?: string; toSms?: string
  agree: string
  cells?: string            // 验证码几位, 数格子. 没有就是六位
  scan?: string; qr?: string
  css?: string              // 验证那一块的样子, 改成和咱们的卡片、按钮一样
  tap?: boolean             // 按钮只认真人点. 官方那颗换成咱们的样子露出来, 由用户自己点
  foot?: string; fresh?: string            // foot: 验证最下面不用露的一条. fresh: 换一张
}
export const SITES: Record<SiteId, Site> = {
  jd: {
    home: 'jd.com', ways: ['sms', 'pwd'], terms: '京东用户服务协议和隐私政策', phone: 'input.mobile', send: '.getMsg-btn', code: '#authcode', go: 'a.btn', again: '.getMsg-btn',
    user: '#username', password: '#pwd', enter: 'a.btn', toPwd: '.planBLogin', toSms: '.planBLogin', agree: '.policy_tip-checkbox',
  },
  pdd: { home: 'yangkeduo.com|pinduoduo.com', ways: ['sms', 'qr'], terms: '拼多多服务协议与隐私政策', first: '.phone-login', phone: '#user-mobile', send: '#code-button', code: '#input-code', go: '#submit-button', again: '#code-button', agree: '.agreement-icon', scan: '.qrcode-login', qr: 'img.qr-code-box' },
  mi: {
    home: 'xiaomi.com|mi.com', ways: ['pwd', 'sms'], terms: '小米账号使用协议和隐私政策', phone: 'input[name=phone]', send: 'form button[type=submit]', code: 'input[name=ticket]', go: 'form button[type=submit]', again: '.miui-input-suffix button',
    user: 'input[name=account]', password: 'input[name=password]', enter: 'form button[type=submit]', toPwd: 'a[href*="/login/password"]', toSms: 'a[href*="/login/phone"]', agree: 'input.miui-checkbox-input',
  },
  sf: { home: 'sf-express.com', ways: ['sms'], terms: '顺丰用户协议和隐私政策', phone: '.mobile-wrap input', next: '.next-step', send: '.valid-btn', code: '.invisible-password', again: '.valid-btn', agree: '.login-checked', css: GEETEST, foot: '.geetest_footer', fresh: '.geetest_refresh' },
  taobao: {
    home: 'taobao.com', ways: ['sms', 'pwd', 'qr'], terms: '淘宝平台服务协议、隐私权政策、法律声明、支付宝及客户端服务协议和运营商协议', phone: '#fm-sms-login-id', send: '.fm-submit.sms-login', code: '.sim-input, #fm-smscode', go: '.fm-submit.sms-login', again: '.sms-container .code-button',
    user: '#fm-login-id', password: '#fm-login-password', enter: '.fm-submit.password-login', toPwd: 'a.password-login-link', toSms: 'a.sms-login-link', agree: '#fm-agreement-checkbox', cells: '.view-input',
  },
  // 样式名每次发版都变, 按编号和写的字找. 短信和密码两面的手机号是同一个样子, 所以看旁边有没有验证码
  dy: {
    home: 'douyin.com', ways: ['sms', 'pwd'], terms: '抖音用户协议和隐私政策', phone: 'body:has(#button-input) input[name=normal-input][type=tel]', send: 'span[aria-live][tabindex]', code: '#button-input', go: '#douyin_login_comp_btn_id', again: 'span[aria-live][tabindex]',
    user: 'input[name=normal-input][type=tel]', password: 'input[name=normal-input][type=password]', enter: '#douyin_login_comp_btn_id', toPwd: 'text:密码登录', toSms: 'text:验证码登录', agree: '', tap: true, css: TAP,
  },
}
/** 拼多多只给电脑浏览器出二维码 */
const DESK = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'

export type Act = { way: 'sms'; phone: string } | { way: 'pwd'; user: string; password: string } | { way: 'qr' } | { code: string } | 'again' | 'fresh'
/** form: 填手机号或密码. code: 等验证码. face: 要用户自己弄, 有 cut 的是滑块, 没有的要进官方页面. cut: 只露出这一段. scan: 要用 App 扫码. tap: 官方按钮在哪, 能不能点了. ask: 要验身份, 有这几种方式可选, 空的是二维码还没出来 */
export type Now = { form: boolean; code: boolean; face: boolean; len: number; again: string; bad: string; qr: string; cut?: { x: number; y: number; h: number; what: string }; scan?: boolean; tap?: { y: number; h: number; ready: boolean }; ask?: string[] }

const FIND = `
  var show = function (e) { return !!e && e.getClientRects().length > 0 }
  var q = function (s) { if (s && s.slice(0, 5) === 'text:') return [].slice.call(document.querySelectorAll('span,a,div')).filter(function (e) { return !e.children.length && show(e) && say(e) === s.slice(5) })[0] || null; return s ? [].slice.call(document.querySelectorAll(s)).filter(show)[0] || null : null }
  var say = function (e) { return e ? (e.innerText || e.textContent || '').replace(/\\s+/g, ' ').trim() : '' }
  var put = function (e, v) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, v)
    e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }))
  }
  var agree = function () { var e = q(S.agree); if (e && !e.checked && !/(^|\\s)(cur|checked)(\\s|$)/.test(e.className)) e.click() }
`
const withSite = (id: SiteId, body: string) => `var S = ${JSON.stringify(SITES[id])}\n${FIND}${body}`
/** 要填东西、点东西的, 只在官方页面里跑 */
const atHome = (id: SiteId, body: string) => withSite(id, `if (location.protocol !== 'https:' || !new RegExp('(^|\\\\.)(' + S.home.replace(/\\./g, '\\\\.') + ')$').test(location.hostname)) return ''\n${body}`)
/** 填好点一下. 一次只走一步, 点了发送或登录才返回 done */
export const fillJs = (id: SiteId, act: Exclude<Act, string | { code: string }>) => atHome(id, `
  var A = ${JSON.stringify(act)}, e
  if (A.way === 'qr') { if (q(S.qr)) return 'done'; e = q(S.scan); if (e) e.click(); return '' }
  if (S.first && !window.__opened) { e = q(S.first); if (!e) return ''; window.__opened = 1; e.click(); return '' }
  var pwd = A.way === 'pwd', a = q(pwd ? S.user : S.phone), b = pwd ? q(S.password) : null
  if (!a || pwd && !b) { e = q(pwd ? S.toPwd : S.toSms); if (e) e.click(); return '' }
  if (a.value.replace(/\\s/g, '') !== (pwd ? A.user : A.phone) || b && b.value !== A.password) { put(a, pwd ? A.user : A.phone); if (b) put(b, A.password); return '' }
  if (S.tap) return 'done'
  e = pwd ? null : q(S.next)
  if (e) { e.click(); return '' }
  agree()
  e = q(pwd ? S.enter : S.send)
  if (!e || e.disabled) return ''
  setTimeout(function () { e.click() }, 200); return 'done'`)
export const codeJs = (id: SiteId, code: string) => atHome(id, `
  var e = q(S.code); if (!e) return ''
  agree(); put(e, ''); put(e, ${JSON.stringify(code)})
  if (!S.tap) setTimeout(function () { var b = q(S.go); if (b && show(e)) b.click() }, 400); return 'done'`)
export const againJs = (id: SiteId) => atHome(id, `var e = q(S.again); if (e) e.click(); return ''`)
export const freshJs = (id: SiteId) => atHome(id, `var e = q(S.fresh) || S.tap && [].slice.call(document.querySelectorAll('span,div,p,button,a')).filter(function (e) { return show(e) && /^(点击)?(刷新|重新获取)(二维码)?$/.test(say(e)) }).pop(); if (e) e.click(); return ''`)
/** 露出来的那一块还在不在 */
const GONE = `var p = window.__part; return !p || !p.getClientRects().length || +getComputedStyle(p).opacity < 0.5 ? 'gone' : ''`
/** 看页面现在是什么样. whole: 用户要看整页. 其余时候藏过的一直藏着, 不然验证一完会闪一下 */
export const lookJs = (id: SiteId, qrWas: string, whole = false) => withSite(id, `
  var big = function (e) { var r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 150 && r.height > 90 && c.visibility !== 'hidden' && +c.opacity > 0 }
  var any = function (s, ok) { return [].slice.call(document.querySelectorAll(s)).filter(function (e) { return show(e) && ok(e) })[0] }
  var GUARD = '[class*="captcha" i],[id*="captcha" i],[class*="geetest" i],[class*="jcap" i],[class*="baxia-dialog" i],[id*="baxia-dialog" i],[class*="slider" i],iframe[src*="captcha" i],iframe[src*="verifycenter" i],iframe[src*="punish" i],.multi-accounts', guard = any(GUARD, big)
  var tip = any('[class*="toast" i],[class*="error" i],[class*="err-" i],[class*="helper-text" i]', function (e) { var t = say(e); return t.length > 2 && t.length < 50 && +getComputedStyle(e).opacity > 0 })
  var c = q(S.code), form = !!(q(S.phone) || q(S.user) || q(S.first) || (!c || q('.sim-input-tel')) && (q(S.toSms) || q(S.toPwd))), again = say(q(S.again)), pic = q(S.qr), src = pic ? pic.src : ''
  // 只露出验证那一块: 从认得出的地方往外找, 到快占满整页为止, 这样滑条和图不会分开
  var fits = function (e) { var r = e.getBoundingClientRect(); return r.height > 150 && r.width > 200 && r.top >= 0 && r.bottom <= innerHeight && r.height < innerHeight * 0.95 }
  var p = ${whole} ? null : any(GUARD + ',.geetest_box', function (e) { return big(e) && fits(e) }), cut
  for (var up = p && p.parentElement; up && up !== document.body && up.getBoundingClientRect().height < innerHeight * 0.95; up = up.parentElement) if (fits(up) && up.getBoundingClientRect().height >= p.getBoundingClientRect().height) p = up
  if (p) { var b = p.getBoundingClientRect(), f = q(S.foot); cut = { x: Math.round(b.left), y: Math.round(b.top), h: Math.round(b.height - (f ? f.getBoundingClientRect().height : 0)), what: (p.tagName + '#' + p.id + '.' + p.getAttribute('class')).slice(0, 80) } }
  window.__part = p
  ;[].slice.call(document.body ? document.body.children : []).forEach(function (e) {
    var hide = cut ? !e.contains(p) : ${!whole} && e.__was !== undefined
    if (hide && e.__was === undefined) { e.__was = e.style.visibility || ''; e.style.visibility = 'hidden' } else if (!hide && e.__was !== undefined) { e.style.visibility = e.__was; e.__was = undefined }
  })
  if (S.css && document.head && !document.getElementById('__look')) { var st = document.createElement('style'); st.id = '__look'; st.textContent = S.css; document.head.appendChild(st) }
  // 现在该点哪颗: 登录, 还是获取验证码. 倒数的时候没得点
  var tap, t = null, ready = false, ask, dlg = false, shot = null
  if (S.tap) {
    var full = function (e) { return e ? e.value.replace(/\\s/g, '') : '' }, w = q(S.password)
    if (w) { t = q(S.enter); ready = !!full(q(S.user)) && !!w.value } else if (full(c).length > 5) { t = q(S.go); ready = true } else if (c && !/\\d/.test(again)) { t = q(S.send); ready = full(q(S.phone)).length === 11 }
    // 登录时弹出的身份验证: 先是几种方式, 选了以后是二维码
    var leaf = function (re) { return [].slice.call(document.querySelectorAll('span,div,p,button,a,li,h1,h2,h3')).filter(function (e) { return !e.children.length && show(e) && re.test(say(e)) }) }
    dlg = !!leaf(/^.{2,8}验证$/)[0]
    if (dlg || /扫一扫|扫码|二维码/.test(say(document.body))) shot = [].slice.call(document.querySelectorAll('img,canvas,svg')).filter(function (e) { var r = e.getBoundingClientRect(); return show(e) && (e.tagName !== 'svg' || e.innerHTML.length > 1500 && !e.querySelector('[clip-path]')) && r.width > 90 && r.width < 340 && Math.abs(r.width - r.height) < 6 })[0] || null
    var ways = !shot && leaf(/^(身份|安全)验证$/)[0] ? leaf(/^.{2,8}验证$/).filter(function (e) { return !/^(身份|安全)验证$/.test(say(e)) }) : []
    if (dlg || shot) t = null
    if (guard || ${whole}) { t = null; ways = [] }
    var on = t ? [t] : ways
    ;[].slice.call(document.querySelectorAll('body [data-tap],[data-up]')).forEach(function (e) { if (on.indexOf(e) < 0 && e.hasAttribute('data-tap')) { e.removeAttribute('data-tap'); e.style.removeProperty('top') } if (!on.some(function (x) { return x !== e && e.contains(x) })) e.removeAttribute('data-up') })
    document.documentElement.toggleAttribute('data-tap', !!on.length)
    on.forEach(function (e, i) {
      e.setAttribute('data-tap', t ? '' : 'row'); e.style.setProperty('top', i * 52 + 'px', 'important')
      for (var u = e.parentElement; u && u !== document.body; u = u.parentElement) u.setAttribute('data-up', '')
    })
    if (on.length) { var tr = on[0].getBoundingClientRect(); tap = { y: Math.round(tr.top), h: Math.round(tr.height) * on.length, ready: t ? ready : true } }
    if (dlg && !shot) ask = ways.map(say)
    if (shot) { var sr = shot.getBoundingClientRect(); pic = shot; src = /^data:image\\/(png|jpe?g)/.test(shot.src || '') ? shot.src : 'shot:' + [sr.left, sr.top, sr.width, sr.height].map(Math.round).join() }
    // 样式名会变, 报错按字认: 页面上本来没有的那句
    tip = any('span,div,p', function (e) { var x = say(e); return !e.children.length && (!dlg && !shot || /失效|过期|失败|错误|频繁|异常|超时|不正确|不匹配/.test(x)) && x.length > 3 && x.length < 50 && !/^(验证码登录|密码登录|获取验证码|收不到验证码.*|重新(获取|发送).*|登录即代表.*|用户协议|隐私政策|忘记密码.*|\\+\\d+|.*\\d+ ?[sS秒].*)$/.test(x) })
  }
  return JSON.stringify({ tap: tap, ask: ask, dlg: dlg, host: location.hostname, pic: !!pic, cut: cut, scan: /扫一扫/.test(say(document.body)), form: form, box: !!c && !q('.sim-input-tel'), code: !!c && !q('.sim-input-tel') && (!form || /\\d/.test(again)), guard: !!guard, len: S.cells && document.querySelectorAll(S.cells).length || 6, again: again.slice(0, 20), bad: say(tip), qr: src.slice(-40) === ${JSON.stringify(qrWas.slice(-40))} ? '' : src, blank: !document.body || (document.body.innerText || '').trim().length < 5 && !q('input,img,iframe') })`)

const DEAD = '登录页没打开，看看网络再试一次'
/** 一直看着页面, 直到登录好或用户离开. 离开时 take 返回 stop */
export async function drive(id: SiteId, web: WebViewController, ui: { now: (n: Now) => void; take: () => Act | 'stop' | null; whole?: () => boolean; got?: () => void }, ok: (web: WebViewController, seconds: number) => Promise<boolean>): Promise<void> {
  const run = (js: string) => web.evaluateJavaScript<any>(js).then(r => String(r ?? ''), () => '')
  let want: Exclude<Act, string | { code: string }> | null = null, did = 0, typed = false, desk = false, odd = 0, qr = '', at = '', part = '', shown = false, blind = 0          // shown: 正露着验证. blind: 有验证但认不出是哪一块, 过了几次
  let sure = false, gone = 0, host = ''          // sure: 验证码或密码交上去了. gone: 交完以后离开登录那一页多久了. host: 登录页的域名
  let waiting = false, was = '', bad = '', told = false, dark = 0          // waiting: 已经在等验证码. told: 点完以后页面报过错. was: 点之前就有的提示
  for (let i = 1; ; i++) {
    // 露着验证时看得勤一点, 一做完马上往下走
    for (let k = 0; k < 4; k++) { await new Promise<void>(ok => { setTimeout(ok, 125) }); if (shown && await run(GONE) === 'gone') break }
    const act = ui.take()
    if (act === 'stop') throw new Error('先不登了')
    if (await ok(web, i / 2)) { ui.got?.(); await new Promise<void>(ok => { setTimeout(ok, 1500) }); return }          // 等其他 Cookie 到齐
    if (act) { told = false; was = bad }
    if (act && typeof act === 'object' && 'way' in act) waiting = false
    if (act === 'again') { await run(againJs(id)); did = i; typed = sure = false } else if (act === 'fresh') await run(freshJs(id)); else if (act && 'code' in act) { await run(codeJs(id, act.code)); did = i; typed = sure = true } else if (act) {
      // 换成扫码要电脑版的页面, 换回来也要重开
      const scan = act.way === 'qr'
      if (scan !== desk) await web.setSettings({ customUserAgent: scan ? DESK : UA })
      if (scan || desk) await web.reloadFromOrigin()
      desk = scan
      want = act; did = i; typed = sure = false; qr = ''
    }
    if (want && await run(fillJs(id, want)) === 'done') { sure = SITES[id].tap || want.way !== 'sms'; want = null; did = i }
    // 等用户自己点, 多久都不算没动静
    if (SITES[id].tap) did = 0
    let n: { host: string; pic: boolean; form: boolean; box: boolean; code: boolean; guard: boolean; len: number; again: string; bad: string; qr: string; blank: boolean; cut?: Now['cut']; tap?: Now['tap']; ask?: string[]; dlg?: boolean; scan?: boolean }
    try { n = JSON.parse(await run(lookJs(id, qr, ui.whole?.()))) } catch { if (++dark > 40) throw new Error(DEAD); continue }          // 正在换页
    // 交上去以后官网会自己跳去首页或订单页, 那里的轮播图不是滑块, 字也不是报错. 接着等登录信息
    const left = sure && !n.form && !n.box && !n.pic && !n.dlg
    if (n.form || n.box) host = n.host
    if (left) { n.guard = false; n.cut = undefined; n.bad = ''; n.code = typed }
    gone = left ? gone + 1 : 0
    // 没网时一直是空的
    dark = n.blank && !n.guard && !n.form && !n.box ? dark + 1 : 0
    if (dark > 40) throw new Error(DEAD)
    // 京东、拼多多的手机号和验证码在同一页, 倒数完就看不出在等验证码了, 所以记着
    n.code ||= waiting && n.box
    // 顺丰一点发送就有验证码框, 验证还没弹出来. 没开始倒数的先等等, 免得来回跳
    if (n.code && !waiting && !n.cut && did && !/\d/.test(n.again) && i - did < 8) n.code = false
    if (n.guard && did) did = i
    waiting = n.code
    bad = n.bad
    if (!bad) was = ''
    else if (did && i > did && bad !== was) told = true
    // 二维码不是现成的图片时, 从页面上截下来. 三秒看一次换没换
    if (n.qr.startsWith('shot:')) {
      const [x, y, width, height] = n.qr.slice(5).split(',').map(Number)
      n.qr = !qr || i % 6 === 0 ? (await web.takeSnapshot({ rect: { x, y, width, height } }).catch(() => null))?.toPNGData()?.toBase64String() ?? '' : ''
    }
    if (n.qr) qr = n.qr
    else if (SITES[id].tap && !n.pic) qr = ''
    // 点完好一阵没动静, 或者停在不认识的页面上, 就让用户自己看
    odd = left || n.guard || n.blank || n.form || n.code || qr ? 0 : odd + 1
    shown = !!n.cut; blind = n.guard && !shown || n.dlg && !n.tap && !n.pic ? blind + 1 : 0
    const stuck = did > 0 && i - did > (want || typed ? 40 : 16) && !qr && !told && !n.blank && !left && (typed || !n.code)
    // 还在登录的网站上, 多半是要选账号或验身份; 去了别的地方就多等等
    const face = shown || blind > (n.guard ? 3 : 12) || odd > 12 || gone > (n.host === host && !/^www\./.test(host) ? 8 : 30) || stuck
    if (stuck) want = null          // 用户要自己在里面填了, 别再改他的
    const step = face ? `要在官方页面里弄, ${n.guard || n.dlg ? '滑块或选账号' : odd || gone ? '不认识的页面' : '没动静'}` : n.ask?.length ? `要验身份, 可以${n.ask.join('、')}` : SITES[id].tap && qr ? '等扫码验身份' : n.code ? '等验证码' : qr ? '等扫码' : ''
    if (n.cut && n.cut.what !== part) log(`${id} 验证: ${part = n.cut.what}, 高 ${n.cut.h}`)
    if (step && step !== at) log(`${id} 登录: ${at = step}`)
    ui.now({ form: n.form, code: n.code, face, len: n.len, again: n.again, bad: SITES[id].tap || did && i > did + 1 ? n.bad : '', qr, cut: n.cut, tap: left ? undefined : n.tap, ask: n.ask, scan: n.scan })
  }
}
