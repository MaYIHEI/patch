// 路线: 物流里只有城市名, 用系统地图搜一次坐标, 查过的存下来
import type { Point, Step } from './taobao'

const GEO_KEY = 'express.geo'
const AppStorage = Storage as unknown as { get<T>(k: string): T | null; set(k: string, v: unknown): void }
export type Spot = Point & { name: string }

// 京东和顺丰的物流只有文字, 从「【长春宽城集散中心】」里认地级市
const CITIES = '石家庄 唐山 秦皇岛 邯郸 邢台 保定 张家口 承德 沧州 廊坊 衡水 太原 大同 阳泉 长治 晋城 朔州 晋中 运城 忻州 临汾 吕梁 呼和浩特 包头 乌海 赤峰 通辽 鄂尔多斯 呼伦贝尔 巴彦淖尔 乌兰察布 沈阳 大连 鞍山 抚顺 本溪 丹东 锦州 营口 阜新 辽阳 盘锦 铁岭 朝阳 葫芦岛 长春 吉林 四平 辽源 通化 白山 松原 白城 延边 哈尔滨 齐齐哈尔 鸡西 鹤岗 双鸭山 大庆 伊春 佳木斯 七台河 牡丹江 黑河 绥化 南京 无锡 徐州 常州 苏州 南通 连云港 淮安 盐城 扬州 镇江 泰州 宿迁 杭州 宁波 温州 嘉兴 湖州 绍兴 金华 衢州 舟山 台州 丽水 合肥 芜湖 蚌埠 淮南 马鞍山 淮北 铜陵 安庆 黄山 滁州 阜阳 宿州 六安 亳州 池州 宣城 福州 厦门 莆田 三明 泉州 漳州 南平 龙岩 宁德 南昌 景德镇 萍乡 九江 新余 鹰潭 赣州 吉安 宜春 抚州 上饶 济南 青岛 淄博 枣庄 东营 烟台 潍坊 济宁 泰安 威海 日照 临沂 德州 聊城 滨州 菏泽 郑州 开封 洛阳 平顶山 安阳 鹤壁 新乡 焦作 濮阳 许昌 漯河 三门峡 南阳 商丘 信阳 周口 驻马店 武汉 黄石 十堰 宜昌 襄阳 鄂州 荆门 孝感 荆州 黄冈 咸宁 随州 恩施 长沙 株洲 湘潭 衡阳 邵阳 岳阳 常德 张家界 益阳 郴州 永州 怀化 娄底 湘西 广州 韶关 深圳 珠海 汕头 佛山 江门 湛江 茂名 肇庆 惠州 梅州 汕尾 河源 阳江 清远 东莞 中山 潮州 揭阳 云浮 南宁 柳州 桂林 梧州 北海 防城港 钦州 贵港 玉林 百色 贺州 河池 来宾 崇左 海口 三亚 儋州 成都 自贡 攀枝花 泸州 德阳 绵阳 广元 遂宁 内江 乐山 南充 眉山 宜宾 广安 达州 雅安 巴中 资阳 贵阳 六盘水 遵义 安顺 毕节 铜仁 昆明 曲靖 玉溪 保山 昭通 丽江 普洱 临沧 大理 红河 拉萨 日喀则 西安 铜川 宝鸡 咸阳 渭南 延安 汉中 榆林 安康 商洛 兰州 嘉峪关 金昌 白银 天水 武威 张掖 平凉 酒泉 庆阳 定西 陇南 西宁 海东 银川 石嘴山 吴忠 固原 中卫 乌鲁木齐 克拉玛依 吐鲁番 哈密 北京 上海 天津 重庆'.split(' ')
const PROVINCES = /^(河北|山西|辽宁|吉林|黑龙江|江苏|浙江|安徽|福建|江西|山东|河南|湖北|湖南|广东|海南|四川|贵州|云南|陕西|甘肃|青海|内蒙古|广西|西藏|宁夏|新疆)(省|(壮族|回族|维吾尔)?自治区)?/
/** 「深圳」「深圳市」「广东省深圳市宝安区」都认成「深圳市」 */
export function cityNamed(name: string): string {
  const rest = name.replace(PROVINCES, ''), city = CITIES.find(c => rest.startsWith(c)) ?? CITIES.find(c => name.startsWith(c))
  return city ? city + '市' : ''
}
/** 只认括号开头的地名. 「发往【】」是下一站, 还没到, 不算 */
export function cityIn(text: string): string {
  for (const m of text.matchAll(/(发往|前往|送往)?\s*[【[]([^】\]]{2,30})[】\]]/g)) {
    if (m[1]) continue
    const city = cityNamed(m[2])
    if (city) return city
  }
  return ''
}

/** 从发出到现在依次经过的城市 */
export function citiesOf(steps: Step[]): { name: string; address: string }[] {
  const out: { name: string; address: string }[] = []
  for (const s of [...steps].reverse()) {
    const name = s.city || s.province || cityIn(s.text)
    if (name && out[out.length - 1]?.name !== name) out.push({ name, address: s.city && s.province !== s.city ? s.province + s.city : name })
  }
  return out
}

// 用 MapSearch 不用 Location.geocodeAddress: 后者会弹「访问您的位置」
const CHINA = { center: { latitude: 35, longitude: 104 }, span: { latitudeDelta: 40, longitudeDelta: 60 } }
/** 搜索可能给出别处的同名地点, 市名或省名对得上才用 */
const isCity = (p: LocationPlacemark, name: string) => [p.locality, p.subAdministrativeArea, p.administrativeArea].some(x => !!x && (x.includes(name) || name.includes(x)))

/** 系统限制查询频率, 出错就停, 已经查到的照样返回 */
export async function locate(cities: { name: string; address: string }[]): Promise<Spot[]> {
  const known = AppStorage.get<Record<string, [number, number]>>(GEO_KEY) ?? {}
  for (const { name, address } of cities) {
    if (known[address]) continue
    let at: { latitude: number; longitude: number } | undefined
    try { at = (await MapSearch.locate({ query: address, region: CHINA, resultTypes: ['address'] })).find(x => isCity(x.placemark, name))?.coordinate } catch (e) { console.error(e); break }
    if (!at) continue
    known[address] = [at.latitude, at.longitude]
    AppStorage.set(GEO_KEY, known)
  }
  return cities.filter(c => known[c.address]).map(c => ({ name: c.name, latitude: known[c.address][0], longitude: known[c.address][1] }))
}

/** 能放下所有点的范围 */
export function regionOf(spots: Point[], least = 0.6) {
  const lat = spots.map(s => s.latitude), lng = spots.map(s => s.longitude)
  const mid = (v: number[]) => (Math.max(...v) + Math.min(...v)) / 2, span = (v: number[]) => Math.max(least, (Math.max(...v) - Math.min(...v)) * 1.6)
  return { center: { latitude: mid(lat), longitude: mid(lng) }, span: { latitudeDelta: span(lat), longitudeDelta: span(lng) } }
}
