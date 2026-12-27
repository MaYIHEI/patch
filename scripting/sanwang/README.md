# 🩹 三网组件 · 移动 / 联通 / 电信话费流量

桌面显示中国移动、中国联通、中国电信的话费、流量和账号信息，按号码自动认出运营商，登录凭证自动续期，不用反复手动更新。

14 种样式，每种回答一个问题，尺寸按内容来：

| 样式 | 回答什么 | 尺寸 |
|---|---|---|
| 全景（默认） | 什么都想看，多个号点标签切换 | 小 / 中 / 大 |
| 多号同屏 | 两到四个号同屏，够不够用到月底 | 中 / 大 |
| 自适应 | 余额加套餐各项 | 小 / 中 / 大 |
| 大字余额 | 还有多少钱 | 小 / 中 |
| 账单卡 | 银行卡造型的余额 | 中 |
| 今日额度 | 今天还能用多少 | 小 / 中 |
| 倒计时 | 还有几天重置 | 小 / 中 |
| 用量预测 | 够不够用到月底 | 小 / 中 / 大 |
| 用量月报 | 这个月怎么用的 | 中 / 大 |
| 多号翻页 | 多个号切换着看 | 中 / 大 |
| 多号对照 | 两到四个号对着看，还有多少钱（小号只放两个） | 小 / 中 / 大 |
| 多号表格 | 几个号同一项横着比（最多四个号） | 中 / 大 |
| 主号优先 | 主号看全，其他号各占一行（最多四个号） | 中 / 大 |
| 锁屏 | 不解锁就能看 | 圆形 / 长条 / 单行 |

浅色白底、深色深灰底，跟随系统切换；也可在「外观」里换纯色或相册图片背景。点小组件右上角的时间可以立即刷新。今日额度、用量月报要本机记几天历史才准。

