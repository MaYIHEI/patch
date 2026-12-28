// 出错时说明原因和该按哪里. 要安全验证就让用户自己去官方页面做
import { VStack, useState } from 'scripting'
import { accounts } from '../accounts'
import { GAP } from '../design'
import { load, loadOne, stateOf, toError, useFeed } from '../feed'
import type { Source } from '../feed'
import { Fix } from '../kit'
import { ParcelError } from '../taobao'
import { openInPage, verifyInPage } from './Official'
import { openSignIn } from './SiteLogin'

export { toError }

/** onLogin、onVerify 不给就用淘宝的 */
export function Trouble(props: { name?: string; error: ParcelError; onLogin?: () => void; onVerify?: () => Promise<void>; retry: () => void }) {
  const { kind, message, url } = props.error, name = props.name ?? '淘宝'
  const [note, setNote] = useState('')
  const run = (work: () => Promise<unknown>) => async () => { setNote(''); try { await work(); props.retry() } catch (e) { setNote(toError(e).message) } }
  const sub = note || message
  return kind === 'login' ? <Fix title={`${props.onLogin ? name : '淘宝'}要重新登录`} sub={sub} button="去登录" act={props.onLogin ?? run(() => openSignIn('taobao'))} />
    : kind === 'verify' && (url || props.onVerify) ? <Fix title={`${name}要验证一下`} sub={sub} button="去验证" act={run(() => props.onVerify ? props.onVerify() : verifyInPage(url!))} />
      : <Fix title="没读到" sub={sub} button="再试一次" act={props.retry} />
}

/** 包裹页和我的页: 各家的问题. 几家都没连上时只说一次 */
export function Troubles(props: { onLogin: () => void }) {
  const { errors } = useFeed(), all = accounts(errors).filter(a => a.state !== 'off')
  const errorOf = (id: Source) => errors[id] ?? (stateOf(id) === 'expired' ? new ParcelError('login', '重新登录才看得到新包裹') : undefined)
  const lost = all.filter(a => errorOf(a.id)?.kind === 'net'), rest = all.filter(a => { const e = errorOf(a.id); return e && e.kind !== 'net' })
  // 没登录任何一家, 只关注了单号的, 出错记在淘宝名下
  const alone = !all.some(a => a.id === 'taobao') && errors.taobao
  const verify = (id: Source) => id === 'taobao' || id === 'dy' || id === 'sf' || id === 'fc' ? undefined : () => openInPage(id, '看到订单后点右上角')
  const cards = [
    ...rest.map(a => <Trouble key={a.id} name={a.name} error={errorOf(a.id)!} onLogin={props.onLogin} onVerify={verify(a.id)} retry={() => { loadOne(a.id) }} />),
    lost.length > 1 ? <Fix key="net" title="没连上网络" sub={`${lost.map(a => a.name).join('、')}没更新，先看上次的`} button="再试一次" act={() => { load(true) }} />
      : lost.length ? <Fix key="net" title={`${lost[0].name}这次没更新`} sub={errorOf(lost[0].id)!.message} button="再试一次" act={() => { loadOne(lost[0].id) }} /> : null,
    alone ? <Trouble key="alone" error={alone} retry={() => { load(true) }} /> : null,
  ].filter(x => x !== null && x !== undefined)
  // 直接交出一串只会画第一张
  return cards.length ? <VStack spacing={GAP}>{cards}</VStack> : null
}
