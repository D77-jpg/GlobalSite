# GlobalSite 协作规则

> 接手开发先读 `docs/design/S37-未完成开发交接.md`（2026-11-26 整理的未完成事项与执行顺序）。

## 当前阶段与仓库边界

- 本仓库 D:/Trade/genesis/GlobalSite，当前 S8–S11 B2B 建站与 Agent 质量闭环；S1 的“仅文档”限制为历史任务，已由后续功能任务明确授权取代。
- 每条命令、编辑和 git 操作前确认工作目录属于本仓库。GlobalCRM 当前路径 D:/Trade/genesis/CRM/GlobalCRM，J1 明确双仓分别授权，其他本站任务只读参考；废弃旧目录禁止读取或修改。
- 当前工作分支为 `feat/s43-soho-workspace-polish`。后续用 feat/<任务编号>-<简述>，不直接推 main。两仓独立分支/提交/PR，不混仓。
- GlobalSite 仅连接自己的 globalsite 数据库；CRM 只能通过 Integration API，不能 import/npm link 对方代码。复制须保留源路径、源 commit 和改造说明并补测试。

## 契约和架构

- 唯一 CRM 契约：GlobalCRM docs/integration/integration-v1.openapi.yaml 和 globalsite-对接设计.md；本站不复制维护。
- 本站私有基础 API：docs/api/foundation.openapi.yaml；请求与响应变化先更新本站契约再实现、更新真实 HTTP 契约测试。
- CRM 接口变化必须在明确双仓授权任务中按“CRM 契约→CRM 实现→本站调用”推进；发现不一致停止受影响工作并汇报。
- GS-D01：已获用户同意登记旧客户状态/报价查询来源参数差异，MVP 不调用。C1–C3 已实现；C4 未实现草案不能当成已实现能力。
- 栈固定 Node >=22.23.4（S5 Astro 安全版本要求）、Express 4、TS、Mongoose 8、zod；React 18/Vite/Tailwind/router6/react-hook-form；node:test+tsx。不升级无关依赖。
- 所有模型注册 tenant 插件。User/Organization/Migration/RateLimit 为受限 identity 模式；Membership/Session/AuthToken 只允许有约束的身份查找；其他组织业务必须有 organizationId。禁止业务中使用 Model.collection 或原始驱动绕过；迁移、测试清理例外需明确。
- 查询在 AsyncLocalStorage 上下文内执行；不要将未执行的 Mongoose Query 带出上下文。任务只在专用 scheduler 上下文领取，执行恢复指定组织，所有完成/续租必须含 owner+fencingToken。
- api 和 worker 使用同一主密钥与独立数据库；S5 builder/发布独立任务；CRM 调用在独立 crm.\* Worker 任务执行。

## 安全与交付

- 不记录密码、token、验证码、重置链接、邮件正文、邮箱、AI 密钥；错误日志仅记录 requestId/固定事件码。开发邮件只记录通知编号，通过短期能力链接查看，生产禁用。
- 写请求检查精确 Origin 和会话绑定 CSRF。刷新轮换、旧令牌重放吊销、authVersion、当前 Membership 不能删去。新增鉴权路径必须补越权与重放测试。
- 新增配置写 .env.example 与 production.env.example；可选 SMTP/AI 未配置时降级，不能导致核心启动失败。
- 前端文案 zh/en；不要在产品 UI 暴露实现细节。密码/密钥禁止 localStorage；语言设置可存 localStorage。
- 不提交 .env、storage、node_modules、dist、.dsh、测试截图/缓存或真实数据。不要删除其他项目文件/卷/进程；清理前核对绝对路径。
- 完成 npm run typecheck、npm run build、npm run lint、npm test；前端/鉴权改动跑 Compose+test:e2e，依赖改动跑生产依赖审计。CI 包含 Gitleaks。
- 开始前阅读相关代码/文档并简述计划；结束更新文档和本文件，如实汇报未跑/失败/剩余风险，按用户要求的八项格式交付。

## S3 维护约束

- 产品/资料/事实/导入/AI 提取/旧站读取的实际行为见 docs/design/S3-产品与事实.md；本站新 API 先更新 foundation.openapi.yaml，再更新真实 HTTP 请求/响应测试。
- 所有候选保持待确认；只有管理员可确认/驳回。编辑事实撤回确认，产品变化撤回产品来源事实；修订/审计须同事务。来源 ID 与文件引用必须校验本组织。
- Excel 先预览/映射再确认；保留物理行号与错误报告，禁止宏/外链/公式，不能覆盖既有 SKU。任务逐行恢复，每次写入都校验租约及发起人当前权限。
- 旧站每次连接/跳转都解析并固定公开 IPv4，保持证书校验与 robots 限制；不得加 Cookie、系统代理、绕过 WAF 或执行网站脚本。
- AI 仅用组织配置模型，必须显式同意；文字候选需逐字证据，图片标未核对。未知调用用量保留预留，已保存结果恢复不得重复付费请求。
- 新图片及缩略/WebP 一并计量，旧文件不启动重写；保留本地持久卷。开发/测试不得删除现有用户或真实数据卷。
- 已获用户持续授权：完成后创建 PR，CI 全绿且无冲突时直接合并；不直接推送 main。

- CI 浏览器作业固定 ubuntu-24.04，匹配锁定的 Playwright 1.56；不要改回未验证的 ubuntu-latest。

## S4 维护约束

- S4 行为见 docs/design/S4-Agent与审核.md；本站 Agent/UI API 以 foundation.openapi.yaml 为准。CRM 本阶段无修改/调用。
- site.agent 的站点+步骤活动锁、Task 租约和派发代次必须同时成立；content/rewrite 共用锁。保留冻结输入、逐页结果先存再结算、已完成页恢复幂等、未知用量不重复调用。
- 数字/认证/年份/产能必须引用匹配的当前 confirmed 事实；API 审批和 requirePublishableSite 都必须重新校验。正文只接受文本/白名单区块，不能执行生成的 HTML/脚本。
- 规划、站点、内容或事实变更撤回批准；后续 builder/发布必须执行时复查，不把 readiness 查询当永久许可。S4 无实际发布端点。
- 不配置真实 AI 密钥或发起付费验证；优先模拟服务。浏览器回归触发 429 时遵守 Retry-After，不提高限流门槛；可使用独立临时 Compose 项目，保留真实数据卷。

## S5 维护约束

