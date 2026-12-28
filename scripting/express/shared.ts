// App 和小组件是两个进程. Storage 各自留一份在内存里, 对方刚写的看不到. 两边都要用的小数据放钥匙串, 每次读到的都是最新的.
// 不用文件: 用户打开「脚本需单独授权」以后, 没批准的脚本读写不了
export const Shared = {
  /** 钥匙串里没有的读以前存在 Storage 里的 */
  get<T>(key: string): T | null {
    const text = Keychain.get(key)
    return text ? JSON.parse(text) as T : Storage.get<T>(key)
  },
  set(key: string, value: unknown): void {
    if (Keychain.set(key, JSON.stringify(value))) return
    Keychain.remove(key)          // 没存进去, 别留着旧的
    Storage.set(key, value)
  },
  /** 写空, 不删: 另一个进程自己那份 Storage 里可能还有以前的, 删了它会读到旧的 */
  remove(key: string): void { Shared.set(key, null); Storage.remove(key) },
}
