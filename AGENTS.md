# GlobalSite 协作规则

> 索引版（2026-12-08 瘦身，≤28KB）。只保留必须逐条遵守的硬约束；阶段细节见各设计文档，接手前先读 `docs/design/S45-SOHO一站式建站任务计划-待评审.md`（执行稿）与 `docs/design/S37-未完成开发交接.md`（历史未完成项）。

## 0. 当前阶段与仓库边界

- 仓库 `D:/Trade/genesis/GlobalSite`。当前主线：S45 SOHO 一站式建站（T0→T4 已交付，见 `docs/design/S45-SOHO一站式建站实施与验收记录.md`）与 S47 暗黑空间双形态 UI 重构（已交付，见 `docs/design/S47-暗黑空间双形态UI重构与验收记录.md`），T5 见 S64 限时版本分享，后续排期 T6–T7。
- 每条命令、编辑和 git 操作前确认工作目录属于本仓库。GlobalCRM 路径 `D:/Trade/genesis/CRM/GlobalCRM`；J1 双仓任务需分别授权，其他本站任务只读参考，废弃旧目录禁止读取或修改。
- 分支用 `feat/<任务编号>-<简述>`，不直接推 main。已获持续授权：完成并自测后创建 PR，CI 全绿且无冲突时直接合并。两仓独立分支/提交/PR，不混仓。
- GlobalSite 只连自己的 globalsite 数据库；CRM 只能经 Integration API，不得 import/npm link 对方代码。复制代码须保留源路径、源 commit、改造说明并补测试。
- 2026-12-08 起 **CRM 整体暂缓**，等 CRM 侧迭代结束再另行安排；本站询盘、归因与上线验证均基于 GlobalSite。

## 1. 契约与架构

- CRM 唯一契约：GlobalCRM `docs/integration/integration-v1.openapi.yaml` 与 `globalsite-对接设计.md`，本站不复制维护。CRM 接口变化须在明确双仓授权任务中按“CRM 契约→CRM 实现→本站调用”推进；发现不一致立即停止受影响工作并汇报。
- 本站私有契约：`docs/api/foundation.openapi.yaml`；公开询盘网关：`inquiry-gateway.openapi.yaml`。请求/响应变化必须先改契约，再实现，再补真实 HTTP 契约测试。
- 栈固定：Node >=22.23.4（S5 Astro 安全要求，本机实测 24.x）、Express 4、TypeScript、Mongoose 8、zod；React 18 / Vite / Tailwind / react-router-dom 7.18.7（S45 T0 为修复 `GHSA-x8j4-g9rr-8j87` 高危安全漏洞自 6.30.1 升级，兼容 React 18）/ react-hook-form；`node:test` + `tsx`。不升级无关依赖。
- 所有模型注册 tenant 插件。`User/Organization/Migration/RateLimit` 为受限 identity 模式；`Membership/Session/AuthToken` 只允许有约束的身份查找；其他组织业务必须有 `organizationId`。禁止业务代码用 `Model.collection` 或原始驱动绕过；迁移/测试清理例外须显式说明。
- 查询必须在 AsyncLocalStorage 上下文内执行，不得把未执行的 Mongoose Query 带出上下文。任务只在专用 scheduler 上下文领取，执行时恢复指定组织；所有完成/续租必须含 `owner` + `fencingToken`。
- api 与 worker 使用同一主密钥、独立数据库；builder/发布是独立任务；CRM 调用只在独立 `crm.*` Worker 任务执行。
- `SitePipeline`（S45）必须独立于 `AgentRun` 持久化，绝不占用 `AgentRun.active`；子任务终态与用户确认在同一事务写入确定性 `site.pipeline.advance` Outbox Task，并由 30s 只读 Reconciler 兜底；推进前复查 `authorizeActor` 与 `assertSiteEditable`。父编排不直接计费，全部用量沿用子任务原 `operationId`。
- “开始建站”的一次同意存 `consentScope`，仅覆盖本次快照与页数上限的 `research → design（含可选原创矢量标志）→ 试点 review → content → 整站 review`；扩页超上限、途中新开生图或授权实拍换景、换语种/产品、配额或未知用量暂停后恢复均需重新同意；构建与上线在第 4 步单独确认，不含 `refine`/`rewrite`。
- 样稿两拍锁死：`design` 后用只读 `previewDesign` 对比两方向 → 选定后 `selectDesign` 落 2 页并自动跑试点 2 页 `review` 截图 → `admin` 在同一界面一键完成试点确认与两页批准 → 自动续跑余页 `content` 与整站 `review`。不得绕过 `409 PILOT_REVIEW_REQUIRED`。