- 实现与恢复说明见 docs/design/S5-构建与发布.md；本站契约增加构建/发布 API 和 publishes 计量，CRM 无变化。
- Node 最低22.23.4，Astro7.4.5、Lighthouse13.6.0；不回退引入高风险漏洞的旧构建依赖。
- builder 只编译可信 Astro 路由和转义后的冻结数据；独立子进程、环境白名单、禁网络、堆512MiB/90秒。缓存写本任务目录，不写共享依赖；不引入用户代码/插件。
- 版本不可变，引用事实必须仍confirmed且revision匹配；新发布还要求当前页批准hash，回滚只用曾live原始zip，不重建。HTML/图片/manifest散列与HTTPS核验不能省略。
- 发布活动期间禁止编辑站点/地图/页面/审核/相关事实及来源；事务写Site与Fact锁防并发。所有任务状态提交必须有owner/fence/有效租约。
- Cloudflare Token 组织+站点绑定AES-GCM；响应不含秘密，审计只记录动作。远端POST前持久记录attemptedAt，模糊结果只查唯一标记，禁止盲目重发或猜测解锁。允许同目标替换过期Token并管理员核对。
- 未配置Cloudflare仍可zip/登录预览。预览全部noindex/private/no-store，正式文件不继承预览限制；S5 历史禁用表单由 S6 显式审核/启用后的版本取代。
- 完成常规检查、完整test:e2e、test:quality；三个模板HTML校验与移动Lighthouse性能/SEO均须>=90，报告附环境/局限；无真实Token时如实标注云流程为模拟。

## S6 维护约束

- 实现见 docs/design/S6-询盘与通知.md；公开接口以 inquiry-gateway.openapi.yaml 为准，私有接口仍以 foundation.openapi.yaml 为准，CRM 无改动/调用。
- 网关必须保留独立 Origin/CORS、IP/站点限流、大小/附件限制、Turnstile 验证；受限 publicId 查找只允许路由元数据，随后恢复组织上下文，不可绕过 tenant 插件。
- 先事务存档+任务+计量再返回成功；submissionId 并发幂等，邮箱窗口仅归组不丢弃。询盘数只统计，不能用套餐拦截；附件仍受存储容量限制。
- 访客内容/来源/备注/附件与 AI 结果加密；禁止日志记录原始 IP、邮箱、正文、附件名或签名预览授权。邮件只给登录详情链接。
- AI 垃圾识别默认关、仅组织模型；脱敏留言也需隐私说明。结果先存再计费，未知调用不重复；规则和通知不能因 AI 配置/额度失效。
- 通知出站先记录 attemptedAt；未知 SMTP 结果停重试，已知失败可退避/人工重试；任务正在运行不能重置。所有异步提交仍需租约 fence。
- 隐私政策默认模板，必须运营审核后启用表单；只导出显式审核的 confirmed 公司事实并纳入版本门禁。Cookie 选择按站点隔离，拒绝可选存储不影响提交。
- 开启询盘的版本发布前必须验证公网 HTTPS 网关；原 zip/预览降级可用。手工 zip 主机需后续域名验证机制，不能直接放宽 CORS。

## J1 / S7 维护约束

- 见 docs/design/S7-GlobalCRM连接.md；CRM 唯一契约仍在 CRM 仓库，本站测试夹具为固定提交逐字快照，只用于验证，不作第二份权威文档。
- CRM 精确来源白名单、固定公开 DNS/IP、无重定向、超时/体积限制、加密凭证及 connection generation/I/O lease/Task fence 必须同时保留；本地例外仅非生产显式 loopback。
- 同步先落盘再推进，远端更新进候选；接受才替换，撤销来源撤回确认并阻止新构建/发布。禁止导出临时 URL、覆盖人工事实或旧投递改目标。
- 询盘冻结内容与稳定幂等键，网络失败最多八次；鉴权/契约错误暂停，断开终止新网络请求。CRM 异常不能影响公开存档。
- 新隐私快照 s7-v1 才可推送；旧版询盘禁止重试绕过。无外部服务凭证的联调使用隔离实例、虚构账号、人工内容，不配置真实 AI/SMTP/云发布。
- J1 验收另运行 e2e/j1-connect.spec.ts，两应用独立进程/数据库，只通过 HTTP 连接；一次性凭证弹窗关闭后才截图，凭证禁止日志/浏览器存储。

- 本地 AI 仅允许非生产 AI_LOCAL_BASE_URL 指定的精确 /v1，限定 loopback 或 host.docker.internal；固定解析IP连接且禁重定向。不放宽旧站/CRM SSRF，真实密钥仅通过组织设置加密保存。

- 本地模型“测试连接成功”不等于 Agent 成功；研究和内容必须显式下达任务并通过真实 Worker 验证。已知格式失败须计费后用新 operationId 有限重试；未知结果不可清除 operationId 或释放预留。不得以手工生成站点替代 Agent 验收。

## 品牌设计与技能

- 设计规则位于 server/agent-skills/brand-site.md，外部技能的锁定版本与许可见 sources.json 和 vendor/。Worker 仅加载审核后的本地规范并冻结到新 AgentRun，不远程加载/执行技能脚本，不采用第三方部署、表单或凭证流程。
- 页面 presentation 独立于 SEO；公开 headline/summary/navigationLabel/primaryActionLabel 同样引用 page.refs 执行事实校验，designNotes 仅后台。所有展示变更撤回审批并进入版本冻结；保留旧页面正文和旧版本字节。
- 静态构建仅使用白名单 visualStyle/heroLayout，不执行模型 HTML/CSS/JS。导航最多四个主要页面，移动菜单可键盘操作，字体随产物本地分发并保留许可。
- 发布验收须观察实际 Agent 页面，不把全绿性能/SEO指标当成视觉验收。至少检查 375/390、768、1440，记录真实预览截图；缺少商业事实只请求确认，不能用伪造证明填满页面。

## S8–S11 维护约束

