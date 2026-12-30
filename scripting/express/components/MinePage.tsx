// 我的: 上面是账号, 有问题的单独提出来, 下面是收了几件和两组设置
import { Button, HStack, Image, NavigationLink, NavigationStack, Rectangle, RoundedRectangle, Script, Spacer, Text, VStack, Widget, ZStack, useEffect, useState } from 'scripting'
import { accounts } from '../accounts'
import { getAvatar } from '../avatar'
import type { Avatar, Mood } from '../avatar'
import { FONT } from '../design'
import { load, redrawWidgets, reread, useFeed } from '../feed'
import { statsOf } from '../history'
import { ACCENT, ActionRow, Card, Chevron, Group, NavRow, Page, PickerRow, Rows, ToggleRow } from '../kit'
import { keepShot, mapOf } from '../map'
import { readAt } from '../parcels'
import { people } from '../people'
import { hasKey, setKey, tryWay, whyOf } from '../roads'
import { GAP_TOP, RING, wayOf } from '../sink'
import { stationName, stations } from '../stations'
import { sample } from '../styles/sample'
import { installUpdate, newVersion } from '../update'
import { loadWidgetData } from '../widgetData'
import { everyText } from '../utils'
import { agoOf, clockOf } from '../words'
import { AccountsPage } from './AccountsPage'
import { PeoplePage } from './PeoplePage'
import { Ring } from './Ring'
import { MorePage, RemindPage, useConfig } from './SettingsPage'
import { useSink } from './Sink'
import type { Sink } from './Sink'
import { SmsPage } from './SmsPage'
import { StationsPage } from './StationsPage'
import { StatsPage } from './StatsPage'
import { Troubles } from './Trouble'
import { WidgetsPage, lookName } from './WidgetsPage'

