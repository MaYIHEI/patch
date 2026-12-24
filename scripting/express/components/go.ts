import type { Station } from '../stations'

export const callUp = (n: string) => { Safari.openURL(`tel:${n.replace(/[^\d+]/g, '')}`) }
/** 用系统地图导航. 设过位置的按位置, 没有的按地址或名字搜 */
export function goTo(x: Pick<Station, 'name' | 'address' | 'at'>) {
  const to = x.at ? `${x.at.latitude},${x.at.longitude}` : x.address || x.name
  Safari.openURL(`https://maps.apple.com/?${x.at || x.address ? 'daddr' : 'q'}=${encodeURIComponent(to)}`)
}
