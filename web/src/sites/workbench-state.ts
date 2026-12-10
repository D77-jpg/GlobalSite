import type { Locale } from "../i18n";
import { publishingMessages } from "../publishing-i18n";

export type PipelineStatus =
  | "researching"
  | "waiting_plan_confirm"
  | "designing"
  | "waiting_design_choice"
  | "pilot_reviewing"
  | "waiting_pilot_approval"
  | "generating_content"
  | "reviewing_site"
  | "ready_to_launch"
  | "building"
  | "deploying"
  | "completed"
  | "paused"
  | "cancelled"
  | "failed";

export type PipelinePhase = "prepare" | "plan" | "sample" | "launch";

export interface SitePipelineDto {
  id: string;
  siteId: string;
  actorId: string;
  active: boolean;
  status: PipelineStatus;
  phase: PipelinePhase;
  instructions?: string;
  consentScope: {
    consentedAt: string;
    consentedBy: string;
    maxPages: number;
    language: string;
    productIdsHash: string;
    autoImages: boolean;
    demoMode: boolean;
    siteRevision: number;
    covers: string[];
  };
  launchConsent: {
    consentedAt: string;
    consentedBy: string;
    target: "preview_export" | "cloudflare";
  } | null;
  runs: {
    researchRunId: string | null;
    designRunId: string | null;
    pilotReviewRunId: string | null;
    contentRunId: string | null;
    fullReviewRunId: string | null;
    versionId: string | null;
    deploymentId: string | null;
  };
  selectedDirectionKey: "primary" | "alternate" | null;
  launchOutcome: "preview_export" | "deployed" | null;
  pauseCode: string | null;
  pauseStage: PipelineStatus | null;
  requiresReconsent: boolean;
  reconsentReason: string | null;
  requiredRole: "admin" | "editor" | null;
  advanceGeneration: number;
  errorCode: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  cancelledAt: string | null;
}

export interface SitePipelineEstimate {
  estimatedPages: number;
  maxPages: number;
  quotaPercentMin: number;
  quotaPercentMax: number;
  cloudflareReady: boolean;
  canStart: boolean;
  startBlockers: string[];
}

export interface SitePipelineListDto {
  active: SitePipelineDto | null;
  items: SitePipelineDto[];
  estimate: SitePipelineEstimate;
}

export interface RibbonStep {
  key: PipelinePhase;
  label: string;
  state: "done" | "active" | "pending";
}

const PHASE_ORDER: PipelinePhase[] = ["prepare", "plan", "sample", "launch"];

export function isPipelineRunningStatus(status?: PipelineStatus | null): boolean {
  return Boolean(
    status &&
      [
        "researching",
        "designing",
        "pilot_reviewing",
        "generating_content",
        "reviewing_site",
        "building",
        "deploying",
      ].includes(status),
  );
}

export function workbenchSteps(
  pipeline: SitePipelineDto | null,
  site: {
    planConfirmed?: boolean;
    designDirection?: unknown;
    productIds?: unknown[];
    businessBrief?: string;
    demoMode?: boolean;
  } | null,
  pages: Array<{ status?: string }> = [],
  locale: Locale = "zh",
): RibbonStep[] {
  const labels: Record<PipelinePhase, [string, string]> = {
    prepare: ["准备资料", "Prepare materials"],
    plan: ["确认方案", "Confirm plan"],
    sample: ["看样稿", "Review sample"],
    launch: ["检查上线", "Check & launch"],
  };
  const zh = locale === "zh";

  let activeIndex = 0;
  let allDone = false;

  if (pipeline) {
    if (pipeline.status === "completed") {
      allDone = true;
      activeIndex = 3;
    } else if (pipeline.status === "paused" && pipeline.pauseStage) {
      const stage = pipeline.pauseStage;
      if (stage === "researching") activeIndex = 0;
      else if (stage === "waiting_plan_confirm") activeIndex = 1;
      else if (
        ["designing", "waiting_design_choice", "pilot_reviewing", "waiting_pilot_approval"].includes(
          stage,
        )
      )
        activeIndex = 2;
      else activeIndex = 3;
    } else {
      activeIndex = Math.max(0, PHASE_ORDER.indexOf(pipeline.phase));
    }
  } else if (site) {
    const hasSources =
      (site.productIds?.length ?? 0) > 0 || Boolean(site.businessBrief?.trim());
    const hasUnconfirmedPlan =
      Boolean((site as { plan?: { nodes?: unknown[] } }).plan?.nodes?.length) &&
      !site.planConfirmed;
    if (pages.length > 0 && site.designDirection) activeIndex = 3;
    else if (site.planConfirmed) activeIndex = 2;
    else if (hasUnconfirmedPlan) activeIndex = 1;
    else if (hasSources) activeIndex = 0;
  }

  return PHASE_ORDER.map((key, idx) => ({
    key,
    label: labels[key][zh ? 0 : 1],
    state: allDone
      ? "done"
      : idx < activeIndex
        ? "done"
        : idx === activeIndex
          ? "active"
          : "pending",
  }));
}