- 见 docs/design/S8-S11-B2B建站.md。只有 GlobalSite 可修改；CRM 无新接口或依赖。buyerProfile 是私有建站指引，不是商业事实；缺口只由当前 confirmed 事实计算。
- 新区块 items 所有公开文字、引用、图片和下载文件必须验证本组织与当前修订。evidence/customization/case-study 必须有支持其文字的确认事实；下载 PDF 必须显式选择并随页面审批。删除引用资产、构建事实快照、审批锁均覆盖嵌套 items。
- B2B 主导航最多五个采购入口；旧站四项布局保持兼容。新可选字段不能重写旧产物；目录仅导出冻结且已审核的页面信息。
- 参考站最多三个，robots/SSRF/公开 IPv4 固定/无脚本/无 Cookie 沿用 public-web；只研究结构，不导入对方客户、产能、认证或参数。
- review 冻结页面、站点、产品、事实版本；截图在隔离浏览器只读取可信静态文件，禁止外网/下载/服务 Worker，有限时间/体积。截图私有同组织，稳定收据恢复，存储正常计量。
- 模型图片输入须组织管理员显式启用，且任务显式同意；默认不发送图像。无 AI 时仅浏览器检查并明确人工审查；不得宣称做了 AI 视觉审查。
- refine 必须使用未变更的已完成审查，每轮用户触发，保留租约 fence/幂等/已知用量结算/未知结果暂停；写入新草稿，不能批准或发布。商业发布必须确认采购必需资料，管理员确认当前截图报告，所有页面仍须批准；修改后旧质量确认失效。
- 询价清单只保存当前站点产品 ID 至 sessionStorage，不存身份资料；跨页回填已有公开网关，不绕过隐私审核、CORS、限流和附件校验。无 JS 时产品及内容仍可读。

- S8–S11 回归使用独立 Compose 项目/卷与测试 Origin，避免实际 AI 任务占用唯一 Worker 或测试撞到真实账号限流；429 遵守 Retry-After，禁止通过提高限流或清真实桶来跑绿测试。

- 已知且计费的 AI_OUTPUT_INVALID 可短延时修正，单元三次预算不重置；旧格式错误长退避仅由 scheduler 按更新时间恢复。网络/限流/未知用量绝不使用此分支。review 输出上限 16384、rewrite 8192，计入预留并按实际结算。

- B2B 站主导航按采购任务分组。已审批分类或单品在 Products 展开菜单内展示；采购流程与 FAQ 入口只链接实际页面或有内容的首页区块。站点列表和工作台提供最近成功构建的预览入口，保留历史版本。

- 品牌概念配图使用组织独立加密的 images 服务凭证，按张预留计量，不能用作工厂、认证或产品规格证据。桌面与手机分别验证主视觉裁切和文字对比。

- S15 工作台遵循 docs/design/S15-工作台设计.md；侧栏、页面切换器与移动导航共享权限过滤。Agent 进度、产出与人工审核均以真实站点记录为准。品牌背景为本地资源，无外部运行依赖。

- S16 创建入口为 /sites/new，两步收集业务目标与选用产品；站点默认进入建站向导。前端移除品牌色与取色操作，保留历史配置与已有接口兼容。AI 任务仍需明确同意，事实、规划、内容和质量审核门禁不可自动跳过。

- S17 见 docs/design/S17-业务驱动设计提案.md。新 adaptive 站点按业务描述组合首页提案，description 不是事实。design 复用内容锁、快照与 Worker 围栏；选用须事务校验快照、首页修订和活动锁，幂等保存设计规则与待审首页。默认整站生成保留选定首页，旧站兼容。私有提案预览不得替代发布门禁。

- S18 资料库采用统一缩略图、网格/列表与文件预览，操作菜单支持键盘。上传、提取、删除和权限保持现有 API；失败提示需在当前弹窗可见，截图仅使用隔离账号和虚构素材。

- S19 任务中心见 docs/design/S19-Agent任务中心.md；/agent 与站点任务页共用结果优先的主从布局，技术记录默认折叠。筛选/计数仅当前分页，其他站点工作区继续取最新任务。保留真实进度、重试/取消权限和既有审核门禁，不预测进度或混淆取消与成功。

- S20 全站工作空间见 docs/design/S20-全站工作空间重构.md；按任务/成果/操作、数据清单、文档编辑和设置分区组织页面，禁止重新加入装饰 Banner 和虚构指标。Agent 工作面板只下达既有受限任务，显式同意 AI 用量，不伪装任意聊天工具执行；内容/截图来自真实同组织 API，技术诊断默认折叠。保留审批/事实/发布门禁，窄屏三栏通过区域切换使用。

- S21 生成器见 docs/design/S21-行业组合与内容深度.md；brand-site-v3 新 B2B 任务必须返回白名单 composition。设计轴按采购需求组合，不新增固定行业枚举。选用后全站继承字体/配色/导航/产品展示，页面首屏按用途变化；旧任务/页面无该字段保留兼容，旧版本不改写。
- 新组合首屏使用 composition-hero-*，禁止复用 hero-split 触发旧版全屏定位；目录不继承 legacy line-sheet。预览与构建使用同一 composition.css。质量检查除溢出外须检查桌面标题宽度/行数，截图失败不能仅以 Lighthouse 分数验收。
- 新 B2B 首页薄内容/重复内容与单换颜色提案按已知格式错误在原三次预算内修正；审批和发布保留组合完整性检查及事实门禁。参考结构仅静态导航/区块计数，不执行脚本、不复制竞争者正文/图片/业务事实。

- S22：完整整页 JSON 生成任务（`design`、`content`、`refine`）输出上限 32768 Token、总等待 240 秒；`review`（16384）、`rewrite`（8192）、`research` 仍保持 120 秒。`callSiteAgent` 仅通过 `role: "system"` 传递一次系统规范（不在 `user` 重复拼接），`unitPrompt` 按步骤裁剪无关上下文；更大上限继续走原子额度预留与实际结算，仍最多三次格式修正，未知结果保持暂停与预留，不能清除旧失败记录或绕过事实/内容门禁。详见 docs/design/S22-设计任务预算.md。

- S22 预览iframe必须加载打包的受控CSS，不放宽父页面style-src。设计缩略图通过CSS容器尺寸缩放，不使用被CSP拦截的内联样式；浏览器测试须断言iframe实际计算样式。


