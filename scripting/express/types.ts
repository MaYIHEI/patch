export interface PickupInfo {
  courier: string | null
  code: string                 // 淘宝没给取件码时是空的
  snippet: string
  date: string | null
  importedAt?: string | null
  picked?: boolean
  pickedAt?: number            // 自己点了取到了的才有, 列在「已签收」里
}

export interface Config {
  autoCleanupPicked: boolean
  cleanupDays: number
  remindHour: number           // 每天几点提醒取件, 0 是不提醒
  overdueDays: number          // 放几天提醒, 0 是不提醒
  overdueTimes: number         // 放太久连着提醒几天
  remindHour2: number          // 每天第二次, 0 是没有
  autoLock: boolean            // 有新到站的自动放到锁屏
  nearby: boolean              // 到驿站附近提醒
  realMap: boolean             // 「路线图」用真实地图, 要 Scripting PRO
  appleRoad: boolean           // 没有官方路线的用苹果地图画示意路线, 要 Scripting PRO
  amapRoad: boolean            // 同上, 用高德, 要用户自己的 Key
  openLook: boolean            // 打开脚本就去各家查. 关了只有下拉才查
  every: number                // 小组件几小时查一次, 自定义的可以有小数
}
