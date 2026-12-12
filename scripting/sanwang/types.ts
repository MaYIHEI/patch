// sanwang / types.ts
// 移动、联通、电信共用的账号数据类型和错误类型

// ────────────────────────────────────────────────────────────
// 对外类型
// ────────────────────────────────────────────────────────────
/** 运营商: 按导入的凭证自动识别 */
export type Carrier = 'cmcc' | 'unicom' | 'telecom'

export type FlowPart = {
  /** 单位 MB */
  totalMB: number
  usedMB: number
  remainMB: number
}

export type UserInfo = {
  /** 品牌, 如 "动感地带" */
  brand?: string
  /** 星级, 如 1 */
  starLevel?: number
  /** 星级积分 */
  starScore?: number
  /** 归属, 如 "上海移动" */
  channel?: string
  /** 网龄, 单位年, 如 5.3 */
  netYears?: number
  /** 联通会员等级, 如 "铂金会员"; 联通没有星级 */
  member?: string
}

export type LedgerItem = { name: string; amount: number; time: number }

export type Account = {
  /** 话费余额, 元 */
  balance: number
  /** 本月消费, 元 */
  monthFee?: number
  /** 通用流量 */
  general?: FlowPart
  /** 定向流量 */
  targeted?: FlowPart
  /** 语音, 单位分钟; 套餐没有语音时为 undefined */
  voice?: { total: number; used: number; remain: number }
  points?: number
  user?: UserInfo
  /** 账本里的扣费记录, 新的在前; 如「本月实时话费」*/
  ledger?: LedgerItem[]
  /** 尾号 4 位 */
  phoneTail: string
  stale: boolean
  fetchedAt: number
}

export type ErrorKind = 'no_cred' | 'auth' | 'risk' | 'network' | 'schema'

export class CmccError extends Error {
  kind: ErrorKind
  constructor(kind: ErrorKind, message: string) {
    super(message)
    this.kind = kind
    this.name = 'CmccError'
  }
}
