// 包裹页: 问候、结论、每一段几件, 下面是看板
import { AppEvents, Button, HStack, Image, NavigationStack, ProgressView, RoundedRectangle, ScrollView, ScrollViewReader, Script, Spacer, Text, VStack, ZStack, useEffect, useRef, useState } from 'scripting'
import { BRANDS } from '../accounts'
import { FONT, GAP, MOTION } from '../design'
import { askedAt, autoLoad, follow, handOver, SOURCES, load, reread, resume, stateOf, useFeed } from '../feed'
import type { Source } from '../feed'
import { log } from '../log'
import { ACCENT, Backdrop, Card, Cells, Empty, Fit, SIDE, Wide } from '../kit'
import { readAt, stay } from '../parcels'
import { shut } from '../swipe'
import { agoOf } from '../words'
import { Board, Counts, sortOut } from './Board'
import type { Act } from './Board'
import { Door, newHold, opener } from './Door'
import { Logo } from './Logo'
import { idOf } from './Looks'
import { Troubles } from './Trouble'

/** 没有要操心的件 */
const Calm = () => (
  <Card inner={20}><HStack spacing={16}><Image systemName="checkmark.circle.fill" font={44} foregroundStyle="systemGreen" /><VStack alignment="leading" spacing={3}><Text font={FONT.big} fontWeight="bold">都收完了</Text><Text font={FONT.label} foregroundStyle="secondaryLabel">有新快递会自己出现在这里</Text></VStack><Spacer minLength={0} /></HStack></Card>
)
/** 第一次用 */
const First = (props: { login: () => void; add: () => void }) => (
  <Card inner={22}>
    <VStack alignment="leading" spacing={16}>
      <Image systemName="shippingbox.fill" font={48} foregroundStyle={ACCENT} />
      <VStack alignment="leading" spacing={4}><Text font={24} fontWeight="bold">先连上一个购物账号</Text><Text font={FONT.text} foregroundStyle="secondaryLabel" fixedSize={{ horizontal: false, vertical: true }}>登录以后，包裹、取件码和物流就会自己出现。登录只存在这台设备里。</Text></VStack>
      {(['taobao', 'jd', 'pdd', 'sf'] as Source[]).map(id => <Button key={id} buttonStyle="plain" action={props.login}><HStack spacing={12} contentShape="rect"><Logo a={BRANDS[id]} size={38} /><VStack alignment="leading" spacing={1}><Text font={FONT.title} fontWeight="semibold">{BRANDS[id].name}</Text><Text font={FONT.note} foregroundStyle="secondaryLabel">{BRANDS[id].has}</Text></VStack><Spacer /><Text font={FONT.text} fontWeight="semibold" foregroundStyle={ACCENT}>登录</Text></HStack></Button>)}
      <Wide text="只查一个单号" act={props.add} />
    </VStack>
  </Card>
)
/** 第一次读, 还没有东西可显示时, 先画出卡片的样子 */
const Waiting = () => {
  const bar = (width: number, height: number) => <RoundedRectangle cornerRadius={height / 2.6} fill="tertiarySystemFill" frame={{ width, height }} />
  return (
    <VStack spacing={GAP} accessibilityHidden>
      {[0, 1, 2].map(i => <Card key={String(i)}><HStack spacing={14}><RoundedRectangle cornerRadius={16} style="continuous" fill="tertiarySystemFill" frame={{ width: 60, height: 60 }} /><VStack alignment="leading" spacing={9}>{bar(150, 20)}{bar(210, 12)}{bar(110, 12)}</VStack><Spacer minLength={0} /></HStack></Card>)}
    </VStack>
  )
}

