// 拼多多的号码管理: 看、加、改备注、设常用、解绑. 都在这里操作, 不显示网页
import { useEffect, useRef } from 'scripting'
import { ActionRow, Group, InfoRow, Page } from '../kit'
import { changed, loadOne } from '../feed'
import { PDD_PHONES, PddPhones } from '../pddphone'
import type { PddPhone } from '../pddphone'
import { openInPage } from './Official'
import { openSignIn } from './SiteLogin'
import { retryCode } from '../identity'
import { ask, askPhone, useList } from './FamilyPage'

const MAX = 8
const TERMS = 'https://mstatic.pinduoduo.com/kael-protocol/67f51725-08e3-48d9-a3b9-230313cd58a0/index.html'

export function PddPhonesPage() {
  const site = useRef<PddPhones | null>(null), pdd = () => site.current ??= new PddPhones()
  const { list, load, act, busy, top } = useList<PddPhone>(() => pdd().list(), { name: '拼多多', login: () => openSignIn('pdd'), verify: () => openInPage('pdd', '好了点右上角', PDD_PHONES) })
  useEffect(() => () => { site.current?.close() }, [])

  const add = act(async () => {
    const phone = await askPhone('验证码会发到这个号码上')
    if (!phone) return null
    const name = await ask('备注', '方便以后认出来，最多 5 个字，可以不填', '例如：妈妈')
    // 绑定就是同意条款, 要用户自己点
    for (;;) {
      const at = await Dialog.actionSheet({ title: '绑定前要同意拼多多的《服务条款》', message: `验证码会发到尾号 ${phone.slice(-4)}`, actions: [{ label: '同意，发验证码' }, { label: '先看看条款' }] })
      if (at === null) return null
      if (at === 0) break
      await Safari.present(TERMS)
    }
    await pdd().sendCode(phone)
    const code = await ask('短信验证码', `已发到尾号 ${phone.slice(-4)}`, '6 位数字', '', true)
    if (!code) return null
    await pdd().bind(code, name ?? '')
    changed()
    loadOne('pdd')
    // 身份码那一页还停在「要先绑定」, 重新要一次
    retryCode('pdd')
    return '已添加，正在读对方的包裹'
  })
  const open = (x: PddPhone, i: number) => act(async () => {
    const jobs = [
      { label: '改备注', run: async () => {
        const name = await ask('备注', '最多 5 个字', '例如：妈妈', x.name)
        if (!name) return null
        await pdd().rename(i, x, name)
        return ''
      } },
      ...(x.common ? [] : [{ label: '设为常用', run: async () => { await pdd().common(i, x); return '' } }]),
      { label: '解绑', destructive: true, run: async () => {
        if (!await Dialog.confirm({ title: '解绑这个号码？', message: `${x.phone}，解绑后看不到这个号码的拼多多快递。`, confirmLabel: '解绑', cancelLabel: '取消' })) return null
        try { await pdd().remove(i, x) } catch (e) {
          if (!await Dialog.confirm({ title: '没解绑成功', message: `${(e as Error).message}。可以去官方页面里解绑。`, confirmLabel: '去官方页面', cancelLabel: '取消' })) return null
          await openInPage('pdd', '解绑好了点右上角', PDD_PHONES)
        }
        changed()
        retryCode('pdd')
        return ''
      } },
    ]
    const at = await Dialog.actionSheet({ title: `${x.name} ${x.phone}`.trim(), actions: jobs.map(({ label, ...j }) => ({ label, destructive: 'destructive' in j })) })
    return at === null ? null : jobs[at].run()
  })
  return (
    <Page title="拼多多号码" reload={load}>
      {top}
      {list ? (
        <Group title={`已绑定 ${list.length}/${MAX}`} note={`${list.length ? '点号码可以改备注、设为常用或解绑。' : ''}由拼多多返回，只在这里显示，不保存。`}>
          {list.length ? list.map((x, i) => <ActionRow key={String(i)} icon={x.common ? 'person' : 'person.2'} title={x.name || x.phone} sub={[x.name && x.phone, x.shared && '还被别的拼多多账号绑着'].filter(Boolean).join(' · ') || undefined} value={x.common ? '常用' : undefined} disabled={busy} more action={open(x, i)} />) : <InfoRow icon="phone" title="还没有号码" />}
        </Group>
      ) : null}
      {list && list.length < MAX ? <Group note="要用对方的手机收验证码。加好后能查到对方的快递。"><ActionRow icon="plus" title={busy ? '请稍等…' : '添加号码'} disabled={busy} action={add} /></Group> : null}
    </Page>
  )
}
