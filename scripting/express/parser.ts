import type { PickupInfo } from "./types"

const BRACKET_RE = /【([^】\d]{2,10})】/
const LOCATION_RE = /(?:到达|放至|放在|送至|送到|取件地[:：]|地址[:：]|到|至|放|在)\s*([^，,。!！\n\r\]】]{2,30}(?:店|驿站|超市|服务部|前台|门卫|代收点|便利店|服务站|仓|柜|厅|室|中心|报亭|花园|小区|楼|园|广场))/i
const GENERIC_RE = /(菜鸟|蜂巢|丰巢|兔喜|兔喜生活|极兔|顺丰|京东|韵达|中通|圆通|申通|邮政|EMS|妈妈驿站|驿站|日日顺|德邦)/i
// 取件码: 5-2-3018、83920174、A3-2-5012、D-4021
const CODE = "(?<![A-Za-z\\d-])(?:[A-Za-z]{1,2}-?)?(?:(?:\\d{1,4}-){1,3}\\d{1,8}|\\d{3,8})(?![\\d-])"
const CODES = `${CODE}(?:[\\s,，、.]+${CODE})*`
// 明说是取件码的直接认, 截图里号码常在下一行; 只写「凭」「取件」的, 后面是门牌、日期、时间的不算
const CODE_RE = new RegExp(
  `(?:取件码|取货码|提货码|取件验证码|取货验证码|取件密码|取货密码)[^\\dA-Za-z]{0,8}(${CODES})` +
  `|(?:凭|取件|取货|提货)(?:(?!时间|日期|电话|热线|手机)[^\\dA-Za-z\\n]){0,8}(${CODES})(?!\\s*(?:路|号|弄|栋|幢|楼|单元|室|年|月|日|点|时|:|：|小时|分钟|天|元|个|件))`,
  "gi",
)
const DATE_RE = /(?<![\d-])20[2-9]\d-(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12]\d|3[01])(?![\d-])/g
// 银行、登录验证码不是取件码, 不提快递的短信一律不存
const ABOUT_RE = /取件|取货|提货|包裹|快递|快件|驿站|自提|寄存柜|智能柜/
const PHONE_RE = /(?<!\d)1[3-9]\d{9}(?!\d)/g
const EXTRA_INFO_PATTERNS = [
  /([A-Za-z0-9一二三四五六七八九十百]+号柜)/i,
  /([A-Za-z0-9]+柜)/i,
  /(货架[A-Za-z0-9一二三四五六七八九十百-]+)/i,
  /([A-Za-z0-9一二三四五六七八九十百]+号货架)/i,
  /([A-Za-z0-9一二三四五六七八九十百]+号架)/i,
  /([A-Za-z0-9一二三四五六七八九十百]+层)/i,
]

/** 备注: 快递品牌和货架、柜号. 认不出就空着, 不拿短信残句凑 */
function noteOf(message: string, place: string | null, brand: string | null) {
  const rest = place ? message.replace(place, " ") : message
  const extra = EXTRA_INFO_PATTERNS.map((re) => rest.match(re)?.[1]).find(Boolean)
  return [brand && !place?.includes(brand) ? brand : null, extra].filter(Boolean).join(" · ")
}

// 「请于 12-31 18:00 前取件」说的是最晚哪天取, 不是哪天到的
const WHEN = "(?:20\\d{2}[-/.年])?(?:\\d{1,2}[-/.月]\\d{1,2}日?|今天|明天)\\s*(?:\\d{1,2}:\\d{2}(?::\\d{2})?)?"
const DEADLINE_RE = new RegExp(`(?:请[于在]|截止|截至|最晚|最迟|务必)[^\\d，。,]{0,4}${WHEN}|${WHEN}\\s*[之以]?前(?![台往])`, "g")

