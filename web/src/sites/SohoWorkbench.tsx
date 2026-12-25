import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCheck,
  Download,
  ExternalLink,
  FolderUp,
  Layers,
  Maximize2,
  Monitor,
  Play,
  RefreshCw,
  Rocket,
  ShieldAlert,
  Smartphone,
  X,
  XCircle,
} from "lucide-react";
import { api } from "../api";
import { catalogText } from "../catalog-i18n";
import type { Locale } from "../i18n";
import { trustedPreview } from "../trusted-preview";
import { IntakeDrawer } from "../canvas/IntakeDrawer";
import { PlanEditor } from "./PlanEditor";
import { LogoStudio } from "./SiteStudioExtras";
import { Notice, useLoad, type Row, type T } from "./shared";
import {
  buildSolutionRationale,
  describeWorkbenchBlocker,
  isPipelineRunningStatus,
  launchEndpointCopy,
  workbenchSteps,
  type SitePipelineDto,
  type SitePipelineListDto,
} from "./workbench-state";

const S4_SCALE_BUCKETS = [
  46, 48, 50, 52, 54, 56, 58, 60, 62, 64, 66, 68, 70, 72, 74, 76, 78, 80, 84, 88, 92, 96, 100,
] as const;

function snapS4Scale(containerWidth: number, containerHeight = 0): number {
  if (!containerWidth || containerWidth <= 0) return 68;
  const wRatio = containerWidth / 1440;
  const hRatio = containerHeight > 0 ? containerHeight / 900 : wRatio;
  const rawPct = Math.round(Math.min(wRatio, hRatio) * 100);
  if (rawPct >= 99) return 100;
  let best: number = S4_SCALE_BUCKETS[0];
  let bestDiff = Math.abs(rawPct - best);
  for (const b of S4_SCALE_BUCKETS) {
    const d = Math.abs(rawPct - b);
    if (d < bestDiff) {
      best = b;
      bestDiff = d;
    }
  }
  return best;
}

function makeIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : Math.random().toString(36).slice(2, 18);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

const statusLabels: Record<string, [string, string]> = {
  researching: ["正在规划栏目与业务策略", "Planning sitemap & strategy"],
  waiting_plan_confirm: ["等待管理员确认网站方案", "Waiting for plan confirmation"],
  designing: ["正在生成两套真实样稿", "Generating two live design samples"],
  waiting_design_choice: ["对比两套样稿并选择方向", "Compare two samples & choose direction"],
  pilot_reviewing: ["正在自动检查试点 2 页截图", "Checking pilot 2-page screenshots"],
  waiting_pilot_approval: ["等待管理员确认试点截图并继续", "Waiting for admin pilot approval"],
  generating_content: ["正在自动生成其余网页内容", "Generating remaining pages"],
  reviewing_site: ["正在执行整站截图与质量检查", "Running full-site screenshot check"],
  ready_to_launch: ["整站已就绪，核对检查项后上线", "Site ready — resolve checks & launch"],
  building: ["正在构建静态网站与导出包", "Building static site & ZIP package"],
  deploying: ["正在部署到 Cloudflare Pages", "Deploying to Cloudflare Pages"],
  completed: ["建站与构建流程已完成", "Build & launch completed"],
  paused: ["任务已暂停，可随时恢复继续", "Paused — ready to resume"],
  cancelled: ["已取消", "Cancelled"],
  failed: ["执行失败", "Failed"],
};

