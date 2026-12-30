// 检查更新: 下载新版的安装包, 只换脚本文件. 登录、备注和设置都留着
import { Path, Script, fetch, useEffect, useState } from 'scripting'

const AppStorage = Storage as unknown as { get<T>(k: string): T | null; set(k: string, v: unknown): void }

const META = 'https://raw.githubusercontent.com/MaYIHEI/patch/main/scripting/express/script.json'
const PACKAGE = 'https://www.imarkr.com/api/github/download/MaYIHEI/patch/scripting/express.zip?branch=main'
const SEEN = 'express.newest'
const versionOf = (json: string) => String((JSON.parse(json) as { version?: string }).version ?? '')

export function isNewer(a: string, b: string) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number), i = [0, 1, 2].find(n => (x[n] ?? 0) !== (y[n] ?? 0))
  return i !== undefined && (x[i] ?? 0) > (y[i] ?? 0)
}

/** 有新版就返回版本号 */
export async function newVersion(): Promise<string | null> {
  // 要登录的 Wi-Fi 会回一个网页, 也算没连上
  const v = await fetch(META, { timeout: 15 }).then(async res => res.ok ? versionOf(await res.text()) : '').catch(() => '')
  if (!v) throw Error('连不上 GitHub，稍后再试')
  AppStorage.set(SEEN, { v, at: Date.now() })
  return seenVersion()
}

/** 上次查到的新版, 装上以后就没有了 */
export function seenVersion(): string | null {
  const v = AppStorage.get<{ v: string }>(SEEN)?.v
  return v && isNewer(v, Script.metadata.version) ? v : null
}

/** 打开脚本时悄悄查, 一天一次. 没网就下次再说 */
export async function lookVersion(): Promise<string | null> {
  if (Date.now() - (AppStorage.get<{ at: number }>(SEEN)?.at ?? 0) > 86400_000) await newVersion().catch(() => null)
  return seenVersion()
}

/** 有新版时是版本号, 用来显示点 */
export function useNewer() {
  const [newer, setNewer] = useState(seenVersion)
  useEffect(() => { lookVersion().then(setNewer) }, [])
  return [newer, setNewer] as const
}

export async function installUpdate(version: string) {
  const res = await fetch(PACKAGE, { timeout: 60 }).catch(() => null)
  if (!res?.ok) throw Error('安装包没下载下来，稍后再试')
  const work = Path.join(FileManager.temporaryDirectory, `express-update-${Date.now()}`), mark = `${Path.basename(work)}/files/`, out = Path.join(work, 'files'), zip = Path.join(work, 'package.zip')
  // 没给文件权限时这里就停了, 还没动到脚本
  try {
    await FileManager.createDirectory(out, true)
    await FileManager.writeAsData(zip, await res.data())
  } catch { throw Error('没有文件权限。在 Scripting 里允许这个脚本读写文件后再试') }
  try {
    await FileManager.unzip(zip, out)
    // 刚发布的几分钟里, 下载到的可能还是上一版
    if (versionOf(await FileManager.readAsString(Path.join(out, 'script.json'))) !== version) throw Error('新版刚发布，安装包还没准备好，过几分钟再试')
    const files = (await FileManager.readDirectory(out, true)).map(p => p.split(mark).pop()!).filter(p => !FileManager.isDirectorySync(Path.join(out, p)))
      // script.json 放最后: 中途停了版本号还是旧的, 可以再更新一次
      .sort((a, b) => Number(a === 'script.json') - Number(b === 'script.json'))
    try { for (const f of files) {
      const from = Path.join(out, f), to = Path.join(Script.directory, f)
      if (f === 'script.json') {
        // 名字和更新设置用本机的: 钥匙串按脚本分, 改名可能丢登录
        const { name, remoteResource } = JSON.parse(await FileManager.readAsString(to))
        await FileManager.writeAsString(to, JSON.stringify({ ...JSON.parse(await FileManager.readAsString(from)), name, remoteResource }, null, 2))
        continue
      }
      await FileManager.createDirectory(Path.dirname(to), true)
      await FileManager.writeAsData(to, FileManager.readAsDataSync(from))
    } } catch (e) { throw Error(`只换了一部分文件，先别退出，马上再更新一次。（${(e as Error).message}）`) }
  } finally { await FileManager.remove(work).catch(() => {}) }
}