function parseMessageDate(message: string): string | null {
  const text = message.replace(DEADLINE_RE, " ")
  const patterns = [
    /(20\d{2}[-/.年]\d{1,2}[-/.月]\d{1,2}(?:日)?\s+\d{1,2}:\d{2}(?::\d{2})?)/,
    /(\d{1,2}[-/.月]\d{1,2}(?:日)?\s+\d{1,2}:\d{2}(?::\d{2})?)/,
    /(今天\s*\d{1,2}:\d{2})/,
    /(昨天\s*\d{1,2}:\d{2})/,
  ]

  for (const re of patterns) {
    const m = text.match(re)
    if (!m || !m[1]) continue
    const raw = m[1].trim()
    const now = new Date()

    if (raw.startsWith("今天")) {
      const hm = raw.replace("今天", "").trim()
      const [h, min] = hm.split(":").map(Number)
      const d = new Date(now)
      d.setHours(h || 0, min || 0, 0, 0)
      return d.toISOString()
    }

    if (raw.startsWith("昨天")) {
      const hm = raw.replace("昨天", "").trim()
      const [h, min] = hm.split(":").map(Number)
      const d = new Date(now.getTime() - 24 * 3600 * 1000)
      d.setHours(h || 0, min || 0, 0, 0)
      return d.toISOString()
    }

    let normalized = raw
      .replace(/年/g, "-")
      .replace(/月/g, "-")
      .replace(/日/g, "")
      .replace(/\//g, "-")
      .replace(/\./g, "-")
      .trim()

    const bare = !/^20\d{2}-/.test(normalized)
    if (bare) {
      normalized = `${now.getFullYear()}-${normalized}`
    }

    const d = new Date(normalized)
    // 没写年份又比现在晚, 是去年的
    if (bare && d.getTime() - now.getTime() > 86400_000) d.setFullYear(d.getFullYear() - 1)
    // 还没到的、退成去年的, 说的是最晚哪天取
    const ago = now.getTime() - d.getTime()
    if (ago > -3600_000 && (!bare || ago < 300 * 86400_000)) return d.toISOString()
  }

  return null
}

export function extractPickupFromText(message: string): PickupInfo[] {
  if (!message || !ABOUT_RE.test(message)) return []
  const text = message.replace(PHONE_RE, " "), codes = text.replace(DATE_RE, (d) => " ".repeat(d.length))

  const results: PickupInfo[] = []
  const matcher = new RegExp(CODE_RE, "gi")
  let match: RegExpExecArray | null
  const detectedDate = parseMessageDate(text)

  while ((match = matcher.exec(codes)) !== null) {
    const codeListString = match[1] ?? match[2]
    if (!codeListString || !codeListString.trim()) continue

    let start = Math.max(0, match.index - 100)
    const lastBracket = text.lastIndexOf("【", match.index)
    const lastNewLine = text.lastIndexOf("\n", match.index)
    if (lastBracket > start) start = lastBracket
    if (lastNewLine > start) start = lastNewLine

    let end = Math.min(text.length, match.index + match[0].length + 100)
    const nextBracket = text.indexOf("【", match.index + match[0].length)
    const nextNewLine = text.indexOf("\n", match.index + match[0].length)
    if (nextBracket !== -1 && nextBracket < end) end = nextBracket
    if (nextNewLine !== -1 && nextNewLine < end) end = nextNewLine

    const context = text.slice(start, end)
    const bracketMatch = context.match(BRACKET_RE)
    const bracketName = bracketMatch ? bracketMatch[1] : null

    const locMatch = context.match(LOCATION_RE)
    let locationName = locMatch ? locMatch[1] : null
    if (locationName) locationName = locationName.replace(/^(在|位于|地址|:|：)/, "")

    const genericName = (context.match(GENERIC_RE) || [null])[0]
    const finalCourier = locationName || bracketName || genericName || null

    const snippetStart = lastBracket !== -1 ? lastBracket : Math.max(0, match.index - 40)
    let snippetEnd = text.length
    const nextCourierBracket = text.indexOf("【", match.index + match[0].length)
    if (nextCourierBracket !== -1) snippetEnd = Math.min(snippetEnd, nextCourierBracket)
    const isolatedSnippet = text.slice(snippetStart, snippetEnd).trim()

    const singleCodeRegex = new RegExp(CODE, "g")
    let singleCodeMatch: RegExpExecArray | null

    while ((singleCodeMatch = singleCodeRegex.exec(codeListString)) !== null) {
      const code = singleCodeMatch[0]
      if (!code) continue
      results.push({
        courier: finalCourier,
        code,
        snippet: noteOf(isolatedSnippet, finalCourier, bracketName || genericName),
        date: detectedDate,
      })
    }
  }

  return results
}

export function splitMessages(data: string): string[] {
  const normalized = data.replace(/(\r\n|\n|\r)/g, "\n").trim()
  if (!normalized) return []

  if (normalized.includes("---SMS-DIVIDER---")) {
    return normalized.split(/---SMS-DIVIDER---/g).map((s) => s.trim()).filter(Boolean)
  }

  const byBracket = normalized.split(/(?=\n?【[^】]{2,20}】)/g).map((s) => s.trim()).filter(Boolean)
  if (byBracket.length > 1) return byBracket

  const byParagraph = normalized.split(/\n{2,}/g).map((s) => s.trim()).filter(Boolean)
  if (byParagraph.length > 1) return byParagraph

  return [normalized]
}
