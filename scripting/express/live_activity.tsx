// 锁屏和灵动岛上的取件码 (实时活动). 官方要求单独一个文件
import { Button, HStack, Image, LiveActivity, LiveActivityUI, LiveActivityUIExpandedBottom, LiveActivityUIExpandedLeading, LiveActivityUIExpandedTrailing, Script, Spacer, Text, VStack } from 'scripting'
import { TogglePickedIntent } from './app_intents'
import type { PickupInfo } from './types'
import { settings } from './remind'
import { loadWidgetData } from './widgetData'

const NAME = 'ExpressPickup'
const KEY = 'express.live'
const IDS_KEY = 'express.live.ids'        // 放过还没收的. 首页和脚本可能同时各放一张, 只留最后记着的
const SEEN_KEY = 'express.live.seen'      // 自动放过的取件码. 用户划掉后, 要等有新到的才再放
const SHOW = 3
type State = { station: string; codes: { code: string; from: string }[]; n: number }
const LIFE = 8 * 3600_000             // 系统最多留 8 小时
type Saved = { id: string; station: string; t?: number }      // station 空着是自动放的, 不分驿站

const Codes = (props: { st: State }) => (
  <VStack spacing={6}>
    {props.st.codes.map(x => (
      <HStack key={x.code} spacing={10}>
        <Text font={24} fontWeight="bold" fontDesign="rounded" lineLimit={1} minScaleFactor={0.6}>{x.code}</Text>
        <Text font={12} foregroundStyle="secondaryLabel" lineLimit={1}>{x.from}</Text>
        <Spacer minLength={4} />
        <Button buttonStyle="bordered" buttonBorderShape="capsule" controlSize="small" intent={TogglePickedIntent(x.code)}><Text font={12}>已取</Text></Button>
      </HStack>
    ))}
  </VStack>
)
const Count = (props: { st: State }) => <Text font={12} foregroundStyle="secondaryLabel">{`${props.st.n} 件`}</Text>
const Box = () => <Image systemName="shippingbox.fill" foregroundStyle="systemOrange" />

const builder = (st: State) => (
  <LiveActivityUI
    content={(
      <VStack spacing={8} padding={14}>
        <HStack spacing={6}><Box /><Text font={14} fontWeight="semibold" lineLimit={1}>{st.station}</Text><Spacer minLength={4} /><Count st={st} /></HStack>
        <Codes st={st} />
      </VStack>
    )}
    compactLeading={<Box />}
    compactTrailing={<Text font={14} fontWeight="semibold" fontDesign="rounded" lineLimit={1} minScaleFactor={0.6}>{st.codes[0]?.code ?? ''}</Text>}
    minimal={<Box />}
  >
    <LiveActivityUIExpandedLeading><HStack spacing={6}><Box /><Text font={14} fontWeight="semibold" lineLimit={1}>{st.station}</Text></HStack></LiveActivityUIExpandedLeading>
    <LiveActivityUIExpandedTrailing><Count st={st} /></LiveActivityUIExpandedTrailing>
    <LiveActivityUIExpandedBottom><Codes st={st} /></LiveActivityUIExpandedBottom>
  </LiveActivityUI>
)

// 本文件是渲染入口, 又会被 app_intents 引入, 同一环境里可能求值两次, 但只能注册一次
const g = globalThis as { __expressActivity?: any }
const Activity = g.__expressActivity ?? (g.__expressActivity = LiveActivity.register(NAME, builder))

function stateOf(station: string, items: PickupInfo[]): State {
  const here = items.filter(x => x.code && (!station || x.courier === station)), one = here.every(x => x.courier === here[0].courier)
  return { station: station || (one && here[0]?.courier) || '待取快递', n: here.length, codes: here.slice(0, SHOW).map(x => ({ code: x.code, from: (!one && x.courier) || x.snippet })) }
}
const saved = () => Storage.get(KEY) as Saved | null

/** 把一个驿站的取件码放到锁屏. 不写驿站是全部 */
export async function showOnLock(station: string) {
  if (!await LiveActivity.areActivitiesEnabled()) throw new Error('系统没开实时活动。到「设置 › App › Scripting」里打开「实时活动」。')
  await hideOnLock()
  const live = Activity()
  if (!await live.start(stateOf(station, loadWidgetData().items)) || !live.activityId) throw new Error('没放上去，稍后再试。')
  Storage.set(IDS_KEY, [...ids(), live.activityId])
  Storage.set(KEY, { id: live.activityId, station, t: Date.now() })
  await sweep()
}
const ids = () => (Storage.get(IDS_KEY) as string[] | null) ?? []
/** 收掉记着的那张以外的, 只动自己放的 */
async function sweep(more: string[] = []) {
  const extra = [...new Set([...ids(), ...more])].filter(id => id !== saved()?.id)
  if (!extra.length) return
  const on = await LiveActivity.getAllActivitiesIds()
  const kept: string[] = []
  for (const id of extra) if (on.includes(id)) {
    try { await (await LiveActivity.from(id, NAME))?.end({ station: '', codes: [], n: 0 }, { dismissTimeInterval: 0 }) } catch (e) { console.error(e); kept.push(id) }          // 没收掉的下次再收, 不耽误别的
  }
  Storage.set(IDS_KEY, [...ids().filter(id => !extra.includes(id)), ...kept])
}
export const onLock = () => saved()?.station

export async function hideOnLock() {
  const old = saved()
  if (!old) return
  Storage.remove(KEY)
  await sweep([old.id])
}

/** 取走一件就少一件, 取完自动收起 */
export async function syncLock() {
  try {
    await sweep()
    const old = saved()
    if (!old) return
    // 到时间是系统收的, 不算用户划掉, 没取的重新放
    if (!old.station && Date.now() - (old.t ?? 0) > LIFE) { Storage.remove(SEEN_KEY); return await hideOnLock() }
    const st = stateOf(old.station, loadWidgetData().items)
    if (!st.n) return await hideOnLock()
    if ((await LiveActivity.getAllActivitiesIds()).includes(old.id)) await (await LiveActivity.from(old.id, NAME))?.update(st)
    else Storage.remove(KEY)            // 用户自己划掉了
  } catch (e) { console.error(e) }
}

/** 有新到站的就自动放上去. 系统只让打开着的 App 放, 所以要等打开脚本 */
async function autoLock() {
  if (!settings().autoLock) return saved()?.station === '' ? hideOnLock() : undefined
  if (saved()?.station) return            // 手动放着别的驿站, 等它收起再说
  const codes = loadWidgetData().items.map(x => x.code).filter(Boolean), seen = (Storage.get(SEEN_KEY) as string[] | null) ?? []
  if (!saved() && codes.some(c => !seen.includes(c))) {
    if (!await LiveActivity.areActivitiesEnabled()) return
    await showOnLock('')
  }
  Storage.set(SEEN_KEY, codes)
}

let line: Promise<void> = Promise.resolve()       // 一个接一个, 否则同时来两次会放出两张
export const refreshLock = () => line = line.then(syncLock).then(autoLock).catch(e => { console.error(e) })
