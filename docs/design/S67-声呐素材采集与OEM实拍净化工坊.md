# S67 声呐多源素材采集与零涂抹 OEM 实拍净化工坊实施与验收记录

> 实施周期：2026-12-24（PR #110 S67-A + PR #111 S67-B + PR #112 中转站 JSON 协议兼容）
> 逻辑参考来源：`E:\D77\International Trade\社媒素材中心\BrandFlow_Studio\app\{crawler_engine.py, photo_retouch.py}`（Node/TS 重写，接入 GlobalSite 多租户存储、固定公网 IPv4 SSRF 防护与 S36 原子计费）

## 1. 架构与交付总览

### 1.1 S67-A 多源素材声呐采集与四级过滤门禁
- **契约与模型**：`docs/api/foundation.openapi.yaml` 扩展 `Asset` 元数据（`md5`、`dhash`、`sourceKind`、`sourceDomain`、`purifyStatus`、`purifyMode`、`sourceAssetId`），新增 `AssetHarvestJob` 租户隔离模型与 `POST /assets/harvest`、`GET /assets/harvest-jobs`、`GET /assets/harvest-jobs/{id}`。
- **Node/TS 声呐引擎（`server/src/services/asset-harvest.service.ts`）**：
  - 支持三大公开采集源：`shopify`（任意公开 Shopify 站 `/products.json?limit=250&page=1`，按全词→部分词排序、每款取前 3 张高清原图）、`web_search`（DuckDuckGo `vqd` + `i.js` 高清图检索）、`direct_url`（批量图片直链，且遇到 Shopify 商品页 `/products/<handle>` 时自动探测 `.json` 抽图）。
  - **四级清洗与去重门禁**：体积 `>= 18KB` → MD5 精确去重 → 分辨率 `w >= minWidth`（默认 1000px，直链可调至 600px）且 `h >= 450px` 与长宽比 `<= 2.6` 防条幅 → 纯 `sharp` 64-bit 感知 `dHash`（汉明距离 `<= 5` 判重），统一转 JPEG `quality=93` 经 `store()` 落盘并计入 `storage_bytes`，自动标记 `purifyStatus: "raw"`；可选自动绑定并追加至目标 `Product.assetIds`。
  - **安全底线**：所有出站请求（含最多 3 跳重定向）全部经 `safePublicHarvestUrl` + DNS 全量公网 IPv4 解析校验 + 固定 IPv4 连接（禁止私网、回环、链路本地、元数据 IP、内网后缀、账号密码与非默认端口，无 Cookie/代理，严格 16s 超时与字节上限）。
  - **异步调度与前端工作台**：挂载至 Worker 重车道 `catalog.harvest`（保留 `authorizeActor` + `fenceTask` + 租户上下文）；知识库抽屉新增 `SpatialHarvestPanel.tsx`（中英双语、零内联样式、四步实时遥测与统计卡）及卡片 `待去标 (RAW)` / `已净化 (OEM)` 状态徽章。

### 1.2 S67-B 通用零涂抹四合一 OEM 净化工坊、视频抽帧与 Bespoke 自动配图
- **契约与端点**：新增 `POST /assets/{id}/oem-purify` 与 `POST /assets/batch-purify`（单次最多 8 张），要求 `editor`/`admin` 角色、显式 `consent: true`、`Idempotency-Key` UUID 头及 S36 原子 `reserve("images", 1)` / `settle`。
- **跨行业通用四合一模式（`server/src/services/image-studio.service.ts`）**：
  1. `auto_blank_oem`：1:1 保真主体几何与真实工业微纹理，彻底擦除所有第三方品牌名/标志/水印，输出纯净无标 OEM 实拍；
  2. `auto_your_brand`：在原品牌区域无缝替换 `YOUR LOGO` 或自定义客户标识；
  3. `documentary_hd`：反 AI 塑料感单反级去模糊纪实超清复刻（适配车间糊图与视频抽帧）；
  4. `studio_restyle`：无标净化 + 棚拍场景/灯光氛围（`lightingMood`）保真换景。
  - 输出均标记 `generatedConcept: false`、`sourceKind: "oem_purified"`、`purifyStatus: "purified"`，支持勾选 `replaceOnProduct: true` 原地替换产品上的原始 `RAW` 图。
  - 同时兼容标准 OpenAI multipart `/images/edits`、中转站 JSON `{ images: [{ image_url }] }` `/images/edits`（PR #112）以及多模态 `/chat/completions` 回退。
- **工厂视频 12 帧胶片抽帧器（`web/src/spatial/SpatialVideoFramesModal.tsx`）**：浏览器本地 `<video>` + `<canvas>` 毫秒级抽 12 帧高清静态图，勾选清晰帧直传 `POST /assets`（`sourceKind: "video_frame"` + `purifyStatus: "raw"`），无缝衔接 `documentary_hd` 超清无标复刻。
- **Bespoke 自动配图与灯光氛围持久化**：`bespokeDesignSystemSchema` 持久化 `lightingMood`；`ensureBespokeAutoImages` 在 `renderMode: "bespoke"` 且开启 `autoImages` 且产品缺实拍图时，按站点 `lightingMood` 幂等生成高定摄影供页面直接引用（已有实拍/净化图时跳过不额外扣费）。

## 2. 自动化测试与 5199 线上实测记录

### 2.1 自动化回归（全绿）
- `npm run typecheck`、`npm run lint`、`npm run build`：全部 0 错误。
- `server/tests/s67a-asset-harvest.test.ts`：覆盖 64-bit dHash 相似/异图判定、9 类 SSRF 攻击拦截、四级过滤（`<18KB` / 低分辨率 / 极端条幅 / dHash 相似去重）、OpenAPI 契约断言、产品自动绑定、viewer `403` 与跨租户 `404`。
- `server/tests/s67b-oem-purify.test.ts`：覆盖 4 模式零单一行业词泄漏、`bespokeDesignSystem.lightingMood` 持久化、单图/批量净化、产品原图原地替换、JSON `/images/edits` 回退、同意/RBAC/跨租户门禁。
- 联合回归：`S51 + S66-A/B/C/D + S67-A + S67-B` 共 **38/38** 通过。

### 2.2 本地 5199 实弹验收与诚实诊断
- **线上 Shopify 声呐采图**：为新建重工业租户 `Valkyrie Foundry` 的 3 款产品实时抓取公开标杆站（`americanbarbell.com`、`repfitness.com`），共扫描 `560` 款商品、黑名单拦截 `177` 款、画质/去重筛除 `7` 张，成功入库 **9 张 `>=1000px` 高清原图**并自动绑定至对应产品；Playwright 实拍知识库抽屉确认 9 个 `待去标` 徽章、「一键批量去标 (8)」横幅、声呐采集面板与四合一 OEM 净化工坊 UI 全部正常呈现。
- **上游图像服务余额诊断（如实记录）**：在 `5199` 实测 `POST /api/v1/assets/:id/oem-purify` 时，上游配置的中转站返回 `403 INSUFFICIENT_BALANCE`（账户余额耗尽），GlobalSite 正确返回 `502 IMAGE_REQUEST_FAILED` 并经 `settle("images", operation, 0)` 释放额度零误扣；补充中转站余额后即可直接跑通线上批量去标净化。