## S23 业务策略与设计闭环
- 见 docs/design/S23-业务策略与设计闭环.md。strategy 是待人审的业务解释，不是事实；导航只引用实际规划节点，公开标签也校验硬数据。旧 plan 缺 strategy 时保留原必填资料规则。
- 新策略按购买决策选择产品必需资料；视觉选型没有确认事实不能强制 MOQ/OEM/认证占位。研究任务不得把上一版 strategy/requiredProductSections 当新规划的指令，集中追问需对应适用事实类型。
- block.design 仅允许用途/框架/比例/裁切/焦点/密度白名单，不执行模型代码。Agent 已有发现区块时渲染器不能追加目录；缺图片不能保留空双栏。
- 新策略提案为两套首页+代表详情。选用同事务校验两页修订/来源与租约并保存未批准草稿。整站扩展前，试点当前内容须批准并已有管理员确认的对应截图审查；修改后失效。
- refine 模型结果先持久化，再以稳定收据截图，失败恢复不能重付模型费。保存 before/after 私有同组织截图；修订始终是待审草稿，不能自动批准。
- 无支持图像输入的模型必须明确显示文字/结构审查并要求人工看截图；不能把测量结果或性能分数说成审美通过。三业务合成回归与真实 VELATURO 试点须区分记录。

- S23 新策略 design 按 primary/alternate 的首页/详情四个单页单元执行，每单元只返回一个完整页面；先持久化已完成方向，其他页面失败不可重付。DTO 完成后聚合旧 directions 结构，冻结旧单元保持原输出格式与最多三次预算。提案完成前也执行 FAQ、适用栏目、事实和链接校验，不把格式成功当内容通过。

- S23 模型格式解析可从单个完整对象的围栏/说明中提取，并用固定 jsonrepair 3.15.0 修复语法；拒绝截断、多对象歧义、表达式与数字词元变化。修复后所有业务校验不变。诊断只保存长度/形态/结束原因枚举，不存模型原文或密钥。

- S23 失败候选按组织/任务/单元独立用途加密，仅显式 reuseRunId 且来源/页面修订一致时重用；所有事实/栏目/深度门禁重新执行。未知计费操作不可免费复用；原任务历史/计量不可改写。
- S23 图片裁切与目录索引必须验证实际计算样式和标签宽度，不能以无横向溢出代替布局合格；可信 CSS 的通用规则不能覆盖区块 contain 意图。

## S24 AI 底座、生图配置与并发引擎
- 见 docs/design/S24-AI底座与并发引擎.md。AI 与生图服务端点统一经 ai-target 的 publicUrl() SSRF 校验（禁止私网 IP、IP 字面量、保留 TLD、路径穿越与重定向），支持任意公开 HTTPS OpenAI 兼容接口及可选 AI_ALLOWED_HOSTS 域名白名单，保留非生产精确 AI_LOCAL_BASE_URL 例外。
- 禁止在源码或文案中硬编码第三方中转域名；生图服务支持自定义 baseUrl、model 与 mode（auto/images/chat），保留加密存储、空 apiKey 断开与不重填密钥更新参数。
- AgentAiProvider 可选 visionModelName 仅在 supportsVision=true 且附带图片输入时生效，留空回退 modelName。
- Worker 分为 fast（mail/inquiry.*/crm.*）与 heavy（site.agent/site.build/site.deploy/catalog.*）双车道并发，默认各 2，保留租约、owner、fencingToken 与站点活动锁。
- GET /api/v1/sites/:id/agent-runs/stream 为鉴权 SSE，必须保持组织隔离并在循环内复查会话与当前成员状态，撤销后立即断开。

## S25 旗舰级官网设计引擎与多语种
- 见 docs/design/S25-旗舰官网引擎与多语种.md。站点支持 en/es/fr/de/ja/ar/ru/zh 8 种语言（ar 自动 dir="rtl"），静态模板与 inquiry.js 动态文案统一由 storefront-i18n.service.ts 本地化；非英语站点保留全部数值/认证/邮箱/链接事实门禁。
- 新增 gallery/metrics/certifications/showcase 四类白名单区块；metrics 与 certifications 为强证据区块，必须引用匹配的当前 confirmed 事实，渲染器同步过滤无依据条目。
- composition 可选扩展 obsidian/ivory/ocean/brand 配色、luxury/geometric 字体及 surface/headerStyle/radius，继续禁用模型 HTML/CSS/JS；brandChannels 仅由管理员配置并严格校验协议与域名，不接受 AI 编造联系方式。

## S26 分屏可视化编辑与精简审批流
- 见 docs/design/S26-可视化编辑与审批流.md。POST /api/v1/pages/:id/preview-draft 在内存中校验并渲染未保存草稿，不修改数据库状态或页面审批，iframe 仍仅加载 trustedPreview 打包样式。
- saveSite 仅在结构性字段（name/templateId/targetMarkets/language/productIds/businessBrief/buyerProfile）变化时清空 confirmedPlanHash 与 designDirection；仅修改 brandChannels/brandColor/logoId 时保留。
- POST /api/v1/facts/batch-confirm 与 POST /api/v1/sites/:id/pages/batch-approve 仅限管理员，逐条执行原修订锁、审计与完整 validatePage 事实/组合门禁，禁止绕过门禁。

## S27 管理台前端架构与设计系统
- 见 docs/design/S27-前端架构与设计系统.md。工作台各功能页面保持 React.lazy 路由懒加载与 vite manualChunks 分包，避免重新引入 >500 kB 单体主包。
- 页面草稿变更对比由纯函数 web/src/page-diff.ts 计算并保持单元测试覆盖；采购缺口就地补充仅创建 candidate 事实，不绕过管理员确认门禁。

## S28 外贸增长运营、多渠道发布与对象存储
- 见 docs/design/S28-外贸增长发布与存储.md。GA4/GTM/Meta Pixel 仅通过静态属性传递并在 inquiry.js 中严格遵守访客 optional Cookie 同意后加载，禁止静默预载或在预览页加载；301/302 重定向规则须经路径白名单校验后输出 public/_redirects；自定义 OG 图片受本组织资产与 removeAsset 引用保护。
- 访客询盘自动确认邮件运行于 inquiry.autoreply（fast 车道），仅发送管理员模板与 receiptId，禁止回显访客原始留言，保留 attemptedAt 防重与未知 SMTP 停重发机制；GET /api/v1/inquiries/summary 保持组织隔离且仅输出脱敏来源标签。
- 部署 Webhook（POST /api/v1/site-versions/:id/webhook）仅限管理员触发已通过 validVersion 门禁的版本，目标 URL 须通过 publicUrl() SSRF 校验并禁用重定向，可选加密密钥以 HMAC-SHA256 签名。
- S3/R2 对象存储通过零外部依赖的 object-storage.service.ts（AWS SigV4）适配，STORAGE_DRIVER 默认 local 保持向后兼容，s3 模式严格按 ${prefix}/${organizationId}/${key} 隔离并保留 storage_bytes 计量。