export interface ActionableBlocker {
  code: string;
  title: string;
  action: string;
  requiredRole: "admin" | "editor" | null;
  tab?: string;
  route?: "facts" | "products" | "publishing" | "pages";
}

export function describeWorkbenchBlocker(
  code: string,
  locale: Locale,
): ActionableBlocker {
  const zh = locale === "zh";
  const map: Record<string, Omit<ActionableBlocker, "code">> = {
    BRIEF_OR_PRODUCTS_REQUIRED: {
      title: zh
        ? "还没有足够资料开始建站"
        : "More business information is needed to start",
      action: zh
        ? "请导入产品/照片，或填写一段简短业务介绍。"
        : "Import products/photos or write a brief business description.",
      requiredRole: "editor",
      tab: "settings",
    },
    CONFIRMED_COMPANY_FACT_REQUIRED: {
      title: zh
        ? "0 产品起步需要至少 1 条已确认的基础公司资料"
        : "Brief-only start needs at least 1 confirmed company fact",
      action: zh
        ? "请管理员在「公司资料」确认至少 1 条公司基础资料，或开启演示模式体验预览。"
        : "Ask an admin to confirm at least 1 company fact, or enable demo mode for preview.",
      requiredRole: "admin",
      route: "facts",
    },
    RECONSENT_REQUIRED: {
      title: zh ? "范围已变化，需要重新确认同意" : "Scope changed — fresh consent needed",
      action: zh
        ? "页数、图片选项或站点资料相对上次同意发生了变化，请勾选重新同意后继续。"
        : "Page count, image options or site sources changed since initial consent. Check consent to continue.",
      requiredRole: "editor",
    },
    PAGE_LIMIT_EXCEEDED: {
      title: zh
        ? "规划页数超出初始同意上限"
        : "Planned pages exceed initial consent limit",
      action: zh
        ? "请精简栏目页数，或重新勾选同意以覆盖新增页面。"
        : "Trim sitemap pages or confirm fresh consent to cover the additional pages.",
      requiredRole: "admin",
    },
    AUTO_IMAGES_ENABLED: {
      title: zh
        ? "中途开启了 AI 配图，需要重新同意"
        : "AI illustrations turned on mid-run — consent required",
      action: zh
        ? "开启 AI 配图会计入图片额度，请勾选重新同意后恢复继续。"
        : "Enabling AI illustrations uses image allowance. Confirm consent to resume.",
      requiredRole: "editor",
    },
    SOURCE_CHANGED: {
      title: zh
        ? "站点语言、产品或资料在运行中已更新"
        : "Site language, products, or sources changed mid-run",
      action: zh
        ? "请核对最新资料后勾选重新同意，基于当前快照恢复继续。"
        : "Review the latest sources and confirm consent to resume from the current snapshot.",
      requiredRole: "editor",
    },
    QUOTA_EXCEEDED: {
      title: zh ? "本月 AI 额度不足" : "Monthly AI allowance reached",
      action: zh
        ? "当前已完成的内容已安全保存。请等待下月重置或升级套餐后，重新同意并恢复继续。"
        : "Completed outputs are saved. Wait for monthly reset or upgrade plan, then confirm consent to resume.",
      requiredRole: "admin",
    },
    AI_USAGE_UNKNOWN: {
      title: zh
        ? "生成服务暂时不稳定，任务已暂停保护额度"
        : "Generation service was unstable — paused to protect allowance",
      action: zh
        ? "已完成页面已保留且未重复计费。请稍后重新同意并点击恢复继续。"
        : "Completed work is preserved without duplicate billing. Confirm consent and resume shortly.",
      requiredRole: "editor",
    },
    PILOT_QUALITY_BLOCKED: {
      title: zh
        ? "试点 2 页检查发现需要处理的阻断项"
        : "Pilot 2-page check found issues to resolve",
      action: zh
        ? "打开对应页面修复提示问题，然后点击「仅重跑试点 2 页检查」。"
        : "Fix the flagged issue on the pilot page, then click 'Retry pilot 2-page check'.",
      requiredRole: "editor",
      tab: "pages",
    },
    DEMO_FACTS_UNCONFIRMED: {
      title: zh
        ? "页面仍引用了未确认的演示事实"
        : "Pages still cite unconfirmed demo facts",
      action: zh
        ? "请管理员在「公司资料」逐条确认真实资料并关闭演示模式，再批准页面。"
        : "Ask an admin to confirm real facts in Company Info and disable demo mode before approving.",
      requiredRole: "admin",
      route: "facts",
    },
    ADMIN_REQUIRED_FOR_DEPLOY: {
      title: zh
        ? "正式上线到 Cloudflare 仅限管理员操作"
        : "Publishing live to Cloudflare requires an administrator",
      action: zh
        ? "请联系组织管理员在此页面确认上线，或先检查草稿预览。"
        : "Ask an organization administrator to confirm live deployment here.",
      requiredRole: "admin",
    },
    CANONICAL_REQUIRED: {
      title: zh
        ? "尚未填写网站规范访问地址（HTTPS）"
        : "Canonical HTTPS address is not set",
      action: zh
        ? "在发布设置填写 https:// 规范网址后即可构建预览与导出 ZIP。"
        : "Set the canonical https:// URL in Publishing Settings to build preview & ZIP export.",
      requiredRole: "admin",
      route: "publishing",
    },
    DOMAIN_NOT_READY: {
      title: zh
        ? "自定义域名 HTTPS 验证尚未通过"
        : "Custom domain HTTPS check is not verified",
      action: zh
        ? "前往发布设置检查 DNS/HTTPS 状态，通过后再一键上线。"
        : "Open Publishing Settings and verify DNS/HTTPS status before deploying.",
      requiredRole: "admin",
      route: "publishing",
    },
    PAGE_NOT_APPROVED: {
      title: zh ? "仍有网页尚未由管理员批准" : "Some pages still need admin approval",
      action: zh
        ? "请管理员核对无误后在此一键批量批准所有通过检查的页面。"
        : "Ask an admin to batch-approve all clean pages here.",
      requiredRole: "admin",
      tab: "pages",
    },
    QUALITY_REVIEW_REQUIRED: {
      title: zh
        ? "需要管理员确认最新整站截图检查"
        : "Admin confirmation of latest screenshot review required",
      action: zh
        ? "请管理员查看截图与检查报告后点击确认。"
        : "Ask an admin to review screenshots and confirm the quality check.",
      requiredRole: "admin",
      tab: "quality",
    },
    ACTOR_REVOKED: {
      title: zh
        ? "发起人权限已变更，任务已自动暂停"
        : "Initiator permissions changed — pipeline paused",
      action: zh
        ? "请由当前有权限的成员重新确认并恢复任务。"
        : "Have an active authorized member confirm and resume the pipeline.",
      requiredRole: "admin",
    },
    DEMO_ONLY: {
      title: zh
        ? "当前为隔离演示站，仅供预览体验"
        : "Isolated demo site — preview only",
      action: zh
        ? "演示站不会发起真实建站或正式上线。如需搭建自己的独立站，请返回「我的网站」新建正式站点。"
        : "Demo sites cannot run real generation or publish live. Create a real site from My Sites to start building.",
      requiredRole: null,
    },
    SITE_ARCHIVED: {
      title: zh ? "当前站点已归档" : "This site is archived",
      action: zh
        ? "归档站点为只读状态。如需继续编辑或建站，请先在站点设置中将状态恢复为草稿。"
        : "Archived sites are read-only. Restore status to Draft in Site Settings to continue.",
      requiredRole: "editor",
      tab: "settings",
    },
    AI_UNCONFIGURED: {
      title: zh
        ? "当前尚未配置可用的 AI 生成服务"
        : "AI generation service is not configured",
      action: zh
        ? "请联系管理员检查 AI 服务配置后再恢复继续。"
        : "Ask an administrator to configure the AI service before resuming.",
      requiredRole: "admin",
    },
  };
  const found = map[code];
  if (found) return { code, ...found };
  const pubMsg =
    publishingMessages[code as keyof typeof publishingMessages]?.[zh ? 0 : 1];
  if (pubMsg) {
    const isFactIssue =
      code.includes("FACT") ||
      code.includes("UNSOURCED") ||
      code.includes("PROCUREMENT");
    const isPageIssue =
      code.includes("PAGE") ||
      code.includes("DESCRIPTION") ||
      code.includes("ALT") ||
      code.includes("TITLE") ||
      code.includes("CONTENT");
    return {
      code,
      title: pubMsg,
      action: isFactIssue
        ? zh
          ? "请前往「公司资料」核对补充后重试。"
          : "Confirm or update company details, then retry."
        : isPageIssue
          ? zh
            ? "请前往「编辑页面」补全对应内容并重新审核。"
            : "Update the flagged page and re-approve it."
          : zh
            ? "请前往「预览与上线」处理此项检查后重试。"
            : "Resolve this check in Publishing Settings and retry.",
      requiredRole: isFactIssue ? "admin" : "editor",
      ...(isFactIssue ? { route: "facts" as const } : {}),
      ...(isPageIssue ? { tab: "pages" } : {}),
      ...(!isFactIssue && !isPageIssue
        ? { route: "publishing" as const }
        : {}),
    };
  }
  return {
    code,
    title: zh ? "当前暂无法继续，需先处理阻断条件" : "Action needed before continuing",
    action: zh
      ? "请检查站点资料与页面状态后重试。"
      : "Inspect site sources and page checks, then try again.",
    requiredRole: "editor",
  };
}