## 2. 安全与交付

- 不记录密码、token、验证码、重置链接、邮件正文、邮箱、AI 密钥。错误日志只记录 `requestId` 与固定事件码。开发邮件只记录通知编号，经短期能力链接查看，生产禁用。
- 写请求检查精确 Origin 与会话绑定 CSRF。刷新轮换、旧令牌重放吊销、`authVersion`、当前 Membership 不能删去。新增鉴权路径必须补越权与重放测试。
- 新增配置写入 `.env.example` 与 `production.env.example`。可选 SMTP/AI 未配置时降级，不能导致核心启动失败。
- 前端文案 zh/en 同步；产品 UI 不暴露实现细节。密码/密钥禁止 localStorage；语言与主题偏好可存 localStorage。
- 不提交 `.env`、`storage`、`node_modules`、`dist`、`.dsh`、测试截图/缓存或真实数据。不删除其他项目文件/卷/进程；清理前核对绝对路径。
- 交付前跑 `npm run typecheck`、`npm run build`、`npm run lint`、`npm test`；前端/鉴权改动跑 Compose + `test:e2e`；依赖改动跑生产依赖审计。CI（`.github/workflows/ci.yml`）已改为手动触发 `workflow_dispatch`（默认仅跑 `checks`+`secrets`，按需勾选 `run_browser` 跑 `ubuntu-24.04` + Playwright 1.56），开发阶段不自动消耗 Actions 额度。
- 开始前阅读相关代码/文档并简述计划；结束更新文档与本文件；如实汇报未跑/失败/剩余风险。

## 3. 阶段索引（细节见对应文档）