const TALL = 40
/** 头像还没进去时, 顶上别糊一层, 也别垫底色. 只能改值, 不能时有时无: 少一个属性滚动视图就重来, 位置会归零 */
const NEW = Number((Device.systemVersion || '0').split('.')[0]) >= 26, topOf = (full: boolean) => NEW ? { scrollEdgeEffectHidden: { edges: 'top', hidden: !full } } : { toolbarBackgroundVisibility: { visibility: full ? 'automatic' : 'hidden', bars: ['navigationBar'] } }
function useWho() {
  const { items, errors, loading, ready } = useFeed(), all = accounts(errors), n = all.filter(a => a.state !== 'off').length, bad = all.filter(a => a.state === 'bad').length
  const wait = items.filter(x => x.group === 'pickup').length, mood: Mood = bad ? 'worry' : wait || !ready ? 'happy' : items.some(x => x.group === 'moving') ? 'go' : 'sleep'
  return { all, n, bad, wait, mood, loading }
}
/** 头像和外面那圈. 一家都没登录时, 让能登录的几家出来转 */
function Me(props: { still: boolean; avatar: Avatar; sink: Sink }) {
  const { all, n, wait, mood } = useWho()
  return <Ring all={n ? all : all.map(a => ({ ...a, state: 'ok' as const }))} avatar={props.avatar} mood={mood} wait={wait} paused={props.still} sink={props.sink} />
}
/** 整片都能点, 进账号页. 按钮是盖在上面的透明一层: 按钮里的小组件自己更新时不会重画, 环放进去就不动了. 有岛时头像画在页面最上面那层, 这里只留位置 */
function Top(props: { go: () => void; still: boolean; avatar: Avatar; sink: Sink }) {
  const { n, bad, loading } = useWho(), at = readAt(), text = !n ? '登录购物账号' : bad ? `${n - bad} 个账号正常` : `${n} 个账号都正常`
  return (
    <ZStack>
      <VStack spacing={4} padding={{ bottom: 8 }} frame={{ maxWidth: 'infinity' }} accessibilityHidden>
        {props.sink.edge ? <Rectangle fill="clear" frame={{ width: RING, height: RING }} /> : <Me still={props.still} avatar={props.avatar} sink={props.sink} />}
        <HStack spacing={5}><Text font={24} fontWeight="bold">{text}</Text><Image systemName="chevron.right" font={15} fontWeight="bold" foregroundStyle="tertiaryLabel" /></HStack>
        <Text font={FONT.text} foregroundStyle="secondaryLabel">{!n ? '包裹和取件码会自己出现' : loading ? '正在更新…' : at ? agoOf(at) : '还没更新过'}</Text>
      </VStack>
      <Button buttonStyle="plain" action={props.go} accessibilityLabel={`账号，${text}`}><Rectangle fill="clear" frame={{ maxWidth: 'infinity', maxHeight: 'infinity' }} contentShape="rect" /></Button>
    </ZStack>
  )
}
function Month() {
  const s = statsOf(stationName), most = Math.max(1, ...s.months.map(m => m.n))
  return (
    <NavigationLink destination={<StatsPage />} buttonStyle="plain">
      <Card>
        <HStack spacing={12} contentShape="rect">
          <VStack alignment="leading" spacing={1}>
            <Text font={FONT.label} foregroundStyle="secondaryLabel">这个月收了</Text>
            <HStack spacing={3} alignment="firstTextBaseline"><Text font={32} fontWeight="bold" fontDesign="rounded">{String(s.month)}</Text><Text font={FONT.text} fontWeight="semibold" foregroundStyle="secondaryLabel">件</Text></HStack>
          </VStack>
          <Spacer />
          <HStack spacing={7} alignment="bottom">{s.months.map((m, i) => (
            <VStack key={m.name} spacing={4}>
              <RoundedRectangle cornerRadius={5} style="continuous" fill={m.n ? ACCENT : 'tertiarySystemFill'} opacity={i === 5 || !m.n ? 1 : 0.22} frame={{ width: 20, height: Math.max(5, TALL * m.n / most) }} />
              <Text font={FONT.tag} foregroundStyle={i === 5 ? ACCENT : 'secondaryLabel'} fixedSize>{m.name.replace('月', '')}</Text>
            </VStack>
          ))}</HStack>
          <Chevron />
        </HStack>
      </Card>
    </NavigationLink>
  )
}
/** 停在半路时滚去的两处: 最顶上, 和头像刚好全进去. 多滚一点保证进完. 往上挪的是页面顶上的留白 */
const Stops = (props: { way: number; lift: number }) => (
  <VStack spacing={0} padding={{ top: props.lift - GAP_TOP }} frame={{ maxHeight: 'infinity', alignment: 'top' }}>
    <Rectangle key="up" fill="clear" frame={{ height: 1 }} />
    <Rectangle fill="clear" frame={{ height: props.way }} />
    <Rectangle key="down" fill="clear" frame={{ height: 1 }} />
    <Spacer minLength={0} />
  </VStack>
)
export function MinePage(props: { onClose: () => void; active: boolean; newer: string | null; onNewer: (v: string | null) => void }) {
  const { items, loading, ready } = useFeed(), { cfg, change, again } = useConfig(), [open, setOpen] = useState(false), [avatar, setOwn] = useState(getAvatar), [drawn, setDrawn] = useState(''), [fresh, setFresh] = useState(''), { sink, full, scroll } = useSink()
  useEffect(() => { if (!ready) reread() }, [])
  const named = people(items).filter(p => p.name), n = stations().length, sms = items.filter(x => x.from === 'sms' && x.group === 'pickup').length
  async function redraw() {
    setDrawn('正在刷新')
    const now = await redrawWidgets().catch(e => { console.error(e); return null })
    if (now?.done && !now.lack) HapticFeedback.notificationSuccess()
    setDrawn(!now ? '没刷新成' : now.lack ? `还缺 ${now.lack} 张图` : now.done ? `${clockOf(Date.now())} 已刷新` : '回到桌面就更新')
  }
  async function checkUpdate() {
    setFresh('正在检查')
    try {
      const v = await newVersion()
      props.onNewer(v)
      if (!v) return setFresh('已是最新')
      setFresh(`有新版 ${v}`)
      if (!await Dialog.confirm({ title: `有新版 ${v}`, message: `现在是 ${Script.metadata.version}。登录、备注和设置都会保留。`, confirmLabel: '更新', cancelLabel: '以后再说' })) return
      setFresh('正在更新')
      await installUpdate(v)
      Widget.reloadAll()
      const home = Script.env === 'home_screen'
      setFresh(`已更新到 ${v}`)
      props.onNewer(null)
      await Dialog.alert({ title: `已更新到 ${v}`, message: home ? '长按 Scripting 底部的首页图标，点 Reload 换成新版。' : '点确定退出，再打开就是新版。' })
      if (!home) Script.exit()
    } catch (e) {
      setFresh('')
      Dialog.alert({ title: '没更新成', message: (e as Error).message })
    }
  }
  /** 自己填几分钟. 再短系统也不会来叫 */
  async function ownEvery() {
    const text = await Dialog.prompt({ title: '多少分钟更新一次', message: '最短 10 分钟，最长 1440 分钟（一天）。间隔越短查得越勤，平台可能要求验证，系统也会限制小组件一天更新的次数。', defaultValue: String(Math.round(cfg.every * 60)), selectAll: true, keyboardType: 'numberPad', cancelLabel: '取消', confirmLabel: '好' })
    const n = Math.round(Number(text))
    if (text === null || !(n > 0)) return change({})          // 菜单换回原来那个
    change({ every: Math.min(1440, Math.max(10, n)) / 60 })
  }
  /** 打开时先截一张, 没有 PRO 就不开. 没有在路上的件时截示例那条. 报 take failed 是有 PRO、苹果地图没给图: 照样打开, 每次更新包裹会再截 */
  async function realMap(on: boolean) {
    let late = false
    try { await keepShot(mapOf(loadWidgetData().tiles.list) ?? mapOf(sample().tiles.list), on) } catch (e) {
      console.error(e)
      const why = (e as Error)?.message ?? ''
      late = /take failed/.test(why)
      if (!late) return void Dialog.alert({ title: '没打开', message: `真实地图要 Scripting PRO。\n${why}` })
    }
    change({ realMap: on })
    if (late) Dialog.alert({ title: '已打开，地图还没截到', message: '苹果地图这次没给图，和 PRO 没关系。先用原来画的路线，下次更新包裹时会自动再试。开着代理的话，可以关掉后点右上角更新一次。' })
  }
  /** 打开时先试一条, 没有 PRO 就不开 */
  async function appleRoad(on: boolean) {
    if (on) try { await tryWay('apple') } catch (e) {
      again()
      const why = whyOf(e)
      return void Dialog.alert({ title: '没打开', message: /PRO/i.test(why) ? `苹果地图路线要 Scripting PRO。\n${why}` : `苹果地图这次没给路线，过一会再打开。\n${why}` })
    }
    change({ appleRoad: on })
  }
  /** 填高德的 Key, 试过能用才存. 清空是删掉 */
  async function typeKey(): Promise<boolean> {
    const text = await Dialog.prompt({ title: '高德 Key', message: `在 lbs.amap.com 登录，到「应用管理」创建应用、添加 Key，服务平台选「Web 服务」。Key 只存在这台设备的钥匙串里，只发给高德。${hasKey() ? '\n什么都不填就是删掉现在的 Key。' : ''}`, placeholder: '粘贴 Key', cancelLabel: '取消', confirmLabel: '好' }), key = text?.trim()
    if (key === undefined || (!key && !hasKey())) return false
    try {
      if (key) await tryWay('amap', key)
      setKey(key)
    } catch (e) { await Dialog.alert({ title: '没存，用这个 Key 没查到路线', message: whyOf(e) }); return false }
    if (!key) change({ amapRoad: false })
    return !!key
  }
  async function amapRoad(on: boolean) {
    if (on && !hasKey() && !await typeKey()) return again()
    change({ amapRoad: on })
  }
  const inside = <Rectangle fill="rgba(0,0,0,0)" frame={{ width: 0, height: 0 }} navigationDestination={{ isPresented: open, onChanged: (v: boolean) => { setOpen(v); if (!v) setOwn(getAvatar()) }, content: <AccountsPage /> }} />
  return (
    <NavigationStack>
      <Page title="我的" onClose={props.onClose} behind={inside} reload={() => load(true)} over={sink.edge ? <Me still={open || !props.active} avatar={avatar} sink={sink} /> : undefined} scroll={{ more: { onScrollGeometryChange: scroll.onScrollGeometryChange, ...topOf(full) }, onPhase: scroll.onPhase, reader: to => { sink.snap = to } }}
        bar={{ principal: <Text font={FONT.text} fontWeight="semibold" opacity={full ? 1 : 0}>我的</Text>, topBarTrailing: <Button title="全部更新" systemImage="arrow.clockwise" disabled={loading} action={() => { load(true) }} /> }}>
        <VStack onAppear={again} padding={{ top: -sink.lift }}><VStack background={<Stops way={wayOf(sink.base, sink.edge)} lift={sink.lift} />}><Top go={() => setOpen(true)} still={open || !props.active} avatar={avatar} sink={sink} /></VStack></VStack>
        <Troubles onLogin={() => setOpen(true)} />
        <Month />
        <Group title="取件">
          <NavRow icon="storefront" title="驿站" value={n ? `${n} 个` : ''} destination={<StationsPage />} />
          <NavRow icon="person.2" title="家人和代取" value={named.length > 1 ? `${named[0].name}等 ${named.length} 人` : named[0]?.name ?? ''} destination={<PeoplePage />} />
          <NavRow icon="message" title="取件短信" value={sms ? `${sms} 条` : ''} destination={<SmsPage />} />
        </Group>
        <Group title="提醒" note="锁屏上别人也看得到取件码。自己划掉后，有新到的才会再放。">
          <NavRow icon="bell" title="每天提醒" value={cfg.remindHour ? [cfg.remindHour, cfg.remindHour2].filter(Boolean).map(h => `${h}:00`).join('、') : '不提醒'} destination={<RemindPage />} />
          <ToggleRow icon="lock.iphone" title="取件码放锁屏" value={cfg.autoLock} onChanged={v => { change({ autoLock: v }) }} />
        </Group>
        <Group title="小组件" note="到时间就去各平台查一次包裹和物流，不只是重画。具体几点由系统决定，常会晚一些。">
          <ActionRow icon="arrow.clockwise" title="立即刷新小组件" sub="补上缺的商品图，让桌面重画" value={drawn} disabled={drawn === '正在刷新'} action={() => { redraw() }} />
          <NavRow icon="square.grid.2x2" title="样式库和外观" value={lookName()} destination={<WidgetsPage />} />
          <ToggleRow icon="map" title="真实地图" pro sub="「路线图」那款用" value={cfg.realMap} onChanged={realMap} />
          <ToggleRow icon="point.topleft.down.to.point.bottomright.curvepath" title="苹果地图路线" pro sub="平台没给路线的，在物流详情里画示意路线" value={cfg.appleRoad} onChanged={appleRoad} />
          <ToggleRow icon="road.lanes" title="高德路线" sub="同上，不用 Pro，要自己申请高德 Key" value={cfg.amapRoad} onChanged={amapRoad} />
          {hasKey() ? <ActionRow icon="key" title="高德 Key" value="已填" more action={() => { typeKey() }} /> : null}
          <ToggleRow icon="arrow.down.app" title="打开脚本就更新" sub="关掉后下拉才更新，小组件照常自己更新" value={cfg.openLook} onChanged={v => { change({ openLook: v }) }} />
          <PickerRow icon="clock" title="更新间隔" value={cfg.every} options={[...[...new Set([1, 2, 4, 6, cfg.every])].sort((a, b) => a - b).map(h => [h, everyText(h)] as [number, string]), [0, '自定义…']]} onChanged={h => { h ? change({ every: h }) : ownEvery() }} />
        </Group>
        <Rows>
          <NavRow icon="gearshape" title="更多设置" destination={<MorePage />} />
          <ActionRow icon="arrow.down.circle" title="检查更新" value={fresh || (props.newer ? `有新版 ${props.newer}` : `版本 ${Script.metadata.version}`)} dot={!!props.newer} disabled={/^正在/.test(fresh)} action={() => { checkUpdate() }} />
        </Rows>
      </Page>
    </NavigationStack>
  )
}