## S29 暗黑旗舰 UI 设计系统
- 见 docs/design/S29-暗黑旗舰UI设计系统.md。web/src/obsidian-studio.css 与 web/src/ui/design-system.css 构建 Velvet Obsidian Luxury Visual Studio（默认暗黑绒面黑曜石 `data-theme="dark"` + 紫晶微光 + 本地建筑/山脊背景资源 `web/public/assets/studio/`，无外部运行依赖；支持顶栏/登录页一键切换浅色模式，偏好存 localStorage 的 `globalsite_studio_theme`，不存任何凭证）；严守 style-src 'self' CSP，零内联样式；预览 iframe 保持中性画布以还原独立站真实视觉。

## S30–S31 外贸视觉策略工作室产品级重构
- 见 docs/design/S30-外贸工作台产品重构.md。web/src/ui/design-system.css 在 web/src/main.tsx 中于 obsidian-studio.css 之后确定性加载，禁止在特性 TSX 中懒加载 CSS 破坏层叠顺序。
- 侧栏以当前站点为中心：视觉策略、结构蓝图、页面精修分别进入该站点的 guide / planning / 最近页面；站点 id 与页面 id 只放 sessionStorage，不存凭证。蓝图（视觉组织树 + 子页标签 + 区块检视器）和实时预览只使用规划节点、页面区块与 `GET /pages/:id/preview`（页面精修支持 `POST /pages/:id/preview-draft` 并回退 `GET /pages/:id/preview`）。页面精修为 AI 建议+图层树 / 居中实时画布 / 右侧属性检查器三栏加底栏同站切页；产品资产库为三栏 16:10 视觉网格+胶片预览器；品牌知识事实库为维度切换+高密度双列 Bento+来源数据表+环形可信度仪。AI 同意、结构、事实、审批门禁与严格 CSP 保持不变。

## S32 多风格旗舰独立站渲染引擎
- 见 docs/design/S32-旗舰独立站渲染引擎.md。本地打包 SIL OFL 1.1 字体（Cormorant Garamond / Plus Jakarta Sans / Space Grotesk / JetBrains Mono）至 `server/builder/fonts/` 与 `web/public/assets/fonts/` 并附 `OFL-LICENSES.txt`，零外部 CDN 依赖；`server/builder/composition.css` 提供 9 套 WCAG AA 配色（含真暗黑 `obsidian`）与 5 种字体轴、4 种首屏构图及无遮挡 Cookie/询价栏协同布局。保持严格 CSP、S23 `fit-contain` 裁切语义、所有事实与审批门禁及 Lighthouse 性能/SEO >= 90。

## S33 Agent 质量、模块化重构与一键出站
- 见 docs/design/S33-优化说明.md。`server/src/services/agents/**` 与 `agent-json.service.ts` 启用 `@typescript-eslint/no-explicit-any: error`，`site-agents.service.ts` 保留对外聚合导出不变。
- `AgentAiProvider` 可选 `outputMode`（默认 `json_object`；启用 `json_schema` 经 `toStrictOpenAiJsonSchema()` 转为严格子集，上游 400 自动回退 `json_object` 一次且不重复计费）、`taskModels` 与 `temperatureByTask`（留空不传 `temperature`，兼容推理模型）。`parseAgentJsonDetailed` 与 `agentDto.diagnostics` 只记录枚举/计数诊断，不落盘模型原文或密钥。
- 新 B2B 首页内容区块硬上限 9 个（建议 5–8 个，避免冗长滚动页），`brand-site.md` 与 `image-studio.service.ts` 对齐 S32 配色/构图/`fit-cover`/暗亮光影规则。`/sites/new` 一键快速规划仅串联既有受限接口并需显式 AI 同意，绝不放松事实确认、地图确认或页面审批门禁。`web/src/sites.tsx` 拆分为 `web/src/sites/**` 子模块，保持现有路由导出与 CSS 精简。

