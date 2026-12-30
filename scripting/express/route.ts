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
  // 「中山路」「北京东路」「中山公园」「朝阳区」是别的城市里的地名
  const rest = name.replace(PROVINCES, ''), at = (text: string) => CITIES.find(c => text.startsWith(c) && !/^([东西南北中]?[一二三四五六七八九十]?(路(?!桥)|大?街|大道)|公园|广场|医院|区(?!域))/.test(text.slice(c.length))), city = at(rest) ?? at(name)
  return city ? city + '市' : ''
}
const AHEAD = '发往|前往|送往|运往|下一站', HERE = '到达|抵达|离开|由(?![^，,。]*[代签]收)|从'
/** 「预计12月31日到达【北京市】」「即将到达【】」说的是还没到的 */
export const noGuess = (text: string) => text.replace(/(预计|即将[到抵]达|将于[^，,。；;]*?[到抵送]达)[^，,。；;]*/g, '')
/** 只认括号开头的地名, 和圆通的「快件途径渭南市」. 「发往【】」是下一站, 还没到, 不算 */
export function cityIn(text: string): string {
  for (const m of noGuess(text).matchAll(new RegExp(`(${AHEAD})?[点是：:\\s]*[【[]([^】\\]]{2,30})[】\\]]`, 'g'))) {
    if (m[1]) continue
    const city = cityNamed(m[2])
    if (city) return city
  }
  return cityNamed(text.match(/途[经径]\s*([^\s，。,]{2,20})/)?.[1] || siteAfter(noGuess(text), HERE))
}

/** 动词后面写的地方: 「到达 京南转运中心」「发往【北京北七家】」. 没有括号的要像个地名 */
function siteAfter(text: string, verb: string): string {
  for (const m of text.matchAll(new RegExp(`(?:${verb})(?:下一站)?[点是：:\\s]*([【[]?)([^【】[\\]，。,；;、\\s]{2,40})`, 'g'))) {
    // 没有括号的后面可能还连着别的话: 「上海转运中心发出」「从上海发往北京」
    const name = m[1] ? m[2] : m[2].replace(new RegExp(`(${AHEAD}|发出|出发|离开|运出(?!口)|准备|正在|的路上).*$`), '').replace(/(中心|公司|网点|分部|营业[部厅点]|揽投部|操作部).+$/, '$1')
    if (!/热线|电话|客服|[下本]站|一站|目的地/.test(name) && (m[1] || cityNamed(name) || /(中心|公司|网点|分部|营业[部厅点]|揽投部|操作部|[站场仓])$/.test(name))) return name
  }
  return ''
}
/** 写着要去的那一站, 还没到 */
export const nextSite = (text: string) => siteAfter(text, AHEAD)
const onlyCity = (name: string) => /市$/.test(name) || cityNamed(name) === `${name}市`
/** 括号里写的不是地方: 快递公司、电话、提示、航班号、车牌 */
const NOT_SITE = /快递|速运|速递|物流$|^(中国邮政|极兔)$|^(物流问题|您|已|快件|包裹)|^\d|热线|电话|客服|1\d{10}|签收|单号|提示|通知|^[A-Z]{1,2}\d{3}|^.[A-Z]·?[A-Z\d]{5}/
/** 最新那条里写的地方, 只有城市名的不算. 「发往【】」是还没到的, 「快递员【】」「【王五】揽收」是人 */
export function siteIn(raw: string): string {
  const text = raw.replace(/[【[].{1,2}[^店站部点场仓区县镇][】\]](?=\s*(揽收|派[件送]|正在|将?为您))/g, '')
  // 写在「到达、离开」后面的最准
  const sure = text.match(/(?:[到抵]达|离开)\s*[【[]([^】\]]{2,30})[】\]]/)?.[1]
  if (sure && !NOT_SITE.test(sure)) return onlyCity(sure) ? '' : sure
  for (const m of text.matchAll(new RegExp(`(${AHEAD}|.员|师傅|小哥)?[^【】[\\]]{0,2}[【[]([^】\\]]{2,30})[】\\]]`, 'g'))) if (!m[1] && !NOT_SITE.test(m[2]) && !onlyCity(m[2])) return m[2]
  const name = siteAfter(text, HERE)
  return onlyCity(name) ? '' : name
}
const KIND = /((枢纽|区域|航站|智能|综合|转运|集散|分拨|分拣|中转|处理|接货|航空|陆运|快运|快件|邮件|营业|揽投|投递|配送|派送|运营|操作|作业|服务|集配)+(中心|公司|网点|部|站|点|场|仓|库|厅)?|中心|分?公司|网点|分部|仓)$/
/** 点的短名. full 带城市:「四川成都龙泉驿公司」→「成都龙泉驿」, 名字里没写城市的用 home. slim 给窄的地方: 有专名的只写专名「龙泉驿」, 「成都转运中心」只写「成都」 */
export function siteName(site: string, home = ''): { full: string; slim: string } {
  const own = cityNamed(site).replace(/市$/, ''), city = own || home, bare = site.replace(PROVINCES, '')
  const rest = (bare.startsWith(own) ? bare : site).slice(own.length).replace(/^市(?!([北南]|中)区)/, ''), name = [rest.replace(/^.{1,3}[区县]/, ''), rest].map(x => x.replace(KIND, '')).find(x => x.length > 1)
  const full = city + (name ?? rest) || site
  return { full, slim: name ?? (city || full) }
}