![多号样式](https://raw.githubusercontent.com/MaYIHEI/patch/main/assets/sanwang-multi.jpg)

![单号样式](https://raw.githubusercontent.com/MaYIHEI/patch/main/assets/sanwang-single.jpg)

图中号码和金额均为虚构。

---

## 📲 一键安装

iPhone 上点击下方链接, Scripting 会自动导入:

```
scripting://import_scripts?urls=%5B%22https%3A%2F%2Fwww.imarkr.com%2Fapi%2Fgithub%2Fdownload%2FMaYIHEI%2Fpatch%2Fscripting%2Fsanwang.zip%22%5D
```

已装旧版「中国移动」组件的不要点上面的链接 (会另装一个没有账号的新组件), 在 App 的「设置 → 检查更新」里更新, 账号和桌面小组件都保留。

---

## 🚀 使用步骤

### 中国移动 / 中国联通

1. 装好 [Scripting](https://apps.apple.com/app/scripting/id6479691128) 和 Loon，Loon 里装好 BoxJS
2. Loon 导入 paperclip 插件（Loon → 插件 → 添加）：
   - 中国移动：`https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/loon/cmcc/cmcc.lpx`
   - 中国联通：`https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/loon/unicom/unicom.lpx`

   已装 paperclip Cookie 合集插件的不用再装。先在后台划掉对应的运营商 App 再重新打开，收到「获取成功」通知（直接切回已打开的 App 不会触发）
3. 保持 Loon 开启，在 Scripting 里运行「三网组件」，点「从 BoxJS 导入」，看到 ✅ 即完成
4. iPhone 桌面长按空白 → + → 搜 Scripting → 选「三网组件」

导入一次后小组件每次刷新会自动续期，之后不再需要 Loon。提示「凭证失效」时重复第 2、3 步。移动号和联通号可以混着导入，小组件标题和图标按号码自动切换。

### 中国电信

不需要 Loon 和 BoxJS。在「账号 → 添加电信号」里按提示拖滑块、收短信，再输入服务密码。之后登录失效会自动重新登录；如果提示需要重新验证，按同样步骤再做一次。

### 更新和多账号

设置页「检查更新」会在原地更新脚本，账号和历史都保留。不要用安装链接重新导入，那样会清掉账号。

**多账号**：在中国移动 / 中国联通 App 里用「切换账号」登录另一个号（不要「退出登录」），划掉重开 App 后再点「从 BoxJS 导入」，两个号都会保存。桌面放两个小组件，分别长按 → 编辑小组件 → 参数，填各自手机尾号 4 位；不填显示第一个号。

**小组件参数**：写「样式名 尾号」，如 `账单卡 1234`、`多号对照 主号:1234,副号:5678`（中英文逗号、冒号都行）。只写尾号用这个尺寸的默认样式；只写两个尾号用多号对照；什么都不写用默认样式和第一个号。在三网组件的「小组件 → 换个样式」里点「用这个样式」会设为默认并复制参数。

---

## ⚙️ 配置项

| 项 | 默认 | 说明 |
|---|---|---|
| BoxJS 域名 | `boxjs.com` | 「设置」里改，和你 BoxJS 的访问域名一致 |
| 刷新间隔 | 2 小时 | 「设置」里改，1 / 2 / 4 小时，或自定义 15 分钟到 24 小时 |

凭证只存在本机 Keychain，查询结果缓存 5 分钟；本机历史只存余额和剩余量，保留 62 天。

---

## 🙏 致谢

联通和电信的接口、参数与登录流程参考了以下社区项目，感谢作者的分享：

**中国电信**

- [margrop/telecom-phone-device-id-tools](https://github.com/margrop/telecom-phone-device-id-tools)（MIT）：新设备短信授权流程与加密参数。它又参考了 [yahooor/cn-carrier-monitor](https://github.com/yahooor/cn-carrier-monitor)（MIT）和 [hlhk2017/ChinaTelecomMonitor-Homeassistant-Integration](https://github.com/hlhk2017/ChinaTelecomMonitor-Homeassistant-Integration)（MIT）
- [Cp0204/ChinaTelecomMonitor](https://github.com/Cp0204/ChinaTelecomMonitor)：服务密码登录与查询接口
- [Wangsc1/chinatelecom](https://github.com/Wangsc1/chinatelecom)：Scripting 上的登录与查询思路

**中国联通**

- [shui1iao/egern-unicom](https://github.com/shui1iao/egern-unicom)：自动续期与多号码处理
- [Timkeltis/ChinaUnicom-Scripting](https://github.com/Timkeltis/ChinaUnicom-Scripting)、[IBL3ND/module](https://github.com/IBL3ND/module)：Cookie 抓取与查询思路

---

## 📝 维护记录

| 日期 | 版本 | 变更 |
|---|---|---|
| 2026-12-27 | 3.1.1 | 正式版: 修复用一键登录抓到凭证的中国移动号续期失败、提示「登录已过期」(要先更新 paperclip 签到脚本, 划掉中国移动 App 重开, 再点一次「从 BoxJS 导入」; 其他号不受影响); 支持首页看板的话费流量卡, 共享给它的只有备注、尾号和用量, 没有完整手机号和登录凭证 |
| 2026-12-22 | 3.0.5 | 首页话费卡: 有备注的号只显示备注, 不再带尾号 |
| 2026-12-22 | 3.0.4 | 首页看板可以在后台叫三网组件查一次, 话费自动更新, 不打开界面; 间隔跟设置里的刷新间隔一致 |
| 2026-12-22 | 3.0.3 | 首页看板摘要加上一句结论 (如「流量撑不到月底」) 和近 7 天用量; 会提前用完的那项排在最前 |
| 2026-12-21 | 3.0.2 | 每次读到新数据后, 把余额和流量摘要存到共享存储, 给首页看板脚本显示; 只有备注、尾号和用量, 没有完整手机号和登录凭证 |
| 2026-12-12 | 3.0.0 | 正式版: 改名「三网组件」, 搬到 scripting/sanwang; 新增中国电信; 2 到 4 个号同屏 (多号同屏、多号对照、多号表格、主号优先), 每个号标运营商图标; 刷新间隔可自定义; 账户信息按各家有的数据自动排格; 网络慢时先显示上次的数据; 用量月报日历数字更清楚 |

更早的记录见 [`cmcc/`](../cmcc/README.md)。