| 阶段 | 文档 | 必须保留的硬约束 |
| --- | --- | --- |
| S3 产品与事实 | `docs/design/S3-产品与事实.md` | 候选事实保持待确认，仅管理员可确认/驳回；编辑事实撤回确认；修订/审计同事务；来源与文件校验本组织。Excel 先预览/映射再确认，保留物理行号，禁宏/外链/公式，不覆盖既有 SKU。旧站固定公开 IPv4、证书校验、robots，不加 Cookie/代理/脚本。 |
| S4 Agent 与审核 | `docs/design/S4-Agent与审核.md` | 站点+步骤活动锁、Task 租约、派发代次同时成立；冻结输入、逐页结果先存再结算、已完成页恢复幂等。数字/认证/年份/产能必须引用匹配的当前 confirmed 事实；审批与 `requirePublishableSite` 重新校验；正文只接受文本/白名单区块，不执行生成 HTML/脚本。 |
| S5 构建与发布 | `docs/design/S5-构建与发布.md` | builder 只编译可信 Astro 路由与转义后的冻结数据；独立子进程、环境白名单、禁网络、堆 512MiB/90 秒。版本不可变，引用事实仍 confirmed 且 revision 匹配；新发布要求当前页批准 hash；回滚只用曾 live 的原始 zip。Cloudflare Token 按组织+站点 AES-GCM；远端 POST 前持久记录 `attemptedAt`，模糊结果只查唯一标记，禁止盲目重发。 |
| S6 询盘与通知 | `docs/design/S6-询盘与通知.md` | 网关保留独立 Origin/CORS、IP/站点限流、大小与附件限制、Turnstile；受限 `publicId` 查找只允许路由元数据，随后恢复组织上下文。先事务存档+任务+计量再返回成功；`submissionId` 并发幂等。访客内容/来源/备注/附件与 AI 结果加密；日志禁记原始 IP、邮箱、正文、附件名。通知出站先记 `attemptedAt`；未知 SMTP 结果停重试。 |
| S60 询盘 AI 与隐私 | `docs/design/S60-上线前测试与合规收口.md` | 询盘 AI 只发送脱敏留言，隐私页与开关中英文同步说明。恢复时在租约围栏事务内重读加密结果，有结果按原操作结算一次，未知按 S35 限额吸收。禁止重发、跨租户结算或强制绕过月上限。 |
| S7/J1 连接 | `docs/design/S7-GlobalCRM连接.md` | 精确来源白名单、固定公开 DNS/IP、无重定向、超时/体积限制、加密凭证、connection generation/I/O lease/Task fence 同时保留。同步先落盘再推进；远端更新进候选；接受才替换。新隐私快照 `s7-v1` 才可推送。**当前暂缓，不接。** |
| S8–S11 B2B | `docs/design/S8-S11-B2B建站.md` | `buyerProfile` 是私有建站指引，不是商业事实；缺口只由当前 confirmed 事实计算。新区块 `items` 所有公开文字、引用、图片、下载文件校验本组织与当前修订；evidence/customization/case-study 必须有支持文字；构建快照与审批锁覆盖嵌套 items。参考站最多 3 个，只研究结构。 |
| S61 发布前快速补齐 | `docs/design/S61-发布弹窗原地补齐采购资料.md` | 仅向当前组织或缺项产品创建候选。直接确认只允许管理员使用创建响应的 ID 和修订号，演示只读。保存后重取完整度和预检，不改写右侧发布设置，不用候选推算发布资格。 |
| S15–S20 工作台 | `docs/design/S15…S20` | 侧栏/页面切换/移动导航共享权限过滤；Agent 进度与产出以真实记录为准；禁止装饰 Banner、虚构指标、伪聊天。技术诊断默认折叠。 |
| S21–S23 生成与设计闭环 | `docs/design/S21…S23` | `brand-site-v3` 必须返回白名单 `composition`；旧任务/旧版本不改写。`strategy` 是待人审的业务解释，不是事实；导航只引用实际规划节点。两套首页+代表详情选用在同一事务校验修订、来源与租约，保存未批准草稿；整站扩展前试点须批准且管理员确认对应截图审查。 |
| S24–S26 AI 底座与编辑 | `docs/design/S24…S26` | AI/生图端点统一经 `ai-target` 的 `publicUrl()` SSRF 校验；禁硬编码第三方中转域名。Worker 分 fast/heavy 双车道，保留租约/owner/fence/站点锁。SSE 流在循环内复查会话与成员。`preview-draft` 不写库；`saveSite` 仅结构性字段变化才清空计划确认与设计方向；批量确认/批准仅管理员且逐条执行原门禁。 |
| S27–S28 前端与增长 | `docs/design/S27…S28` | 路由懒加载与 `manualChunks`，主包 <500kB；`page-diff.ts` 纯函数并有单测。GA4/GTM/Pixel 仅在访客 optional Cookie 同意后加载，预览页不加载；重定向路径白名单；OG 图片受资产引用保护。S3/R2 按 `${prefix}/${organizationId}/${key}` 隔离并保留 `storage_bytes` 计量。 |
| S29–S36 UI 与 AI 平台 | `docs/design/S29…S36` | CSS 在 `main.tsx` 确定性导入，禁内联样式，严格 CSP；预览 iframe 保持中性画布。平台 AI 优先，`ALLOW_ORG_AI_KEYS` 默认 false；密钥只经环境变量/密钥管理，不入库、不进日志/文档/聊天；托管时设置接口返回 `{managed,enabled,configured}`，保存/测试 409 `PLATFORM_MANAGED`；客户界面不出现模型名/服务商/Token。计费按套餐 `reserve/settle`，未知用量按 S35 自动吸收并记 `absorbed`/`unknownReason`。 |
| S37 交付维护 | `docs/design/S37-未完成开发交接.md` | 演示模式候选事实可用于生成与预览，但审批 409 `DEMO_FACTS_UNCONFIRMED`，`canPublish` 与发布门禁只认 `confirmed`。运维基础：Worker 异常经 `error-monitor` 脱敏上报，任务与 AI 指标经 `metrics`，备份/演练用 `scripts/ops/{backup,restore}.mjs`。 |
| S38 画布 | `docs/design/S38-全屏拍板画布与咖啡设备样站.md` | 私有画布/Worker 截图/公开构建共用可信渲染；iframe 仅 `allow-same-origin`，不加脚本/表单/外链/内联样式。画布 chrome 只允许带类 div/span。入队 Agent 任务必须带 `Idempotency-Key`。示意图角标不压正文。demoOnly 数据永远不可确认/构建/发布。 |
| S39 SOHO 店面 | `docs/design/S39-SOHO店面与整站流水线提案.md` | 空态画布不渲染空 iframe；三步丝带只用真实状态；倒料抽屉复用既有端点（图片 `/assets`、Excel `/products/imports`、PDF+`/facts/extractions`、旧站 `/website-reads`）。整站流水线只产出可信画布预览与审查报告，不提前触发或放宽 `site.build`/demoMode 门禁。S39c 离线标杆文档 `docs/benchmarks/` 仅存文字归类（不向 git 提交图片）；运行时租户素材库允许按 `BrandFlow_Studio` 逻辑执行多源采图（Shopify `/products.json`、关键词全网高清图、直贴链接、视频抽帧），经画质/黑名单/MD5+dHash 清洗并完成第三方品牌标识/水印去除（OEM 净化、定制位替换或纪实超清复刻）后补充至独立站；所有外部采集仍须遵守 SSRF 防护、租户存储隔离与 AI 显式同意计费。 |
| S40–S43 官网与工作区 | `docs/design/S40…S43` | `/` 为公开产品首页，`/workspace` 为原总览；公开首页不读组织业务数据、不自动触发 AI。真实站点展示素材本地分发并记录来源，不宣称由本产品生成。后台默认深色/炭黑层级，蓝色只用于主操作/焦点/选中；`data-theme` 与偏好键保留。`studio-benchmark.css`、`charcoal-workspace.css`、`page-editor-layout.css` 顺序固定。 |
| S44 导航 | `docs/design/S44-单侧栏导航与门禁清单.md` | **S45 起 12 项站内导航降级为「完整管理」折叠区**（`SITE_NAV_FOLDER`），默认收起；折叠态以图标轨保留全部深链；工作台为唯一主入口。禁止在站点工具栏恢复第二套分区控件或动作按钮组；`?tab=` 深链与 `/pages/:id` 高亮保持。 |
| S45 一站式建站 | `docs/design/S45-SOHO一站式建站任务计划-待评审.md` | T0→T4 顺序推进；先契约后实现；`SitePipeline` 独立集合 + Outbox + Reconciler；`consentScope` 与重同意边界；两拍样稿/试点锁；T3 修 `design` 阶段 pack 注入与 `defaultLogoDesign` 的 `flagship` 分支；T4 双终点（Cloudflare `build→deploy` / 仅预览+ZIP）与 RBAC 矩阵、防重扣费 E2E、375/390/768/1440 视觉走查。 |
| S47 暗黑空间 UI | `docs/design/S47-暗黑空间双形态UI重构与验收记录.md` | 前端三层空间架构（顶层悬浮三段 HUD 切换我的网站/全景画布/精修驾驶舱/客户询盘 + 70% 右侧知识库/任务毛玻璃抽屉 + 居中发布/系统设置模态窗）；默认暗黑空间 `#0B0D12`、一键切暖白石膏 `#F4F3EF`，CSS Variables 驱动、零内联样式、双主题 WCAG AA ≥4.5:1；零破坏后端 API、RBAC、显式 AI 同意与发布门禁；品牌标识「出海之帆 2.0」(`GlobalSiteLogo.tsx`) 统一接入。 |
| S48 真实模型联调 | `docs/design/S48-真实模型整站闭环联调与修复记录.md` | 真实推理模型 + 生图全站闭环验收（`research` 走长任务 SSE、SSE 线缆 16 MiB 上限、推理 `maxTokens` 扩容、`completeFactRefs` 版本对齐与多段技术规格匹配、连字符产品名修饰词豁免、工业标准引用/多行规格表/指标卡片 `supportsText`、2 页试点 `pilotSample` 门禁界定、私有构建预览 `srcset` 改写）。 |
| S49 旗舰成片与 Skill 模块化 | `server/agent-skills/registry/` + `scripts/s49-visual-qa.mjs` | S49-1 工业旗舰站成片拔高（左文右图暗调首屏、桌面首屏底部 4 列事实信任条零省略号、移动端首屏 `100svh` 干净构图、三类镜头生图分离、跨页视觉差异化、14 页×1440/390 全站视觉硬门禁）；S49-2 建站 Skill 独立模块化与商业化展厅（`SHIPPED_SKILL_IDS` 严格白名单五合一 Skill 包、`OrganizationSkillEntitlement` 租户隔离授权、`GET /skills` / `GET /skills/:id/demo` 真实引擎多页 Live Demo / `GET /skills/:id/demo.css` / `POST /skills/:id/entitlement` / `PUT /sites/:id/skill`、顶部 HUD 独立 `/skills` 建站包展厅与全屏双端真机体验舱、系统设置瘦身为一行摘要跳转条）；S49-C1 安全自由原创设计引擎（`creative-compiler.service.ts` 静态 CSS AST 安全编译器 + WCAG 2.1 AA 自动对比度兜底、`bento-grid`/`compliance-strip`/`application-scenarios`/`material-swatches` 4 大高定区块原语、严格 CSP 无内联 `GET /pages/:id/creative.css` 与 Astro 静态构建打包、五合一 Skill `blueprint`/`art_direction` 全量接入 Agent 与生图运行时、`creative-critique.service.ts` 1440/390 视觉自检与自动精修闭环、`npm run verify:skills` 标杆工厂门禁）；S49-C2 扩充至 8 大出海行业 Skill 包（新增 `medtech-clinical`/`energy-grid`/`consumer-flagship`/`auto-components` + 行业分类筛选与专属 `demo.css`），并集成 `kaankiziltug/logo-design-skill` MIT 工艺规范（`server/agent-skills/logo-design.md`，单色优先/16px favicon/12% 安全留白/反俗套，严格排除第三方商标 SVG）。 |
| S50–S53 建站满血闭环 | `docs/benchmarks/v0.2-global-benchmarks.md` + `server/tests/s5{0,1,2,3}-*.test.ts` | S50（区块角色预算去重、首页多产品自动回填、逐页独立镜头生图、3× 并行 `content` + `PLATFORM_AI_FAST_MODEL` 分层路由）；S51（6 Header × 8 Hero 模块化版式基因库、32 家全球标杆定量档案、`spec-matrix`/`trust-dossier` 决策区块、`POST /assets/:id/studio-restyle` 实拍保真棚拍换景图生图且不标 `ILLUSTRATIVE`）；S52（`SitePageRevision` 快照/对比/回滚、单区块 AI 微调 `POST /pages/:id/blocks/:blockKey/rewrite`、驾驶舱 `BlockStudioPanel`、自定义域名 DNS/SSL 向导、`POST /sites/:id/deliverability-check` MX/SPF/DMARC/DKIM 体检、加密多渠道询盘提醒 Webhook + `inquiry.webhook` Worker）；S53（富结构 `JSON-LD` + 富结构 `llms.txt` + `POST /sites/:id/geo-landing-pages` 长尾页扩展、纯 PDF 1.4 规格书 `POST /products/:id/datasheet` 与详情页留资下载、带型号上下文 WhatsApp/邮箱直链、`Site.localeGroupId` + `POST /sites/:id/clone-locale` 一键多语言分站与自动 `hreflang` 互通）。 |
| S54 工作台视觉整改 | `docs/design/S54-工作台视觉整改与回归.md` | 窄屏预览与编辑分屏切换，发布标签与操作分行。内容准备度、页面审批、私有构建和公开部署分开，不能从审核进度推断上线。用 5188 真实隔离样站验证 375/390/768/1440 下预览尺寸、操作可见性和面板切换。 |
| S55 工作台视觉品质 | `docs/design/S55-工作台视觉品质升级与回归.md` | 常用按钮 14px / 400、紧凑控件 13px，避免中文小字号中间字重回退为粗体。主操作与选中态分层，预览字体隔离。复用 5188 四档工作台测试检查字重、裁切、按钮高度和双主题主色。 |
| S56 工作台平衡版 | `docs/design/S56-工作台平衡版与视觉回归.md` | 保留三段悬浮顶栏、点阵、彩色状态与预览红黄绿窗控。驾驶舱两侧对齐，清单允许换行，询盘首次使用和筛选无结果分开。延续 5188 四档实拍和回归测试。 |
| S57 工作台细节 | `docs/design/S57-站点卡片精修输入与发布窗口.md` | 站点操作随卡片宽度换行，精修保留显式同意，发布窗口按内容定高。跨站点验收检查底部余量，避免写死演示站窗口高度。五项检查摘要仅反映清单结果，不能替代构建与发布门禁。 |
| S59 素材分类 | `docs/design/S59-知识库素材分类.md` | 素材分类只用于展示，不能从上传文件名推断生成来源。按游标读取完整列表，搜索与分类叠加，切换文件后重新取得 AI 同意。 |
| S62 多语言门禁与分站翻译 | `docs/design/S62-多语言门禁与分站草稿翻译.md` | 只在有克隆来源的分站上逐页翻译草稿。新任务与手动重试均须显式同意，复用内容锁、逐页计费与任务围栏。数值、认证编号、SKU 和引用不得改写，译文仍须人工审核。 |
| S63 生成站移动端 | `docs/design/S63-生成站移动端浏览与回归.md` | 移动端样式只作用于启用风格包的 B2B 站点，保留无包站输出。375px 下检查首访隐私栏与主按钮、局部宽表滚动及长 FAQ 首项。维持预览禁脚本与 768/1440 布局。 |
| S64 版本分享（T5） | `docs/design/S64-限时版本分享与评审意见.md` | 仅管理员分享已就绪、非私有演示的冻结版本。独立 `runShareLookup` 只能按摘要读取组织路由，随后恢复租户、复查有效期与撤销。评审页 noindex、无后台接口、无会话授权。意见按冻结页索引绑定并加密，转指令必须重新同意，不自动执行或审批。 |
| S65 原创引擎（A–F） | `docs/design/S65-顶级独立站原创引擎实施与验收记录.md` | A（声明式 `surfaceStyle`/`gridRatio`/`headerBehavior` 与事实绑定 `capability-tabs`/`editorial-feature`/`engineering-diagram`，无包旧站字节不变）、B（白名单 `[4,36]` 透明矢量 SVG 标志、`lightingMood` 六种布光、同品 `visualAnchor`）、C（48 标杆离线 12×10 正交双基因库、跨界 Moodboard、`repetition-guard` 复读守卫）、D（旗舰四内页 + 外置零追踪 `storefront-interact.js`，私有预览无脚本完整可读）、E（独立 Vision 配置与六维视觉评分，仅单页 `polishConsent` 触发有界精修并保围栏/S35 吸收）、F（`node scripts/s65-benchmark-qa.mjs` 五行业×五页×四视口隔离盲测，六维两两至少三项不同，溢出/破图/白底标志/复读均为零）。 |
| S66 白纸原创引擎（A–E & S66.1–S66.2） | `docs/design/S66-白纸原创独立站引擎实施与验收记录.md` | 双轨 `renderMode: "structured" \| "bespoke"`（默认 `structured`，零回归 S65/旧站）。双 AST 安全编译器 + `<<<SECTION>>>` 信封 + 12/40 图元安全 SVG + `/assets/fonts` 本地字体 + `:where(body.bespoke-site)` 零优先级重置 + 安全 `@keyframes` 微动效（reduced-motion 归零）；6 种正交首页空间流派且 `primary`/`alternate` 极性强制对立、零行业词泄漏；`storefront-interact.js` 含 8 类零追踪交互（含自动 Portal 防 `backdrop-filter` 裁切的 390px 抽屉导航 `z-index: 65`）；单/双区块 AST 补丁回滚与驾驶舱双态预览；17/17 红队拦截 + 双行业（罐头/商用器械）5199 真模型闭环。 |
| S67 声呐采图与 OEM 净化 | `docs/design/S67-声呐素材采集与OEM实拍净化工坊.md` | 租户多源素材声呐采集（Shopify `/products.json`、全网高清检索、直链/商品页自动探测）经固定公网 IPv4 SSRF 防护与四级门禁（`>=18KB` / 分辨率与比例 / 黑名单 / MD5 + 64-bit `dHash`）入库并标 `purifyStatus: "raw"`；四合一通用零涂抹 OEM 净化工坊（`auto_blank_oem` / `auto_your_brand` / `documentary_hd` / `studio_restyle`，单图与批量、兼容 multipart/JSON `/images/edits` 与多模态回退、严格显式同意与 S36 原子计费、可选原地替换产品原图）；客户端 12 帧工厂视频胶片抽帧器；`bespokeDesignSystem.lightingMood` 持久化与 `ensureBespokeAutoImages` 缺图自动补齐。 |
| S68 欧美旗舰品牌引擎 | `docs/design/S68-通用欧美旗舰品牌引擎实施与验收记录.md` | 100% 行业无关欧美旗舰升级：16 族 51 字重自托管 OFL 字库（新增 Oswald/Syne/Archivo/Outfit/DM Sans/Manrope/Playfair Display/Instrument Serif）；纯 Node 服务端单色标无损矢量化（`logo-vectorizer.service.ts`，`256×256` `evenodd` 严格路径校验与 `currentColor` 自适应，废弃旧相机兜底与重复字标）；`media-photometry.service.ts` 自动测光实现图色同频；首页自动宽幅 16:9 环境大片与单站共享 `vectorEmblem`；清除瑞士 Mono/60px 封顶/2×2 工厂表偏置，升级 6 套正交欧美范式与 4–5 项精简行业原生导航。 |
| S69 活体动效与真交互引擎 | `docs/design/S69-活体电影级动效与真交互旗舰引擎实施与验收记录.md` | CSS 安全编译器放行 `mix-blend-mode`/`perspective`/`transform-style`/`mask-image`（仅渐变）/动态 `clip-path` 与 18 个 `@keyframes`；`storefront-interact.js` 扩至 16 项零追踪声明式电影动效与行业交互（视差/微缩/错峰揭示/数字滚动/追光/3D轻倾/Sticky叙事/工程热点/材质切换/拖拽对比滑块/走马灯/横滑长廊/B2B估算器联动询盘）；修复首屏大片截胡与白砖贴黑底；工作台驾驶舱/全屏/站点主卡/样稿对比默认打通可信交互体验（新增 `/sites/:id/interact.js`）。 |
| S70 欧美摄影与克制排版 | `docs/design/S70-欧美杂志级摄影与克制轻盈排版重塑记录.md` | 补齐 12 个 Light 300/Regular 400 OFL 字重与 `Instrument Sans`（17 族 63 字重）；生图改中画幅建筑杂志实拍、非仪器禁人物/波形/霓虹/3D塑料/多品堆砌、非医疗亮色改 `nordic-daylight`、`auto_your_brand` 占位字图降权；封杀 `h1–h3` `800/900` 粗黑与全大写吼叫，改 `300–500` Sentence case 与极简单色高对比按钮。 |

