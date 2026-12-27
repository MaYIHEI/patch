// 菜鸟的号码管理和代取授权. 和官方网页用同一套接口, 走 taobao.ts 里那份淘宝登录
// - 手机号、验证码只发给淘宝, 都不保存; 验证码由用户自己填
import { ParcelError, call, inner, maskPhone, str } from './taobao'

const body = (r: any) => r?.result ?? r?.data ?? r
const yes = (v: unknown) => v === true || v === 'true'
const show = (phone: string) => maskPhone(phone) ?? phone
// 官方网页里的称呼编号. 不在里面的算「其他」
const NICKS: Record<string, number> = { 本人: 0, 老公: 1, 老婆: 2, 老爸: 3, 老妈: 4, 儿子: 5, 女儿: 6, 朋友: 7, 亲人: 10 }
export const NICK_NAMES = Object.keys(NICKS)

// ── 号码管理 ────────────────────────────────────────────
/** 能看到这个号码包裹的别人 */
export type Watcher = { id: unknown; type: unknown; name: string; phone: string }
/** id 是空的就是登录淘宝用的那个号码, 不能删 */
export type Phone = { id?: unknown; name: string; phone: string; secret?: string; watchers: Watcher[] }

const watchersOf = (list: unknown): Watcher[] => (Array.isArray(list) ? list : []).map(w => ({ id: w.id, type: w.phoneType, name: str(w, 'nickName') || '没写名字', phone: show(str(w, 'phone')) }))

export async function loadPhones(): Promise<Phone[]> {
  const user = await call('mtop.com.cainiao.pickup.user.get', {}), mine = str(inner(user, 'mobile'), 'mobile')
  const r = body(await call('mtop.cainiao.pickup.user.queryFriendPhoneList', { bizVersion: '1.0', stationType: 'XN' }))
  return [
    ...(mine ? [{ name: '本人', phone: show(mine), watchers: watchersOf(r?.accountPhoneBindFriendList) }] : []),
    ...(Array.isArray(r?.friendsPhoneList) ? r.friendsPhoneList : []).map((x: any) => ({ id: x.seqPhoneId, name: str(x, 'nickName') || '其他', phone: show(str(x, 'phone')), secret: str(x.feature, 'encryptPhone') || undefined, watchers: watchersOf(x.bindFriendList) })),
  ]
}

const keyFrom = (r: any) => { const k = body(r); if (typeof k !== 'string' || !k) throw new ParcelError('net', '验证码没发出来，稍后再试'); return k }
/** 给要添加的号码发验证码, 返回的编号添加时要用 */
export const sendPhoneCode = async (phone: string) => keyFrom(await call('mtop.cainiao.pickup.user.captchaSend', { phone, source: '4', stationType: 'XN' }))
export async function addPhone(phone: string, name: string, key: string, code: string) {
  const r = await call('mtop.cainiao.pickup.search.addUserPhone', { nickCode: NICKS[name] ?? 9, nickName: name, phone, verifyKey: key, verifyCode: code, phoneSource: 'ST_ADD', addType: 0, stationCode: '', stationType: 'XN' })
  if (!body(r) || body(r) === 'false') throw new ParcelError('net', '没添加成功，再试一次')
}
export async function removePhone(x: Phone) {
  const r = await call('mtop.cainiao.pickup.waybill.removeXnPickUserPhone', { seqPhoneId: x.id, stationType: 'XN' })
  if (!body(r) || body(r) === 'false') throw new ParcelError('net', '没删掉，再试一次')
}

/** 平台明确说没成功时要告诉用户 */
const sure = async (r: Promise<any>, why: string) => { if (String(body(await r)) === 'false') throw new ParcelError('net', why) }
const pair = (x: Phone, w: Watcher) => ({ type: x.id === undefined ? 'account' : 'friend', userPhoneId: w.id, unbindPhoneType: w.type, stationType: 'XN', ...(x.id === undefined ? {} : { encryptPhone: x.secret }) })
/** 不让别人再看这个号码的包裹. 验证码发到这个号码上 */
export const sendUnbindCode = async (x: Phone, w: Watcher) => keyFrom(await call('mtop.cainiao.pickup.user.unbindFriendVerifyCodeMessage', pair(x, w)))
export const unbindWatcher = (x: Phone, w: Watcher, key: string, code: string) => sure(call('mtop.cainiao.pickup.user.unbindFriendMessage', { ...pair(x, w), key, captchaValue: code }), '没解绑成功，再试一次')

// ── 代取授权 ────────────────────────────────────────────
/** maybe: 帮你取过件、平台推荐添加的; waiting: 对方还没认证, 没生效 */
export type Helper = { state: 'ok' | 'waiting' | 'maybe'; name: string; phone: string; when: string; key: string; reject: string; secret: string }

export async function loadHelpers(): Promise<Helper[]> {
  const r = body(await call('mtop.cainiao.pickup.replace.list', { type: 1 }))
  return (Array.isArray(r) ? r : []).map((x: any) => ({
    state: String(x.showType) === '1' ? 'maybe' : String(x.showType) === '2' ? 'waiting' : 'ok', name: str(x, 'name'), phone: show(str(x, 'mobile')), when: str(x, 'bindTime'),
    key: str(x, 'markOrUnbindKey'), reject: str(x, 'rejectKey'), secret: str(x, 'encryptedMobile'),
  }))
}
const bound = (r: any) => { const x = body(r); if (!yes(x?.bindSuccess)) throw new ParcelError('net', str(x, 'failReason') || '没保存成功，再试一次'); return !yes(x.unEffect) }
/** 返回 false 是添加了但还没生效 */
export const addHelper = async (phone: string, name: string) => bound(await call('mtop.cainiao.pickup.replace.bind', { mobile: phone, userName: name }))
export const acceptHelper = async (x: Helper, name: string) => bound(await call('mtop.cainiao.pickup.replace.bind', { encryptedMobile: x.secret, userName: name, fromPickupRecord: true }))
export const renameHelper = async (x: Helper, name: string) => { bound(await call('mtop.cainiao.pickup.replace.mark', { markKey: x.key, name })) }
export const removeHelper = (x: Helper) => sure(call('mtop.cainiao.pickup.replace.unbind', { unbindKey: x.key }), '没取消成功，再试一次')
export const rejectHelper = (x: Helper) => sure(call('mtop.cainiao.pickup.replace.reject', { rejectKey: x.reject }), '没删掉，再试一次')

// ── 淘宝身份码的授权 ────────────────────────────────────
/** 官方「服务协议」页也是这样看的: 授权过才给得出手机号 */
export const authorized = async () => !!str(inner(await call('mtop.com.cainiao.pickup.user.get', {}), 'mobile'), 'mobile')
export const unauthorize = () => sure(call('mtop.com.cainiao.pickup.user.unAuth', {}), '没解除成功，再试一次')
/** 用户同意协议后才能调. 1 是官方协议的版本 */
export const authorize = () => sure(call('mtop.com.cainiao.pickup.user.register', { agrtVer: 1 }), '没授权成功，再试一次')