export function launchEndpointCopy(
  cloudflareReady: boolean,
  pipeline: SitePipelineDto | null,
  locale: Locale,
): {
  mode: "cloudflare" | "preview_export";
  badge: string;
  buttonLabel: string;
  completedTitle: string;
  completedHint: string;
  requiresAdmin: boolean;
} {
  const zh = locale === "zh";
  const effectiveMode =
    pipeline?.launchConsent?.target ??
    (cloudflareReady ? "cloudflare" : "preview_export");
  if (effectiveMode === "cloudflare") {
    return {
      mode: "cloudflare",
      badge: zh ? "已连接 Cloudflare Pages" : "Cloudflare Pages connected",
      buttonLabel: zh ? "确认构建并正式上线" : "Build & publish live",
      completedTitle: zh ? "确已上线" : "Live online",
      completedHint: zh
        ? "静态构建与 Cloudflare Pages 部署已完成，访客可通过规范 HTTPS 域名访问。"
        : "Static build and Cloudflare Pages deployment succeeded.",
      requiresAdmin: true,
    };
  }
  return {
    mode: "preview_export",
    badge: zh
      ? "未配 Cloudflare · 预览与 ZIP 导出终点"
      : "Cloudflare not configured · Preview & ZIP export",
    buttonLabel: zh ? "构建预览并生成导出包" : "Build preview & ZIP package",
    completedTitle: zh
      ? "构建预览就绪与 ZIP 导出"
      : "Build preview ready & ZIP export",
    completedHint: zh
      ? "静态站已构建完成，可立即打开完整预览或下载 ZIP 部署包；此终点尚未公开上线。"
      : "Static site build is ready for private preview and ZIP export; not publicly deployed yet.",
    requiresAdmin: false,
  };
}

