// avatar.ts — 头像: 自带的一组小形象, 表情跟着包裹走; 也能用自己的照片、文字或表情符号
// 形象都是代码画的, 100 x 100 的格子. 只存在这台设备
export type Mood = 'happy' | 'go' | 'sleep' | 'worry'
export type Avatar = { id: string; color: string; text?: string }        // id 是某个形象, 或 photo、text

/** [id, 名字, 配的底色] */
export const FIGURES: [string, string, string][] = [
  ['box', '小纸箱', '#0A84FF'], ['cat', '箱里的猫', '#34C7A5'], ['dog', '快递员小狗', '#FFB340'], ['truck', '小货车', '#5E5CE6'],
  ['shop', '驿站', '#FF7A59'], ['bag', '快递袋', '#7D8CA3'], ['locker', '快递柜', '#F2C230'], ['drop', '水滴', '#30B85C'],
]
export const COLORS = ['#0A84FF', '#34C7A5', '#30B85C', '#F2C230', '#FFB340', '#FF7A59', '#FF5C8A', '#5E5CE6', '#7D8CA3', '#1C2541']

const INK = '#3A2A18'
/** 五官: 两眼中间在 (x, y), g 是两眼离中间多远 */
function look(x: number, y: number, g: number, mood: Mood, blink: boolean) {
  const line = `stroke="${INK}" stroke-width="3" stroke-linecap="round" fill="none"`, eye = (dx: number, r = 4) => `<circle cx="${x + dx}" cy="${y}" r="${r}" fill="${INK}"/><circle cx="${x + dx + 1.4}" cy="${y - 1.4}" r="1.3" fill="#fff"/>`
  const shut = (dx: number) => `<path d="M${x + dx - 4.5} ${y}q4.5 4 9 0" ${line}/>`
  const eyes = mood === 'sleep' || blink ? shut(-g) + shut(g) : mood === 'go' ? eye(-g + 3) + eye(g + 3) : eye(-g) + eye(g)
  const mouth = mood === 'happy' ? `<path d="M${x - 6} ${y + 5}h12a6 7 0 0 1 -12 0z" fill="${INK}"/><path d="M${x - 3} ${y + 10.4}q3 -2.6 6 0q-3 3 -6 0z" fill="#FF6B6B"/>`
    : mood === 'go' ? `<path d="M${x - 1} ${y + 8}q4 3 8 0" ${line}/>` : mood === 'sleep' ? `<circle cx="${x}" cy="${y + 8.5}" r="2.4" fill="${INK}"/>`
    : `<path d="M${x - 5} ${y + 10}q5 -5 10 0" ${line}/><path d="M${x - g - 4} ${y - 7}l7 -2.5M${x + g + 4} ${y - 7}l-7 -2.5" ${line}/>`
  const cheek = `<ellipse cx="${x - g - 5}" cy="${y + 7}" rx="3.6" ry="2.4" fill="#FF8A80" opacity="0.55"/><ellipse cx="${x + g + 5}" cy="${y + 7}" rx="3.6" ry="2.4" fill="#FF8A80" opacity="0.55"/>`
  return cheek + eyes + mouth
}
const BODY: Record<string, (f: typeof look, mood: Mood, blink: boolean) => string> = {
  box: (f, m, b) => `<rect x="21" y="24" width="58" height="53" rx="12" fill="#F3C98B"/><path d="M21 42V36a12 12 0 0 1 12-12h34a12 12 0 0 1 12 12v6z" fill="#E2AE66"/><rect x="42" y="24" width="16" height="26" rx="3" fill="#FFF3DC"/>${f(50, 57, 14, m, b)}`,
  cat: (f, m, b) => `<path d="M24 42L25 20q1-4 5-2l14 9h12l14-9q4-2 5 2l1 22z" fill="#F6A04D"/><path d="M30 25l1 8 8-5zM70 25l-1 8-8-5z" fill="#FFC9A3"/><rect x="23" y="25" width="54" height="44" rx="21" fill="#F6A04D"/><path d="M44 26v6M50 25v8M56 26v6" stroke="#DB7F2C" stroke-width="2.6" stroke-linecap="round"/><ellipse cx="50" cy="54" rx="11" ry="7" fill="#FFE3C7"/><path d="M27 47l-8-2M27 51l-8 1M73 47l8-2M73 51l8 1" stroke="#DB7F2C" stroke-width="1.8" stroke-linecap="round"/>${f(50, 45, 13, m, b)}<rect x="20" y="64" width="60" height="20" rx="6" fill="#D9A05B"/><rect x="16" y="61" width="68" height="8" rx="4" fill="#EBC088"/><rect x="43" y="69" width="14" height="15" fill="#FFF3DC"/><circle cx="33" cy="63" r="5" fill="#FFE3C7"/><circle cx="67" cy="63" r="5" fill="#FFE3C7"/>`,
  dog: (f, m, b) => `<rect x="26" y="26" width="48" height="52" rx="22" fill="#FFF8EE"/><path d="M27 36q-12 2-10 20q1 12 8 12q6 0 6-10V38zM73 36q12 2 10 20q-1 12-8 12q-6 0-6-10V38z" fill="#A86B3C"/><ellipse cx="50" cy="63" rx="13" ry="10" fill="#F6E3CC"/>${f(50, 54, 10, m, b)}<path d="M27 38q0-20 23-20t23 20z" fill="#1F6FEB"/><path d="M22 37h56q4 0 3 4q-1 2-5 2H24q-4 0-5-2q-1-4 3-4z" fill="#1757BD"/><rect x="43" y="23" width="14" height="9" rx="2" fill="#fff"/><path d="M46 27.5l3 2.5 5-5" stroke="#1F6FEB" stroke-width="2" stroke-linecap="round" fill="none"/>`,
  truck: (f, m, b) => `<rect x="25" y="70" width="12" height="13" rx="4" fill="#2B2F3A"/><rect x="63" y="70" width="12" height="13" rx="4" fill="#2B2F3A"/><rect x="21" y="17" width="58" height="42" rx="8" fill="#FFFFFF"/><rect x="21" y="25" width="58" height="5" fill="#FF9F0A"/><rect x="18" y="35" width="64" height="41" rx="11" fill="#FFC53D"/><rect x="25" y="40" width="50" height="30" rx="8" fill="#E8F5FF"/>${f(50, 52, 13, m, b)}<rect x="38" y="72" width="24" height="3" rx="1.5" fill="#C98A00"/>`,
  shop: (f, m, b) => `<rect x="24" y="38" width="52" height="42" rx="7" fill="#FFF1DA"/>${f(50, 58, 14, m, b)}<path d="M25 20h50l7 20H18z" fill="#FFFFFF"/><path d="M25 20h10l-4 20H18zM45 20h10l2 20H43zM65 20h10l7 20H69z" fill="#E5484D"/><path d="M18 40a6.5 6.5 0 0 0 13 0zM43 40a7 7 0 0 0 14 0zM69 40a6.5 6.5 0 0 0 13 0z" fill="#E5484D"/><path d="M31 40a6 6 0 0 0 12 0zM57 40a6 6 0 0 0 12 0z" fill="#FFFFFF"/>`,
  bag: (f, m, b) => `<path d="M25 28q0-5 5-5h40q5 0 5 5l2 46q0 6-6 6H29q-6 0-6-6z" fill="#F7F8FA"/><path d="M27 23l3-5h40l3 5v8H27z" fill="#C6CCD8"/><path d="M27 31h46" stroke="#AAB2C2" stroke-width="2" stroke-dasharray="3 3"/>${f(50, 47, 13, m, b)}<rect x="33" y="65" width="34" height="10" rx="2.5" fill="#FF9F0A"/><path d="M37 68v4M40 68v4M44 68v4M46.5 68v4M51 68v4M54 68v4M58 68v4M61 68v4M63 68v4" stroke="#fff" stroke-width="1.6"/>`,
  locker: (f, m, b) => `<rect x="20" y="18" width="60" height="64" rx="8" fill="#1FA971"/><g fill="#36C78C"><rect x="24" y="22" width="16" height="12" rx="2.5"/><rect x="42" y="22" width="16" height="12" rx="2.5"/><rect x="60" y="22" width="16" height="12" rx="2.5"/><rect x="24" y="66" width="16" height="12" rx="2.5"/><rect x="42" y="66" width="16" height="12" rx="2.5"/></g><rect x="60" y="66" width="16" height="12" rx="2.5" fill="#0E5E3E"/><rect x="63" y="70" width="10" height="8" rx="1.5" fill="#F3C98B"/><g fill="#157A52"><circle cx="37" cy="28" r="1.3"/><circle cx="55" cy="28" r="1.3"/><circle cx="73" cy="28" r="1.3"/><circle cx="37" cy="72" r="1.3"/><circle cx="55" cy="72" r="1.3"/></g><rect x="24" y="37" width="52" height="26" rx="7" fill="#F2FFF9"/>${f(50, 47, 13, m, b)}`,
  drop: (f, m, b) => `<path d="M50 14c4 0 6 5 10 12c8 13 16 21 16 33a26 25 0 0 1-52 0c0-12 8-20 16-33c4-7 6-12 10-12z" fill="#FFFFFF"/><path d="M34 60a16 16 0 0 0 10 15" stroke="#DDF3E5" stroke-width="4" stroke-linecap="round" fill="none"/>${f(50, 55, 12, m, b)}`,
}
export const figure = (id: string, mood: Mood = 'happy', blink = false) => `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360" viewBox="0 0 100 100">${(BODY[id] ?? BODY.box)(look, mood, blink)}</svg>`

const KEY = 'express.avatar', PHOTO = 'express.face'
export const facePhoto = () => { const d = Storage.getData(PHOTO); return d ? UIImage.fromData(d) : null }
/** 以前只能选照片, 选过的接着用 */
export const getAvatar = (): Avatar => {
  const a = Storage.get(KEY) as Avatar | null
  return a && (a.id !== 'photo' || Storage.contains(PHOTO)) ? a : Storage.contains(PHOTO) && !a ? { id: 'photo', color: COLORS[0] } : { id: 'box', color: COLORS[0] }
}
export const setAvatar = (a: Avatar) => { Storage.set(KEY, a) }
/** 从相册选, 缩小后再存. 没选返回 false */
export async function pickFace(): Promise<boolean> {
  const [img] = await Photos.pickPhotos(1) ?? []
  if (!img) return false
  const k = Math.min(1, 480 / Math.min(img.width, img.height)), data = (img.preparingThumbnail({ width: Math.round(img.width * k), height: Math.round(img.height * k) }) ?? img).toJPEGData(0.85)
  if (data) Storage.setData(PHOTO, data)
  return !!data
}