## 4. 品牌、设计与渲染

- 设计规则：`server/agent-skills/brand-site.md`（≤15000 字节测试上限，硬上限 17000，保持 ≥2000 字节余量）。风格包规则模块化在 `server/agent-skills/packs/{precision,atelier,monolith,flagship}.md`（每包 ≤4000B），按 `composition.pack` 白名单经 `site-skill-profile.ts` 加载。
- 新增风格包须同步覆盖非拉丁字体回退、RTL、375px 移动端零溢出与 `test:quality`。风格包字体本地分发并保留许可；`composition.pack` 未设置时既有 HTML 与 `site.css` 字节不变。
- `block.design` 只允许用途/框架/比例/裁切/焦点/密度白名单，不执行模型代码。新组合首屏用 `composition-hero-*`；目录不继承 legacy line-sheet；预览与构建使用同一 `composition.css`。
- 兜底品牌字标（`brand-mark.service.ts`）禁止 `textLength`/`lengthAdjust` 拉伸或窄框塞字母；`markStyle` 不按 `pack` 分叉以保持 S35 字节不变性。AI Logo 提示核对拼写，确定性 SVG 字标始终兜底，四周留 10% 安全边距。
- 页面 `presentation` 独立于 SEO；公开 headline/summary/navigationLabel/primaryActionLabel 同样引用 `page.refs` 执行事实校验；`designNotes` 仅后台。所有展示变更撤回审批并进入版本冻结。
- 发布验收必须观察实际 Agent 页面，至少检查 375/390、768、1440，记录真实预览截图；不得用全绿性能/SEO 指标代替视觉验收，不得用伪造证明填满页面。质量基线评分只有在视觉模型实际收到截图时才可标注“视觉评分”，否则标注“结构评分”。

