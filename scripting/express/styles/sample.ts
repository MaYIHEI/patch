// 样式库里没有自己的包裹时, 拿这份示例看样子
import type { Tile } from '../tiles'
import type { WidgetDataCache } from '../widgetData'

export function sample(): WidgetDataCache {
  const at = (days: number, h: number, m = 20) => { const d = new Date(); d.setDate(d.getDate() - days); return d.setHours(h, m, 0, 0) }
  const now = Date.now(), ago = (h: number) => now - h * 3600_000
  const list: Tile[] = [
    { id: 's1', part: 0, name: '头戴式降噪耳机', company: '京东快递', tail: '7748', pic: 'sf:headphones', head: '5-2-3018', code: '5-2-3018', place: '菜鸟驿站文新店', hours: '08:00-21:00', t: at(2, 18), far: 12, steps: [{ text: '到站，等你来取', t: at(2, 18) }, { text: '快递员派送中', t: at(2, 8) }, { text: '到达杭州接货仓', t: at(3, 23) }] },
    { id: 's2', part: 0, name: '赣南脐橙', company: '中通快递', tail: '0091', pic: 'sf:basket.fill', head: '8-1-2206', code: '8-1-2206', place: '菜鸟驿站文新店', hours: '08:00-21:00', t: ago(3), far: 12, steps: [] },
    { id: 's3', part: 0, name: '设计中的设计', company: '圆通速递', tail: '3417', pic: 'sf:book.closed.fill', head: '83920174', code: '83920174', place: '丰巢柜 3 号楼', hours: '00:00-24:00', t: ago(2), far: 12, steps: [] },
    { id: 's4', part: 1, name: '轻量缓震跑鞋', company: '顺丰速运', tail: '3318', pic: 'sf:shoe.fill', head: '派送中', place: '文新营业部', from: '厦门', to: '杭州', t: ago(4), far: 10, steps: [{ text: '快递员已出发', t: ago(4) }, { text: '到达文新营业部', t: ago(7) }] },
    { id: 's5', part: 2, name: '矮轴机械键盘', company: '京东快递', tail: '9001', pic: 'sf:keyboard.fill', head: '到了嘉兴', route: { path: [{ name: '上海市', latitude: 31.23, longitude: 121.47 }, { name: '苏州市', latitude: 31.3, longitude: 120.58 }, { name: '嘉兴市', latitude: 30.75, longitude: 120.76 }], end: { name: '杭州市', latitude: 30.25, longitude: 120.15 } }, place: '嘉兴转运中心', from: '上海', to: '杭州', t: ago(1), far: 6, steps: [{ text: '到达嘉兴转运中心', t: ago(1) }, { text: '离开上海嘉定仓', t: ago(6) }, { text: '上海嘉定仓已收件', t: at(1, 21) }] },
    { id: 's6', part: 2, name: '手冲咖啡豆', company: '韵达快递', tail: '3366', pic: 'sf:cup.and.saucer.fill', head: '昆明已收件', place: '呈贡营业部', from: '昆明', t: at(1, 21), far: 2, steps: [{ text: '呈贡营业部已收件', t: at(1, 21) }] },
    { id: 's7', part: 3, name: '护眼台灯', company: '小米商城', pic: 'sf:lamp.desk.fill', head: '等发货', place: '小米商城', t: at(1, 15), far: 1, steps: [] },
  ]
  const done = [{ name: '保湿身体乳', place: '菜鸟驿站文新店', t: at(1, 18), pic: 'sf:drop.fill' }, { name: '充电宝', place: '本人签收', t: at(4, 11), pic: 'sf:battery.100' }, { name: '羊毛中筒袜', place: '丰巢柜 3 号楼', t: at(7, 19), pic: 'sf:tshirt.fill' }]
  return { items: [], moving: [], tiles: { list, done, month: 12, relogin: 0 }, parcelsAt: now, updatedAt: now }
}