/** first 是从小组件点进来的那件, 直接打开它. home 是放在 Scripting 首页时: 没有关闭, 换成身份码和我的 */
export function HomePage(props: { onClose?: () => void; first?: string; home?: { mine: () => void; code: () => void; newer: boolean } }) {
  const { items, loading, ready } = useFeed()
  const [hold] = useState(newHold)
  const [act] = useState<Act>(() => ({ open: opener(hold), all: () => hold.go('all'), station: id => hold.go({ station: id }) }))
  const top = useRef<(() => void) | null>(null)
  useEffect(() => { reread(); if (!props.home) autoLoad() }, [])
  // 有人切后台再回来, 页面的深浅会变. 记下是谁先变的
  useEffect(() => {
    let shade = Device.colorScheme
    const at = (p: string) => log(`外观: ${p}, 系统 ${Device.colorScheme}, 页面 ${shade}`), turn = (c: 'light' | 'dark') => { log(`外观: 页面 ${shade} → ${c}, 系统 ${Device.colorScheme}`); shade = c }
    AppEvents.scenePhase.addListener(at)
    AppEvents.colorScheme.addListener(turn)
    return () => { AppEvents.scenePhase.removeListener(at); AppEvents.colorScheme.removeListener(turn) }
  }, [])
  // 首页一直开着, 切回来和重新打开 App 时再看一次. 五分钟内查过的只重读存着的, 没查成时也不会一直敲
  useEffect(() => {
    if (!props.home) {
      const back = (p: string) => { if (p === 'active') resume(); else if (p === 'background') handOver() }
      AppEvents.scenePhase.addListener(back)
      return () => { AppEvents.scenePhase.removeListener(back) }
    }
    let soon = 0, eye = 0
    const look = (wait = 0) => {
      resume()
      clearTimeout(soon)
      soon = setTimeout(() => { if (Math.abs(Date.now() - askedAt()) > 5 * 60_000) autoLoad() }, wait)
    }
    // 从小组件点进来时另开一个脚本, 等它先查, 不查两遍. 在那边标了已取, 这边跟着变
    const phase = (p: string) => { if (p === 'active') look(1500); else if (p === 'background') handOver() }, watch = () => { clearInterval(eye); eye = setInterval(follow, 2000) }
    look()
    watch()
    AppEvents.scenePhase.addListener(phase)
    const off = Script.onHomeTabEvent(e => { if (e === 'selected') { look(); watch() } else if (e === 'deselected') clearInterval(eye); else top.current?.() })
    return () => { clearTimeout(soon); clearInterval(eye); AppEvents.scenePhase.removeListener(phase); off() }
  }, [])
  useEffect(() => { const x = ready && items.find(y => idOf(y) === props.first); if (x) act.open(x) }, [ready])
  const { wait, move, now, unsent } = sortOut(items), late = Math.max(0, ...wait.map(x => stay(x)?.days ?? 0)), none = SOURCES.every(id => stateOf(id) === 'none'), fresh = !items.length && loading && !none, at = readAt()
  const h = new Date().getHours(), hello = h < 5 || h >= 18 ? '晚上好' : h < 11 ? '早上好' : h < 14 ? '中午好' : '下午好'
  const head = fresh || !ready ? '正在读取包裹' : !items.length ? '还没有包裹' : wait.length ? `${wait.length} 件在等你取` : now.length ? `${now.length} 件正在派送` : move.length ? `${move.length} 件在路上` : unsent.length ? `${unsent.length} 件等商家发货` : '没有要取的快递'
  const sub = fresh || !ready ? '第一次要多等几秒' : !items.length ? none ? '登录后就能看到' : '登录的账号下没有包裹' : late > 1 ? `最早的放了 ${late} 天，顺路带回来吧` : wait.length && now.length ? `还有 ${now.length} 件正在派送` : wait.length && move.length ? `${move.length} 件还在路上` : (wait.length || move.length) && unsent.length ? `还有 ${unsent.length} 件等发货` : move.length ? '到站了会告诉你' : unsent.length ? '发货后会挪到在路上' : '可以歇会儿了'
  return (
    <NavigationStack>
      <ZStack navigationTitle="包裹" navigationBarTitleDisplayMode="inline" toolbar={{
        topBarLeading: props.home ? <Button title="我的" systemImage={props.home.newer ? 'person.crop.circle.badge' : 'person.crop.circle'} action={props.home.mine} /> : <Button title="关闭" systemImage="xmark" action={props.onClose!} />,
        topBarTrailing: [...(props.home ? [<Button key="code" title="身份码" systemImage="barcode" action={props.home.code} />] : []), <Button key="find" title="搜索" systemImage="magnifyingglass" action={() => hold.go('search')} />, <Button key="add" title="添加" systemImage="plus" action={() => hold.go('add')} />],
      }}>
        <Backdrop />
        <Door hold={hold} />
        <ScrollViewReader>{reader => { top.current = () => withAnimation(MOTION.move(), () => reader.scrollTo('head', 'top')); return <ScrollView scrollIndicator="hidden" onScrollPhaseChange={(_, now) => { if (now === 'interacting') shut() }} refreshable={() => load(true)}>
          <Fit><VStack padding={{ horizontal: SIDE, bottom: 30 }}><Cells parts={[
            { key: 'head', view: <VStack alignment="leading" spacing={3} padding={{ horizontal: 4, bottom: 4 }}>
              <Text font={FONT.text} fontWeight="semibold" foregroundStyle={ACCENT}>{hello}</Text>
              <Text font={30} fontWeight="bold" contentTransition="numericText">{head}</Text>
              <Text font={FONT.text} foregroundStyle="secondaryLabel">{sub}</Text>
            </VStack> },
            { key: 'trouble', view: <Troubles onLogin={() => hold.go('accounts')} /> },
            wait.length + move.length + unsent.length > 1 && { key: 'counts', view: <Counts items={items} go={id => withAnimation(MOTION.move(), () => reader.scrollTo(id, 'top'))} /> },
            fresh ? { key: 'waiting', view: <Waiting /> } : !ready ? null : !items.length ? none ? { key: 'first', view: <First login={() => hold.go('accounts')} add={() => hold.go('add')} /> } : { key: 'empty', view: <Empty icon="shippingbox" title="还没有包裹" text="下单后会自己出现，下拉可以再查一次。" /> } : !wait.length && !move.length && !unsent.length ? { key: 'calm', view: <Calm /> } : null,
            items.length && { key: 'board', view: <Board items={items} act={act} /> },
            none && items.length && { key: 'login', view: <Wide text="登录账号，看我的包裹" act={() => hold.go('accounts')} /> },
            { key: 'foot', view: <HStack spacing={6} frame={{ maxWidth: 'infinity' }} padding={{ top: 8 }}>
              {loading ? <ProgressView controlSize="mini" /> : null}
              <Text font={FONT.tag} foregroundStyle="tertiaryLabel">{[loading ? '正在更新' : at ? agoOf(at) : '', `版本 ${Script.metadata.version}`].filter(Boolean).join(' · ')}</Text>
            </HStack> },
          ]} />
          </VStack></Fit>
        </ScrollView> }}</ScrollViewReader>
      </ZStack>
    </NavigationStack>
  )
}
