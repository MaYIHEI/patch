// 把包裹交给首页看板. 公共区别的脚本也能读: 只交取件码、地点、快递公司和状态, 不交商品名、备注和运单号
import type { PickupInfo } from "./types"
import type { Moving } from "./widgetData"
import { publish } from "./home-card"

const OLD = 36 * 3600_000      // 和列表里「请尽快领取」同一条线
const timeOf = (x: PickupInfo) => new Date(x.date || x.importedAt || NaN).getTime() || undefined

export function publishHome(items: PickupInfo[], moving: Moving[], parcelsAt?: number) {
  const old = items.filter((x) => Date.now() - (timeOf(x) ?? Date.now()) > OLD).length
  publish({
    id: "mayihei.express", title: "快递取件", icon: "shippingbox.fill", color: "systemBrown", look: "list", refresh: 180,
    items: [{
      id: "pickup", name: "快递", t: parcelsAt ?? Date.now(),
      number: { name: "待取", value: items.length, unit: "件" },
      status: items.length ? `${items.length} 件待取` : moving.length ? `${moving.length} 件在路上` : "没有待取的",
      ...(old ? { level: "warn" as const, note: `${old} 件放了一天半以上` } : {}),
      list: [
        ...items.map((x) => {
          const t = timeOf(x)
          return { title: x.code || "没给取件码", sub: [x.courier || "快递包裹", x.snippet].filter(Boolean).join(" · "), ...(t ? { t } : {}), ...(t && Date.now() - t > OLD ? { state: "warn" as const } : {}) }
        }),
        ...moving.slice(0, 10).map((x) => ({ title: x.company, sub: x.sub })),
      ],
      ...(moving.length || parcelsAt ? { info: [["在路上", `${moving.length} 件`], ...(parcelsAt ? [["包裹更新", new Date(parcelsAt).toLocaleString()]] : [])] as [string, string][] } : {}),
    }],
  })
}