## S35 旗舰风格包
- 见 docs/design/S35-旗舰风格包接入方案.md。`composition.pack` 为可选白名单轴（当前仅 `precision`），body 追加 `pack-precision`；未设置时 HTML 与 `site.css` 字节不变（构建仅在页面选用时追加 `server/builder/pack-precision.css`）。风格包 CSS 全部限定在 `.pack-precision` 下，尊重区块 `fit-contain`/`focus-*` 意图，字体本地打包（Barlow Condensed / Barlow / Source Serif 4，OFL，来源见 `fonts/SOURCE-precision.json`）。`brand-site.md` 受 17000 字节上限约束，修改前先核对体积。
- precision 的完整布局依赖 buyerProfile。验收在实际构建产物上检查本地字体和 768–1050px 折叠菜单的键盘操作。合成质量用例通过后，真实站点仍按 S23 流程选用方案、确认试点截图并批准页面。
- 英文设计 FAQ 修复只重排原句、补充完整匹配的当前确认事实引用，或在版式仍满足门禁时删除无效条目。原任务重试先复检无未结计费操作的已保存候选，再按原有用量和重试规则处理剩余单元。
- S35 收尾与阶段 B/B2/C/D：演示数据（FactSheet `status: candidate` 且 `source.kind: ai-suggested`）只在站点 `demoMode` 开启时可用于 Agent 快照与预览校验，保留真实候选状态；含演示数据的页面不得批准（`DEMO_FACTS_UNCONFIRMED`）、构建或发布（`SITE_NOT_READY` / `VERSION_FACTS_CHANGED`），任何改动都不能放宽这些门禁。AI 建议事实只能由受计费保护的 `catalog.suggest` 任务写入，值逐字来自模型输出并按 originKey 去重，不建议认证。
- AI 建议事实沿用受限 JSON 解析并逐条校验，数字只转为字符串。失败诊断只保留 `truncated`、`non_json`、`shape` 枚举，不对外返回或记录模型原文。
- AI 自动配图默认关闭（站点 `autoImages` + 组织 images 服务），每页上限 `AUTO_IMAGE_HOME_MAX`（默认 6）/ `AUTO_IMAGE_DETAIL_MAX`（默认 3），只填缺图、不覆盖已有图片；在 site.agent 单元内先持久化资产 ID 再使用，按 run+槽位固定计费操作号，未配置/额度不足/失败只记固定事件码不使任务失败。生成图与 AI logo 均为 `generatedConcept`，前台标注示意图，不能作为事实证据；AI logo 必须提示核对拼写，确定性 SVG 字标始终作为兜底。
- 图片服务 URL 返回只接受公网 HTTPS（`publicUrl`、禁重定向、限时限量），参数不受支持时只允许同一预留降级重试一次。密钥只经组织 AI 图片设置加密保存，禁止写入代码、环境文件、测试或文档。
- `server/agent-skills/brand-site.md` 上限 17000 字节，当前约 14452 字节；新增规则前先核对体积并保持 ≥ 2000 字节余量，精简时不得删除约束含义或测试依赖短语。质量基线评分只有在视觉模型实际收到截图时才可标注为视觉评分，否则必须标注“结构评分”。
- S35 验收修复：数字被抠掉的残缺句（`copy-integrity.ts`）在渲染与草稿修复中整句删除，绝不输出半截词；产品卡参数格跳过占位/采购备注与重复型号行；审查按隔离浏览器实际加载的图片判断可用性，示意图计入有图并单独标注；收尾 cta 紧邻询盘区且同指向 `#inquiry` 时不重复渲染；AI Logo 四周保留 10% 透明安全边距。详见 S35 文档“验收问题修复”。
- S35 规格表：产品卡参数格只取每行第一个值列；详情页规格表、comparison 与 catalogue 表按 `publicTable()` 去掉采购备注列（标题含 note/remark/guidance/buyer/purchas/planning/how to/tip，或整列都是备注）、备注单元格留空、详情页去掉与本页产品标题重复的 Model/Name 行；无真实值时进入“信息待确认”汇总，不输出空表。对所有站生效，旧站重新构建后 HTML 会变。
- S35 未知用量（取代 S3/S4/S22/J1 中“未知结果保留预留、暂停、不重复调用”的规定）：调用结果未知（超时、网络、响应过大、缺少或超出用量、解析、保存中断、上次中断）时只记录固定原因码，由平台自动吸收：释放客户预留（不扣客户额度）并在 UsageRecord 标记 `absorbed`/`unknownReason` 供平台按服务商账单核对；任务在三次尝试内用新 operationId 自动重试。每组织每月自动吸收上限 `AI_UNKNOWN_ABSORB_LIMIT`（默认 5），超限才暂停，用户重试时同样吸收。客户不承担未知用量，也不接触 Token：web 前端不显示 Token 字样或数量（API 字段保持不变）。已保存结果（pendingResult）仍按已知用量结算，不重复付费请求。整页任务等待 `AI_FULL_PAGE_TIMEOUT_MS`（默认 240000，120000–600000）。
- S35 整站审查修复（见 S35 文档"整站审查问题修复"）：产品名、站点名、计划标题中的型号（如 VB-2G、VG-83）经 `validatePage` 的 `identifiers` 视为标识符，不做数字门禁；纯数字、带单位数字和其他代码照旧需要事实，版本门禁用快照内名称。生成修复链 `repairGeneratedPage` 只补引用、删除硬塞值或无依据内容，不写新声明。FAQ 直接回答 30–80 词且同块禁止重复答案（`FAQ_DUPLICATE_ANSWER`）；samples 小节只接受 sample 类事实；审核措辞检查覆盖有 composition 的页面。pack 页合并短采购条款、去掉同名 cta 与重复规格表。`brand-site.md` 当前 14850 字节。

- S35 修复上线前已批准且批准散列仍匹配的页面、旧冻结版本沿用原文案规则。新审批在当前规则下通过后写入校验版本并随构建冻结。旧版仍校验当前事实状态、来源修订和审批散列。仅因重复而报错的 FAQ 保留给 Agent 重写，强证据区块保留字面依据校验。
- S35 单页生成与改进仅在可选配图阶段保留原图文版式，最终校验和截图前复用设计提案的缺图回退，已有图片和事实门禁照常执行。

## S36 平台统一 AI 服务与套餐额度
- 见 docs/design/S36-平台统一AI服务与套餐额度.md（含“已决定”与“实施记录”）。正式环境 AI 文本与图片服务由平台提供：完整的 `PLATFORM_AI_*` / `PLATFORM_IMAGE_*` 优先；否则仅非生产或 `ALLOW_ORG_AI_KEYS=true`（默认 false，本期不对客户开放）回退组织加密配置；否则视为未配置。所有调用点必须经 `server/src/services/ai-provider-resolve.ts` 取服务商与密钥，禁止再直接读取 `AgentAiProvider` 发起付费调用。本条取代 S3/S6/S35 中“AI 仅用组织配置模型”“密钥只经组织设置保存”的规定。
- 计费仍按当前组织套餐 `reserve/settle`，operationId 规则、S35 未知用量自动吸收、事实/审批/发布门禁与租户隔离不得因平台托管放宽。平台地址仍经 `aiBase()`/`aiFetch()` 的 SSRF 与 `AI_ALLOWED_HOSTS` 校验。
- 平台密钥只通过环境变量或密钥管理注入，不入库、不进日志、错误、代码、测试、文档与聊天；配置问题只记录变量名。托管时 AI 设置读取接口只返回 `{ managed, enabled, configured }`，保存/测试返回 `409 PLATFORM_MANAGED`；平台模型名不写入 Agent 记录。
- 客户界面不暴露模型名、服务商、地址、密钥和 Token：AI 额度显示百分比，图片显示“已用 N / 上限”，并提供重置日期、80% 提醒与“升级套餐”入口（`PLATFORM_UPGRADE_URL` 仅 https/mailto）。
- 跨组织运营统计只能走 `npm run ops:usage`（`server/src/scripts/ops-usage.ts`）：组织列表用既有 identity 上下文，其余逐个组织在 `runWithTenant` 中只读查询，不新增绕过、不写入、不执行迁移；不得为此新增跨租户 Web 后台或业务接口。

