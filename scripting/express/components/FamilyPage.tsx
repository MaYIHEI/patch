// 菜鸟的号码管理和代取授权: 直接在这里看、加、删, 不打开网页
import { HStack, ProgressView, Text, useEffect, useState } from 'scripting'
import { ActionRow, Card, Group, InfoRow, Page } from '../kit'
import { NICK_NAMES, acceptHelper, addHelper, addPhone, loadHelpers, loadPhones, rejectHelper, removeHelper, removePhone, renameHelper, sendPhoneCode, sendUnbindCode, unbindWatcher } from '../cainiao'
import type { Helper, Phone, Watcher } from '../cainiao'
import { changed, loadOne, toError } from '../feed'
import { LOGIN_URL } from '../taobao'
import type { ParcelError } from '../taobao'
import { openTaobao } from './Official'
import { Trouble } from './Trouble'

export const ask = (title: string, message: string, placeholder: string, value = '', number = false) => Dialog.prompt({ title, message, placeholder, defaultValue: value, cancelLabel: '取消', confirmLabel: '好', ...(number ? { keyboardType: 'numberPad' as const } : {}) }).then(t => t?.trim() || null)
export async function askPhone(message: string) {
  const phone = (await ask('手机号', message, '11 位手机号', '', true))?.replace(/\D/g, '')
  if (phone && !/^1\d{10}$/.test(phone)) throw new Error('手机号要 11 位')
  return phone || null
}

/** 列表的读取、出错、做完一件事后重新读 */
export function useList<T>(read: () => Promise<T[]>, site: { name?: string; login: () => Promise<unknown>; verify?: () => Promise<void> } = { login: () => openTaobao(LOGIN_URL, '登录好了点右上角') }) {
  const [list, setList] = useState<T[] | null>(null)
  const [error, setError] = useState<ParcelError | null>(null)
  const [busy, setBusy] = useState(false)
  async function load() {
    setError(null)
    try { setList(await read()) } catch (e) { setError(toError(e)) }
  }
  /** work 返回一句话就弹出来, 返回 null 是用户取消了 */
  const act = (work: () => Promise<string | null>) => async () => {
    if (busy) return
    setBusy(true)
    try {
      const said = await work()
      if (said !== null) { await load(); if (said) await Dialog.alert({ title: said, message: '' }) }
    } catch (e) { await Dialog.alert({ title: '没做成', message: (e as Error).message }) }
    setBusy(false)
  }
  useEffect(() => { load() }, [])
  const top = error ? <Trouble name={site.name} error={error} onLogin={() => { site.login().then(load, e => setError(toError(e))) }} onVerify={site.verify} retry={load} /> : list ? null : <Card inner={18}><HStack spacing={10}><ProgressView /><Text font={15} foregroundStyle="secondaryLabel">正在读取…</Text></HStack></Card>
  return { list, load, act, busy, top }
}

export function PhonesPage() {
  const { list, load, act, busy, top } = useList(loadPhones)
  const add = act(async () => {
    const at = await Dialog.actionSheet({ title: '添加谁的号码', actions: NICK_NAMES.map(label => ({ label })) })
    if (at === null) return null
    const phone = await askPhone('验证码会发到这个号码上')
    if (!phone) return null
    const key = await sendPhoneCode(phone), code = await ask('短信验证码', `已发到尾号 ${phone.slice(-4)}`, '6 位数字', '', true)
    if (!code) return null
    await addPhone(phone, NICK_NAMES[at], key, code)
    changed()
    loadOne('taobao')
    return '已添加，正在读对方的包裹'
  })
  const open = (x: Phone) => act(async () => {
    const at = await Dialog.actionSheet({ title: `${x.name} ${x.phone}`, actions: [...x.watchers.map(w => ({ label: `不让 ${w.name} 看`, destructive: true })), ...(x.id === undefined ? [] : [{ label: '删除号码', destructive: true }])] })
    if (at === null) return null
    if (x.watchers[at]) return unbind(x, x.watchers[at])
    if (!await Dialog.confirm({ title: '删除这个号码？', message: `${x.name} ${x.phone}，删掉后看不到这个号码的包裹。`, confirmLabel: '删除', cancelLabel: '取消' })) return null
    await removePhone(x)
    changed()
    return ''
  })
  async function unbind(x: Phone, w: Watcher) {
    if (!await Dialog.confirm({ title: `不让 ${w.name} 看？`, message: `${w.name}（${w.phone}）会看不到 ${x.phone} 的包裹。要用 ${x.phone} 收验证码。`, confirmLabel: '发验证码', cancelLabel: '取消' })) return null
    const key = await sendUnbindCode(x, w), code = await ask('短信验证码', `已发到 ${x.phone}`, '6 位数字', '', true)
    if (!code) return null
    await unbindWatcher(x, w, key, code)
    return '已解绑'
  }
  return (
    <Page title="号码管理" reload={load}>
      {top}
      {list ? (
        <Group title="会显示这些号码的包裹" note="由菜鸟返回，只在这里显示，不保存。写着「别人能看」的，点一下可以取消。">
          {list.length ? list.map((x, i) => {
            const sub = x.watchers.length ? `${x.watchers.length} 个别人能看` : undefined
            return x.id === undefined && !sub ? <InfoRow key={String(i)} icon="person" title={x.name} value={x.phone} /> : <ActionRow key={String(i)} icon={x.id === undefined ? 'person' : 'person.2'} title={x.name} sub={sub} value={x.phone} disabled={busy} action={open(x)} />
          }) : <InfoRow icon="phone" title="还没有号码" />}
        </Group>
      ) : null}
      {list ? <Group note="要用对方的手机收验证码，最多 15 个。加好后，对方的包裹和取件码会和你的一起显示。"><ActionRow icon="plus" title={busy ? '请稍等…' : '添加号码'} disabled={busy} action={add} /></Group> : null}
    </Page>
  )
}