export function SohoWorkbench({
  site,
  sources,
  pages,
  runs,
  readiness,
  pipelineList,
  locale,
  role,
  canEdit,
  t,
  onReloadAll,
  setTab,
}: {
  site: Row;
  sources?: Row;
  pages?: Row[];
  runs?: Row[];
  readiness?: Row;
  pipelineList?: SitePipelineListDto;
  locale: Locale;
  role: "admin" | "editor" | "viewer";
  canEdit: boolean;
  t: T;
  onReloadAll: () => void;
  setTab: (tab: string) => void;
}) {
  const zh = locale === "zh";
  const ct = catalogText(locale);
  const isAdmin = role === "admin";
  const active: SitePipelineDto | null = pipelineList?.active ?? null;
  const latest: SitePipelineDto | null =
    active ?? pipelineList?.items?.[0] ?? null;
  const displayPipe: SitePipelineDto | null =
    active ?? (latest?.status === "completed" ? latest : null);
  const terminalFailedPipe: SitePipelineDto | null =
    !active &&
    latest &&
    (latest.status === "failed" || latest.status === "cancelled")
      ? latest
      : null;
  const estimate = pipelineList?.estimate;
  const confirmedFactCount = (sources?.facts ?? []).filter(
    (f: Row) => f.status === "confirmed",
  ).length;
  const allReadinessIssues: Row[] = [
    ...(readiness?.issues ?? []),
    ...(readiness?.pages ?? []).flatMap((p: Row) =>
      (p.issues ?? []).map((iss: Row) => ({
        ...iss,
        pageId: iss.pageId ?? p.id,
        path: iss.path ?? p.path,
        pageTitle: p.title,
      })),
    ),
  ];

  const [intakeOpen, setIntakeOpen] = useState(false);
  const [lightboxShot, setLightboxShot] = useState<{
    url: string;
    title: string;
    width: number;
  } | null>(null);
  const [consent, setConsent] = useState(false);
  const [reconsent, setReconsent] = useState(false);
  const [launchConfirm, setLaunchConfirm] = useState(false);
  const [instructions, setInstructions] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>();
  const [actionSaved, setActionSaved] = useState(false);

  // Sample comparison (read-only previewDesign, zero DB writes)
  const [sampleKey, setSampleKey] = useState<"primary" | "alternate">("primary");
  const [samplePage, setSamplePage] = useState<"home" | "detail">("home");
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [sampleHtml, setSampleHtml] = useState<
    Record<string, { html: string; creativeHash?: string | null }>
  >({});
  const [sampleLoading, setSampleLoading] = useState(false);

  // Full-site draft preview
  const [selectedPageId, setSelectedPageId] = useState<string>("");
  const [draftHtml, setDraftHtml] = useState<string>("");
  const [draftCreativeCssUrl, setDraftCreativeCssUrl] = useState<string | null>(null);
  const [draftLoading, setDraftLoading] = useState(false);
  const [s4Scale, setS4Scale] = useState(68);
  const s4BrowserBodyRef = useRef<HTMLDivElement>(null);

  const postingRef = useRef(false);
  const buyerReadiness = useLoad(
    displayPipe?.status === "waiting_plan_confirm" ||
      displayPipe?.status === "ready_to_launch"
      ? `/sites/${site.id}/buyer-readiness`
      : null,
  );
  const versions = useLoad(
    displayPipe &&
      ["ready_to_launch", "building", "deploying", "completed"].includes(
        displayPipe.status,
      )
      ? `/sites/${site.id}/versions`
      : null,
  );

  const sitePages = pages ?? [];
  const siteRuns = runs ?? [];
  const steps = workbenchSteps(displayPipe, site, sitePages, locale);
  const running = isPipelineRunningStatus(active?.status);

  // Standalone legacy AgentRun detection (preserves backward compatibility)
  const standaloneActiveRun = !active
    ? siteRuns.find((r) => ["queued", "running", "cancelling"].includes(r.status))
    : undefined;
  const standalonePausedRun = !active
    ? siteRuns.find((r) => ["paused", "failed"].includes(r.status))
    : undefined;

  // Child run references for active/completed pipeline
  const findRun = (runId?: string | null) =>
    runId ? siteRuns.find((r) => r.id === runId) : undefined;
  const designRun =
    findRun(displayPipe?.runs.designRunId) ??
    siteRuns.find((r) => r.step === "design" && r.status === "succeeded");
  const pilotReviewRun = findRun(displayPipe?.runs.pilotReviewRunId);
  const fullReviewRun = findRun(displayPipe?.runs.fullReviewRunId);
  const contentRun = findRun(displayPipe?.runs.contentRunId);
  const researchRun = findRun(displayPipe?.runs.researchRunId);

  const directions: Row[] =
    designRun?.status === "succeeded"
      ? (designRun.steps?.[0]?.output?.directions ?? [])
      : [];
  const activeDirection =
    directions.find((d) => d.key === sampleKey) ?? directions[0];
  const rationaleCard = activeDirection
    ? buildSolutionRationale(site.plan?.strategy, activeDirection, locale)
    : null;

  // Load read-only previewDesign HTML when viewing design samples
  useEffect(() => {
    if (
      displayPipe?.status !== "waiting_design_choice" ||
      !designRun?.id ||
      directions.length === 0
    ) {
      return;
    }
    const cacheKey = `${designRun.id}:${sampleKey}:${samplePage}`;
    if (sampleHtml[cacheKey]) return;
    let live = true;
    setSampleLoading(true);
    void api<{ html: string; creativeHash?: string | null }>(
      `/sites/${site.id}/design-proposals/${designRun.id}/${sampleKey}/preview?page=${samplePage}`,
    )
      .then((res) => {
        if (live) {
          setSampleHtml((prev) => ({
            ...prev,
            [cacheKey]: { html: res.html, creativeHash: res.creativeHash },
          }));
        }
      })
      .catch(() => {
        /* Handled gracefully in UI */
      })
      .finally(() => {
        if (live) setSampleLoading(false);
      });
    return () => {
      live = false;
    };
  }, [displayPipe?.status, designRun?.id, directions.length, sampleKey, samplePage, site.id, sampleHtml]);

  // Load full-site draft preview when in launch stage
  const previewTargetPage =
    sitePages.find((p) => p.id === selectedPageId) ??
    sitePages.find((p) => p.type === "home") ??
    sitePages[0];
  const isStage4Layout = Boolean(
    displayPipe &&
      [
        "generating_content",
        "reviewing_site",
        "ready_to_launch",
        "building",
        "deploying",
        "completed",
      ].includes(displayPipe.status),
  );
  useEffect(() => {
    const el = s4BrowserBodyRef.current;
    if (!el || !isStage4Layout || device !== "desktop") return;
    const measure = () => setS4Scale(snapS4Scale(el.clientWidth, el.clientHeight));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isStage4Layout, device, previewTargetPage?.id]);
  useEffect(() => {
    if (
      !previewTargetPage?.id ||
      !displayPipe ||
      !["generating_content", "reviewing_site", "ready_to_launch", "building", "deploying", "completed"].includes(
        displayPipe.status,
      )
    ) {
      return;
    }
    let live = true;
    setDraftLoading(true);
    void api<{ html?: string; creativeHash?: string }>(`/pages/${previewTargetPage.id}/preview`)
      .catch(() => api<{ html?: string; creativeHash?: string }>(`/pages/${previewTargetPage.id}/canvas-preview`))
      .then((res) => {
        if (live) {
          setDraftHtml(res.html ?? "");
          setDraftCreativeCssUrl(
            res.creativeHash
              ? `/api/v1/pages/${previewTargetPage.id}/creative.css?v=${res.creativeHash}`
              : null,
          );
        }
      })
      .catch(() => {
        /* ignore transient preview error */
      })
      .finally(() => {
        if (live) setDraftLoading(false);
      });
    return () => {
      live = false;
    };
  }, [previewTargetPage?.id, previewTargetPage?.revision, displayPipe?.status]);

  // Reload site & pages whenever pipeline status changes via SSE
  const prevPipeSig = useRef<string>("");
  useEffect(() => {
    const sig = `${displayPipe?.id ?? ""}:${displayPipe?.status ?? ""}:${displayPipe?.advanceGeneration ?? 0}`;
    if (prevPipeSig.current && prevPipeSig.current !== sig) {
      onReloadAll();
      buyerReadiness.reload();
      versions.reload();
    }
    prevPipeSig.current = sig;
  }, [displayPipe?.id, displayPipe?.status, displayPipe?.advanceGeneration]);

  async function runAction(fn: () => Promise<unknown>) {
    if (postingRef.current) return;
    postingRef.current = true;
    setBusy(true);
    setActionError(undefined);
    setActionSaved(false);
    try {
      await fn();
      setActionSaved(true);
      onReloadAll();
      buyerReadiness.reload();
      versions.reload();
    } catch (e) {
      setActionError(e);
    } finally {
      setBusy(false);
      postingRef.current = false;
    }
  }

  const startPipeline = () =>
    void runAction(async () => {
      await api(
        `/sites/${site.id}/pipelines`,
        "POST",
        {
          consent: true,
          ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
          ...(estimate?.maxPages ? { maxPages: estimate.maxPages } : {}),
        },
        { "Idempotency-Key": makeIdempotencyKey("s45pipe") },
      );
      setConsent(false);
    });

  const confirmPlan = () =>
    active &&
    void runAction(async () => {
      await api(`/sites/${site.id}/pipelines/${active.id}/confirm-plan`, "POST", {
        revision: site.planRevision,
        ...(reconsent ? { consent: true } : {}),
      });
      setReconsent(false);
    });

  const chooseDesign = (key: "primary" | "alternate") =>
    active &&
    void runAction(async () => {
      await api(`/sites/${site.id}/pipelines/${active.id}/choose-design`, "POST", {
        revision: site.revision,
        key,
      });
    });

  const confirmPilot = () =>
    active &&
    void runAction(async () => {
      await api(`/sites/${site.id}/pipelines/${active.id}/confirm-pilot`, "POST", {
        ...(reconsent ? { consent: true } : {}),
      });
      setReconsent(false);
    });

  const retryPilotReview = () =>
    active &&
    void runAction(async () => {
      await api(
        `/sites/${site.id}/pipelines/${active.id}/retry-pilot-review`,
        "POST",
        {},
      );
    });

  const launchSite = () =>
    active &&
    void runAction(async () => {
      await api(`/sites/${site.id}/pipelines/${active.id}/launch`, "POST", {
        confirm: true,
      });
      setLaunchConfirm(false);
    });

  const resumePipeline = () =>
    active &&
    void runAction(async () => {
      await api(`/sites/${site.id}/pipelines/${active.id}/resume`, "POST", {
        ...(reconsent ? { consent: true } : {}),
      });
      setReconsent(false);
    });

  const cancelPipeline = () =>
    active &&
    void runAction(async () => {
      await api(`/sites/${site.id}/pipelines/${active.id}/cancel`, "POST", {});
    });

  const batchApproveReady = () => {
    const approvable = sitePages.filter(
      (p) => p.status !== "approved" && (p.issues?.length ?? 0) === 0,
    );
    if (!approvable.length) return;
    void runAction(async () => {
      await api(`/sites/${site.id}/pages/batch-approve`, "POST", {
        items: approvable.map((p) => ({ id: p.id, revision: p.revision })),
      });
    });
  };

  const acceptFullReview = () =>
    fullReviewRun?.id &&
    void runAction(async () => {
      await api(`/agent-runs/${fullReviewRun.id}/accept-review`, "POST", {});
    });

  const planNodes: Row[] = site.plan?.nodes ?? [];
  const planExceedsMax =
    Boolean(active) &&
    planNodes.length > (active?.consentScope?.maxPages ?? 12);
  const approvablePages = sitePages.filter(
    (p) => p.status !== "approved" && (p.issues?.length ?? 0) === 0,
  );
  const approvedCount = sitePages.filter((p) => p.status === "approved").length;
  const fullReviewNeedsAccept =
    Boolean(fullReviewRun?.status === "succeeded" && !fullReviewRun.qualityAcceptedAt);
  const launchInfo = launchEndpointCopy(
    Boolean(estimate?.cloudflareReady),
    displayPipe,
    locale,
  );
  const latestReadyVersion = (versions.data ?? []).find(
    (v: Row) =>
      v.status === "ready" &&
      (!displayPipe?.runs.versionId || v.id === displayPipe.runs.versionId),
  );

  // Determine right-hand single-action inspector content + mobile sticky CTA
  const renderPrimaryAction = () => {
    // 1. Legacy standalone paused/active AgentRun (when no SitePipeline is active)
    if (!active && (standalonePausedRun || standaloneActiveRun)) {
      const legacyRun = standalonePausedRun ?? standaloneActiveRun!;
      return (
        <div className="s45-inspector-card">
          <p className="s45-inspector-kicker">
            {zh ? "进行中的单步任务" : "Standalone run in progress"}
          </p>
          <p className="s45-status-pill" role="status">
            {t(legacyRun.status)}
          </p>
          <p className="s45-inspector-desc">
            {standalonePausedRun
              ? zh
                ? "检测到未完成的单步任务，请先查看处理原因或取消后再继续。"
                : "An unfinished standalone task is paused. Inspect or resolve it before continuing."
              : zh
                ? "单步任务正在后台运行，可以离开页面稍后回来查看。"
                : "A standalone task is running in the background."}
          </p>
          <button
            type="button"
            className="gs-btn gs-btn-primary s45-full-btn"
            onClick={() => setTab("runs")}
          >
            {standalonePausedRun
              ? zh
                ? "查看未完成的处理"
                : "View unfinished activity"
              : zh
                ? "查看处理进度"
                : "View progress"}
          </button>
        </div>
      );
    }

    // 2. Active SitePipeline: Paused
    if (active?.status === "paused") {
      const blocker = describeWorkbenchBlocker(
        active.pauseCode ?? "PIPELINE_PAUSED",
        locale,
      );
      const needsConsent = Boolean(active.requiresReconsent);
      const roleBlocked =
        active.requiredRole === "admin" && !isAdmin;
      return (
        <div className="s45-inspector-card is-warning">
          <p className="s45-inspector-kicker">
            <AlertTriangle size={14} aria-hidden="true" />
            {zh ? "建站已暂停" : "Pipeline paused"}
          </p>
          <h3 className="s45-inspector-title">{blocker.title}</h3>
          <p className="s45-inspector-desc">{blocker.action}</p>
          {roleBlocked && (
            <p className="notice warning" role="note">
              {zh
                ? "此项需要组织管理员处理。"
                : "An organization administrator is required."}
            </p>
          )}
          {needsConsent && canEdit && (
            <label className="mac-check-row s45-consent-box">
              <input
                type="checkbox"
                checked={reconsent}
                onChange={(e) => setReconsent(e.target.checked)}
              />
              <span>
                {zh
                  ? "我已确认最新站点资料与范围变化，重新同意继续本次建站并使用 AI 额度。"
                  : "I confirm the updated site scope and give fresh consent to resume using AI allowance."}
              </span>
            </label>
          )}
          <div className="s45-inspector-actions">
            {canEdit && (
              <button
                type="button"
                className="gs-btn gs-btn-primary s45-full-btn"
                disabled={busy || (needsConsent && !reconsent) || roleBlocked}
                onClick={resumePipeline}
              >
                <Play size={14} aria-hidden="true" />
                {zh ? "恢复继续" : "Resume pipeline"}
              </button>
            )}
            {blocker.route === "facts" && (
              <Link className="gs-btn s45-full-btn" to="/facts">
                {zh ? "前往公司资料确认" : "Open Company Info"}
              </Link>
            )}
            {blocker.route === "publishing" && (
              <Link
                className="gs-btn s45-full-btn"
                to={`/sites/${site.id}/publishing`}
              >
                {zh ? "打开发布设置" : "Open Publishing Settings"}
              </Link>
            )}
            {!blocker.route && blocker.tab && (
              <button
                type="button"
                className="gs-btn s45-full-btn"
                onClick={() => setTab(blocker.tab!)}
              >
                {blocker.tab === "settings"
                  ? zh
                    ? "前往站点设置"
                    : "Open Site Settings"
                  : zh
                    ? "前往编辑页面"
                    : "Open Pages"}
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                className="gs-btn s45-full-btn"
                disabled={busy}
                onClick={cancelPipeline}
              >
                <XCircle size={14} aria-hidden="true" />
                {zh ? "取消本次建站任务" : "Cancel pipeline"}
              </button>
            )}
          </div>
        </div>
      );
    }

    // 3. Active SitePipeline: Background running stages
    if (active && running) {
      const lbl = statusLabels[active.status]?.[zh ? 0 : 1] ?? active.status;
      return (
        <div className="s45-inspector-card is-running">
          <p className="s45-inspector-kicker">
            <RefreshCw size={14} className="s45-spin" aria-hidden="true" />
            {zh ? "自动推进中" : "Running automatically"}
          </p>
          <h3 className="s45-inspector-title" role="status">
            {lbl}
          </h3>
          <p className="s45-inspector-desc">
            {zh
              ? "你可以随时关闭或离开页面，进度和已生成的页面会自动保留，回来即可继续。"
              : "You can leave this page anytime. Completed outputs and progress are saved automatically."}
          </p>
          {canEdit && (
            <button
              type="button"
              className="gs-btn s45-full-btn"
              disabled={busy}
              onClick={cancelPipeline}
            >
              <XCircle size={14} aria-hidden="true" />
              {zh ? "取消任务" : "Cancel pipeline"}
            </button>
          )}
        </div>
      );
    }

    // 4. Active SitePipeline: Step 2 waiting_plan_confirm
    if (active?.status === "waiting_plan_confirm") {
      return (
        <div className="s45-inspector-card">
          <p className="s45-inspector-kicker">
            {zh ? "第 2 步 · 确认网站方案" : "Step 2 · Confirm plan"}
          </p>
          <h3 className="s45-inspector-title">
            {zh
              ? `核对这 ${planNodes.length} 个规划栏目`
              : `Review these ${planNodes.length} planned pages`}
          </h3>
          <p className="s45-inspector-desc">
            {zh
              ? "确认后，系统将自动生成两套差异化真实样稿（每套含首页 + 代表性详情页）。"
              : "Once confirmed, we will automatically generate two distinct design samples (homepage + detail page)."}
          </p>
          {planExceedsMax && (
            <label className="mac-check-row s45-consent-box">
              <input
                type="checkbox"
                checked={reconsent}
                onChange={(e) => setReconsent(e.target.checked)}
              />
              <span>
                {zh
                  ? `当前 ${planNodes.length} 页超出初始上限（${active.consentScope.maxPages} 页），重新同意覆盖全部规划页面。`
                  : `${planNodes.length} pages exceed the initial cap (${active.consentScope.maxPages}). Give fresh consent to cover all planned pages.`}
              </span>
            </label>
          )}
          {!isAdmin ? (
            <p className="notice warning" role="note">
              <ShieldAlert size={14} aria-hidden="true" />{" "}
              {zh
                ? "确认网站方案需要管理员权限。你可以先在左侧调整栏目草稿。"
                : "Administrator role is required to confirm the plan."}
            </p>
          ) : (
            <button
              type="button"
              className="gs-btn gs-btn-primary s45-full-btn"
              disabled={busy || (planExceedsMax && !reconsent)}
              onClick={confirmPlan}
            >
              <Check size={14} aria-hidden="true" />
              {zh ? "确认栏目并生成两套样稿" : "Confirm plan & create 2 samples"}
            </button>
          )}
        </div>
      );
    }

    // 5. Active SitePipeline: Step 3 Beat 1 waiting_design_choice
    if (active?.status === "waiting_design_choice") {
      return (
        <div className="s45-inspector-card">
          <p className="s45-inspector-kicker">
            {zh ? "第 3 步 · 对比并选定样稿方向" : "Step 3 · Choose sample direction"}
          </p>
          <h3 className="s45-inspector-title">
            {activeDirection?.label ??
              (sampleKey === "primary"
                ? zh
                  ? "方向 A"
                  : "Direction A"
                : zh
                  ? "方向 B"
                  : "Direction B")}
          </h3>
          <p className="s45-inspector-desc">
            {zh
              ? "左侧预览为只读试看，切换方向不会改动草稿。选定后系统将写入试点 2 页并立即自动跑试点截图检查。"
              : "Previews are read-only with zero writes. Choosing a direction saves the 2 pilot drafts and runs automatic pilot screenshot checks."}
          </p>
          {canEdit ? (
            <button
              type="button"
              className="gs-btn gs-btn-primary s45-full-btn"
              disabled={busy || !activeDirection}
              onClick={() => chooseDesign(sampleKey)}
            >
              <Check size={14} aria-hidden="true" />
              {zh ? "选这个方向并检查试点 2 页" : "Use this direction & check pilot pages"}
            </button>
          ) : (
            <p className="notice" role="note">
              {zh ? "只读角色，请联系编辑或管理员选择方向。" : "Read-only role."}
            </p>
          )}
        </div>
      );
    }

    // 6. Active SitePipeline: Step 3 Beat 2 waiting_pilot_approval
    if (active?.status === "waiting_pilot_approval") {
      const pilotBlocked = active.pauseCode === "PILOT_QUALITY_BLOCKED";
      return (
        <div className="s45-inspector-card">
          <p className="s45-inspector-kicker">
            {zh ? "第 3 步 · 确认试点页面截图" : "Step 3 · Confirm pilot screenshots"}
          </p>
          <h3 className="s45-inspector-title">
            {pilotBlocked
              ? zh
                ? "请先修复试点 2 页阻断项"
                : "Resolve pilot 2-page issues first"
              : zh
                ? "试点 2 页截图已就绪"
                : "Pilot 2-page screenshots ready"}
          </h3>
          <p className="s45-inspector-desc">
            {pilotBlocked
              ? zh
                ? "修改试点页面后点击下方按钮，仅重跑试点 2 页截图检查。"
                : "After editing the flagged pilot page, retry only the 2-page pilot check."
              : zh
                ? "由管理员一键确认试点截图并批准两页后，系统将自动续跑余下所有页面与整站检查。"
                : "Once an admin confirms pilot screenshots and approves both pages, remaining pages and full review run automatically."}
          </p>
          {pilotBlocked ? (
            <div className="s45-inspector-actions">
              <button
                type="button"
                className="gs-btn s45-full-btn"
                onClick={() => setTab("pages")}
              >
                {zh ? "打开页面修复" : "Edit pilot pages"}
              </button>
              {canEdit && (
                <button
                  type="button"
                  className="gs-btn gs-btn-primary s45-full-btn"
                  disabled={busy}
                  onClick={retryPilotReview}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  {zh ? "仅重跑试点 2 页检查" : "Retry pilot 2-page check"}
                </button>
              )}
            </div>
          ) : !isAdmin ? (
            <p className="notice warning" role="note">
              <ShieldAlert size={14} aria-hidden="true" />{" "}
              {zh
                ? "确认试点截图并批准两页需要管理员权限。"
                : "Administrator role is required to confirm pilot screenshots and approve both pages."}
            </p>
          ) : (
            <button
              type="button"
              className="gs-btn gs-btn-primary s45-full-btn"
              disabled={busy}
              onClick={confirmPilot}
            >
              <CheckCheck size={14} aria-hidden="true" />
              {zh
                ? "确认试点截图并继续生成其余页面"
                : "Confirm pilot & generate remaining pages"}
            </button>
          )}
        </div>
      );
    }

    // 7. Active SitePipeline: Step 4 ready_to_launch
    if (active?.status === "ready_to_launch") {
      const readinessIssues = allReadinessIssues;
      const blockedByAdminDeploy = launchInfo.requiresAdmin && !isAdmin;
      const canLaunchNow =
        canEdit &&
        !blockedByAdminDeploy &&
        readinessIssues.length === 0 &&
        !fullReviewNeedsAccept &&
        launchConfirm;

      return (
        <div className="s45-inspector-card">
          <p className="s45-inspector-kicker">
            {zh ? "第 4 步 · 检查与上线" : "Step 4 · Check & launch"}
          </p>
          <span className="mac-count-badge">{launchInfo.badge}</span>
          <h3 className="s45-inspector-title">
            {readinessIssues.length === 0 && !fullReviewNeedsAccept
              ? zh
                ? "全部门禁已通过，可以确认构建"
                : "All checks passed — ready to launch"
              : zh
                ? `还有 ${readinessIssues.length + (fullReviewNeedsAccept ? 1 : 0)} 项上线前事项`
                : `${readinessIssues.length + (fullReviewNeedsAccept ? 1 : 0)} items to finish before launch`}
          </h3>
          <div className="s45-inspector-actions">
            {fullReviewNeedsAccept &&
              (isAdmin ? (
                <button
                  type="button"
                  className="gs-btn gs-btn-primary s45-full-btn"
                  disabled={busy}
                  onClick={acceptFullReview}
                >
                  <Check size={14} aria-hidden="true" />
                  {zh ? "确认整站截图检查" : "Confirm full-site review"}
                </button>
              ) : (
                <p className="notice warning" role="note">
                  {zh
                    ? "需管理员确认最新整站截图检查。"
                    : "Admin must confirm the latest full-site screenshot review."}
                </p>
              ))}
            {approvablePages.length > 0 &&
              (isAdmin ? (
                <button
                  type="button"
                  className="gs-btn gs-btn-primary s45-full-btn"
                  disabled={busy}
                  onClick={batchApproveReady}
                >
                  <CheckCheck size={14} aria-hidden="true" />
                  {zh
                    ? `一键批量批准 (${approvablePages.length} 页)`
                    : `Batch approve (${approvablePages.length} pages)`}
                </button>
              ) : (
                <p className="notice warning" role="note">
                  {zh
                    ? `还有 ${approvablePages.length} 页需管理员批准。`
                    : `${approvablePages.length} pages await administrator approval.`}
                </p>
              ))}
            {blockedByAdminDeploy && (
              <p className="notice warning" role="note">
                <ShieldAlert size={14} aria-hidden="true" />{" "}
                {zh
                  ? "已配置 Cloudflare 正式部署，需管理员确认上线。"
                  : "Cloudflare live deployment requires an administrator."}
              </p>
            )}
            {readinessIssues.length === 0 &&
              !fullReviewNeedsAccept &&
              !blockedByAdminDeploy &&
              canEdit && (
                <>
                  <label className="mac-check-row s45-consent-box">
                    <input
                      type="checkbox"
                      checked={launchConfirm}
                      onChange={(e) => setLaunchConfirm(e.target.checked)}
                    />
                    <span>
                      {launchInfo.mode === "cloudflare"
                        ? zh
                          ? "我已核对页面与域名设置，确认执行构建并正式上线到 Cloudflare。"
                          : "I verified pages and domain settings and confirm live Cloudflare build & deploy."
                        : zh
                          ? "我已核对全部页面，确认构建静态预览与 ZIP 导出包（不会自动公开发布）。"
                          : "I verified all pages and confirm static preview & ZIP export build (not publicly deployed)."}
                    </span>
                  </label>
                  <button
                    type="button"
                    className="gs-btn gs-btn-primary s45-full-btn"
                    disabled={busy || !canLaunchNow}
                    onClick={launchSite}
                  >
                    <Rocket size={14} aria-hidden="true" />
                    {launchInfo.buttonLabel}
                  </button>
                </>
              )}
            <Link
              className="gs-btn s45-full-btn"
              to={`/sites/${site.id}/publishing`}
            >
              {zh ? "打开发布与域名设置" : "Open publishing & domain settings"}
            </Link>
          </div>
        </div>
      );
    }

    // 8. Completed pipeline
    if (displayPipe?.status === "completed") {
      return (
        <div className="s45-inspector-card is-done">
          <p className="s45-inspector-kicker">
            <Check size={14} aria-hidden="true" />
            {launchInfo.completedTitle}
          </p>
          <h3 className="s45-inspector-title">
            {displayPipe.launchOutcome === "deployed"
              ? zh
                ? "网站确已上线"
                : "Your site is live"
              : zh
                ? "构建预览与 ZIP 已就绪"
                : "Preview & ZIP export ready"}
          </h3>
          <p className="s45-inspector-desc">{launchInfo.completedHint}</p>
          <div className="s45-inspector-actions">
            {latestReadyVersion && (
              <>
                <a
                  className="gs-btn gs-btn-primary s45-full-btn"
                  href={`/api/v1/site-versions/${latestReadyVersion.id}/preview/`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={14} aria-hidden="true" />
                  {zh ? "打开完整静态预览" : "Open full static preview"}
                </a>
                <a
                  className="gs-btn s45-full-btn"
                  href={`/api/v1/site-versions/${latestReadyVersion.id}/export`}
                >
                  <Download size={14} aria-hidden="true" />
                  {zh ? "下载部署 ZIP 包" : "Download deployment ZIP"}
                </a>
              </>
            )}
            <Link
              className="gs-btn s45-full-btn"
              to={`/sites/${site.id}/canvas`}
            >
              {zh ? "去画布改字换图" : "Edit copy & images in Canvas"}
            </Link>
          </div>
        </div>
      );
    }

    if (site.demoOnly) {
      return (
        <div className="s45-inspector-card">
          <h3 className="s45-inspector-title">
            {zh ? "从样站到正式网站" : "From demo to your own website"}
          </h3>
          <p className="s45-inspector-desc">
            {zh
              ? "先浏览样站的页面结构。准备好自己的产品和公司资料后，再新建正式网站。"
              : "Explore the demo pages, then start a new site with your own products and company details."}
          </p>
          {canEdit && (
            <Link className="gs-btn" to="/sites/new">
              {zh ? "新建正式网站" : "Create a real site"}
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
          )}
        </div>
      );
    }

    // 9. No active SitePipeline yet:
    // Preserve legacy guide primary button when user already confirmed plan manually (e.g. e2e/sites.spec.ts),
    // while showcasing the S45 one-stop start card!
    const needsManualDesign =
      Boolean(site.planConfirmed && !site.designDirection);
    const blockers = (estimate?.startBlockers ?? []).filter(
      (b) => b !== "PIPELINE_ALREADY_ACTIVE",
    );

    return (
      <div className="s45-inspector-card">
        <p className="s45-inspector-kicker">
          {zh ? "一站式建站" : "One-stop build"}
        </p>
        <h3 className="s45-inspector-title">
          {needsManualDesign
            ? zh
              ? "继续选择首页设计或发起整站生成"
              : "Choose a design or run full build"
            : zh
              ? "准备好资料后，一键发起整站生成"
              : "Start your one-stop website build"}
        </h3>
        {estimate && (
          <dl className="s45-estimate-grid">
            <div>
              <dt>{zh ? "预计页面数" : "Est. pages"}</dt>
              <dd>
                {estimate.estimatedPages}
                {zh ? `（上限 ${estimate.maxPages} 页）` : ` (cap ${estimate.maxPages})`}
              </dd>
            </div>
            <div>
              <dt>{zh ? "预计本月额度占比" : "Est. monthly allowance"}</dt>
              <dd>
                {estimate.quotaPercentMin}% – {estimate.quotaPercentMax}%
              </dd>
            </div>
          </dl>
        )}
        {blockers.length > 0 && (
          <div className="s45-blocker-list" role="note">
            {blockers.map((code) => {
              const info = describeWorkbenchBlocker(code, locale);
              return (
                <div key={code} className="s45-blocker-item">
                  <strong>{info.title}</strong>
                  <p>{info.action}</p>
                  {info.route === "facts" && (
                    <Link to="/facts">
                      {zh ? "前往公司资料" : "Open company info"}{" "}
                      <ArrowRight size={13} aria-hidden="true" />
                    </Link>
                  )}
                  {code === "DEMO_ONLY" && (
                    <Link to="/sites/new">
                      {zh ? "新建正式网站" : "Create a real site"}{" "}
                      <ArrowRight size={13} aria-hidden="true" />
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {canEdit && blockers.length === 0 && (
          <>
            <label className="s45-brief-field">
              <span>{zh ? "建站补充偏好（可选）" : "Build preference (optional)"}</span>
              <input
                type="text"
                value={instructions}
                maxLength={1000}
                placeholder={
                  zh
                    ? "例如重点突出定制能力、工业严谨风"
                    : "e.g. emphasize OEM capability and technical specs"
                }
                onChange={(e) => setInstructions(e.target.value)}
              />
            </label>
            <label className="mac-check-row s45-consent-box">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>
                {zh
                  ? `同意将当前资料交给 AI 完成「栏目规划 → 两套样稿 → 试点检查 → 余页生成 → 整站检查」（上限 ${estimate?.maxPages ?? 12} 页，不含改写与正式上线）。`
                  : `I agree to run planning → 2 design samples → pilot check → remaining pages → full check (up to ${estimate?.maxPages ?? 12} pages; excludes rewrites & live launch).`}
              </span>
            </label>
            <button
              type="button"
              className="gs-btn gs-btn-primary s45-full-btn"
              disabled={busy || !consent || !estimate?.canStart}
              onClick={startPipeline}
            >
              {zh ? "开始建站" : "Start building site"}
            </button>
            {!busy && (!consent || !estimate?.canStart) && (
              <p className="mac-disabled-hint">
                {!estimate?.canStart
                  ? zh
                    ? "请先在备料自查中补齐基础资料与产品。"
                    : "Complete the preparation checklist first."
                  : zh
                    ? "请先勾选上方同意框，再点击「开始建站」。"
                    : "Check the consent box above to enable starting."}
              </p>
            )}
          </>
        )}
        {needsManualDesign && (
          <button
            type="button"
            className="gs-btn s45-full-btn"
            onClick={() => setTab("design")}
          >
            {zh ? "选择首页设计" : "Choose a homepage design"}
          </button>
        )}
      </div>
    );
  };

  // Main left stage switches automatically by pipeline state
  const renderMainStage = () => {
    // Stage 2: Plan confirmation
    if (active?.status === "waiting_plan_confirm") {
      const strategy = site.plan?.strategy;
      const gaps: Row[] = buyerReadiness.data?.gaps ?? [];
      return (
        <section className="s45-stage-card" aria-label={zh ? "网站方案" : "Site plan"}>
          <div className="s45-stage-head">
            <div>
              <h2>{zh ? "建议的网站栏目与采购策略" : "Proposed sitemap & buying strategy"}</h2>
              <p className="muted">
                {strategy?.offering ||
                  (zh
                    ? "请核对页面清单与买家决策要点，需要时展开下方编辑器调整。"
                    : "Review the planned pages and buyer focus; expand the editor below to adjust.")}
              </p>
            </div>
            <span className="mac-count-badge">
              {zh ? `${planNodes.length} 个页面` : `${planNodes.length} pages`}
            </span>
          </div>
          {strategy && (
            <div className="s45-strategy-chips">
              {(strategy.decisionFactors ?? []).map((f: string, idx: number) => (
                <span key={idx} className="mac-site-pill">
                  {f}
                </span>
              ))}
            </div>
          )}
          <ol className="s45-plan-list">
            {planNodes.map((n) => (
              <li key={n.key} className="s45-plan-row">
                <div>
                  <strong>{n.title}</strong>
                  <span className="s45-plan-path">{n.path}</span>
                </div>
                <span className="mac-site-pill">{t(n.type)}</span>
              </li>
            ))}
          </ol>
          {gaps.length > 0 && (
            <div className="s45-gap-box">
              <h3>
                {zh
                  ? `待补充的采购资料缺口（${gaps.length} 项）`
                  : `Procurement information gaps (${gaps.length})`}
              </h3>
              <ul>
                {gaps.slice(0, 5).map((g, i) => (
                  <li key={i}>
                    {g.label ?? ct(g.type)} ·{" "}
                    <Link to="/facts">{zh ? "去「公司资料」补充" : "Add in Company Info"}</Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <details className="gs-studio-fold">
            <summary>
              {zh ? "当场调整栏目与页面结构" : "Edit sitemap pages inline"}
            </summary>
            <PlanEditor
              key={site.planRevision}
              site={site}
              products={sources?.products ?? []}
              t={t}
              role={role}
              done={() => onReloadAll()}
            />
          </details>
        </section>
      );
    }

    // Stage 3 Beat 1: Read-only live sample comparison
    if (displayPipe?.status === "waiting_design_choice") {
      const currentSampleKey = `${designRun?.id ?? ""}:${sampleKey}:${samplePage}`;
      const sampleEntry = sampleHtml[currentSampleKey];
      const html = sampleEntry?.html ?? "";
      const sampleCreativeCssUrl =
        designRun?.id && sampleEntry?.creativeHash
          ? `/api/v1/sites/${site.id}/design-proposals/${designRun.id}/${sampleKey}/creative.css?page=${samplePage}&v=${sampleEntry.creativeHash}`
          : null;
      const sampleIsBespoke = /<body\b[^>]*\bbespoke-site\b/.test(html);
      const sampleInteractUrl = sampleIsBespoke
        ? `/api/v1/sites/${site.id}/interact.js`
        : null;
      return (
        <section className="s45-stage-card" aria-label={zh ? "样稿对比" : "Design sample comparison"}>
          <div className="s45-preview-toolbar">
            <div className="s45-segmented" role="tablist" aria-label={zh ? "设计方向" : "Design directions"}>
              {(["primary", "alternate"] as const).map((k) => {
                const dir = directions.find((d) => d.key === k);
                return (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={sampleKey === k}
                    className={"s45-seg-btn" + (sampleKey === k ? " is-active" : "")}
                    onClick={() => setSampleKey(k)}
                  >
                    {dir?.label ?? (k === "primary" ? (zh ? "方向 A" : "Direction A") : zh ? "方向 B" : "Direction B")}
                  </button>
                );
              })}
            </div>
            <div className="s45-segmented">
              <button
                type="button"
                className={"s45-seg-btn" + (samplePage === "home" ? " is-active" : "")}
                onClick={() => setSamplePage("home")}
              >
                {zh ? "首页" : "Home"}
              </button>
              <button
                type="button"
                className={"s45-seg-btn" + (samplePage === "detail" ? " is-active" : "")}
                onClick={() => setSamplePage("detail")}
              >
                {zh ? "代表详情页" : "Detail page"}
              </button>
            </div>
            <div className="s45-segmented">
              <button
                type="button"
                className={"s45-seg-btn" + (device === "desktop" ? " is-active" : "")}
                aria-label={zh ? "电脑预览" : "Desktop preview"}
                onClick={() => setDevice("desktop")}
              >
                <Monitor size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={"s45-seg-btn" + (device === "mobile" ? " is-active" : "")}
                aria-label={zh ? "手机预览" : "Mobile preview"}
                onClick={() => setDevice("mobile")}
              >
                <Smartphone size={14} aria-hidden="true" />
              </button>
            </div>
          </div>

          {rationaleCard && (
            <div className="s45-rationale-card">
              <div className="s45-rationale-meta">
                <span className="mac-site-pill is-theme">{rationaleCard.packLabel}</span>
                <span className="mac-site-pill">{rationaleCard.buyingJourneyLabel}</span>
              </div>
              {rationaleCard.rationale && <p>{rationaleCard.rationale}</p>}
              {rationaleCard.highlights.length > 0 && (
                <div className="s45-strategy-chips">
                  {rationaleCard.highlights.map((h, i) => (
                    <span key={i} className="mac-site-pill">
                      {h}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className={"s45-device-frame is-" + device}>
            {sampleLoading && !html ? (
              <p className="mac-empty-inline" role="status">
                {zh ? "正在渲染真实样稿预览…" : "Rendering live sample preview…"}
              </p>
            ) : html ? (
              <iframe
                title={zh ? "样稿只读预览" : "Read-only sample preview"}
                sandbox={
                  sampleInteractUrl
                    ? "allow-same-origin allow-scripts"
                    : "allow-same-origin"
                }
                srcDoc={trustedPreview(html, {
                  creativeCssUrl: sampleCreativeCssUrl,
                  interactiveScriptUrl: sampleInteractUrl,
                })}
              />
            ) : (
              <p className="mac-empty-inline">
                {zh ? "样稿预览暂不可用，请重试。" : "Sample preview unavailable."}
              </p>
            )}
          </div>

          <details className="gs-studio-fold">
            <summary>{zh ? "品牌标识与 Logo 工作室" : "Brand Wordmark & Logo Studio"}</summary>
            <LogoStudio
              site={site}
              role={role}
              locale={locale}
              t={t}
              onChanged={() => onReloadAll()}
            />
          </details>
        </section>
      );
    }

    // Stage 3 Beat 2: Pilot 2-page screenshot verification
    if (displayPipe?.status === "waiting_pilot_approval") {
      const pilotSteps: Row[] = pilotReviewRun?.steps ?? [];
      return (
        <section className="s45-stage-card" aria-label={zh ? "试点 2 页截图审查" : "Pilot 2-page screenshot review"}>
          <div className="s45-stage-head">
            <div>
              <h2>{zh ? "试点 2 页真实截图与检查结果" : "Pilot 2-page screenshots & checks"}</h2>
              <p className="muted">
                {zh
                  ? "请检查首页与代表详情页的电脑/手机渲染效果，确认无误后再扩展其余全部页面。"
                  : "Inspect desktop and mobile captures of the homepage and representative detail page before generating the rest."}
              </p>
            </div>
          </div>
          <div className="s45-pilot-grid">
            {pilotSteps.map((u) => {
              const findings: Row[] = u.output?.findings ?? [];
              const shots: Row[] = u.output?.screenshots ?? [];
              const pageRow = sitePages.find((p) => p.nodeKey === u.key);
              return (
                <article key={u.key} className="s45-pilot-card">
                  <header className="s45-pilot-card-head">
                    <strong>{u.inputSummary?.pageTitle ?? u.key}</strong>
                    {pageRow && (
                      <Link className="gs-btn gs-btn-sm" to={`/pages/${pageRow.id}`}>
                        {zh ? "打开编辑" : "Edit page"}
                      </Link>
                    )}
                  </header>
                  <div className="s45-shot-strip">
                    {shots
                      .filter((s) => s.width === 1440 || s.width === 375)
                      .map((s) => (
                        <figure key={s.width} className="s45-shot-item">
                          <button
                            type="button"
                            className="s45-shot-zoom-btn"
                            onClick={() =>
                              setLightboxShot({
                                url: s.url,
                                title: u.inputSummary?.pageTitle ?? u.key,
                                width: s.width,
                              })
                            }
                          >
                            <img
                              src={s.url}
                              alt={`${u.key} ${s.width}px`}
                              loading="lazy"
                            />
                            <span className="s45-shot-zoom-badge">
                              <Maximize2 size={12} aria-hidden="true" />
                              {zh ? "点击查看全图" : "View full page"}
                            </span>
                          </button>
                          <figcaption>
                            {s.width === 1440
                              ? zh
                                ? "电脑端 1440px"
                                : "Desktop 1440px"
                              : zh
                                ? "手机端 375px"
                                : "Mobile 375px"}
                          </figcaption>
                        </figure>
                      ))}
                  </div>
                  {findings.length > 0 ? (
                    <ul className="s45-finding-list">
                      {findings.map((f, idx) => (
                        <li
                          key={idx}
                          className={"s45-finding is-" + (f.severity ?? "warning")}
                        >
                          {f.recommendation}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="s45-clean-note">
                      <Check size={14} aria-hidden="true" />
                      {zh ? "浏览器排版与内容检查无阻断项" : "No blocking layout or content issues"}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      );
    }

    // Stage 4: Full-site preview, blockers, and launch progress
    if (
      displayPipe &&
      [
        "generating_content",
        "reviewing_site",
        "ready_to_launch",
        "building",
        "deploying",
        "completed",
      ].includes(displayPipe.status)
    ) {
      const readinessIssues = allReadinessIssues;
      const activeUnits: Row[] =
        displayPipe.status === "generating_content"
          ? (contentRun?.steps ?? [])
          : displayPipe.status === "reviewing_site"
            ? (fullReviewRun?.steps ?? [])
            : [];

      return (
        <section className="s45-stage-card" aria-label={zh ? "整站预览与检查" : "Full-site preview & checks"}>
          <div className="s45-stage-head">
            <div>
              <h2>
                {zh
                  ? "整站成品核对与上线前预览"
                  : "Final Storefront Preview & Pre-Launch Check"}
              </h2>
              <p className="muted">
                {zh
                  ? "在这里逐页抽查最终成片效果，确认无误后在右侧完成检查并上线；如需微调文案或区块，可前往精修驾驶舱。"
                  : "Inspect finished pages below before launching on the right, or open the AI Cockpit to refine individual blocks."}
              </p>
            </div>
            <Link
              to={`/sites/${site.id}/cockpit${previewTargetPage?.id ? `?page=${previewTargetPage.id}` : ""}`}
              className="gs-btn"
            >
              {zh ? "去精修驾驶舱微调 ↗" : "Refine in Cockpit ↗"}
            </Link>
          </div>
          {activeUnits.length > 0 && (
            <div className="s45-unit-progress">
              <h3>
                {displayPipe.status === "generating_content"
                  ? zh
                    ? "余页生成进度"
                    : "Page generation progress"
                  : zh
                    ? "整站检查进度"
                    : "Full-site review progress"}
              </h3>
              <ul className="s45-unit-list">
                {activeUnits.map((u) => (
                  <li key={u.key} className={"s45-unit-pill is-" + u.status}>
                    <span>{u.inputSummary?.pageTitle ?? u.key}</span>
                    <em>{t(u.status)}</em>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {sitePages.length > 0 && (
            <>
              <div className="s45-preview-toolbar">
                <div className="s45-page-tabs" role="tablist">
                  {(() => {
                    const baseLabel = (pg: Row) =>
                      pg.type === "product"
                        ? String(pg.title || "").split(/[|—–]/)[0].trim()
                        : String(
                            pg.presentation?.navigationLabel || pg.title || "",
                          ).trim();
                    const counts = new Map<string, number>();
                    for (const pg of sitePages) {
                      const lbl = baseLabel(pg);
                      counts.set(lbl, (counts.get(lbl) ?? 0) + 1);
                    }
                    return sitePages.map((pg) => {
                      const rawLbl = baseLabel(pg);
                      const isDup = (counts.get(rawLbl) ?? 0) > 1;
                      const seg = String(pg.path || "")
                        .split("/")
                        .filter(Boolean)
                        .pop();
                      const displayLbl =
                        isDup && seg ? `${rawLbl} (${seg})` : rawLbl;
                      return (
                        <button
                          key={pg.id}
                          type="button"
                          role="tab"
                          title={`${pg.title} (${pg.path})`}
                          aria-selected={previewTargetPage?.id === pg.id}
                          className={
                            "s45-seg-btn" +
                            (previewTargetPage?.id === pg.id ? " is-active" : "")
                          }
                          onClick={() => setSelectedPageId(pg.id)}
                        >
                          {displayLbl}
                          {pg.status === "approved" ? " ✓" : ""}
                        </button>
                      );
                    });
                  })()}
                </div>
                <div className="s45-segmented">
                  <button
                    type="button"
                    className={"s45-seg-btn" + (device === "desktop" ? " is-active" : "")}
                    aria-label={zh ? "电脑预览" : "Desktop preview"}
                    onClick={() => setDevice("desktop")}
                  >
                    <Monitor size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={"s45-seg-btn" + (device === "mobile" ? " is-active" : "")}
                    aria-label={zh ? "手机预览" : "Mobile preview"}
                    onClick={() => setDevice("mobile")}
                  >
                    <Smartphone size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className={"s45-device-frame is-" + device}>
                {draftLoading && !draftHtml ? (
                  <p className="mac-empty-inline" role="status">
                    {zh ? "正在加载页面预览…" : "Loading page preview…"}
                  </p>
                ) : draftHtml ? (
                  <iframe
                    title={previewTargetPage?.title ?? "Site preview"}
                    sandbox="allow-same-origin"
                    srcDoc={trustedPreview(draftHtml)}
                  />
                ) : (
                  <p className="mac-empty-inline">
                    {zh ? "选择上方页面查看实时预览。" : "Select a page above to preview."}
                  </p>
                )}
              </div>
            </>
          )}

          {readinessIssues.length > 0 && (
            <div className="s45-blocker-panel">
              <h3>
                {zh
                  ? `上线前需处理项（${readinessIssues.length} 项）`
                  : `Items to resolve before launch (${readinessIssues.length})`}
              </h3>
              <ul className="s45-blocker-list">
                {readinessIssues.map((iss, idx) => {
                  const desc = describeWorkbenchBlocker(iss.code, locale);
                  return (
                    <li key={idx} className="s45-blocker-item">
                      <div>
                        <strong>{desc.title}</strong>
                        {iss.path && <span className="s45-plan-path">{iss.path}</span>}
                        <p>{desc.action}</p>
                      </div>
                      <div className="s45-blocker-meta">
                        {desc.requiredRole && (
                          <span className="mac-site-pill">
                            {desc.requiredRole === "admin"
                              ? zh
                                ? "需管理员"
                                : "Admin"
                              : zh
                                ? "需编辑"
                                : "Editor"}
                          </span>
                        )}
                        {iss.pageId ? (
                          <Link className="gs-btn gs-btn-sm" to={`/pages/${iss.pageId}`}>
                            {zh ? "去处理" : "Fix"}
                          </Link>
                        ) : desc.route === "publishing" ? (
                          <Link
                            className="gs-btn gs-btn-sm"
                            to={`/sites/${site.id}/publishing`}
                          >
                            {zh ? "去设置" : "Configure"}
                          </Link>
                        ) : desc.route === "facts" ? (
                          <Link className="gs-btn gs-btn-sm" to="/facts">
                            {zh ? "去公司资料" : "Company Info"}
                          </Link>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>
      );
    }

    // Stage 1: Prepare materials (default entry & researching/designing/pilot_reviewing progress)
    const activeRunUnits: Row[] =
      active?.status === "researching"
        ? (researchRun?.steps ?? [])
        : active?.status === "designing"
          ? (designRun?.steps ?? [])
          : active?.status === "pilot_reviewing"
            ? (pilotReviewRun?.steps ?? [])
            : [];

    const stageTitle =
      active && running
        ? statusLabels[active.status]?.[zh ? 0 : 1]
        : site.demoOnly
          ? zh
            ? "演示站状态概览"
            : "Demo site overview"
          : sitePages.length > 0 && site.designDirection
            ? zh
              ? "已生成网页草稿，可继续核对与发布"
              : "Draft pages are ready to review and publish"
            : site.planConfirmed
              ? zh
                ? "页面方案已确认，下一步选择设计方向"
                : "Site plan confirmed — choose a design direction"
              : zh
                ? "准备好产品与公司资料，即可开始建站"
                : "Prepare your products and company info to start";
    const stageDesc = site.demoOnly
      ? zh
        ? "此站点为隔离样站，用于体验多页面画布预览、主题切换与检查流程；可直接打开实时画布浏览。"
        : "This isolated sample lets you explore canvas preview, themes, and review flows."
      : sitePages.length > 0 && site.designDirection
        ? zh
          ? "可在画布中直接微调文案与图片，或在「页面」与「发布上线」中完成审批与导出。"
          : "Fine-tune copy and images in Canvas, or review pages and publish."
        : site.planConfirmed
          ? zh
            ? "网站栏目已定稿，可以选择首页设计方向，或发起一站式建站自动完成余下步骤。"
            : "Your sitemap is confirmed. Choose a homepage direction or run one-stop build."
          : zh
            ? "支持上传产品照片、Excel 报价表、画册 PDF 或读取旧站网址；0 产品时填写业务介绍并确认 1 条基础公司资料即可起步。"
            : "Upload product photos, Excel sheets, PDF catalogues, or an existing website; brief-only start works with 1 confirmed company fact.";

    return (
      <section className="s45-stage-card" aria-label={zh ? "建站概览" : "Site build overview"}>
        <div className="s45-stage-head">
          <div>
            <h2>{stageTitle}</h2>
            <p className="muted">{stageDesc}</p>
          </div>
          {canEdit && !running && !site.demoOnly && (
            <button
              type="button"
              className={"gs-btn" + (!sitePages.length && !site.businessBrief?.trim() && !site.productIds?.length ? " gs-btn-primary" : "")}
              onClick={() => setIntakeOpen(true)}
            >
              <FolderUp size={15} aria-hidden="true" />
              {zh ? "上传与导入资料" : "Upload & import materials"}
            </button>
          )}
        </div>

        {terminalFailedPipe && (
          <div className="notice warning s45-terminal-banner" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <div>
              <strong>
                {terminalFailedPipe.status === "failed"
                  ? zh
                    ? "上次一键建站未能完成"
                    : "The previous build did not complete"
                  : zh
                    ? "上次建站任务已取消"
                    : "The previous build was cancelled"}
              </strong>
              <p>
                {terminalFailedPipe.errorCode
                  ? describeWorkbenchBlocker(terminalFailedPipe.errorCode, locale).title
                  : zh
                    ? "已完成的部分草稿已安全保留，可在右侧重新发起或查看下方历史记录。"
                    : "Any completed drafts are preserved. You can start again on the right or inspect history below."}
              </p>
            </div>
          </div>
        )}

        <dl className="s45-kpi-row">
          <div className="s45-kpi-card">
            <dt>{zh ? "已选产品" : "Selected products"}</dt>
            <dd>{sources?.products?.length ?? site.productIds?.length ?? 0}</dd>
          </div>
          <div className="s45-kpi-card">
            <dt>{zh ? "已确认公司资料" : "Confirmed info"}</dt>
            <dd>{confirmedFactCount}</dd>
          </div>
          <div className="s45-kpi-card">
            <dt>{zh ? "已生成页面" : "Drafted pages"}</dt>
            <dd>{sitePages.length}</dd>
          </div>
          <div className="s45-kpi-card">
            <dt>{zh ? "已批准页面" : "Approved pages"}</dt>
            <dd>{approvedCount}</dd>
          </div>
        </dl>

        {activeRunUnits.length > 0 && (
          <div className="s45-unit-progress">
            <h3>{zh ? "实时执行步骤" : "Live execution units"}</h3>
            <ul className="s45-unit-list">
              {activeRunUnits.map((u) => (
                <li key={u.key} className={"s45-unit-pill is-" + u.status}>
                  <span>{u.inputSummary?.pageTitle ?? u.key}</span>
                  <em>{t(u.status)}</em>
                </li>
              ))}
            </ul>
          </div>
        )}

        {site.demoOnly && sitePages.length > 0 ? (
          <Link className="gs-btn gs-btn-primary s45-demo-preview" to={"/sites/" + site.id + "/spatial"}>
            <Layers size={14} aria-hidden="true" />
            {zh ? "查看样站与页面" : "Explore demo pages"}
          </Link>
        ) : (running || sitePages.length > 0) && <div className="s45-quick-links">
          <button type="button" className="gs-btn gs-btn-sm" onClick={() => setTab("settings")}>
            {zh ? "补充业务介绍与产品" : "Edit brief & products"}
          </button>
          <Link className="gs-btn gs-btn-sm" to="/facts">
            {zh ? "核对公司与产品资料" : "Confirm company info"}
          </Link>
          <Link className="gs-btn gs-btn-sm" to={`/sites/${site.id}/canvas`}>
            <Layers size={14} aria-hidden="true" />
            {zh ? "打开实时画布" : "Open live canvas"}
          </Link>
        </div>}

        {!running && !site.demoOnly && (
          <div className="s45-prep-checklist">
            <h3>{zh ? "开建前 3 项备料自查" : "3-step pre-build checklist"}</h3>
            <ul>
              <li
                className={
                  (sources?.products?.length ?? site.productIds?.length ?? 0) >
                    0 || Boolean(site.businessBrief?.trim())
                    ? "is-ready"
                    : ""
                }
              >
                <div>
                  <strong>
                    {zh ? "1. 主打产品与目标市场" : "1. Products & target markets"}
                  </strong>
                  <p>
                    {(sources?.products?.length ?? site.productIds?.length ?? 0) >
                    0
                      ? zh
                        ? `已为本站选用 ${sources?.products?.length ?? site.productIds?.length} 款产品，覆盖 ${(site.targetMarkets ?? []).join("、") || "全球市场"}。`
                        : `${sources?.products?.length ?? site.productIds?.length} product(s) selected for ${(site.targetMarkets ?? []).join(", ") || "global markets"}.`
                      : zh
                        ? "建议至少添加 1–5 款核心产品或导入产品表，也可以仅填业务介绍先起步。"
                        : "Add 1–5 core products or write a short business brief to begin."}
                  </p>
                </div>
                <button
                  type="button"
                  className="gs-btn gs-btn-sm"
                  onClick={() => setTab("settings")}
                >
                  {zh ? "去设置" : "Edit"}
                </button>
              </li>
              <li className={confirmedFactCount > 0 ? "is-ready" : ""}>
                <div>
                  <strong>
                    {zh ? "2. 公司名片与可核对资料" : "2. Verified company profile"}
                  </strong>
                  <p>
                    {confirmedFactCount > 0
                      ? zh
                        ? `已有 ${confirmedFactCount} 条已确认资料，AI 写网页时会严格只引用这些真实信息。`
                        : `${confirmedFactCount} confirmed detail(s) ready for grounded site copy.`
                      : zh
                        ? "还没确认公司基础信息（如公司名、邮箱、交期、认证）。请先填写公司名片，再核对资料。"
                        : "No confirmed company details yet. Fill your Quick Company Profile in 1 minute."}
                  </p>
                </div>
                <Link className="gs-btn gs-btn-sm" to="/facts">
                  {zh ? "填公司名片" : "Company info"}
                </Link>
              </li>
              <li className={sitePages.length > 0 ? "is-ready" : ""}>
                <div>
                  <strong>
                    {zh ? "3. 产品实拍图与品牌画册" : "3. Product photos & catalogues"}
                  </strong>
                  <p>
                    {zh
                      ? "支持一次拖拽上传多张产品图、报价表 Excel 或 PDF 画册，AI 会自动帮你排进网站页面。"
                      : "Drag & drop multiple product photos, Excel sheets, or PDF catalogues for automatic layout."}
                  </p>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    className="gs-btn gs-btn-sm"
                    onClick={() => setIntakeOpen(true)}
                  >
                    {zh ? "批量上传" : "Upload"}
                  </button>
                )}
              </li>
            </ul>
          </div>
        )}
      </section>
    );
  };

  const renderStage4Workbench = () => {
    const readinessIssues = allReadinessIssues;
    const activeUnits: Row[] =
      displayPipe?.status === "generating_content"
        ? (contentRun?.steps ?? [])
        : displayPipe?.status === "reviewing_site"
          ? (fullReviewRun?.steps ?? [])
          : [];
    const baseLabel = (pg: Row) =>
      pg.type === "product"
        ? String(pg.title || "").split(/[|—–]/)[0].trim()
        : String(pg.presentation?.navigationLabel || pg.title || "").trim();

    return (
      <div className="s45-s4-shell">
        {/* Left Fixed Control Rail: Unified Restrained Inspector */}
        <aside className="s45-s4-rail is-unified" aria-label={zh ? "上线核对与页面清单" : "Launch checklist & pages"}>
          <div className="s45-s4-rail-action">
            {renderPrimaryAction()}
          </div>

          {sitePages.length > 0 && (
            <div className="s45-s4-pages-card">
              <div className="s45-s4-pages-head">
                <strong>{zh ? "网站页面" : "Pages"}</strong>
                <span className="s45-s4-pages-count">
                  {approvedCount}/{sitePages.length}{" "}
                  {zh ? "已审" : "approved"}
                </span>
              </div>
              <div className="s45-s4-page-list" role="tablist" aria-label={zh ? "切换预览页面" : "Select page preview"}>
                {sitePages.map((pg) => {
                  const isActive = previewTargetPage?.id === pg.id;
                  const approved = pg.status === "approved";
                  return (
                    <button
                      key={pg.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      title={`${pg.title} (${pg.path})`}
                      className={"s45-s4-page-row" + (isActive ? " is-active" : "")}
                      onClick={() => setSelectedPageId(pg.id)}
                    >
                      <span
                        className={"s45-s4-dot " + (approved ? "is-ok" : "is-warn")}
                        aria-hidden="true"
                      />
                      <span className="s45-s4-page-copy">
                        <strong>{baseLabel(pg)}</strong>
                        <small>{pg.path}</small>
                      </span>
                      {approved && (
                        <Check size={12} className="s45-s4-check" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {readinessIssues.length > 0 && (
            <details className="s45-s4-rail-fold">
              <summary>
                <span className="s45-s4-issue-sum">
                  <span className="s45-s4-dot is-warn" aria-hidden="true" />
                  <span>
                    {zh
                      ? `待处理项 (${readinessIssues.length})`
                      : `Pending (${readinessIssues.length})`}
                  </span>
                </span>
              </summary>
              <ul className="s45-s4-issue-list">
                {readinessIssues.slice(0, 10).map((iss, idx) => {
                  const desc = describeWorkbenchBlocker(iss.code, locale);
                  return (
                    <li key={idx} className="s45-s4-issue-item">
                      <div>
                        <strong>{desc.title}</strong>
                        <small>
                          {iss.path ? `${iss.path} · ` : ""}
                          {desc.action}
                        </small>
                      </div>
                      {iss.pageId ? (
                        <button
                          type="button"
                          className="gs-btn gs-btn-sm"
                          onClick={() => setSelectedPageId(String(iss.pageId))}
                        >
                          {zh ? "查看" : "View"}
                        </button>
                      ) : desc.tab ? (
                        <button
                          type="button"
                          className="gs-btn gs-btn-sm"
                          onClick={() => setTab(desc.tab!)}
                        >
                          {zh ? "处理" : "Fix"}
                        </button>
                      ) : desc.route === "publishing" ? (
                        <button
                          type="button"
                          className="gs-btn gs-btn-sm"
                          onClick={() => setTab("publish")}
                        >
                          {zh ? "去设置" : "Settings"}
                        </button>
                      ) : null}
                    </li>
                  );
                })}
                {readinessIssues.length > 10 && (
                  <li className="s45-s4-issue-more">
                    <button
                      type="button"
                      className="gs-btn gs-btn-sm"
                      onClick={() => setTab("quality")}
                    >
                      {zh
                        ? `查看全部 ${readinessIssues.length} 项 ↗`
                        : `View all ${readinessIssues.length} ↗`}
                    </button>
                  </li>
                )}
              </ul>
            </details>
          )}

          <div className="s45-s4-rail-foot">
            <button
              type="button"
              className="s45-s4-foot-link"
              onClick={() => setTab("runs")}
            >
              <span>
                {zh
                  ? `生成与运行记录 (${siteRuns.length})`
                  : `Build & Run Log (${siteRuns.length})`}
              </span>
              <ExternalLink size={12} aria-hidden="true" />
            </button>
          </div>
        </aside>

        {/* Right Full-Height Immersive Preview Stage */}
        <section className="s45-s4-stage" aria-label={zh ? "整站实时预览" : "Live storefront preview"}>
          {activeUnits.length > 0 && (
            <div className="s45-unit-progress">
              <h3>
                {displayPipe?.status === "generating_content"
                  ? zh
                    ? "余页生成进度"
                    : "Page generation progress"
                  : zh
                    ? "整站检查进度"
                    : "Full-site review progress"}
              </h3>
              <ul className="s45-unit-list">
                {activeUnits.map((u) => (
                  <li key={u.key} className={"s45-unit-pill is-" + u.status}>
                    <span>{u.inputSummary?.pageTitle ?? u.key}</span>
                    <em>{t(u.status)}</em>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="s45-s4-browser">
            <header className="s45-s4-browser-bar">
              <div className="s45-s4-browser-left">
                <span className="sp-traffic-lights" aria-hidden="true">
                  <span className="tl-red" />
                  <span className="tl-amber" />
                  <span className="tl-green" />
                </span>
                <div className="s45-s4-url-pill" title={previewTargetPage?.title ?? ""}>
                  <strong>{previewTargetPage ? baseLabel(previewTargetPage) : site.name}</strong>
                  <span>{previewTargetPage?.path ?? "/"}</span>
                </div>
                {previewTargetPage && (
                  <span
                    className={
                      "sn-badge " +
                      (previewTargetPage.status === "approved"
                        ? "is-teal"
                        : "is-amber")
                    }
                  >
                    {previewTargetPage.status === "approved"
                      ? zh
                        ? "已批准"
                        : "Approved"
                      : zh
                        ? "待审核"
                        : "Draft"}
                  </span>
                )}
              </div>

              <div className="s45-s4-browser-right">
                <div className="s45-segmented">
                  <button
                    type="button"
                    className={"s45-seg-btn" + (device === "desktop" ? " is-active" : "")}
                    aria-label={zh ? "电脑预览" : "Desktop preview"}
                    title={zh ? "桌面端 1440px" : "Desktop 1440px"}
                    onClick={() => setDevice("desktop")}
                  >
                    <Monitor size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={"s45-seg-btn" + (device === "mobile" ? " is-active" : "")}
                    aria-label={zh ? "手机预览" : "Mobile preview"}
                    title={zh ? "移动端 390px" : "Mobile 390px"}
                    onClick={() => setDevice("mobile")}
                  >
                    <Smartphone size={14} aria-hidden="true" />
                  </button>
                </div>
                <Link
                  to={`/sites/${site.id}/cockpit${previewTargetPage?.id ? `?page=${previewTargetPage.id}` : ""}`}
                  className="gs-btn gs-btn-sm"
                >
                  {zh ? "精修此页 ↗" : "Refine ↗"}
                </Link>
                <Link
                  to={`/sites/${site.id}/preview`}
                  className="gs-btn gs-btn-sm gs-btn-ghost"
                  title={zh ? "全屏预览网站" : "Open full site preview"}
                  aria-label={zh ? "全屏预览网站" : "Open full site preview"}
                >
                  <ExternalLink size={13} aria-hidden="true" />
                </Link>
              </div>
            </header>

            {device === "desktop" ? (
              <div
                ref={s4BrowserBodyRef}
                className="sp-browser-body s45-s4-desktop-body"
                data-desktop-scale={s4Scale}
              >
                {draftLoading && !draftHtml ? (
                  <p className="mac-empty-inline" role="status">
                    {zh ? "正在加载页面预览…" : "Loading page preview…"}
                  </p>
                ) : draftHtml ? (
                  <iframe
                    key={previewTargetPage?.id ?? "preview"}
                    className="sp-preview-iframe"
                    title={previewTargetPage?.title ?? "Site preview"}
                    sandbox={
                      /<body\b[^>]*\bbespoke-site\b/.test(draftHtml) &&
                      previewTargetPage?.id
                        ? "allow-same-origin allow-scripts"
                        : "allow-same-origin"
                    }
                    srcDoc={trustedPreview(draftHtml, {
                      hideScrollbar: true,
                      creativeCssUrl: draftCreativeCssUrl,
                      interactiveScriptUrl:
                        /<body\b[^>]*\bbespoke-site\b/.test(draftHtml) &&
                        previewTargetPage?.id
                          ? `/api/v1/pages/${previewTargetPage.id}/interact.js`
                          : null,
                    })}
                  />
                ) : (
                  <p className="mac-empty-inline">
                    {zh ? "选择左侧页面查看实时预览。" : "Select a page on the left to preview."}
                  </p>
                )}
              </div>
            ) : (
              <div className="s45-s4-mobile-stage">
                <div className="sp-device-mobile s45-s4-phone-device">
                  <span className="sp-phone-hw-btn is-mute" aria-hidden="true" />
                  <span className="sp-phone-hw-btn is-vol-up" aria-hidden="true" />
                  <span className="sp-phone-hw-btn is-vol-dn" aria-hidden="true" />
                  <span className="sp-phone-hw-btn is-power" aria-hidden="true" />
                  <div className="sp-phone-screen">
                    <div className="sp-phone-status" aria-hidden="true">
                      <span className="sp-phone-time">9:41</span>
                      <span className="sp-phone-island">
                        <span className="sp-phone-lens" />
                      </span>
                      <span className="sp-phone-sys-icons">
                        <svg width="14" height="10" viewBox="0 0 14 10" fill="currentColor">
                          <rect x="0.5" y="6.5" width="2.2" height="3" rx="0.6" />
                          <rect x="3.8" y="4.8" width="2.2" height="4.7" rx="0.6" />
                          <rect x="7.1" y="2.8" width="2.2" height="6.7" rx="0.6" />
                          <rect x="10.4" y="0.8" width="2.2" height="8.7" rx="0.6" />
                        </svg>
                        <svg width="13" height="10" viewBox="0 0 14 10" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round">
                          <path d="M1.4 3.4C4.6 0.6 9.4 0.6 12.6 3.4" />
                          <path d="M3.4 5.7C5.4 3.9 8.6 3.9 10.6 5.7" />
                          <circle cx="7" cy="8.4" r="1.05" fill="currentColor" stroke="none" />
                        </svg>
                        <svg width="20" height="10" viewBox="0 0 22 11" fill="none">
                          <rect x="0.75" y="1.25" width="17.5" height="8.5" rx="2.4" stroke="currentColor" strokeWidth="1.2" opacity="0.65" />
                          <rect x="2.2" y="2.7" width="13.2" height="5.6" rx="1.2" fill="currentColor" />
                          <path d="M19.6 3.8V7.2C20.4 6.9 20.9 6.3 20.9 5.5C20.9 4.7 20.4 4.1 19.6 3.8Z" fill="currentColor" opacity="0.6" />
                        </svg>
                      </span>
                    </div>
                    <div className="sp-phone-screen-body">
                      {draftLoading && !draftHtml ? (
                        <p className="mac-empty-inline" role="status">
                          {zh ? "正在加载移动端预览…" : "Loading mobile preview…"}
                        </p>
                      ) : draftHtml ? (
                        <iframe
                          key={(previewTargetPage?.id ?? "preview") + "-m"}
                          className="sp-preview-iframe-mobile"
                          title={(previewTargetPage?.title ?? "Site preview") + " mobile"}
                          sandbox={
                            /<body\b[^>]*\bbespoke-site\b/.test(draftHtml) &&
                            previewTargetPage?.id
                              ? "allow-same-origin allow-scripts"
                              : "allow-same-origin"
                          }
                          srcDoc={trustedPreview(draftHtml, {
                            hideScrollbar: true,
                            creativeCssUrl: draftCreativeCssUrl,
                            interactiveScriptUrl:
                              /<body\b[^>]*\bbespoke-site\b/.test(draftHtml) &&
                              previewTargetPage?.id
                                ? `/api/v1/pages/${previewTargetPage.id}/interact.js`
                                : null,
                          })}
                        />
                      ) : null}
                    </div>
                    <div className="sp-phone-home-indicator" aria-hidden="true">
                      <span className="sp-phone-home-bar" />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    );
  };

  return (
    <div className={"site-guide s45-workbench" + (isStage4Layout ? " is-stage4" : "")}>
      <ol
        className={"s45-ribbon" + (isStage4Layout ? " is-compact" : "")}
        aria-label={zh ? "建站四步进度" : "Four-step build journey"}
      >
        {steps.map((step, index) => (
          <li
            key={step.key}
            className={"s45-ribbon-step is-" + step.state}
            aria-current={step.state === "active" ? "step" : undefined}
          >
            <span className="s45-ribbon-index">
              {step.state === "done" ? <Check size={12} aria-hidden="true" /> : index + 1}
            </span>
            <span>{step.label}</span>
          </li>
        ))}
      </ol>

      <Notice t={t} error={actionError} saved={actionSaved} />

      {isStage4Layout ? (
        renderStage4Workbench()
      ) : (
        <div className="s45-layout">
          <div className="s45-main">{renderMainStage()}</div>
          <aside className="guide-next s45-inspector" aria-label={zh ? "当前操作" : "Current action"}>
            {renderPrimaryAction()}

            <details className="s45-history-fold">
              <summary>
                {zh
                  ? `执行进度与历史记录（${(pipelineList?.items?.length ?? 0)} 次建站 · ${siteRuns.length} 条子任务）`
                  : `Progress & history (${pipelineList?.items?.length ?? 0} builds · ${siteRuns.length} runs)`}
              </summary>
              <div className="s45-history-body">
                {(pipelineList?.items ?? []).length === 0 ? (
                  <p className="muted">
                    {zh ? "尚无一站式建站记录。" : "No one-stop build records yet."}
                  </p>
                ) : (
                  <ul className="s45-history-list">
                    {(pipelineList?.items ?? []).slice(0, 6).map((item) => (
                      <li key={item.id}>
                        <strong>{statusLabels[item.status]?.[zh ? 0 : 1] ?? item.status}</strong>
                        <span>
                          {new Date(item.updatedAt).toLocaleString(
                            zh ? "zh-CN" : "en-US",
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <button
                  type="button"
                  className="gs-btn gs-btn-sm"
                  onClick={() => setTab("runs")}
                >
                  {zh ? "打开完整子任务日志" : "Open full run log"}
                </button>
              </div>
            </details>
          </aside>
        </div>
      )}

      {/* Mobile sticky primary action bar so continue button stays visible while previewing */}
      {active && !running && active.status !== "completed" && (
        <div className="s45-mobile-cta-bar" role="region" aria-label={zh ? "当前主操作" : "Primary action"}>
          <span className="s45-mobile-cta-status">
            {statusLabels[active.status]?.[zh ? 0 : 1] ?? active.status}
          </span>
          {active.status === "waiting_plan_confirm" && isAdmin && (
            <button
              type="button"
              className="gs-btn gs-btn-primary gs-btn-sm"
              disabled={busy || (planExceedsMax && !reconsent)}
              onClick={confirmPlan}
            >
              {zh ? "确认方案" : "Confirm plan"}
            </button>
          )}
          {active.status === "waiting_design_choice" && canEdit && (
            <button
              type="button"
              className="gs-btn gs-btn-primary gs-btn-sm"
              disabled={busy || !activeDirection}
              onClick={() => chooseDesign(sampleKey)}
            >
              {zh ? "选这个方向" : "Use direction"}
            </button>
          )}
          {active.status === "waiting_pilot_approval" &&
            (active.pauseCode === "PILOT_QUALITY_BLOCKED" ? (
              canEdit && (
                <button
                  type="button"
                  className="gs-btn gs-btn-primary gs-btn-sm"
                  disabled={busy}
                  onClick={retryPilotReview}
                >
                  {zh ? "重跑试点检查" : "Retry pilot check"}
                </button>
              )
            ) : (
              isAdmin && (
                <button
                  type="button"
                  className="gs-btn gs-btn-primary gs-btn-sm"
                  disabled={busy}
                  onClick={confirmPilot}
                >
                  {zh ? "确认试点继续" : "Confirm pilot"}
                </button>
              )
            ))}
          {active.status === "paused" && canEdit && (
            <button
              type="button"
              className="gs-btn gs-btn-primary gs-btn-sm"
              disabled={busy || (active.requiresReconsent && !reconsent)}
              onClick={resumePipeline}
            >
              {zh ? "恢复继续" : "Resume"}
            </button>
          )}
        </div>
      )}

      <IntakeDrawer
        zh={zh}
        open={intakeOpen}
        onClose={() => setIntakeOpen(false)}
        onDone={() => {
          onReloadAll();
        }}
      />

      {lightboxShot && (
        <div
          className="mac-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={lightboxShot.title}
          onClick={() => setLightboxShot(null)}
        >
          <div
            className="mac-lightbox-panel"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="mac-lightbox-head">
              <div>
                <strong>{lightboxShot.title}</strong>
                <span>
                  {lightboxShot.width === 1440
                    ? zh
                      ? "电脑端全页截图（1440px）"
                      : "Full desktop capture (1440px)"
                    : zh
                      ? "手机端全页截图（375px）"
                      : "Full mobile capture (375px)"}
                </span>
              </div>
              <button
                type="button"
                className="gs-btn gs-btn-sm"
                onClick={() => setLightboxShot(null)}
              >
                <X size={14} aria-hidden="true" />
                {zh ? "关闭" : "Close"}
              </button>
            </header>
            <div className="mac-lightbox-scroll">
              <img
                src={lightboxShot.url}
                alt={`${lightboxShot.title} ${lightboxShot.width}px`}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
