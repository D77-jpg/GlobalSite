# V0.1 工业制造 B2B 标杆拆解标准（说人话版）

> 对应 S39c（benchmark→skill 管线）V0.1 首发试点。
> 原则：**只提炼结构、数字、枚举和规律，绝不抄录竞品文案原文、图片或商业声明；绝不把爬虫接入线上租户 Worker。**

## 1. 每个站固定看哪 5 个页面

1. **首页（`home`）**：3 秒内说清卖什么、给谁用、凭什么信你、下一步点哪里。
2. **产品/工艺列表页（`plp`）**：多型号/多工艺怎么分类、怎么筛选、怎么让买家 3 次点击内找到自己要的。
3. **产品/工艺详情页（`pdp`）**：参数表怎么摆、公差/材质/选配怎么写、技术资料怎么下载、询盘按钮放哪。
4. **工厂/能力/关于页（`aboutFactory`）**：如何用真实车间、设备、质检流程和认证建立信任，而不是写空洞套话。
5. **询盘/报价页（`contactRfq`）**：必填字段有几个、支不支持传图纸/规格附件、有没有给出响应时间预期。

## 2. 怎么把外部标杆翻译成 GlobalSite 能直接执行的语言

所有拆解结果全部对齐 `server/src/validators/sites.validator.ts` 现有白名单，不另起炉灶：

- **页面积木（区块）**：`hero`、`metrics`、`category-grid`、`product-grid`、`features`、`split`、`specs`、`comparison`、`process`、`customization`、`evidence`、`certifications`、`case-study`、`gallery`、`downloads`、`faq`、`cta`、`showcase`、`text`、`inquiry`
- **视觉皮肤轴**：`typography`（字体）、`palette`（配色）、`navigation`（导航入口逻辑）、`productLayout`（产品排列）、`surface`（表面氛围）、`headerStyle`（顶栏）、`radius`（圆角）、`heroLayout`（首屏构图）

## 3. 反模式黑名单（就算 70% 网站都有，也坚决不学）

| 反模式代号 | 常见老土做法 | 为什么必须拉黑 |
|---|---|---|
| `hero-carousel-slider` | 首屏自动切换大轮播图 | 买家看不完、手机端卡顿、拉低首屏转化与 SEO |
| `generic-welcome-copy` | “Welcome to XXX, 20 years experience” | 毫无信息量，老外一眼判定低质模板站 |
| `excessive-page-length-over-9-sections` | 首页堆 10 个以上冗长区块 | 滚动疲劳，GlobalSite 首页硬上限 ≤ 9 块（推荐 5–8 块） |
| `long-rfq-form-over-6-required-fields` | 询盘表上来要填 8–12 个必填项 | 手机端直接劝退买家，必填项应控制在 3–5 个 |
| `missing-mobile-above-fold-cta` | 手机 390px 首屏看不到主行动按钮 | 移动端买家用拇指滑两屏才找到询盘入口，流失极高 |
| `blocking-popup-or-chat-overlay` | 一进站就弹全屏订阅或挡字客服球 | 遮挡首屏标题和产品，破坏专业工业信任感 |
| `heavy-video-hero-hurting-speed` | 首屏强制加载几十 MB 背景视频 | 拖垮移动加载速度（Lighthouse 跌破 90），且中小厂根本没有好视频 |
| `spec-hidden-behind-login-or-pdf-only` | 网页上零参数，非要注册或下载 PDF 才能看 | 既伤害 Google SEO，又让工程师直接关页面 |
| `repeated-identical-grid-sections` | 同一页面连续放两个长得一样的卡片网格 | 视觉单调、信息重复（如分类网格和产品网格展示同样几个产品） |

## 4. 中小厂 / SOHO “缺素材降级”三级标准

提炼出的每一套工业蓝图，都必须回答这三种客户怎么落地：

| 资料等级 | 客户手里有什么 | 网站骨架怎么变（绝不瞎编、绝不留空壳） |
|---|---|---|
| **L1 极简起手（SOHO / 新厂）** | 只有 3–5 张产品实拍 + 基础参数 + 无认证/无视频/无案例 | `hero`（简洁产品图或示意图）→ `product-grid`（带 2 个核心参数）→ `specs` / `comparison`（高密度参数对比）→ `process`（询盘到交付 4 步）→ `faq`（直答 MOQ/交期/包装）→ `inquiry`。**直接省略** `metrics`、`certifications`、`case-study`。 |
| **L2 标准工厂（最常见）** | 有产品图 + 若干车间/设备实拍 + ISO 认证 + 基础交期/MOQ | 在 L1 基础上开启 `metrics`（仅已确认数字）、`customization`（材质/公差/表面处理）、`certifications`（仅已确认证书）、`gallery`（3 张车间/质检细节图）。 |
| **L3 成熟出海品牌** | 资料齐全：多系列产品、应用案例、PDF 手册、海外服务网点 | 完整骨架（7–8 块）：增加 `features`（行业应用场景）、`case-study`（已确认客户成果）、`downloads`（规格书 PDF 下载），仍严守 ≤ 9 块上限。 |