export function HelpersPage() {
  const { list, load, act, busy, top } = useList(loadHelpers)
  const done = (works: boolean) => works ? '已添加' : '已添加，还没生效。请对方 30 天内在「菜鸟驿站」小程序里认证手机号'
  const add = act(async () => {
    const phone = await askPhone('填帮你取件的人的手机号')
    const name = phone && await ask('称呼', '方便以后认出来，最多 10 个字', '例如：妈妈')
    if (!phone || !name) return null
    if (!await Dialog.confirm({ title: `让 ${name} 帮你取？`, message: `尾号 ${phone.slice(-4)}。生效后，对方能取走你名下全部手机号的包裹。`, confirmLabel: '授权', cancelLabel: '取消' })) return null
    return done(await addHelper(phone, name.slice(0, 10)))
  })
  const open = (x: Helper) => act(async () => {
    const maybe = x.state === 'maybe', at = await Dialog.actionSheet({ title: `${x.name} ${x.phone}`.trim(), actions: maybe ? [{ label: '授权代取' }, { label: '拒绝', destructive: true }] : [{ label: '改称呼' }, { label: '取消授权', destructive: true }] })
    if (at === null) return null
    if (at === 1) {
      if (maybe) { if (!await Dialog.confirm({ title: '拒绝这位？', message: `${x.name || x.phone} 不会再出现在这里。`, confirmLabel: '拒绝', cancelLabel: '不改了' })) return null; await rejectHelper(x); return '' }
      if (!await Dialog.confirm({ title: '取消授权？', message: `${x.name || x.phone} 以后不能再帮你取件。`, confirmLabel: '取消授权', cancelLabel: '不改了' })) return null
      await removeHelper(x)
      return ''
    }
    const name = await ask('称呼', maybe ? '授权后，对方能取走你名下全部手机号的包裹' : '最多 10 个字', '例如：妈妈', x.name)
    if (!name) return null
    if (maybe) return done(await acceptHelper(x, name.slice(0, 10)))
    await renameHelper(x, name.slice(0, 10))
    return ''
  })
  const word = { ok: '可以代取', waiting: '还没生效', maybe: '推荐添加' }
  return (
    <Page title="代取授权" reload={load}>
      {top}
      {list ? (
        <Group title="谁能帮你取" note="由菜鸟返回，只在这里显示，不保存。对方拿自己的身份码就能取走你的包裹，主要是校园驿站支持。">
          {list.length ? list.map((x, i) => <ActionRow key={String(i)} icon={x.state === 'ok' ? 'person.crop.circle.badge.checkmark' : 'person.crop.circle.badge.clock'} title={x.name || x.phone} sub={[x.name && x.phone, x.when && `${x.when}${x.state === 'maybe' ? '帮你取过' : '添加'}`].filter(Boolean).join(' · ') || undefined} value={word[x.state as Helper['state']]} disabled={busy} action={open(x)} />)
            : <InfoRow icon="person.2" title="还没有授权给别人" />}
        </Group>
      ) : null}
      {list ? <Group note="对方要在「菜鸟驿站」小程序里认证过手机号才生效。"><ActionRow icon="plus" title={busy ? '请稍等…' : '添加代取人'} disabled={busy} action={add} /></Group> : null}
    </Page>
  )
}
