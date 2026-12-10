# S47 暗黑空间双形态 UI 重构与验收记录

> 完成日期：2026-12-10 · 分支：`feat/s47-dark-spatial-ui` · 视觉基准：`design-refs/GlobalSite_DarkSpatial_DualMode_UI`（本地设计稿，不入库）

## 1. 重构目标与架构变更

本次 S47 严格遵循「仅重构前端 UI/UX 与交互架构、零破坏后端 API / 数据模型 / 权限与发布门禁」原则，彻底移除旧版左侧常驻传统菜单栏，全面升级为**三层空间信息架构 + 双主题无缝切换 + 全新品牌标识**：

| 层级 / 模块 | 核心实现文件 | 关键能力与视觉特性 |
| --- | --- | --- |
| **双主题设计系统** | `web/src/ui/spatial-dual.css`、`web/src/ui/spatial-next.css`、`web/src/ui/preview-mobile.css` | 默认暗黑空间（`#0B0D12` + 建筑点阵网格 + 柔和环境光晕 + `blur(20px)` 毛玻璃浮层），一键切换暖白石膏浅色（`#F4F3EF` + `#DCD9D0` 点阵 + 深青碧 `#115E59` / 靛蓝 `#4F46E5`）；全部通过 CSS Variables 驱动，零内联 `style`，严格兼容 `style-src 'self'` CSP；全站双主题 WCAG AA ≥ 4.5:1 对比度通过。 |
| **品牌标识（出海之帆 2.0）** | `web/src/ui/GlobalSiteLogo.tsx`、`web/public/favicon.svg`、`web/index.html` | 独立透明矢量 SVG 品牌图标（浏览器风帆 + 全球航道浪花 + 琥珀金 AI 领航星标），统一接入顶部 HUD、公开产品首页、登录/注册页与浏览器 Favicon。 |
| **顶部悬浮三段 HUD** | `web/src/spatial/SpatialHud.tsx`、`web/src/workspace-frame.tsx` | 左段品牌与站点切换胶囊、中段 4 顶层视图胶囊（我的网站 / 全景画布 / 精修驾驶舱 / 客户询盘）、右段极简状态/主题/设置/头像菜单/发布上线胶囊；语言切换与退出登录收纳进头像下拉菜单，1280px–1440px 零拥挤，移动端切为毛玻璃抽屉导航。 |
| **第一层 · 全景画布** | `web/src/spatial/SpatialCanvasView.tsx`、`web/src/spatial/spatial-flow.ts` | 零新增第三方依赖的原生 SVG 三次贝塞尔曲线节点流（左侧独立悬浮知识库节点 → 中央首页实时预览节点 → 右侧子页节点），支持 75%–125% 缩放与锚点精准对齐；底部无边框 `⌘K` 指挥坞与微缩导航零重叠；双击网页节点或点击「进入精修 ↗」直达对应页面精修驾驶舱。 |
| **第一层 · 精修驾驶舱 + X-Ray** | `web/src/spatial/AICockpitView.tsx` | 左侧毛玻璃 AI 执行流与指令栏（含 📎 向上弹出快捷资料上传菜单与显式 AI 同意勾选）；右侧桌面端（CSP 安全离散缩放桶）与逼真钛金属 iPhone 16 Pro 移动端双生实时预览（`390px` 标准视口等比缩放 + 隐藏 Windows 原生白滚动条 + 独立 Home Indicator 安全区）；右上角 X-Ray 透视浮层支持青绿（已核对）/ 琥珀金（待核对 + 管理员一键确认），关闭后完全释放鼠标交互事件。 |
| **第一层 · 我的网站 & 客户询盘** | `web/src/spatial/SpatialSitesView.tsx`、`web/src/spatial/SpatialInquiriesView.tsx` | 多站点卡片画廊 + 紧凑 `+ 新建独立站` 卡片 + 右侧真实就绪度环形图检查器（「预览网站」直达 `/sites/:id/preview`）；客户询盘管理中心含 4 项真实 KPI、支持百站以上游标分页与失败重试的站点筛选器、左右分栏收件箱与详情备注/CSV 导出。 |
| **第二层 · 画布联动毛玻璃抽屉** | `web/src/spatial/SpatialOverlays.tsx`、`web/src/spatial/SpatialKbDrawers.tsx`、`web/src/spatial/SpatialRunsModal.tsx` | 右侧 70% 宽度毛玻璃抽屉，支持不跳页 Tab 切换「产品库 / 素材与图片 / 公司事实库 / 旧站抓取」，另设「生成记录与任务控制」浮层，支持 `Esc` 或遮罩关闭。 |
| **第三层 · 悬浮聚焦模态窗** | `web/src/spatial/SpatialPublishModal.tsx`、`web/src/spatial/SpatialSettingsPanels.tsx`、`web/src/spatial/ProviderBrandIcons.tsx` | 「检查与发布上线」模态窗整合 5 项体检、预览构建、ZIP 导出、Cloudflare 部署、Meta Pixel 与 OG 分享图选择；统一「系统设置」模态窗含站点级（站点设置、询盘设置）与组织级（6 家全彩官方品牌图标 AI 服务商预设、组织设置、成员管理、套餐用量、个人安全），严格保留 S35/S36 托管只读态与零 Token/模型名暴露规则。 |

## 2. 安全、门禁与不变量核对

- **零后端回归**：未改动任何后端 API 路径、OpenAPI 契约、租户隔离插件、计费账本或 Worker 调度逻辑；`@globalsite/server` 277 条单测全部通过。
- **严格 CSP 与 iframe 隔离**：全量 CSS 确定性挂载于 `web/src/main.tsx` 末尾，零内联 `style` 属性；商店预览 iframe 维持 `sandbox="allow-same-origin"` 与独立文档样式，不向公开构建 `site.css` 注入后台样式。
- **门禁与文案合规**：所有 RBAC 角色限制（`admin`/`editor`/`viewer`）、显式 AI 同意复选框、事实确认、页面审批、试点审查与发布阻断门禁 100% 保留；客户界面零模型名/服务商/Token 泄露。

## 3. 验收与测试结果

- **静态检查与构建**：
  - `npm run typecheck`：0 错误（server + web）。
  - `npm run lint`：0 错误（`server`、`web`、`e2e`、`playwright.config.ts`、`scripts/s5-quality.mjs`）。
  - `npm run build`：通过，主 JS 包 `102.10 kB`（远低于 500 kB 上限）。
- **单元测试**：
  - `@globalsite/server`：277 通过 / 0 失败（1 skipped：CRM 可选夹具）。
  - `@globalsite/web`：34 通过 / 0 失败。
- **5188 隔离栈全量 Playwright E2E（`globalsite-s38-e2e`）**：
  - 全量 26 条本地端到端用例（含鉴权/2FA、产品/素材/事实/旧站、B2B 预览与截图、设计方案、S5 构建发布、S6 询盘与百站分页、S38 Verona 画布、S39 空态、S42 站点工作区与编辑器、S43 13 路由 × 双主题 WCAG AA 对比度与 375/390/768/1440px 响应式审计、S45 一站式建站与 RBAC、`workspace` 16 路由双端零溢出）全部通过，仅 `j1-connect` 按 CRM 暂缓策略跳过。
