import { openBox } from '../fengchao'
import type { Item } from '../parcels'
import { take } from './Looks'

/** 会真的打开柜门, 每次都要再确认. 开了返回 true */
export async function unlock(x: Item): Promise<boolean> {
  const spot = x.box!.spot
  if (!await Dialog.confirm({ title: '确定打开柜门？', message: `${x.station ?? '丰巢柜'}${spot ? `\n格口 ${spot}` : ''}\n柜门会马上打开。人在柜子旁边再点。`, confirmLabel: '打开柜门', cancelLabel: '取消' })) return false
  try { await openBox(x.box!.id) } catch (e) {
    await Dialog.alert({ title: '没打开', message: (e as Error).message })
    return false
  }
  // 门已经开了, 后面出错也不能说没打开
  await Dialog.alert({ title: '柜门开了', message: '取完记得关好柜门。没取到的话，点「还没取」放回待取。' })
  await take([x])
  return true
}