export interface SolutionRationaleSummary {
  packLabel: string;
  buyingJourneyLabel: string;
  offering: string;
  rationale: string;
  highlights: string[];
}

const PACK_LABELS: Record<string, [string, string]> = {
  flagship: ["瑞士画廊旗舰（Flagship）", "Swiss Editorial Flagship"],
  precision: ["精密工业目录（Precision）", "German Industrial Precision"],
  atelier: ["品牌画册格调（Atelier）", "Atelier Editorial"],
  monolith: ["暗黑制造实力（Monolith）", "Monolith Architectural"],
};

const JOURNEY_LABELS: Record<string, [string, string]> = {
  "technical-selection": ["工业设备技术选型", "Technical Equipment Selection"],
  "configured-sourcing": ["来图定制 / OEM 寻源", "Configured OEM Sourcing"],
  "visual-selection": ["视觉画册选品", "Visual Catalogue Selection"],
  consultation: ["方案咨询对接", "Consultative Sourcing"],
};

const HERO_LAYOUT_LABELS: Record<string, [string, string]> = {
  panorama: ["全景大图首屏", "Full-width panorama hero"],
  split: ["左右图文首屏", "Split visual & copy hero"],
  editorial: ["画册居中首屏", "Editorial showcase hero"],
  compact: ["紧凑直达首屏", "Compact direct hero"],
  showcase: ["主推产品首屏", "Flagship product hero"],
};

