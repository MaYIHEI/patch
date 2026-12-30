// 拼多多的手机号管理. 号码列表直接问; 添加、改备注、解绑要短信和网页自己的校验, 在后台打开官方的「绑定手机号」页, 替用户填字、点按钮, 再读它收到的结果
// 手机号和验证码只填进拼多多自己的页面, 不存不记
import { pddPhones, open, stuck, until } from './shops'
import type { Web } from './shops'
import { ParcelError } from './taobao'
import { log } from './log'

export type PddPhone = { phone: string; name: string; common: boolean; shared: boolean }      // shared: 还被别的拼多多账号绑着
export const PDD_PHONES = 'https://mobile.yangkeduo.com/mdkd/cellPhoneList'
const sleep = (ms: number) => new Promise<void>(ok => { setTimeout(ok, ms) })
// 后台的网页没有尺寸, innerText 读到的全是空的, 所以都用 textContent
// 列表是服务器画好送来的, 字先出来, 按钮要等 React 接上才有反应, 接上的元素带 __react 开头的属性
const LIST = `var top = document.querySelector('.cell-phone-list-info'); if (window.__old || !top || !Object.keys(top).some(function(k){ return k.indexOf('__react') === 0 })) return ''
  var t = function(e, q){ var n = e.querySelector(q); return n ? n.textContent.trim() : '' }
  return JSON.stringify([].map.call(document.querySelectorAll('.cell-phone-list-item'), function(e){ return { phone: t(e, '.cell-phone-list-item-label-value'), name: t(e, '.cell-phone-list-item-label-tag'), common: !!e.querySelector('.selected'), shared: !!e.querySelector('.bind-other-account') } }))`
/** 点写着这几个字的那个, 有好几个时点最后弹出来的 */
const press = (words: string[]) => `var all = [].filter.call(document.querySelectorAll('div,span,button'), function(e){ return ${JSON.stringify(words)}.indexOf(e.textContent.trim()) >= 0 && e.getClientRects().length > 0 && ![].some.call(e.children, function(c){ return c.textContent && c.textContent.trim() === e.textContent.trim() }) })
  var b = all[all.length - 1]; if (!b) return false; b.click(); return true`
/** 网页用 React, 直接改 value 它不知道, 要走原生的 setter 再发 input */
const fill = (hint: string, text: string) => `var all = [].filter.call(document.querySelectorAll('input'), function(e){ return e.placeholder.indexOf(${JSON.stringify(hint)}) >= 0 }), e = all[all.length - 1]; if (!e) return false
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ${JSON.stringify(text)}); e.dispatchEvent(new Event('input', { bubbles: true })); return true`
const AGREE = `var all = document.querySelectorAll('[class*="contract-icon"]'), e = all[all.length - 1]; if (!e) return false; e.click(); return true`

/** 点这个号码那一行的按钮. 按前三位和后四位认, 中间怎么遮、排第几都不管; 对不上就不点, 免得解绑错. 有两行一样时才看是第几个 */
const inRow = (i: number, phone: string, words: string[]) => `var want = ${JSON.stringify(phone.replace(/\D/g, ''))}, all = [].slice.call(document.querySelectorAll('.cell-phone-list-item'))
  var same = all.filter(function(r){ var n = r.querySelector('.cell-phone-list-item-label-value'), t = n ? n.textContent.replace(/\\D/g, '') : ''; return t.length >= 7 && want.length >= 7 && t.slice(0, 3) === want.slice(0, 3) && t.slice(-4) === want.slice(-4) })
  var e = same.length === 1 ? same[0] : same.indexOf(all[${i}]) >= 0 ? all[${i}] : null; if (!e) return false
  var b = [].filter.call(e.querySelectorAll('span'), function(s){ return ${JSON.stringify(words)}.indexOf(s.textContent.trim()) >= 0 })[0]; if (!b) return false; b.click(); return true`

/** 打开着的一页, 用完要 close */
export class PddPhones {
  private room: Web | null = null
  private closed = false
  private agreed = false
  private wrong = ''
  private run = (js: string) => this.now().web.evaluateJavaScript<any>(js).catch(e => { this.wrong = String((e as Error)?.message ?? e); return null })
  close() { this.closed = true; this.room?.web.dispose(); this.room = null }

  async list(): Promise<PddPhone[]> { return await pddPhones() ?? this.page() }
  /** 打开官方页面. 改号码之前都重新打开, 页面里的才是最新的 */
  private async page(): Promise<PddPhone[]> {
    const room = this.room ??= await open('pdd')
    if (this.closed) { room.web.dispose(); throw new ParcelError('net', '已经关掉了') }
    room.extra.length = 0
    this.agreed = false
    try {
      // 新页面出来之前别把旧的列表当成新的
      await this.run('window.__old = 1; return 1')
      room.web.loadURL(PDD_PHONES)
      const got = await until('pdd', room.web, 20, () => this.closed ? '[]' : this.run(LIST))
      if (!got) throw await stuck('pdd', room.web, '拼多多没返回号码')
      return JSON.parse(String(got))
    } catch (e) {
      // 登录或验证之后要重新开, 才带得上新的登录
      room.web.dispose()
      this.room = null
      throw e
    }
  }