## S37 交付与维护约束
- 见 `docs/design/S37-未完成开发交接.md` 第 7 节与 `docs/design/S37-风格与标杆参照库.md`。
- 演示模式（`site.demoMode === true`）下所有 `status === "candidate"` 事实（手动录入与 AI 建议）均可引用并满足 readiness 演示缺口，但审批仍被 `409 DEMO_FACTS_UNCONFIRMED` 拦截，`canPublish` 与发布门禁始终只认 `confirmed`（`allowDemoFacts: false`）。
- 风格包规则模块化存放于 `server/agent-skills/packs/{precision,atelier,monolith,flagship}.md`，按 `composition.pack` 白名单经 `site-skill-profile.ts` 加载，保持 `brand-site.md` 远低于 15000 字节测试上限；新增风格包须同步覆盖非拉丁字体回退、RTL、375px 移动端零溢出与 `test:quality`。兜底品牌字标（`brand-mark.service.ts`）禁止使用 `textLength`/`lengthAdjust` 拉伸字形或在窄框内硬塞缩写字母，且 `markStyle` 不得按 `pack` 分叉以维持 S35 既有风格包字节不变性。
- 询盘垃圾识别与测试连接路径统一接入 S35 `absorbUnknownUsage`，隐私模板须保留平台托管 AI 脱敏处理说明（zh/en）；长任务流式读取（`AI_STREAM_LONG_TASKS`）、审查抽样（`REVIEW_SAMPLE_THRESHOLD`）与自动配图受限并发（`AUTO_IMAGE_CONCURRENCY`）必须保留原 `operationId`、租约围栏与 `reserve/settle` 语义。
- 非英文页面（全部 8 种语言）与英文页面共用内部审核措辞、FAQ 直接回答与截断型号保护；`BuyerReadiness.enrichmentGaps` 仅作为资料补全引导，不改变发布门禁。
- 运维基础：Worker 异常须经 `error-monitor.service.ts` 脱敏上报（仅事件码/任务类型/原因码，严禁敏感数据），任务与 AI 指标经 `metrics.service.ts` 记录；MongoDB 与持久卷备份/演练使用 `scripts/ops/backup.mjs` 与 `scripts/ops/restore.mjs`（首次启动 `db.ts` 登记 `s35-s36-v1` 迁移账本）。

## S38 全屏拍板画布与咖啡设备样站
- 见 docs/design/S38-全屏拍板画布与咖啡设备样站.md。私有画布、Worker 截图及公开构建共用可信渲染；iframe 只许 allow-same-origin，不加脚本、表单、外链导航或内联样式。预览不改数据库；局部补丁只写允许节点与同组织资产，保存继续使用页面修订号与审批撤回。
- 单字段 AI 候选绑定当前站点、页面、事实修订、操作者、同意及幂等键。应用候选和快捷修复只改可撤销草稿。胶囊解析使用独立同意契约，图片提取需要视觉能力。买家就绪度采用确定性结构评分，临时草稿只读重算，截图审查仅匹配当前保存稿及冻结快照。
- 三套主题由站点选定并进入构建冻结，改主题撤旧批准/接受但保留文案和结构。coffee-home-v1 只在显式启用的英文首页 Agent 生效，类型/证据/内容深度/CTA 门禁不得放松，规格按相同型号和事实修订精确渲染。
- 画布 chrome（编辑弹层、胶囊、红点）只允许带类 div/span，不得使用会被店铺 CSS 元素选择器命中的语义元素（header/footer/section）；frame.css 防御规则保持 `.gs-canvas-preview` 前缀。入队任何 Agent 任务必须带 `Idempotency-Key`（含画布审查）。示意图角标在图文混排卡片上锚图片边缘，不得与正文相交；e2e 保持弹层计算样式、审查入队 202 与角标-文本不相交断言。
- 合成样站及事实的 demoOnly 永远不可经业务接口移除、不可确认/构建/发布、不可启用真实询盘。示意图库不是工厂/型号或认证证据，保留逐图授权记录，参考 SVG 不得冒用官方标识。只通过 `scripts/ops/s38-isolated.mjs` 的独立 Compose/镜像/卷验证与导入，不触碰现有 globalsite/CRM 数据，不用真实服务密钥。

## S39 SOHO 店面与整站流水线（提案；S39a 第一步已实施）
- 见 `docs/design/S39-SOHO店面与整站流水线提案.md`。定位转变：店面（画布）为默认界面，工作室降级为"资料与设置"仓库，能力与权限零删减。实施时约束：先更新 `foundation.openapi.yaml`；空态画布不渲染空 iframe，三步丝带（交底料→出方案→拍板上线）只用真实状态；倒料抽屉复用 S3/S18/S38/J1 既有端点（旧站 `/website-reads` 与参考站 `referenceUrls` 不混用，视觉能力经 `extraction-capabilities` 动态探测）；整站流水线只产出可信画布预览与审查报告，不得提前触发或放宽 `site.build`/demoMode 门禁，S23 试点门禁默认两段式保留（或经 §9 显式授权修订），单站仍串行执行并复查发起人 Membership；检查单与倒料确认保持 `admin` 限定与 S26 修订锁；文案 zh/en 同步且遵守 S36 托管约束（无 Token/服务商/模型名）。
- 已实施（S39a 第一步）：`web/src/canvas/opening.ts` 丝带状态纯函数 + `OpeningScene` 开张场景（`pages.length===0` 时不渲染空 iframe）+ `IntakeDrawer` 四通道倒料（图片 `POST /assets`、Excel `POST /products/imports`、PDF 资产+`/facts/extractions` 显式同意、旧站 `POST /website-reads`），零新增采集通道；隔离栈 `s38-isolated.mjs` 默认规格过滤器为 `s3[89]-`。
- benchmark→skill 管线（S39c）严格区分自动静态采集（沿用 S8–S11/S23 单任务最多 3 站、robots/固定 IPv4/无脚本/无 Cookie，不存原文）与人工离线视觉归类，禁止对外部竞品站运行脚本或 Lighthouse；`brand-site.md` 保持 ≤15000 字节不新增内容，新规则写入 `packs/*.md`（每包 ≤4000 字节）并过 375/RTL/非拉丁与 `test:quality` 回归。S39c V0.1 工业制造 10 站离线标杆库（`docs/benchmarks/v0.1-industrial/`、`scripts/benchmark-analyze.mjs`）、`precision.md` 升级与 `flagship` 旗舰渲染包（`pack-flagship.css` + `packs/flagship.md`）已落地；整站流水线编排（S39b）未实施，开放问题见提案第 9 节。

