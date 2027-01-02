# ZTEPlus 网络拓扑图（net-topology）

把家里的网络画成一张能点、能缩放、能查细节的拓扑图：**互联网 → 主路由 → 接入点（Mesh 子路由 / 有线端口 / 2.4 GHz、5 GHz 频段）→ 终端**。

> 本仓库为 [ZTEPlus](https://github.com/MiohalationM/zteplus) 社区独立插件（已标记 `zteplus-plugin`、`zteplus-cat-network` Topic，支持在 ZTEPlus 面板「插件市场」直接搜索、验签与一键安装更新）。
>
> 为什么是插件而不是面板内组件：主面板前端受 250 KiB 离线体积红线约束，拓扑视图做成独立 `.rpkg` 插件按需安装（见 [Issue #81](https://github.com/MiohalationM/zteplus/issues/81)）。

- **一键安装**：ZTEPlus Web 控制台 → **插件中心 → 社区插件市场** → 搜索 `net-topology` → 下载并安装
- **手动安装**：前往本仓库 [GitHub Releases](https://github.com/Chen1250734885/zteplus-plugin-net-topology/releases/latest) 下载 `.rpkg` 安装包
- **签名**：发布包由 Ed25519 私钥签名（`signature.sig` + 清单内 `publisher` / `files` 摘要表）；公钥 `net-topology.pub` 随 Release 发布，市场安装时自动核验为「已验证签名」
- **发布者公钥**：`rpkg-v1-public 762175827e5286b84e7549280706aefcd0a698b14f5263c4d1a86fe9256a5ff9`（指纹 `4d59b8b1…f93e7`）
- **运行要求**：ZTEPlus **v2.4.4+**，已安装唯一官方公共底座 **`zteplus-box >= 2.6.0`**（含社区通用运行时 v1.1.0：Lua 5.1 沙箱、SSE 广播、事件桥）。原独立 `zteplus-runtime` 已并入并归档下架，无需也不应再单独安装

## 特性

- **拓扑画布**：正交总线连线（实线 = 有线，虚线 = 无线回程，流动虚线 = 链路当前有流量）；主路由 / 接入点 / 终端三类节点；终端 chip 直接显示实时速率或信号强度
- **节点详情抽屉**：右侧覆盖式毛玻璃抽屉，点终端 / Mesh 子路由 / 频段 / 有线 / 主路由 / 出口分别展示对应字段，支持一键复制 IP / MAC
- **列表视图**：与画布同一套筛选与搜索，在线优先、按实时速率降序
- **底部信息卡**：物理端口、无线频段、Mesh 子路由、最近变化（上下线记录）
- **流体交互**：逐帧弹簧驱动的抽屉入场、拖拽关闭、画布惯性平移与橡胶边界、缩放弹簧；适配 `prefers-reduced-motion` / `prefers-reduced-transparency` / `prefers-contrast`
- **只读**：仅使用 host_api 的 `devices:read` / `network:read`（摘要 `summary:write`），不修改任何路由器配置
- **亮暗主题**：自动跟随宿主 `data-theme`，≤ 720px 退化为卡片式纵向树
- **网速单位可选**：工具栏下拉切换 Mbps（默认）/ MB/s / 自动，口径与宿主 v2.4.6 流量页一致（固定 Mbps 两位小数、MB/s 十进制 1 MB/s = 8 Mbps、自动按 SI 换单位）；偏好独立存于 `localStorage` 的 `rpkg:net-topology:speed-unit`，不和宿主流量页的设置互相覆盖
- **实时推送（SSE）**：后台 `serve_admin.sse` + `zte.http.sse_publish` 把设备上下线事件推给页面（顶栏徽标「实时推送」），延迟从 5 秒轮询降到亚秒级；底座不支持 / 超过 4 个订阅者（第 5 个返回 503）/ 浏览器不支持时**自动回退 5 秒轮询**并在 30s 后重试
- **事件驱动变更记录**：`zte.host.on_event` 订阅宿主 `device_new / device_online / device_offline / wan_changed / usb_*` 事件直接记账（不再依赖轮询比对）；老底座自动退回 10 秒轮询比对
- **出口实时速率与今日流量**：互联网节点直接显示真实 WAN 速率；出口抽屉显示实时下载/上传、今日下载/上传、上下行比、连接跟踪（`zte.host.traffic`，宿主 `/v1/traffic/summary`）
- **终端流量账本**：终端抽屉显示「今日下载 / 今日上传 / 近 7 天合计」与统计区间（`zte.host.traffic_devices`，宿主 `/v1/traffic/devices`）
- **WAN 出口判定以宿主 `role=wan` 为准**：`/v1/network` 的 `ports[].role` 由宿主按 `dataplane.wan_port` › LAN 网桥成员关系 › 原厂 `wan_lport` 判定（见宿主 PR #64）；当 `role=wan` 落在丝印标称 LAN 的端口上时（LAN 口复用为 WAN / WAN·LAN 盲插重映射，如光猫接 LAN4 口），插件标为「LAN 口复用为 WAN」并把出厂 WAN 丝印口标为「原 WAN 口」；宿主没有 `role=wan` 时才列候选端口供核对，不按丝印猜口

## 截图

![拓扑图 · 暗色](docs/screenshots/01-topology-dark.png)
![节点详情抽屉](docs/screenshots/03-node-drawer.png)
![拓扑图 · 浅色](docs/screenshots/02-topology-light.png)
![列表视图](docs/screenshots/04-list-view.png)
![Mesh 子路由详情](docs/screenshots/05-mesh-detail.png)
![移动端底部弹层](docs/screenshots/08-mobile-sheet.png)

更多截图见 [`docs/screenshots/`](docs/screenshots/)（含宿主嵌入模拟、图例气泡、移动端视图）。

## 数据来源

`app/main.lua` 只读调用下列 host_api 端点并原样聚合，字段全部来自宿主（后两类为可选能力，底座/宿主未提供时对应区块整段不出现）：

| 来源 | 用到的字段 | 用途 |
| --- | --- | --- |
| `/v1/network` | `model`、`lan_ip`、`lan_cidr`、`lan_bridge`、`wan_iface`、`host_vendor`、`hw_tier`、`dns_port` | 顶栏、主路由 / 出口抽屉、KPI |
| `/v1/network.ports[]` | `name`、`port_summary`、`role`、`link_up`、`max_speed_mbps` | 物理端口卡、有线 / 出口抽屉 |
| `/v1/network.radios[]` | `iface`、`band`、`channel`、`width_mhz`、`tx_power_dbm`、`client_count`、`mlo` | 频段节点、无线频段卡与抽屉 |
| `/v1/network.mesh` | `online_count`、`total_count`、`nodes[].{name,alias,model,mac,ip,online,backhaul,port_label,interface,band,rssi_dbm,link_mbps,client_count,uptime_seconds,parent_name,hops}` | Mesh 子路由节点与详情 |
| `/v1/traffic/summary` | `traffic.wan.{iface,rx_bps,tx_bps,daily_rx_bytes,daily_tx_bytes,upload_download_ratio,conntrack_entries,updated_at}` | 互联网节点速率、出口抽屉「今日流量」（`traffic:read`） |
| `/v1/traffic/devices?days=1\|7` | `report.{days,since_date,until_date,devices[].{mac,name,rx_bytes,tx_bytes,total_bytes}}` | 终端抽屉「流量 · 今日 / 7 天」（`traffic:read`） |
| `/v1/events`（SSE） | `device_new`、`device_online`、`device_offline`、`wan_changed`、`usb_mounted`、`usb_detached` | 事件驱动变更记录 + SSE 广播（`events:sub`） |
| `/v1/devices[]` | `mac`、`ip`、`alias`、`hostname`、`vendor`、`icon`、`online`、`connection_type`、`port_label`、`wifi_band`、`mesh_parent`、`is_mesh_node`、`signal_dbm`、`link_mbps`、`rx_bps`、`tx_bps`、`rate_source`、`uptime_seconds` 等 | 终端 chip、分组、抽屉、列表、KPI |

归组规则与宿主 `web/src/mesh.ts` 对齐：`is_mesh_node` 的设备升级为 Mesh 接入节点；有线终端按 `port_label` 归入「有线 LANx–y」；Wi-Fi 终端按 `wifi_band` 归入 2.4G / 5G / 6G / MLO；无法判断的归入「接入方式未知」，不丢设备。

## 安装

1. 确认路由器为 **ZTEPlus v2.4.4+**，并已安装 **`zteplus-box >= 2.6.0`**。在面板安装本插件时若缺少底座，宿主会提示链式安装。
2. 在「插件中心」上传 `net-topology-any.rpkg`，或在社区插件市场搜索 `net-topology` 安装。
3. 安装后左侧菜单出现「网络拓扑」。

## 本地开发与测试（无需路由器）

```bash
pip install lupa
python dev/gen_fixture.py && python dev/run_lua.py     # Lua 5.1 真跑后台逻辑，产出 dev/topology.json
python dev/mock_server.py 8787                         # → http://127.0.0.1:8787/ 与 /embed.html
cd dev && npm i puppeteer-core && node shots.mjs && node ui_test.mjs
```

说明：`mock_server.py` 的 SDK 资源路径默认指向本仓库相对位置，跨目录开发时可用环境变量覆盖（见 `dev/mock_server.py` 头部注释）。

## 打包与发布

```bash
# 1) 在 ZTEPlus 源码仓构建 rpkg 工具
(cd /path/to/zteplus/src/zteplus && go build -trimpath -o rpkg ./cmd/rpkg)

# 2) 打包（排除 README、docs、dev 等仓库文件）
ZTEPLUS_ROOT=/path/to/zteplus bash pack.sh          # 输出 dist/net-topology-<version>-any.rpkg
# 产物 v1.3.0：dist/net-topology-1.3.0-any.rpkg（52,674 B / 展开 187,212 B）

# 2b) 签名打包（私钥只在本机，不入库；公钥用于回验）
ZTEPLUS_ROOT=/path/to/zteplus RPKG_KEY=/path/to/net-topology.key RPKG_PUB=./net-topology.pub bash pack.sh

# 3) 校验（--pub 可回验签名状态 verified）
python /path/to/zteplus/tools/verify_rpkg.py --in dist/net-topology-1.3.0-any.rpkg --pub net-topology.pub
```

发布时把 `.rpkg`、`net-topology.pub` 与 `SHA256SUMS.txt` 附到 GitHub 正式 Release（每个 Release 只放一个 `.pub`，市场才会自动选中并显示「已验证签名」）；每次升级递增 `version` 与 `revision`，且始终用同一把私钥签名。

## 目录结构

```
.
├─ manifest.json           RPKG v1 清单（id: net-topology / arch: any / service / unix_socket / host_api / requires_pkg）
├─ net-topology.pub        发布者 Ed25519 公钥（与 Release 附件同一份，用于验签）
├─ bin/run.sh              探测 zteplus-box 的 lua 并启动 app/main.lua
├─ app/main.lua            后台：缓存刷新 /v1/network + /v1/devices、上下线变化记录、summary、/api/topology
├─ web/index.html          页面骨架（无内联脚本，满足 script-src 'self'）
├─ web/style.css           样式（全部使用 SDK 主题变量，亮暗自动适配）
├─ web/icons.js            内联 lucide 图标（ISC，无外链）
├─ web/app.js              前端逻辑
├─ assets/icon.svg         插件图标
├─ docs/screenshots/       界面截图
└─ dev/                    本地联调与测试脚本（不随插件打包）
```

## 已知边界

- 只画宿主能看到的东西：光猫 / 运营商侧、交换机下挂的物理口、非 EasyMesh 的中继不会凭空出现；无法识别时归入「接入方式未知」。
- 宿主设备列表会把副路由自身也列为设备，本插件把它升级为 Mesh 接入节点，所以「终端 chip 数 = 设备总数 − 副路由数」。
- 读写边界：全部只读，不提供改名、暂停、限速等写操作；这些仍由宿主控制台负责。
- 界面全部自绘（不引入框架 / CDN），满足 `script-src 'self'` 与 `img-src 'self' data:`。
- **实时推送上限**：管理端 SSE 最多 4 个并发订阅者（第 5 个由运行时返回 503）；同一浏览器开超过 4 个标签页时多出来的标签会自动回退 5 秒轮询。底座为 `zteplus-box < 2.6.0` 时没有 `sse` / `on_event`，插件自动全量退回轮询模式（功能不缺，只是不实时）。
- **流量口径**：出口「今日」= 宿主自然日累计（重启 / 重拨会清零，与宿主流量页「今日」同源）；终端 7 天为宿主流量账本滚动窗口，1024 进制（B/KiB/MiB/GiB/TiB，与宿主 `bytes()` 同口径）。

## 许可

插件代码 MIT。图标来自 [lucide](https://lucide.dev)（ISC License），已内联进 `web/icons.js` 并在文件头标注。

## 持续集成（可选）

`ci/ci.yml` 是 GitHub Actions 工作流模板：语法检查（`sh -n` / `node --check`）、manifest 断言、用 Lua 5.1（lupa）真跑 `app/main.lua`。

首次启用需要带 `workflow` 权限的令牌推送一次，或直接在网页端新建 `.github/workflows/ci.yml` 并粘贴 `ci/ci.yml` 的内容。
