import { Navigation, Script, Intent } from "scripting"

import { refreshInBackground } from "./background"
import { calledByHome } from "./home-card"
import { changed, handOver } from "./feed"
import { log } from "./log"
import { RootTabView } from "./components/RootTabView"
import { INTENT_DATA_KEY, handleAnyData, safeRefreshWidget } from "./utils"
import { refreshWidgetDataCacheFromStore } from "./dataStore"
import { importImages } from "./ocr"

declare const Storage: {
  get(key: string): any
  remove(key: string): void
}

function collectIntentTexts(): string[] {
  const result: string[] = []

  try {
    if (Array.isArray(Intent.textsParameter)) {
      for (const text of Intent.textsParameter) {
        if (typeof text === "string" && text.trim()) result.push(text.trim())
      }
    }
  } catch {}

  try {
    const value = Intent.shortcutParameter?.type === "fileURL" ? null : Intent.shortcutParameter?.value
    if (Array.isArray(value)) {
      for (const item of value) {
        const text = String(item || "").trim()
        if (text) result.push(text)
      }
    } else if (value != null) {
      const text = String(value).trim()
      if (text) result.push(text)
    }
  } catch {}

  try {
    const stored = Storage.get(INTENT_DATA_KEY)
    if (typeof stored === "string" && stored.trim()) {
      result.push(stored.trim())
      Storage.remove(INTENT_DATA_KEY)
    }
  } catch {}

  return result
}

async function run() {
  // 2.10.0 起不做 Apple 了, 以前存的登录和订单清掉
  Keychain.remove("express.ap")
  Storage.remove("express.ap")
  await refreshWidgetDataCacheFromStore()          // 先记下小组件上点过的「已取」

  if (calledByHome()) {
    try { await refreshInBackground() } catch (e) { console.error(e) }          // 到了间隔才真的去查
    Script.exit()
    return
  }

  const incomingTexts = collectIntentTexts()

  // 快捷指令的截屏有时放在图片里, 有时是一个文件
  const file = Intent.shortcutParameter?.type === "fileURL" ? [String(Intent.shortcutParameter.value)] : []
  const given = Intent.imagesParameter ?? []
  const images = given.length ? given : [...file, ...(Intent.fileURLsParameter ?? [])].slice(0, 9)
    .map((path) => UIImage.fromFile(path.startsWith("file://") ? decodeURIComponent(path.slice(7)) : path)).filter((x): x is UIImage => !!x)

  if (incomingTexts.length > 0 || images.length > 0) {
    let total = await importImages(images)
    for (const text of incomingTexts) {
      total += await handleAnyData(text)
    }
    changed()          // 开着的首页也跟着变
    await safeRefreshWidget()
    Script.exit(total > 0 ? `成功导入 ${total} 条取件码` : "没有新的取件码")
    return
  }

  // 崩溃时什么也来不及记. 有「打开」没有「关掉」, 前面也没切到后台, 就是中途没了
  log(`打开 ${Script.metadata.version}`)
  await Navigation.present({
    element: <RootTabView tab={Script.queryParameters?.tab} item={Script.queryParameters?.x} />,
    modalPresentationStyle: "fullScreen",
  })
  log("关掉")
  await handOver().catch(e => console.error(e))

  Script.exit()
}

run()