/** 从发出到现在依次经过的城市 */
export function citiesOf(steps: Step[]): { name: string; address: string }[] {
  const out: { name: string; address: string }[] = []
  for (const s of [...steps].reverse()) {
    const name = s.city || (/^(北京|上海|天津|重庆)/.test(s.province) ? cityNamed(s.province) : cityIn(s.text)) || s.province          // 有的只给了省, 城市写在文字里
    if (name && out[out.length - 1]?.name !== name) out.push({ name, address: s.city && s.province !== s.city ? s.province + s.city : name })
  }
  return out
}

// 用 MapSearch 不用 Location.geocodeAddress: 后者会弹「访问您的位置」
const CHINA = { center: { latitude: 35, longitude: 104 }, span: { latitudeDelta: 40, longitudeDelta: 60 } }
/** 搜索可能给出别处的同名地点, 市名或省名对得上才用 */
const isCity = (p: LocationPlacemark, name: string) => [p.locality, p.subAdministrativeArea, p.administrativeArea].some(x => !!x && (x.includes(name) || name.includes(x) || /自治州$/.test(x) && x.startsWith(name.replace(/市$/, ''))))

/** 查过坐标的城市, 不联网 */
export function located(cities: { name: string; address: string }[]): Spot[] {
  const known = AppStorage.get<Record<string, [number, number]>>(GEO_KEY) ?? {}
  return cities.filter(c => known[c.address]).map(c => ({ name: c.name, latitude: known[c.address][0], longitude: known[c.address][1] }))
}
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
  return located(cities)
}

/** 这一站放正中, 上一站和下一站尽量看得见. 太远的只看附近, close 只看这个城市 */
export function around(here: Point, beside: Point[], close: boolean) {
  const far = Math.max(0, ...beside.flatMap(p => [Math.abs(p.latitude - here.latitude), Math.abs(p.longitude - here.longitude)])), span = close ? 0.8 : Math.min(4, Math.max(0.8, far * 2.6))
  return { center: { latitude: here.latitude, longitude: here.longitude }, span: { latitudeDelta: span, longitudeDelta: span } }
}
/** 能放下所有点的范围 */
export function regionOf(spots: Point[], least = 0.6) {
  const lat = spots.map(s => s.latitude), lng = spots.map(s => s.longitude)
  const mid = (v: number[]) => (Math.max(...v) + Math.min(...v)) / 2, span = (v: number[]) => Math.max(least, (Math.max(...v) - Math.min(...v)) * 1.6)
  return { center: { latitude: mid(lat), longitude: mid(lng) }, span: { latitudeDelta: span(lat), longitudeDelta: span(lng) } }
}