## 5. 前端 UI 层（S47 暗黑空间双形态 / 暖白石膏对偶）

- `web/src/ui/macos-desktop.css` → `web/src/ui/spatial-dual.css` → `web/src/ui/spatial-next.css` 在 `web/src/main.tsx` 末尾确定性导入；默认暗黑空间 `#0B0D12` + 建筑点阵与 `blur(20px)` 毛玻璃，支持顶部 HUD 一键切换暖白石膏 `#F4F3EF` + `#DCD9D0` 点阵，双主题全站通过 WCAG AA ≥ 4.5:1，完整保留双语、严格 CSP（零内联 `style`）、`.product-home` 与预览 iframe 隔离。
- `workspace-frame.tsx` + `SpatialHud.tsx` 取消传统左侧常驻菜单，改由顶部三段悬浮毛玻璃 HUD（品牌与站点切换 / 4 顶层视图 / 状态、主题、设置、头像菜单与发布入口）+ `⌘K` 命令面板 + 右侧 70% 知识库毛玻璃抽屉 + 发布/设置聚焦模态窗承载；保留所有 `?tab=` 深链、`/pages/:id` 与移动端抽屉导航。
- 全景画布（原生零依赖 SVG 三次贝塞尔节点流）与精修驾驶舱（双端实时预览 + 逼真 iPhone 16 Pro 390px 等比缩放 + 可开关 X-Ray 事实透视浮层）共享站点与页面状态；关闭 X-Ray 后完全释放预览交互事件。
- 所有角色权限、显式 AI 同意、事实确认、页面审批与发布门禁在前端保持不变；客户界面不出现模型名、服务商或 Token（托管态只读）。

## 6. 测试与验收惯例

- S45 T0 基线：独立 Compose 项目 `globalsite-s38-e2e`（`scripts/ops/s38-isolated.mjs`，端口 5188，独立 Mongo 副本集与存储卷）。**禁止使用 5190 样站数据跑自动化，禁止动 5080/5190 数据卷。**
- 429 时遵守 `Retry-After`，不得提高限流门槛或清真实桶来跑绿测试。异步任务断言必须含幂等、租约围栏与已知用量结算；未知用量按 S35 吸收语义断言不重复扣费。
- 新增/修改行为补对应单测；UI 改动用隔离栈跑 375/390/768/1440 实际断言，不能只看无横向溢出。
