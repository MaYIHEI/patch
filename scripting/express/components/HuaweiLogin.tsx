// 华为商城的登录页. 账号密码存进钥匙串, 过期时替用户填; 验证码也在这一页填
import { Button, HStack, ProgressView, SecureField, Spacer, Text, TextField, VStack, useEffect, useRef, useState } from 'scripting'
import { BRANDS } from '../accounts'
import { FONT, STATE, ink } from '../design'
import { ActionRow, Card, Group, Note, Page, ToggleRow, Wide } from '../kit'
import { forgetHw, hwAccount } from '../shops'
import type { HwAsk, HwCode } from '../shops'
import { CodeBox } from './CodeBox'
import { Head } from './Logo'
import { loginHwWith, openInPage } from './Official'

export function HuaweiPage(props: { onDone: () => void; bar?: any }) {
  const [who] = useState(hwAccount), [account, setAccount] = useState(who.account), [password, setPassword] = useState(who.password), [busy, setBusy] = useState(false), [note, setNote] = useState('')
  const [ask, setAsk] = useState<HwCode | null>(null), [code, setCode] = useState(''), [trust, setTrust] = useState(true), [checking, setChecking] = useState(false)
  const did = useRef<ReturnType<HwAsk['take']>>(null), trusts = useRef(true), here = useRef(true), sent = useRef(false)
  // 离开这一页就不登了
  useEffect(() => () => { here.current = false }, [])
  const run = (work: () => Promise<void>) => async () => {
    setBusy(true); setNote(''); setCode(''); did.current = null; sent.current = false
    try { await work(); if (here.current) props.onDone() } catch (e) { if (here.current) { setNote((e as Error).message); setBusy(false); setAsk(null); setChecking(false) } }
  }
  const login = run(() => loginHwWith(account.trim(), password, {
    code: now => {
      if (!here.current) return
      setAsk(now)
      // 填错了就清空重填
      if (now.bad && sent.current) { sent.current = false; setChecking(false); setCode(''); HapticFeedback.notificationError() }
    },
    take: () => { if (!here.current) return 'stop'; const x = did.current; did.current = null; return x },
    trust: () => trusts.current,
  }))
  const type = (v: string) => { setCode(v); if (v.length === 6 && v !== code) { did.current = { code: v }; sent.current = true; setChecking(true) } }
  if (ask) return (
    <Page title="登录华为商城" bar={props.bar}>
      <Head a={BRANDS.hw} />
      <Card inner={18}><VStack alignment="leading" spacing={14}>
        <HStack><Text font={FONT.title} fontWeight="semibold">输入验证码</Text><Spacer />{ask.again ? <Button title={ask.again} action={() => { did.current = 'again' }} disabled={/\d/.test(ask.again)} /> : null}</HStack>
        <Text font={FONT.label} foregroundStyle="secondaryLabel">{!ask.to ? ask.say : ask.again && !/\d/.test(ask.again) ? `点「${ask.again}」，会发到 ${ask.to}` : `验证码已发到 ${ask.to}`}</Text>
        <CodeBox value={code} onChanged={type} bad={!!ask.bad && !code} />
        {checking ? <HStack spacing={8}><ProgressView controlSize="small" /><Text font={FONT.label} foregroundStyle="secondaryLabel">正在验证…</Text></HStack> : ask.bad ? <Text font={FONT.label} foregroundStyle={ink(STATE.bad)}>{ask.bad}</Text> : null}
      </VStack></Card>
      <Group note="打开后，以后过期自动登录时多半不用再收验证码。">
        <ToggleRow icon="checkmark.shield" title="信任这台手机" value={trust} onChanged={v => { trusts.current = v; setTrust(v) }} />
      </Group>
      <Group note="收不到验证码、想换一种验证方式，都在华为官方页面里弄。">
        <ActionRow icon="safari" title="换个方式验证" action={() => { did.current = 'web' }} />
      </Group>
    </Page>
  )
  return (
    <Page title="登录华为商城" bar={props.bar}>
      <Head a={BRANDS.hw} />
      <Card inner={18}><VStack spacing={14}>
        <TextField title="华为账号" value={account} onChanged={setAccount} prompt="手机号、邮箱或账号名" textContentType="username" autocorrectionDisabled textInputAutocapitalization="never" font={FONT.title} frame={{ minHeight: 40 }} />
        <SecureField title="密码" value={password} onChanged={setPassword} prompt="密码" textContentType="password" font={FONT.title} frame={{ minHeight: 40 }} />
        <Wide text={busy ? '正在登录…' : '登录'} act={login} disabled={busy || !account.trim() || !password} />
      </VStack></Card>
      {busy ? <ProgressView /> : null}
      {note ? <Note text={note} color={ink(STATE.warn)} /> : null}
      <Note text="华为网页的登录一两个小时就过期。密码存在这台手机的钥匙串里，过期后打开脚本会自动登录，只填进华为官方登录页，退出登录时一起删掉。第一次多半要验证码，下一步直接在这里填。" />
      <Group note="不想存密码的用这个，过期后要自己再登录。">
        <ActionRow icon="safari" title="用官方网页登录" action={run(async () => { await openInPage('hw', '看到订单后点右上角'); forgetHw() })} disabled={busy} />
      </Group>
    </Page>
  )
}