  private now() {
    if (!this.room) throw new ParcelError('net', '拼多多的页面已经关掉，重新打开这一页')
    return this.room
  }
  private async step(js: string) {
    this.now()
    this.wrong = ''
    // 弹窗出来要一点时间
    for (let i = 0; i < 12; i++) { if (await this.run(js)) return; await sleep(250) }
    const seen = await this.run(`return [].map.call(document.querySelectorAll('[class*="modal-warp"]'), function(e){ return (e.textContent.match(/解绑|解除|绑定|确认|确定|取消|验证码|手机号|知道了|失败|频繁|成功/g) || ['别的字']).join(' ') }).join(' / ').slice(0, 150)`), wrong = this.wrong
    const rows = await this.run(`return document.querySelectorAll('.cell-phone-list-item').length`)          // 里面有家人的称呼, 只记几行. 弹窗也只记认得的词
    log(`拼多多号码: 没找到要点的地方, 弹窗 ${seen || '没有'}, 找的是 ${js.match(/\["[^\]]*"\]/)?.[0] ?? '输入框'}, 列表 ${rows || 0} 行${wrong && `, 出错 ${wrong}`}`)
    throw new ParcelError('net', '拼多多的页面变了，没找到要点的地方')
  }
  /** 做一步, 等这个接口的回应. 没成功时用拼多多自己说的原因 */
  private async ask(url: RegExp, js: string, ok: (r: any) => boolean): Promise<void> {
    const { extra } = this.now()
    extra.length = 0
    await this.step(js)
    for (let i = 0; i < 60; i++) {
      const r = extra.find(r => url.test(String(r?.__url)))
      if (r) {
        if (ok(r)) return
        log(`拼多多号码: ${url.source} 没成功, ${r.error_code ?? ''} ${r.error_msg ?? r.errorMsg ?? `字段 ${Object.keys(r).join(' ')}`}`)
        throw new ParcelError('net', String(r.error_msg || r.errorMsg || '拼多多没办成，稍后再试'))
      }
      await sleep(250)
    }
    log(`拼多多号码: ${url.source} 等了 15 秒没有回应`)
    throw await stuck('pdd', this.now().web, '拼多多没有回应')
  }

  /** 发验证码. 用户要先同意拼多多的服务条款 */
  async sendCode(phone: string): Promise<void> {
    await this.page()
    // 一个号码都没绑过时, 它自己会弹出来
    for (let i = 0; i < 8 && !await this.run('return !!document.querySelector(\'input[placeholder*="手机号"]\')'); i++) { if (i === 3) await this.run(`var e = document.querySelector('.cell-phone-button-wrapper'); if (e) e.click(); return !!e`); await sleep(250) }
    await this.step(fill('手机号', phone))
    await sleep(200)
    await this.ask(/code\/auth\/query/, press(['发送验证码', '获取验证码']), r => !!r.result)
  }
  async bind(code: string, name: string): Promise<void> {
    await this.step(fill('验证码', code))
    await this.run(fill('备注', name.slice(0, 5)))
    if (!this.agreed) { await this.step(AGREE); this.agreed = true }
    await sleep(200)
    // 验证码不对时不会有绑定的请求
    await this.ask(/code\/auth\/verify|binding\/mobile/, press(['验证并绑定', '立即绑定', '同意条款并绑定']), r => /binding\/mobile/.test(r.__url) ? !!r.success : !!r.result)
    for (let i = 0; i < 40; i++) {
      const r = this.now().extra.find(r => /binding\/mobile/.test(String(r?.__url)))
      if (r?.success) return
      if (r) throw new ParcelError('net', String(r.error_msg || '没绑上，稍后再试'))
      await sleep(250)
    }
    throw new ParcelError('net', '拼多多没有回应，下拉看看有没有加上')
  }
  /** i 是列表里的第几个 */
  async rename(i: number, x: PddPhone, name: string) {
    await this.page()
    await this.step(inRow(i, x.phone, ['修改备注']))
    await this.step(fill('备注', name.slice(0, 5)))
    await sleep(200)
    await this.ask(/express\/mobile\/alias/, press(['保存']), r => !!r.success)
  }
  async common(i: number, x: PddPhone) { await this.page(); await this.ask(/commonly\/used/, inRow(i, x.phone, ['常用']), r => !!r.success) }
  async remove(i: number, x: PddPhone) {
    await this.page()
    await this.step(inRow(i, x.phone, ['解绑']))
    await this.ask(/express\/mobile\/unbind/, press(['确认解绑']), r => !!r.success)
  }
}