const PRODUCT_LAYOUT_LABELS: Record<string, [string, string]> = {
  "catalog-grid": ["产品目录网格", "Product catalog grid"],
  cards: ["图文产品卡片", "Visual product cards"],
  rows: ["参数对比列表", "Spec comparison rows"],
  editorial: ["画册大图陈列", "Editorial product showcase"],
  matrix: ["多规格矩阵", "Multi-spec matrix"],
};

export function buildSolutionRationale(
  strategy: {
    offering?: string;
    buyingJourney?: string;
    decisionFactors?: string[];
    visualPriorities?: string[];
  } | null | undefined,
  direction: {
    label?: string;
    rationale?: string;
    page?: {
      presentation?: {
        heroLayout?: string;
        composition?: {
          pack?: string;
          typography?: string;
          palette?: string;
          productLayout?: string;
        };
      };
    };
  } | null | undefined,
  locale: Locale,
): SolutionRationaleSummary {
  const zh = locale === "zh";
  const comp = direction?.page?.presentation?.composition;
  const packKey = comp?.pack ?? "";
  const packLabel =
    PACK_LABELS[packKey]?.[zh ? 0 : 1] ??
    (comp?.palette
      ? zh
        ? `标准视觉方案（${comp.palette}）`
        : `Standard Visual System (${comp.palette})`
      : zh
        ? "自适应行业方案"
        : "Adaptive Industry System");
  const journeyKey = strategy?.buyingJourney ?? "";
  const buyingJourneyLabel =
    JOURNEY_LABELS[journeyKey]?.[zh ? 0 : 1] ??
    (zh ? "B2B 采购导向" : "B2B Buyer-First");
  const highlights: string[] = [];
  if (direction?.page?.presentation?.heroLayout) {
    const heroKey = direction.page.presentation.heroLayout;
    const heroLabel = HERO_LAYOUT_LABELS[heroKey]?.[zh ? 0 : 1] ?? heroKey;
    highlights.push(
      zh ? `首屏版式：${heroLabel}` : `Hero framing: ${heroLabel}`,
    );
  }
  if (comp?.productLayout) {
    const prodKey = comp.productLayout;
    const prodLabel = PRODUCT_LAYOUT_LABELS[prodKey]?.[zh ? 0 : 1] ?? prodKey;
    highlights.push(
      zh ? `产品呈现：${prodLabel}` : `Product display: ${prodLabel}`,
    );
  }
  for (const factor of (strategy?.decisionFactors ?? []).slice(0, 3)) {
    highlights.push(factor);
  }
  return {
    packLabel,
    buyingJourneyLabel,
    offering: strategy?.offering ?? "",
    rationale: direction?.rationale ?? "",
    highlights,
  };
}