## S40 产品官网入口
- 见 `docs/design/S40-产品官网入口.md`。`/` 为无需登录的公开产品首页，原工作台总览迁至 `/workspace`；`/sites/new` 与 `/sites/:id/canvas` 保持原会话、成员、组织与角色鉴权，未指定目标的登录默认进入 `/workspace`。公开首页不读取组织业务数据，不自动触发 AI，不改变事实、审批、构建与发布门禁。
- 首页 zh/en 同步；`product-home.css` 仅由 `main.tsx` 全局确定性导入，页面规则限定 `.product-home` / `.ph-*` 命名空间，保留严格 CSP 与键盘导航，不污染工作台和预览 iframe。图片和字体本地分发，无外部运行依赖；新增首页没有 API、软件依赖或配置项变化。
- 地球网站主视觉与行业卡片为内置生图工具制作的概念示意，来源和完整提示词见 S40 文档，不得转作客户、工厂、认证、产能或规格证据；不得照搬参考图中未经证实的价格、免费套餐、客户数量或增长承诺。入口与前端改动须验证匿名访问、登录目标恢复及 375/390/768/1440 布局，并运行隔离 Compose e2e。

## S41 真实站点展示与统一产品色调
- 见 `docs/design/S41-真实站点展示与统一产品色调.md`。首页展示用户指定的 Genesis Bags、IronHue、Velaturo 真实浏览器截图，素材本地分发并记录来源；不得用 AI 重绘截图文字，不实时嵌入外站或把展示素材当商业事实，不宣称网站由本产品生成。
- S41 原采用深蓝与电蓝；后台和画布操作界面的色调及布局已由 S42 的炭黑方案取代，产品首页仍保留深蓝品牌视觉。保留暗/浅色偏好、双语、严格 CSP 与语义状态色。
- iframe 内产品编辑浮层只同步独立 `data-canvas-chrome-theme`；站点本身的主题、正文、构建和历史版本保持独立。验收须观察实际颜色与对比度，检查 375/390/768/1440，不能只看无溢出。

## S42 中性炭黑后台与画布工作空间
- 见 `docs/design/S42-炭黑后台与画布工作空间.md`。用户确认样稿后，后台默认采用炭黑/深灰层级，蓝色集中于主操作、焦点与选中细标记；保留中性浅色模式与原偏好键，不恢复大面积浅蓝底、发光球体、装饰背景或中英文重复导航。
- 站点工作台由真实规划页面列表、当前草稿预览与受限 Agent 面板组成；没有草稿时显示真实空态。页面精修使用页面/图层左栏、真实预览、属性/Agent右栏，并提供侧栏折叠与窄屏区域切换。权限过滤、显式AI同意、保存修订、事实与审批发布门禁保持原接口行为。
- `charcoal-workspace.css` 与 `page-editor-layout.css` 在 main.tsx 最后确定性导入。设备预览仅通过受控 CSS 缩放固定1440/768/390视口，验收实际 iframe 宽度、缩放和窄屏返回；产品操作层主题不能覆盖 iframe 站点正文。全屏画布仍保持1:1，触屏窄屏使用两行工具栏和44px目标。

## S43 SOHO 上手与后台界面整改
- 见 `docs/design/S43-SOHO上手与后台界面整改.md`。全站工作区使用同一 Studio 外壳：站点路由以 56px 图标轨 + 真实页面树 + 中央任务区 + 属性/助手区组织，资料库、生成记录与账户路由使用五项全局任务导航和横向设置导航；页面编辑沿用同一顶栏与页面树。原有步骤、同意、审批、预览和发布入口仍走原路由，不新增重复入口。
- 图片文件采用文件区与详情，资料采用筛选和可核对清单；不得恢复假在线、无依据的可信度评语、重复数据卡片和装饰预览。资料类型的显示名称不改变原 API type 值，保留历史和自定义兼容。选产品不等于资料确认，设计未选定不算完成，生成预览不等于上线。
- `studio-benchmark.css` 在共享主题、炭黑工作空间、编辑器布局与 `soho-workspace.css` 后确定性导入；它只控制工作区外壳、密度与响应式，按钮语义仍在共享主题维护。工作室强调色只使用 `--ui-accent-grad`/`--ui-accent-bright`，`--ui-accent` 继续表示可承载白字的填充色；禁止用浅色强调值填充主按钮。深浅主题须检查默认、hover/focus、选中及禁用。AI 同意、权限、修订、事实/页面审批与发布门禁不变，公开首页与预览 iframe 保持独立。

## macOS Native Desktop 工作区 UI 层
- `web/src/ui/macos-desktop.css` 在 `web/src/main.tsx` 末尾确定性导入，默认浅色中性桌面画布（`#F2F2F4`）+ 纯白浮动工作区与检查器（`#FFFFFF`、`1px` 细边框、`8–14px` 圆角），完整保留 `data-theme="dark"` 原生深色模式、双语、严格 CSP（无内联样式）、`.product-home` 公开首页与预览 iframe 隔离。
- `workspace-frame.tsx` 统一为单一可折叠左侧栏（`216px` ↔ `58px`，进入 `/pages/:id` 自动折叠），`/assets`、`/products`、`/facts`、`/sites/:id`、`/sites/:id/publishing`、`/pages/:id` 与 `/agent` 采用两栏或三栏浮动 Sheet 布局；`publishing.tsx` 的上线体检翻译统一兜底 `siteMessages`；全局表单控件保持纯白底与统一高度。所有角色权限、显式 AI 同意、事实确认、页面审批与发布门禁保持不变。

## S44 单侧栏导航与建站门禁清单
- 见 `docs/design/S44-单侧栏导航与门禁清单.md`。站点内 12 个目的地只在 `web/src/sites/site-nav.ts` 声明，侧栏按「建站 / 站点运维」两组渲染；站点工具栏只保留站点名、当前分区标签（`.mac-toolbar-section`，文案取自同一列表）与一个 ghost 预览入口。禁止在工具栏重新加入分区控件、动作按钮组或把设置/质检/访谈塞回「更多」弹层；深链继续用 `?tab=`，`/pages/:id` 高亮「编辑页面」。
- 建站向导的进度是与 API 门禁一一对应的清单（资料 / 结构 / 设计 / 试点两页 / 试点截图 / 余页生成 / 逐页批准 / 发布前检查 / 上线），只由真实状态推导，未确认结构与未批准页面不得显示为完成；`.guide-next` 的单一主按钮语义保留。
- 站点设置页为用途卡片 + 右侧粘性状态栏（真实产品/页面/批准/已确认资料计数、发布前检查阻断项、待确认资料入口、唯一下一步）；禁止恢复单列拉满字段、全宽保存条或无来源的评分类数字。CSS 追加在 `web/src/ui/macos-desktop.css` 末尾，保持确定性导入顺序与严格 CSP。
