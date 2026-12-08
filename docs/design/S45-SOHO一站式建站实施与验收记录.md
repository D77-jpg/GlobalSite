# S45 SOHO 一站式建站实施与验收记录

> 完成日期：2026-12-08 · 对应计划：[S45-SOHO一站式建站任务计划-待评审.md](./S45-SOHO一站式建站任务计划-待评审.md)

## 1. 阶段交付总览（T0 → T4）

| 阶段 | 分支 / 交付内容 | 核心验证 |
| --- | --- | --- |
| **T0 · 稳定基线** | 拆分为 PR-A（PR #37 `11504e5`：S39c 渲染包 `flagship` 修复 + 高危依赖安全升级 `mongoose@8.24.12`、`react-router-dom@7.18.7`、`ws`/`minimatch` overrides）与 PR-B（PR #38 `e64a720`：macOS 宽屏工作区、`/assets` 菜单向下展开修复、S44 12 项导航收纳至「完整管理」、`AGENTS.md` 瘦身至 15.6KB、全量 E2E 壳层迁移） | `test:quality` 15/15、`s38-quality` 4/4（0 问题）、5188 隔离栈 24/24 E2E、GitHub CI 全绿合入 `main` |
| **T1 · 整站任务编排（`SitePipeline`）** | 契约先行更新 `docs/api/foundation.openapi.yaml`；新增独立租户集合 `SitePipeline`（部分唯一索引 `{organizationId, siteId}` where `active: true`，绝不占用 `AgentRun.active`）与迁移记录 `s45-site-pipeline-v1`；实现同事务 Outbox（`site.pipeline.advance`，fast lane）与 30s 按租户隔离只读 Reconciler；实现 `consentScope` 与重同意触发、0 产品/演示起步、试点 2 页 `pageKeys` 审查、两拍确认及双终点上线（`preview_export` / Cloudflare `build→deploy`）；SSE 流扩展 `event: pipeline` | `server/tests/s45-site-pipeline.test.ts` 6/6 全链路 OpenAPI 契约与状态机测试（含幂等/并发、Reconciler 恢复、`QUOTA_EXCEEDED`/`AI_USAGE_UNKNOWN` + S35 吸收、0 产品+演示门禁、Cloudflare RBAC、成员吊销、零悬空预留与零父任务计费） |
| **T2 · SOHO 一站式建站工作台** | 新增 `web/src/sites/workbench-state.ts`、`web/src/sites/SohoWorkbench.tsx`、`useSitePipeline` SSE 钩子及 `macos-desktop.css` 严格 CSP 样式；4 步进度丝带（准备资料 / 确认方案 / 看样稿 / 检查上线）、主区域按真实状态自动切换、右侧单动作检查器（含相对额度占比区间与同意范围）、移动端 375/390px 粘性继续栏、历史与详细进度默认折叠；保留既有旧站、单步 `AgentRun` 与 `/pages/:id` 深链兼容 | `web/tests/s45-workbench.test.ts` + `customer-copy.test.ts` + `s44-site-nav.test.ts`（29/29 通过）、主包 `73.21 kB < 500 kB` |
| **T3 · 行业方案与品牌工作室** | 修复 `queue.ts` + `prompts.ts` 在 `design` 阶段未传/未注入 `packs/*.md` 的盲区（新增 `recommendedDesignPacks` 映射 `technical-selection` → `flagship` vs `precision`、`configured-sourcing` → `base cobalt light` vs `precision`，冻结多包 hash 进 `AgentRun.inputSnapshot.skillProfile`）；补齐 `site-media.service.ts` `defaultLogoDesign` 的 `flagship` 分支（保持 `brand-mark.service.ts` 字节不变）；工作台与设计页均由 `strategy` + `rationale` + `composition` 确定性渲染方案说明卡（零新增 AI 调用），复用既有 `LogoStudio` | `server/tests/s45-t3-pack-injection.test.ts` 4/4 + `s39-benchmark-skill` + `storefront-flagship` + `s33-agent-quality`（15/15 通过） |
| **T4 · 检查、双终点上线与全链路验收** | 工作台集成整站多页/设备草稿预览、聚合可定位阻断项（含 `admin`/`editor` 角色提示与直达修复链接）、管理员批量批准与整站截图确认、双终点上线明确区分「构建预览就绪与 ZIP 导出」与「Cloudflare 确已上线」；新增端到端回归 `e2e/s45-workbench.spec.ts` 覆盖倒料抽屉、流水线发起/刷新恢复/取消、0 产品起步门禁、`editor` vs `admin` RBAC 矩阵及 375/390/768/1440px 零溢出检查；稳定 `e2e/s43-ui-consistency.spec.ts` 页面预览加载等待窗口 | 隔离 5188 栈全量 E2E、全量单测、`test:quality`、`s38-quality`、`npm audit --audit-level=high` 与 GitHub CI 全绿 |

## 2. 关键安全与架构不变量核对

- **零放宽门禁**：`SitePipeline` 全部复用既有 `confirmPlan`、`selectDesign`、`acceptQualityReview`、`reviewPage`、`preflight`、`queueBuild`、`queueDeployment`，不绕过 `PILOT_REVIEW_REQUIRED`、`DEMO_FACTS_UNCONFIRMED`、`DOMAIN_NOT_READY` 或管理员角色门禁。
- **计费与幂等**：`SitePipeline` 永不直接调用 `reserve()`/`settle()`；子任务全部通过确定性幂等键 `pipe-<pid>-<stage>-g<gen>` 入队，重启或 Reconciler 兜底不产生重复子任务与重复扣费。
- **租户隔离**：30s Reconciler 经受限 identity 集合 `Organization` 逐组织进入 `runWithTenant(orgId, ...)` 扫描 `SitePipeline`，未放宽 `tenant.plugin.ts` 任何约束。
- **客户文案与 CSP**：工作台仅展示相对额度占比区间，不出现模型名、服务商或 Token；全部新增样式使用外部样式表，零内联 `style`。

## 3. 未覆盖项与后续试点验证

- 真实平台大模型响应耗时基线（P50/P95）、真实 SMTP 邮件投递与真实 Cloudflare 自定义域名 DNS/HTTPS 线上发布需在授权试点环境单独验收。
- GlobalCRM 集成按 2026-12-08 决议保持暂缓，本次所有验证均基于 GlobalSite 独立栈与模拟服务。
