/** Count the visible checks only. Publication still depends on the server. */
export function publishCheckSummary(
  checks: readonly { ok: boolean | null }[],
  zh: boolean,
): string {
  if (!checks.length || checks.some((check) => check.ok === null)) {
    return zh ? "检查未完成" : "Incomplete";
  }
  const passed = checks.filter((check) => check.ok).length;
  return zh
    ? `${passed} / ${checks.length} 项通过`
    : `${passed} / ${checks.length} passed`;
}

export const publishingMessages = {
  loading: ["正在加载…", "Loading…"],
  noVersions: [
    "还没有可预览的网站。先检查上线条件，再生成网站；生成后仍需单独发布才会上线。",
    "No website preview yet. Check the launch requirements, then generate your website. Publishing is a separate step.",
  ],
  noDeployments: [
    "正式发布记录将显示在这里。",
    "Production deployments will appear here.",
  ],
  versionReady: ["版本就绪", "Version ready"],
  DEMO_ONLY: [
    "演示站点只能私有预览，不能构建或发布。",
    "Demo sites are private previews and cannot be built or published.",
  ],
  SITE_ARCHIVED: [
    "站点已归档，请先恢复站点。",
    "This site is archived. Restore it first.",
  ],
  AGENT_ACTIVE: [
    "有正在进行的 AI 任务，完成后再检查发布条件。",
    "An AI task is still running. Check launch requirements when it finishes.",
  ],
  TITLE_MISSING: [
    "页面缺少标题。",
    "A page is missing its title.",
  ],
  PUBLICATION_IN_PROGRESS: [
    "正在发布，请等待发布结果核对完成后再编辑。",
    "Publication is in progress. Wait for reconciliation before editing.",
  ],
  IMAGE_ALT_REQUIRED: [
    "请选择图片并填写图片说明。",
    "Choose an image and supply alternative text.",
  ],
  IDEMPOTENCY_CLOSED: [
    "该次操作已结束，请重新发起。",
    "This operation has ended. Start a new request.",
  ],
  DEPLOYMENT_REJECTED: [
    "Cloudflare 拒绝了发布，请核对权限、项目和配额。",
    "Cloudflare rejected the deployment. Check permissions, project and quota.",
  ],
  reconcile: ["核对远端结果", "Reconcile remote result"],
  DOMAIN_NOT_READY: [
    "请先检测并确认自定义域名 HTTPS 正常。",
    "Check and confirm HTTPS for the custom domain first.",
  ],
  VERSION_SOURCE_CHANGED: [
    "站点内容已改变，请重新审核和构建。",
    "Site content changed. Review and build again.",
  ],
  title: ["预览和上线", "Preview & launch"],
  back: ["返回站点", "Back to site"],
  settings: ["发布设置", "Publishing settings"],
  base: ["正式网址（HTTPS）", "Production URL (HTTPS)"],
  account: ["Cloudflare 账户 ID", "Cloudflare account ID"],
  project: ["Pages 项目名称", "Pages project name"],
  branch: ["生产分支", "Production branch"],
  domain: ["自定义域名（可选）", "Custom domain (optional)"],
  token: [
    "Cloudflare API 密钥（仅更新时填写）",
    "Cloudflare API key (fill only to replace)",
  ],
  save: ["保存设置", "Save settings"],
  saved: ["已保存", "Saved"],
  configured: ["Cloudflare 已配置", "Cloudflare configured"],
  offline: [
    "尚未连接 Cloudflare。你仍可生成网站、私下预览，或下载网站文件交给他人部署。",
    "Cloudflare is not connected. Builds, previews and zip exports remain available.",
  ],
  check: ["检查上线条件", "Check launch requirements"],
  repair: ["修复可自动处理的项目", "Repair automatic items"],
  repairHint: [
    "仅补齐可从现有文字获得的描述与图片说明，修复后需要重新审核。",
    "Only fills descriptions and image text from existing content. Reapproval is required.",
  ],
  build: ["生成网站预览", "Generate website preview"],
  versions: ["已生成的网站", "Generated websites"],
  deployments: ["发布记录", "Deployments"],
  preview: ["查看网站", "View website"],
  download: ["下载网站文件", "Download website files"],
  publish: ["将此版本上线", "Publish this version"],
  rollback: ["回滚到此版本", "Roll back to version"],
  confirm: [
    "将以此版本替换正式站点。继续？",
    "Replace the production site with this version?",
  ],
  ready: ["体检通过", "Preflight passed"],
  blocked: ["请先处理下列项目", "Resolve these items first"],
  domainCheck: ["检测域名与 HTTPS", "Check domain & HTTPS"],
  domainHint: [
    "在 Cloudflare Pages 项目中添加该域名，再按控制台指引配置 DNS。子域名通常指向 项目名.pages.dev；根域名按 Cloudflare 指引接入。检测通过后再对外使用。",
    "Add the domain in your Cloudflare Pages project, then follow its DNS instructions. Subdomains generally point to project.pages.dev; follow Cloudflare instructions for apex domains. Check HTTPS before sharing.",
  ],
  palette: ["从 Logo 提取配色建议", "Suggest colors from logo"],
  paletteHint: [
    "选择颜色会更新站点并撤回地图确认与页面批准，请重新审核。",
    "Choosing a color updates the site and invalidates plan confirmation and page approvals. Review again.",
  ],
  readonly: [
    "只读账号可查看版本与体检结果。",
    "Read-only accounts can view versions and preflight results.",
  ],
  live: ["已上线", "Live"],
  queued: ["排队中", "Queued"],
  building: ["构建中", "Building"],
  failed: ["失败", "Failed"],
  unknown: [
    "发布状态待核实，请保留记录并联系管理员；不会自动重复发布。",
    "Deployment status needs reconciliation. Keep this record and contact your administrator; submission will not be repeated automatically.",
  ],
  verifying: ["核验中", "Verifying"],
  uploading: ["上传中", "Uploading"],
  valid: ["HTTPS 正常", "HTTPS valid"],
  pending: ["待生效", "Pending"],
  unconfigured: ["未配置", "Not configured"],
  error: [
    "操作未完成，请重试或检查体检结果。",
    "The action did not complete. Retry or review preflight results.",
  ],
  BUILD_BUSY: ["已有构建任务，请等待完成。", "A build is already in progress."],
  CRM_SOURCE_WITHDRAWN: [
    "CRM 来源已归档或撤销，请审核产品资料后重新构建。",
    "The CRM source was archived or withdrawn. Review product data and rebuild.",
  ],
  SITE_NOT_READY: [
    "页面需要先审核通过，并完成体检。",
    "Approve pages and resolve preflight issues first.",
  ],
  CLOUDFLARE_UNCONFIGURED: [
    "请先配置 Cloudflare；也可以使用 zip 导出。",
    "Configure Cloudflare first, or export a zip.",
  ],
  VERSION_FACTS_CHANGED: [
    "该版本引用的事实已变更或含未确认的演示数据，请在事实库确认后重新审核和构建。",
    "Referenced facts changed or include unconfirmed demo data. Confirm them in the fact library, then review and build a new version.",
  ],
  DEMO_FACTS_UNCONFIRMED: [
    "含未确认的演示数据：演示数据仅供预览，不能公开发布。请在事实库确认或修改 AI 建议事实。",
    "Contains unconfirmed demo data. Demo data is for preview only and cannot be published. Confirm or edit the AI suggestions in the fact library.",
  ],
  DIRECT_UPLOAD_REQUIRED: [
    "请选择独立的 Direct Upload Pages 项目并核对生产分支。",
    "Use a Direct Upload Pages project and check its production branch.",
  ],
  DEPLOYMENT_BUSY: [
    "当前发布尚未结束，请先处理该记录。",
    "A deployment is still active. Resolve it first.",
  ],
  VERSION_CONFIG_CHANGED: [
    "发布网址或设置已改变，请重新构建。",
    "Publishing settings changed. Build a new version.",
  ],
  CANONICAL_REQUIRED: ["请填写正式网址。", "Enter the production URL."],
  PLAN_NOT_CONFIRMED: ["请确认站点地图。", "Confirm the site plan."],
  PAGE_NOT_APPROVED: ["页面尚未批准。", "Page is not approved."],
  PAGE_MISSING: ["尚有页面未创建。", "A page is missing."],
  DESCRIPTION_MISSING: ["缺少页面描述。", "Page description is missing."],
  TITLE_DUPLICATE: [
    "页面标题重复，请编辑。",
    "Duplicate page title. Edit the page.",
  ],
  CONTENT_TOO_SHORT: [
    "内容过少（正文至少 60 个单词）。",
    "Content is too short (at least 60 words).",
  ],
  ALT_MISSING: ["缺少图片说明。", "Image alternative text is missing."],
  UNSOURCED_NUMBER: [
    "数字缺少已确认依据。",
    "A number has no confirmed source.",
  ],
  UNSOURCED_CERTIFICATION: [
    "认证缺少已确认依据。",
    "A certification has no confirmed source.",
  ],
  CANONICAL_INVALID: [
    "正式网址须为公开域名的 HTTPS 根地址。",
    "Use an HTTPS root URL with a public hostname.",
  ],
  DOMAIN_CANONICAL_MISMATCH: [
    "正式网址须与自定义域名或 Pages 项目网址一致。",
    "Production URL must match the custom domain or Pages project URL.",
  ],
  LOGO_REQUIRED: ["请先为站点选择 Logo。", "Choose a site logo first."],
  ROLLBACK_VERSION_REQUIRED: [
    "只有曾成功上线的版本可以回滚。",
    "Only a previously live version can be a rollback target.",
  ],
  BUILD_FAILED: [
    "构建失败，请检查页面和资料后重新构建。",
    "Build failed. Review content and assets, then build again.",
  ],
  ACTOR_REVOKED: [
    "操作权限已变更，请重新登录。",
    "Permissions changed. Sign in again.",
  ],
  REVISION_CONFLICT: [
    "设置已更新，请刷新后重试。",
    "Settings changed. Refresh and retry.",
  ],
  PRODUCTION_CHANGED: [
    "线上版本已被其他操作改变，请核对发布记录。",
    "Production was changed elsewhere. Review deployment records.",
  ],
  DEPLOYMENT_UNKNOWN: [
    "暂时无法确认发布结果，请联系管理员核对。",
    "The deployment result is uncertain. Ask an administrator to reconcile it.",
  ],
  label: ["操作", "Actions"],
  created: ["创建时间", "Created"],
  state: ["状态", "Status"],
  clear: ["移除已保存的密钥", "Remove saved key"],
  previewHint: [
    "预览需要登录并禁止索引；正式产物不会附带预览限制。",
    "Preview requires sign-in and is marked noindex. Production artifacts do not carry preview restrictions.",
  ],
  INQUIRY_GATEWAY_UNSAFE: [
    "请先将 GlobalSite 的公开地址设为可访问的 HTTPS 地址，再发布询盘表单。",
    "Set the GlobalSite public address to a reachable HTTPS URL before publishing inquiry forms.",
  ],
  formHint: [
    "询盘需先在站点询盘设置中启用并审核隐私政策，再重新构建发布。",
    "Enable inquiries and review the privacy policy in site inquiry settings, then rebuild and publish.",
  ],
  seoSection: ["SEO、分析统计与 301 重定向", "SEO, analytics & redirects"],
  seoHint: [
    "分析脚本仅在访客同意可选 Cookie 后加载，不会影响预览或核心浏览体验。",
    "Analytics scripts load only after visitor optional-cookie consent and never run in previews.",
  ],
  ga4: [
    "Google Analytics 4 ID（如 G-XXXXXXXXXX）",
    "GA4 measurement ID (e.g. G-XXXXXXXXXX)",
  ],
  gtm: [
    "Google Tag Manager ID（如 GTM-XXXXXXX）",
    "GTM container ID (e.g. GTM-XXXXXXX)",
  ],
  metaPixel: ["Meta Pixel ID（纯数字）", "Meta Pixel ID (digits only)"],
  googleVerify: [
    "Google Search Console 验证码",
    "Google Search Console verification code",
  ],
  bingVerify: ["Bing 站长验证码", "Bing Webmaster verification code"],
  ogImage: [
    "自定义社交分享封面图（OG Image）",
    "Custom social share image (OG image)",
  ],
  ogImageAuto: ["自动使用页面首图", "Auto (first page image)"],
  redirects: [
    "301/302 重定向规则（每行：/旧路径 /新路径 301）",
    "301/302 redirects (one per line: /old /new 301)",
  ],
  webhookSection: [
    "多渠道部署 Webhook（Vercel / S3 / CI）",
    "Deploy webhook (Vercel / S3 / CI)",
  ],
  webhookUrl: ["部署 Webhook 地址（HTTPS）", "Deploy webhook URL (HTTPS)"],
  webhookSecret: [
    "Webhook 签名密钥（可选，仅更新时填写）",
    "Webhook signing secret (optional, fill to replace)",
  ],
  clearWebhookSecret: [
    "移除已保存的 Webhook 密钥",
    "Remove saved webhook secret",
  ],
  triggerWebhook: ["触发部署 Webhook", "Trigger deploy webhook"],
  webhookSent: [
    "已触发外部部署 Webhook。",
    "External deploy webhook triggered.",
  ],
  WEBHOOK_URL_INVALID: [
    "Webhook 地址须为公开 HTTPS 网址。",
    "Webhook URL must be a public HTTPS URL.",
  ],
  WEBHOOK_UNCONFIGURED: [
    "请先保存部署 Webhook 地址。",
    "Save a deploy webhook URL first.",
  ],
  WEBHOOK_DELIVERY_FAILED: [
    "外部 Webhook 调用失败，请检查目标地址与服务状态。",
    "Deploy webhook delivery failed. Check endpoint availability.",
  ],
  recommendedDns: ["建议 DNS 记录", "Recommended DNS record"],
  DNS_CNAME_MATCH: [
    "DNS 已指向目标 Pages 域名",
    "DNS points to target Pages host",
  ],
  DNS_RESOLVED: ["DNS 已解析", "DNS resolved"],
  DNS_NOT_FOUND: ["未检测到 DNS 解析记录", "No DNS record found"],
  CF_DOMAIN_ACTIVE: ["Cloudflare 域名已激活", "Cloudflare domain active"],
  CF_DOMAIN_PENDING: ["Cloudflare 域名待验证", "Cloudflare domain pending"],
  CF_CHECK_FAILED: ["Cloudflare 接口检测失败", "Cloudflare API check failed"],
  HTTPS_OK: ["HTTPS 可正常访问", "HTTPS reachable"],
  HTTPS_FAILED: ["HTTPS 探测未通过", "HTTPS check failed"],
} as const;
