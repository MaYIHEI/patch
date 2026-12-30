// 提醒、更多设置. 都是一样的开关和选择
import { Script, useState } from 'scripting'
import { dyReport } from '../douyin'
import { fcReport } from '../fengchao'
import { SOURCES, changed, stateOf, timeOf } from '../feed'
import { ActionRow, Group, InfoRow, Page, PickerRow, ToggleRow } from '../kit'
import { logText } from '../log'
import { orderReport } from '../order'
import { HOUR_OPTIONS, remindBlocked } from '../remind'
import { hasKey } from '../roads'
import { sfReport } from '../sf'
import { shopReport } from '../shops'
import { etaReport, loginState, report } from '../taobao'
import type { Config } from '../types'
import { CLEANUP_DAY_OPTIONS, everyText, loadConfig, resetConfig, saveConfig } from '../utils'

export function useConfig() {
  const [cfg, setCfg] = useState(loadConfig)
  async function change(next: Partial<Config>) {
    await saveConfig(next)
    setCfg(loadConfig())
    changed()
  }
  return { cfg, change, again: () => setCfg(loadConfig()) }
}
const hours = (none: string, from = HOUR_OPTIONS): [number, string][] => [[0, none], ...from.map(h => [h, `${h}:00`] as [number, string])]

export function RemindPage() {
  const { cfg, change } = useConfig()
  /** 打开时先要一次定位权限, 没给就不开 */
  async function nearby(on: boolean) {
    if (on && !await Location.requestCurrent().catch(() => null)) return void Dialog.alert({ title: '没拿到定位', message: '到系统设置里允许 Scripting 使用位置，再打开。' })
    change({ nearby: on })
  }
  return (
    <Page title="取件提醒">
      <Group title="每天" note={remindBlocked() ? '没排上提醒。到系统设置里给 Scripting 打开通知，再重新选一次时间。' : '有待取的才提醒。件数按上次更新的算，到点时不联网。'}>
        <PickerRow icon="bell" title="每天提醒" value={cfg.remindHour} options={hours('不提醒')} onChanged={h => { change({ remindHour: h }) }} />
        {cfg.remindHour ? <PickerRow icon="bell.badge" title="再提醒一次" value={cfg.remindHour2} options={hours('不用')} onChanged={h => { change({ remindHour2: h }) }} /> : null}
      </Group>
      <Group title="放太久" note="放满那天的上午 10 点提醒。">
        <PickerRow icon="hourglass" title="放了几天提醒" value={cfg.overdueDays} options={[[0, '不提醒'], ...[1, 2, 3, 5, 7].map(n => [n, `满 ${n} 天`] as [number, string])]} onChanged={n => { change({ overdueDays: n }) }} />
        {cfg.overdueDays ? <PickerRow icon="repeat" title="提醒几次" value={cfg.overdueTimes} options={[[1, '1 次'], ...[2, 3, 5].map(n => [n, `连着 ${n} 天`] as [number, string])]} onChanged={n => { change({ overdueTimes: n }) }} /> : null}
      </Group>
      <Group title="路过时" note="走到 200 米内提醒。先在「我的 → 驿站」里给驿站设好位置。">
        <ToggleRow icon="location" title="走到驿站附近时" value={cfg.nearby} onChanged={v => { nearby(v) }} />
      </Group>
    </Page>
  )
}

export function MorePage() {
  const { cfg, change, again } = useConfig(), [copied, setCopied] = useState(false)
  async function reset() {
    if (!await Dialog.confirm({ title: '重置全部数据？', message: '会清空短信取件码、关注的单号、备注、驿站资料、家人、统计、高德 Key 和设置，不能恢复。各平台的登录不受影响。', confirmLabel: '重置', cancelLabel: '取消' })) return
    await resetConfig()
    again()
    changed()
  }
  const all = () => [
    `快递取件 ${Script.metadata.version}\n${new Date().toLocaleString()}\n${Device.systemName} ${Device.systemVersion}, ${Device.hardwareModel}, Scripting ${Device.appVersion} (${Device.appBuildNumber})`,
    `真实地图 ${cfg.realMap ? '开' : '关'}, 苹果地图路线 ${cfg.appleRoad ? '开' : '关'}, 高德路线 ${cfg.amapRoad ? '开' : '关'}${hasKey() ? '' : ' (没填 Key)'}, 小组件 ${everyText(cfg.every)}更新一次, 打开脚本${cfg.openLook ? '就更新' : '不更新'}`,
    SOURCES.map(id => [id, stateOf(id), timeOf(id)] as const).filter(x => x[1] !== 'none').map(([id, state, t]) => `${id} ${state === 'ok' ? '已登录' : '要重新登录'}, 上次查到 ${t ? new Date(t).toLocaleString() : '没有'}`).join('\n') || '还没登录任何平台',
    loginState() === 'none' ? '' : report(), shopReport(), orderReport(), dyReport(), sfReport(), fcReport(), etaReport(), `【经过】\n${logText()}`,
  ].filter(Boolean).join('\n\n')
  async function exportReport() {
    const name = '快递取件排查.txt', path = `${FileManager.temporaryDirectory}/${name}`, text = all()
    try {
      // 没给这个脚本文件权限时写不了, 改成系统的「存储到文件」, 那个不用权限
      const wrote = await FileManager.writeAsString(path, text).then(() => true, () => false)
      if (wrote) await ShareSheet.present([path])
      else await DocumentPicker.exportFiles({ files: [{ data: Data.fromRawString(text, 'utf-8')!, name }] })
    } catch (e) { Dialog.alert({ title: '没导出来', message: `先用「复制排查信息」。\n${(e as Error).message}` }) }
  }
  async function copyReport() {
    await Pasteboard.setString(all())
    HapticFeedback.notificationSuccess()
    setCopied(true)
  }
  return (
    <Page title="更多设置">
      <Group title="已取的短信记录" note="关着时保留 30 天，用来认出重复的短信。">
        <ToggleRow icon="clock.arrow.circlepath" title="提前清理" value={cfg.autoCleanupPicked} onChanged={v => { change({ autoCleanupPicked: v }) }} />
        {cfg.autoCleanupPicked ? <PickerRow icon="calendar" title="保留" value={cfg.cleanupDays} options={CLEANUP_DAY_OPTIONS.map(n => [n, `${n} 天`] as [number, string])} onChanged={n => { change({ cleanupDays: n }) }} /> : null}
      </Group>
      <Group title="出问题时" note="先把出问题的那一步再做一遍，马上回来导出，发给作者。里面有机型、版本、登录状态和最近的经过，没有单号、姓名、电话、地址和登录信息。">
        <ActionRow icon="square.and.arrow.up" title="导出排查文件" action={() => { exportReport() }} />
        <ActionRow icon={copied ? 'checkmark' : 'doc.on.doc'} title={copied ? '已复制' : '复制排查信息'} action={() => { copyReport() }} />
        <InfoRow icon="info.circle" title="版本" value={Script.metadata.version} />
      </Group>
      <Group><ActionRow icon="trash" color="systemRed" title="重置全部数据" action={() => { reset() }} /></Group>
    </Page>
  )
}
