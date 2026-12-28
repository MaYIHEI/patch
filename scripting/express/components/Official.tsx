// 打开各平台的官方页面. 手机号、密码、验证码都由用户在那里填, 这里只收登录后的 Cookie
import { Button, HStack, Navigation, Spacer, Text, VStack, WebView } from 'scripting'
import { LOGIN_URL as DY_LOGIN, acceptDy, freshDy, loggedIn } from '../douyin'
import { log, trail } from '../log'
import { openSf } from '../sf'
import { SHOPS, loginHw, openShop } from '../shops'
import type { HwAsk, ShopId } from '../shops'
import type { SiteId } from '../signin'
import { LOGIN_URL, UA, acceptLogin, keepCookies, loginJar, loginState } from '../taobao'

const GATEWAY = 'https://h5api.m.taobao.com/h5/'

/** 标题栏放在网页上面, 用 WebViewController.present 时网页顶部会被导航栏盖住 */
function SitePage(props: { web: WebViewController; title: string }) {
  const dismiss = Navigation.useDismiss()
  return (
    <VStack spacing={0}>
      <HStack padding={{ horizontal: 16, vertical: 12 }}>
        <Text font={17} fontWeight="semibold" lineLimit={1}>{props.title}</Text>
        <Spacer />
        <Button title="完成" action={dismiss} />
      </HStack>
      <WebView controller={props.web} />
    </VStack>
  )
}

/** 显示官方页面, 关掉才返回. 跳去了哪里记下来, 排查用 */
async function showSite(web: WebViewController, title: string, name: string) {
  const way = trail(`${name}官方页`), allow = web.shouldAllowRequest!
  web.shouldAllowRequest = async r => { way.go(r.url); return allow(r) }
  await Navigation.present({ element: <SitePage web={web} title={title} /> })
  way.end(web.url)
}

/** 打开淘宝官方页面, 关掉后把 Cookie 拿回来. 用隔离的网页, Cookie 不留在公共的网页存储里 */
async function openOfficial(url: string, title: string, seed: Record<string, string>, show = (web: WebViewController) => showSite(web, title, '淘宝')): Promise<Record<string, string>> {
  const web = new WebViewController({ ephemeral: true, settings: { customUserAgent: UA } })
  // 不让网页自己跳去别的 App
  web.shouldAllowRequest = async r => /^(https?|about|data|blob):/i.test(r.url)
  try {
    for (const [name, value] of Object.entries(seed)) {
      await web.setCookie({ name, value, domain: '.taobao.com', path: '/', isSecure: true, isHTTPOnly: false, isSessionOnly: true })
    }
    web.loadURL(url)
    await show(web)
    const jar: Record<string, string> = {}
    for (const c of await web.getCookies(GATEWAY)) if (c.value) jar[c.name] = c.value
    log(`淘宝官方页 登录信息: ${['unb', 'cookie2', '_m_h5_tk'].map(k => `${k} ${jar[k] ? '有' : '没有'}`).join(', ')}`)
    return jar
  } finally {
    web.dispose()
  }
}

export const webLogin = async () => acceptLogin(await openOfficial(LOGIN_URL, '登录好了点右上角', {}))
/** 用户自己做完验证后, 把页面里的 Cookie 收回来 */
export const verifyInPage = async (url: string) => keepCookies(await openOfficial(url, '验证好了点右上角', loginJar()))
/** 打开淘宝、菜鸟的官方页面. 没登录时在页面里登录, 登录好的顺便存下 */
export async function openTaobao(url: string, title: string) {
  const jar = await openOfficial(url, title, loginJar())
  if (loginState() === 'ok') keepCookies(jar)
  else await acceptLogin(jar).catch(() => { /* 只看了一眼没登录, 不算出错 */ })
}

/** 打开平台的官方页面, 用户点「完成」才返回 */
export const openInPage = (id: ShopId, title: string, url?: string) => openShop(id, web => showSite(web, title, SHOPS[id].name), url)
/** 用账号密码登录华为. 验证码在咱们的页面里填, 不认识的验证才显示官方页面 */
export const loginHwWith = (account: string, password: string, ui: Omit<HwAsk, 'web'>) => loginHw(account, password, { ...ui, web: async (web, asked) => {
  if (asked || await Dialog.confirm({ title: '还差一步', message: '华为要你在官方页面里再确认一下，比如换个方式验证身份。', confirmLabel: '去确认', cancelLabel: '先不登了' })) await showSite(web, '验证好了点右上角', '华为商城')
} })
/** 去这一家的官方页面做安全验证 */
export const verifyOf = (id: ShopId | 'taobao', url?: string) => id === 'taobao' ? verifyInPage(url!) : openInPage(id, '看到订单后点右上角')
/** 抖音官方的登录页. 真能查到订单才算登录成功 */
async function openDy(show: (web: WebViewController) => Promise<void>) {
  freshDy()
  const web = new WebViewController({ ephemeral: true, settings: { customUserAgent: UA } })
  web.shouldAllowRequest = async r => /^(https?|about|data|blob):/i.test(r.url)
  try {
    // 官方页面四周是灰的, 换成白底
    await web.addUserScript({ source: `var x = document.createElement('style'); x.textContent = 'body{background:#fff!important}'; document.documentElement.appendChild(x)`, injectionTime: 'documentStart' })
    web.loadURL(DY_LOGIN)
    await show(web)
    await acceptDy(await web.getAllCookies())
  } finally { web.dispose() }
}
/** 在咱们自己的登录页里登录. show 显示并等到登录好, 之后才收 Cookie */
export async function signInWith(id: SiteId, show: (web: WebViewController) => Promise<void>) {
  const seen = async (web: WebViewController) => {
    const way = trail(`${id === 'taobao' ? '淘宝' : id === 'sf' ? '顺丰' : id === 'dy' ? '抖音' : SHOPS[id].name}登录页`), allow = web.shouldAllowRequest!
    web.shouldAllowRequest = async r => { way.go(r.url); return allow(r) }
    try { await show(web) } finally { way.end(web.url) }
  }
  if (id === 'taobao') await acceptLogin(await openOfficial(LOGIN_URL, '', {}, seen))
  else if (id === 'sf') await openSf(seen)
  else if (id === 'dy') await openDy(seen)
  else await openShop(id, seen)
}
/** 登录好了没有. 只看有没有登录后才有的 Cookie */
export function signedIn(id: SiteId) {
  if (id === 'dy') return async (web: WebViewController) => loggedIn(await web.getAllCookies().catch(() => []))
  const key = id === 'taobao' ? 'unb' : id === 'sf' ? 'loginUser' : SHOPS[id].cookie!, site = id === 'taobao' ? /(^|\.)taobao\.com$/i : id === 'sf' ? /(^|\.)sf-express\.com$/i : SHOPS[id].site
  let was: string | undefined
  return async (web: WebViewController, seconds: number) => {
    const now = (await web.getAllCookies().catch(() => [])).find(c => c.name === key && c.value && site.test(c.domain.replace(/^\./, '')))?.value ?? ''
    was ??= now
    // 一开始就带着的可能是旧的, 换了新的或者没被赶去登录页才算
    if (!now || now === was && (seconds < 6 || !(id in SHOPS) || SHOPS[id as ShopId].login.test(web.url ?? ''))) return false
    return true
  }
}
export const openDyInPage = () => openDy(web => showSite(web, '登录后点右上角', '抖音'))
export const openSfInPage = () => openSf(web => showSite(web, '登录后点右上角', '顺丰'))
