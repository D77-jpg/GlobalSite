import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Link,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Columns2,
  ExternalLink,
  FileEdit,
  Globe2,
  Loader2,
  Monitor,
  Paperclip,
  RefreshCw,
  Smartphone,
  Sparkles,
  Zap,
} from "lucide-react";
import { api, ApiError } from "../api";
import { rememberPage, rememberSite } from "../current-site";
import type { Locale } from "../i18n";
import { siteMessages } from "../sites-i18n";
import { trustedPreview } from "../trusted-preview";
import { useSpatialShell } from "./SpatialShellContext";
import {
  resolveXrayCallouts,
  type SpatialFactItem,
  type SpatialPageItem,
  type SpatialReadiness,
  type XrayCallout,
  type XraySlot,
} from "./spatial-flow";

type Role = "admin" | "editor" | "viewer";
type DeviceMode = "dual" | "desktop" | "mobile";

type SiteDetail = {
  id: string;
  name: string;
  language?: string;
  status?: string;
  demoMode?: boolean;
  demoOnly?: boolean;
  planConfirmed?: boolean;
  productIds?: string[];
};

type ProductRow = {
  id: string;
  name: string;
  sku?: string;
  primaryImageId?: string | null;
  assetIds?: string[];
};

type AgentRunItem = {
  id: string;
  step: string;
  status: string;
  createdAt?: string;
  pageKey?: string | null;
};

const SCALE_BUCKETS = [
  46, 48, 50, 52, 54, 56, 58, 60, 62, 64, 66, 68, 70, 72, 74, 76, 78, 80, 84, 88, 92, 96, 100,
] as const;

function snapDesktopScale(containerWidth: number): number {
  if (!containerWidth || containerWidth <= 0) return 64;
  const rawPct = Math.round((containerWidth / 1560) * 100);
  let best: number = SCALE_BUCKETS[0];
  let bestDiff = Math.abs(rawPct - best);
  for (const b of SCALE_BUCKETS) {
    const d = Math.abs(rawPct - b);
    if (d < bestDiff) {
      best = b;
      bestDiff = d;
    }
  }
  return best;
}

const SLOT_LEADER_GEOMETRY: Record<
  XraySlot,
  { path: string; targetX: number; targetY: number }
> = {
  "top-brand": {
    path: "M 326 98 L 200 98 L 170 60",
    targetX: 170,
    targetY: 60,
  },
  "mid-specs": {
    path: "M 272 528 L 368 528 L 402 558",
    targetX: 402,
    targetY: 558,
  },
  "bottom-lead": {
    path: "M 684 494 L 728 494 L 752 468",
    targetX: 752,
    targetY: 468,
  },
  "bottom-ready": {
    path: "M 684 552 L 728 552 L 752 526",
    targetX: 752,
    targetY: 526,
  },
};

function runStatusLabel(status: string, zh: boolean): string {
  const map: Record<string, [string, string]> = {
    queued: ["排队中", "Queued"],
    running: ["执行中", "Running"],
    succeeded: ["已完成", "Completed"],
    failed: ["未完成", "Failed"],
    cancelled: ["已取消", "Cancelled"],
  };
  return map[status]?.[zh ? 0 : 1] ?? status;
}

function stepLabel(step: string, zh: boolean): string {
  const map: Record<string, [string, string]> = {
    research: ["市场与结构规划", "Research & Plan"],
    design: ["视觉风格与样稿设计", "Design Direction"],
    content: ["页面文案与区块生成", "Page Content"],
    review: ["质量与视觉检查", "Quality Review"],
    refine: ["单页定向精修", "Page Refine"],
    rewrite: ["整页内容重写", "Page Rewrite"],
  };
  return map[step]?.[zh ? 0 : 1] ?? step;
}

export function AICockpitView({
  locale,
  role,
}: {
  locale: Locale;
  role: Role;
}) {
  const { id = "" } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const zh = locale === "zh";
  const {
    xrayEnabled,
    toggleXray,
    openDrawer,
    setActiveCockpitPageId,
    refreshSites,
    overlayTick,
  } = useSpatialShell();

  const [site, setSite] = useState<SiteDetail | null>(null);
  const [pages, setPages] = useState<SpatialPageItem[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [facts, setFacts] = useState<SpatialFactItem[]>([]);
  const [runs, setRuns] = useState<AgentRunItem[]>([]);
  const [readiness, setReadiness] = useState<SpatialReadiness | null>(null);

  const [previewHtml, setPreviewHtml] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [deviceMode, setDeviceMode] = useState<DeviceMode>("dual");

  const [instruction, setInstruction] = useState(
    () => searchParams.get("prompt") ?? "",
  );
  const [agentStep, setAgentStep] = useState<"refine" | "review">("refine");
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [approvingPage, setApprovingPage] = useState(false);
  const [confirmingFactId, setConfirmingFactId] = useState<string | null>(null);
  const [justConfirmedId, setJustConfirmedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "warn";
    text: string;
  } | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [pageMenuOpen, setPageMenuOpen] = useState(false);
  const [uploadMenuOpen, setUploadMenuOpen] = useState(false);
  const [desktopScale, setDesktopScale] = useState(68);
  const pageMenuRef = useRef<HTMLDivElement>(null);
  const uploadMenuRef = useRef<HTMLDivElement>(null);
  const desktopBodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = desktopBodyRef.current;
    if (!el) return;
    const measure = () => setDesktopScale(snapDesktopScale(el.clientWidth));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [deviceMode]);

  useEffect(() => {
    if (!pageMenuOpen && !uploadMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (pageMenuRef.current && !pageMenuRef.current.contains(e.target as Node)) {
        setPageMenuOpen(false);
      }
      if (
        uploadMenuRef.current &&
        !uploadMenuRef.current.contains(e.target as Node)
      ) {
        setUploadMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPageMenuOpen(false);
        setUploadMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [pageMenuOpen, uploadMenuOpen]);

  const requestedPageId = searchParams.get("page") ?? "";

  useEffect(() => {
    const incomingPrompt = searchParams.get("prompt");
    if (incomingPrompt) {
      setInstruction(incomingPrompt);
    }
  }, [searchParams]);

  useEffect(() => {
    if (id) rememberSite(id);
  }, [id]);

  // Load site, pages, sources (products + facts), runs, readiness
  useEffect(() => {
    if (!id) return;
    let alive = true;
    void Promise.all([
      api<SiteDetail>(`/sites/${id}`),
      api<{ items: SpatialPageItem[] }>(`/sites/${id}/pages`),
      api<{ products?: ProductRow[]; facts?: SpatialFactItem[] }>(
        `/sites/${id}/sources`,
      ),
      api<{ items: SpatialFactItem[] }>("/facts?limit=100").catch(() => ({
        items: [],
      })),
      api<{ items: AgentRunItem[] }>(`/sites/${id}/agent-runs?limit=6`).catch(
        () => ({ items: [] }),
      ),
      api<SpatialReadiness>(`/sites/${id}/readiness`).catch(() => null),
    ])
      .then(([s, p, src, allFacts, r, ready]) => {
        if (!alive) return;
        setSite(s);
        setPages(p.items ?? []);
        setProducts(src.products ?? []);
        const siteProductIds = new Set(s.productIds ?? []);
        const factMap = new Map<string, SpatialFactItem>();
        for (const f of src.facts ?? []) factMap.set(f.id, f);
        for (const f of allFacts.items ?? []) {
          if (f.status === "rejected") continue;
          const isOrg =
            f.subjectType === "organization" || f.scope === "company";
          const matchesProduct =
            (f.subjectId && siteProductIds.has(f.subjectId)) ||
            (f.productId && siteProductIds.has(f.productId));
          if (isOrg || matchesProduct || siteProductIds.size === 0) {
            if (!factMap.has(f.id)) factMap.set(f.id, f);
          }
        }
        setFacts(Array.from(factMap.values()));
        setRuns(r.items ?? []);
        setReadiness(ready);
      })
      .catch(() => {
        if (alive) {
          setFeedback({
            kind: "warn",
            text: zh
              ? "加载精修驾驶舱数据失败，请刷新重试。"
              : "Failed to load cockpit data.",
          });
        }
      });
    return () => {
      alive = false;
    };
  }, [id, reloadTick, overlayTick, zh]);

  const selectedPage = useMemo(() => {
    if (!pages.length) return null;
    if (requestedPageId) {
      const exact = pages.find((p) => p.id === requestedPageId);
      if (exact) return exact;
    }
    return (
      pages.find((p) => p.type === "home" || p.path === "/") ?? pages[0] ?? null
    );
  }, [pages, requestedPageId]);

  useEffect(() => {
    if (id && selectedPage?.id) {
      rememberPage(id, selectedPage.id);
      setActiveCockpitPageId(selectedPage.id);
    }
  }, [id, selectedPage?.id, setActiveCockpitPageId]);

  // Load real page preview HTML
  useEffect(() => {
    if (!selectedPage?.id) {
      setPreviewHtml("");
      return;
    }
    let alive = true;
    setPreviewLoading(true);
    void api<{ html?: string }>(`/pages/${selectedPage.id}/preview`)
      .then((res) => {
        if (alive) {
          setPreviewHtml(
            res.html ? trustedPreview(res.html, { hideScrollbar: true }) : "",
          );
        }
      })
      .catch(() => {
        if (alive) setPreviewHtml("");
      })
      .finally(() => {
        if (alive) setPreviewLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [selectedPage?.id, previewNonce, reloadTick]);

  // Poll active agent run if queued or running
  const activeRun = useMemo(
    () => runs.find((r) => r.status === "queued" || r.status === "running"),
    [runs],
  );

  useEffect(() => {
    if (!activeRun || !id) return;
    const timer = window.setTimeout(() => {
      void api<{ status: string }>(`/agent-runs/${activeRun.id}`)
        .then((res) => {
          if (res.status !== activeRun.status) {
            setReloadTick((n) => n + 1);
            setPreviewNonce((n) => n + 1);
          }
        })
        .catch(() => undefined);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [activeRun, id]);

  const selectPage = useCallback(
    (pageId: string) => {
      const next = new URLSearchParams(searchParams);
      next.set("page", pageId);
      next.delete("prompt");
      setSearchParams(next, { replace: true });
      setActiveCockpitPageId(pageId);
      if (id) rememberPage(id, pageId);
    },
    [id, searchParams, setSearchParams, setActiveCockpitPageId],
  );

  // One-click fact confirmation inside X-Ray callout
  async function handleConfirmFact(callout: XrayCallout) {
    if (!callout.factId || callout.factRevision === undefined) return;
    if (confirmingFactId) return;
    if (callout.demoOnly) {
      setFeedback({
        kind: "warn",
        text: zh
          ? "此条为私有演示资料，不能确认或发布。"
          : "Private demo facts cannot be confirmed.",
      });
      return;
    }
    if (role !== "admin") {
      setFeedback({
        kind: "warn",
        text: zh
          ? "仅组织管理员可以确认公司或产品事实。"
          : "Only organization admins can confirm facts.",
      });
      return;
    }
    setConfirmingFactId(callout.factId);
    setFeedback(null);
    try {
      await api(`/facts/${callout.factId}/confirm`, "POST", {
        revision: callout.factRevision,
      });
      setJustConfirmedId(callout.factId);
      setFeedback({
        kind: "ok",
        text: zh
          ? "事实已确认并锁定，可安全用于当前页与正式发布。"
          : "Fact confirmed and locked.",
      });
      setReloadTick((n) => n + 1);
      setPreviewNonce((n) => n + 1);
    } catch (err: unknown) {
      const code = err instanceof ApiError ? err.code : "";
      setFeedback({
        kind: "warn",
        text:
          siteMessages[code as keyof typeof siteMessages]?.[zh ? 0 : 1] ??
          (zh ? "事实确认未完成，请重试。" : "Could not confirm fact."),
      });
    } finally {
      setConfirmingFactId(null);
    }
  }

  async function handleApproveCurrentPage() {
    if (!selectedPage || approvingPage) return;
    if (role !== "admin") {
      setFeedback({
        kind: "warn",
        text: zh ? "仅组织管理员可批准页面。" : "Admin role required to approve.",
      });
      return;
    }
    if (site?.demoOnly) {
      setFeedback({
        kind: "warn",
        text: zh
          ? "私有演示站点不能批准或正式发布。"
          : "Demo site pages cannot be approved.",
      });
      return;
    }
    setApprovingPage(true);
    setFeedback(null);
    try {
      await api(`/pages/${selectedPage.id}/approve`, "POST", {
        revision: selectedPage.revision,
        reason: "",
      });
      setFeedback({
        kind: "ok",
        text: zh
          ? `已批准页面「${selectedPage.title}」。`
          : `Approved "${selectedPage.title}".`,
      });
      setReloadTick((n) => n + 1);
      refreshSites();
    } catch (err: unknown) {
      const code = err instanceof ApiError ? err.code : "";
      setFeedback({
        kind: "warn",
        text:
          siteMessages[code as keyof typeof siteMessages]?.[zh ? 0 : 1] ??
          (zh
            ? "尚有未确认的必需事实或证据问题，请先完成核对。"
            : "Resolve pending facts or page issues before approving."),
      });
    } finally {
      setApprovingPage(false);
    }
  }

  async function handleSubmitInstruction(e: FormEvent) {
    e.preventDefault();
    if (submitting || !id || !selectedPage) return;
    if (role === "viewer") {
      setFeedback({
        kind: "warn",
        text: zh ? "只读成员无法发起 AI 精修。" : "Viewers cannot run AI tasks.",
      });
      return;
    }
    if (!consent) {
      setFeedback({
        kind: "warn",
        text: zh
          ? "请先勾选下方 AI 执行确认框再发送。"
          : "Please confirm AI execution consent before sending.",
      });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        step: agentStep,
        consent: true,
        ...(selectedPage.nodeKey ? { pageKey: selectedPage.nodeKey } : {}),
        ...(instruction.trim() ? { instructions: instruction.trim() } : {}),
      };
      await api(`/sites/${id}/agent-runs`, "POST", payload, {
        "Idempotency-Key": crypto.randomUUID(),
      });
      setInstruction("");
      setConsent(false);
      setFeedback({
        kind: "ok",
        text: zh
          ? "已提交到 AI 执行队列，完成后将自动刷新双端预览。"
          : "Queued AI task — live preview will refresh upon completion.",
      });
      setReloadTick((n) => n + 1);
    } catch (err: unknown) {
      const code = err instanceof ApiError ? err.code : "";
      setFeedback({
        kind: "warn",
        text:
          siteMessages[code as keyof typeof siteMessages]?.[zh ? 0 : 1] ??
          (zh
            ? "无法发起任务，请检查站点计划状态或 AI 服务配置。"
            : "Could not start task. Check site plan or AI setup."),
      });
    } finally {
      setSubmitting(false);
    }
  }

  const confirmedFacts = facts.filter((f) => f.status === "confirmed").length;
  const pendingFacts = facts.filter((f) => f.status === "candidate").length;
  const approvedPages = pages.filter((p) => p.status === "approved").length;
  const totalBlockers =
    (readiness?.issues?.length ?? 0) +
    (readiness?.pages ?? []).reduce((s, p) => s + (p.issues?.length ?? 0), 0);

  const xrayCallouts = useMemo(
    () =>
      resolveXrayCallouts(
        selectedPage,
        facts,
        readiness,
        site?.name ?? "GlobalSite",
        zh,
      ),
    [selectedPage, facts, readiness, site?.name, zh],
  );

  const previewHost = useMemo(() => {
    const slug = (site?.name || "globalsite")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    return `${slug || "site"}.globalsite.preview${selectedPage?.path ?? "/"}`;
  }, [site?.name, selectedPage?.path]);

  const canApproveCurrent =
    role === "admin" &&
    Boolean(selectedPage) &&
    selectedPage?.status !== "approved" &&
    (selectedPage?.issues?.length ?? 0) === 0 &&
    !site?.demoOnly;

  return (
    <section
      className="sp-cockpit-layout"
      aria-label={zh ? "精修驾驶舱" : "AI Command Cockpit"}
    >
      {/* Left Floating Glass AI Command Cockpit Rail */}
      <aside className="sp-glass sp-cockpit-rail is-refined">
        <header className="sp-cockpit-rail-head">
          <span className="sp-cockpit-bot-icon" aria-hidden="true">
            <Bot size={17} />
          </span>
          <div className="sp-cockpit-rail-title">
            <h1>{zh ? "AI Command Cockpit" : "AI Command Cockpit"}</h1>
            <p>
              {activeRun
                ? zh
                  ? `执行中 · ${stepLabel(activeRun.step, true)}`
                  : `Running · ${stepLabel(activeRun.step, false)}`
                : zh
                  ? `Agent 就绪 · ${pages.length} 页 · ${confirmedFacts}/${facts.length} 事实已核对`
                  : `Ready · ${pages.length} pages · ${confirmedFacts}/${facts.length} verified`}
            </p>
          </div>
        </header>

        {/* Clean Single-Row Active Page Dropdown + Compact Approve/Blocks Actions (Zero Scrollbar!) */}
        {pages.length > 0 && selectedPage && (
          <div className="sn-cockpit-page-row">
            <div className="sp-page-picker-wrap is-grow" ref={pageMenuRef}>
              <button
                type="button"
                className="sn-cockpit-page-trigger"
                aria-expanded={pageMenuOpen}
                aria-haspopup="listbox"
                title={zh ? "切换站点页面" : "Switch page"}
                onClick={() => setPageMenuOpen((v) => !v)}
              >
                <span
                  className={
                    "sp-mini-dot " +
                    (selectedPage.status === "approved" ? "is-ok" : "is-warn")
                  }
                  aria-hidden="true"
                />
                <span className="sn-cockpit-page-name">
                  {selectedPage.presentation?.navigationLabel || selectedPage.title}
                </span>
                <span className="sn-cockpit-page-idx">
                  {Math.max(
                    1,
                    pages.findIndex((p) => p.id === selectedPage.id) + 1,
                  )}
                  /{pages.length}
                </span>
                <ChevronDown size={13} aria-hidden="true" />
              </button>

              {pageMenuOpen && (
                <div
                  className="sp-glass sp-popover sp-page-picker-menu is-full"
                  role="listbox"
                  aria-label={zh ? "全部页面" : "All pages"}
                >
                  {pages.map((p, idx) => {
                    const active = p.id === selectedPage.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        className={
                          "sp-popover-item" + (active ? " is-active" : "")
                        }
                        onClick={() => {
                          selectPage(p.id);
                          setPageMenuOpen(false);
                        }}
                      >
                        <span
                          className={
                            "sp-mini-dot " +
                            (p.status === "approved" ? "is-ok" : "is-warn")
                          }
                          aria-hidden="true"
                        />
                        <span className="sp-picker-item-copy">
                          <strong>
                            {idx + 1}. {p.presentation?.navigationLabel || p.title}
                          </strong>
                          <small>{p.path}</small>
                        </span>
                        {active && <Check size={13} aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              className="sn-cockpit-icon-action is-approve"
              disabled={!canApproveCurrent || approvingPage}
              title={
                selectedPage.status === "approved"
                  ? zh
                    ? "当前页已批准"
                    : "Approved"
                  : zh
                    ? "批准当前页"
                    : "Approve page"
              }
              aria-label={zh ? "批准当前页" : "Approve page"}
              onClick={() => void handleApproveCurrentPage()}
            >
              <CheckCircle2 size={14} aria-hidden="true" />
            </button>
            <Link
              to={`/pages/${selectedPage.id}`}
              className="sn-cockpit-icon-action"
              title={zh ? "打开块级精细编辑" : "Open block editor"}
              aria-label={zh ? "块级精编" : "Block editor"}
            >
              <FileEdit size={14} aria-hidden="true" />
            </Link>
          </div>
        )}

        {/* Real Execution & Verification Timeline */}
        <div className="sp-timeline">
          {/* Step 1: Products */}
          <div className={"sp-tl-item " + (products.length > 0 ? "is-done" : "is-idle")}>
            <span className="sp-tl-marker" aria-hidden="true">
              {products.length > 0 ? <Check size={11} strokeWidth={2.75} /> : null}
            </span>
            <div className="sp-tl-body">
              <strong>
                {zh
                  ? `已提取 ${products.length} 款产品参数`
                  : `${products.length} products synced`}
              </strong>
              {products.length > 0 && (
                <div className="sp-tl-thumbs">
                  {products.slice(0, 6).map((p) => {
                    const imgId = p.primaryImageId || p.assetIds?.[0];
                    return (
                      <span
                        key={p.id}
                        className="sp-tl-thumb"
                        title={p.name}
                      >
                        {imgId ? (
                          <img
                            src={`/api/v1/assets/${imgId}?variant=thumb`}
                            alt={p.name}
                          />
                        ) : (
                          <span>{(p.sku || p.name).slice(0, 3).toUpperCase()}</span>
                        )}
                      </span>
                    );
                  })}
                </div>
              )}
              <small>
                {products.length > 0
                  ? zh
                    ? "参数已入库"
                    : "Catalog synced"
                  : zh
                    ? "未关联产品"
                    : "No products linked"}
              </small>
            </div>
          </div>

          {/* Step 2: Facts Verification */}
          <div
            className={
              "sp-tl-item " +
              (pendingFacts > 0
                ? "is-pulse"
                : confirmedFacts > 0
                  ? "is-done"
                  : "is-idle")
            }
          >
            <span className="sp-tl-marker" aria-hidden="true">
              {pendingFacts > 0 ? (
                <span className="sp-tl-pulse-core" />
              ) : confirmedFacts > 0 ? (
                <Check size={11} strokeWidth={2.75} />
              ) : null}
            </span>
            <div className="sp-tl-body">
              <strong>
                {pendingFacts > 0
                  ? zh
                    ? `正在校验 ${pages.length} 页事实依据 · ${pendingFacts} 条待核对`
                    : `Verifying ${pages.length} pages · ${pendingFacts} pending`
                  : zh
                    ? `已锁定 ${confirmedFacts} 条事实依据`
                    : `${confirmedFacts} facts verified`}
              </strong>
              <small>
                {pendingFacts > 0
                  ? zh
                    ? "开启 X-Ray 可在页面上就地核验"
                    : "Toggle X-Ray to confirm inline"
                  : zh
                    ? "深度事实绑定已就绪"
                    : "Deep fact grounding active"}
              </small>
            </div>
          </div>

          {/* Step 3: Pages & Approval */}
          <div
            className={
              "sp-tl-item " + (pages.length > 0 ? "is-done" : "is-idle")
            }
          >
            <span className="sp-tl-marker" aria-hidden="true">
              {pages.length > 0 ? <Check size={11} strokeWidth={2.75} /> : null}
            </span>
            <div className="sp-tl-body">
              <strong>
                {pages.length > 0
                  ? zh
                    ? "页面结构与设计方案已生成"
                    : "Site structure & design generated"
                  : zh
                    ? "尚未生成页面"
                    : "No pages generated"}
              </strong>
              <small>
                {pages.length > 0
                  ? zh
                    ? `${pages.length} 页初稿就绪 · 已批准 ${approvedPages}/${pages.length}`
                    : `${pages.length} drafts ready · ${approvedPages}/${pages.length} approved`
                  : zh
                    ? "前往建站向导启动"
                    : "Start in Site Guide"}
              </small>
            </div>
          </div>

          {/* Step 4: Latest Real Agent Run */}
          {runs[0] && (
            <div
              className={
                "sp-tl-item " +
                (runs[0].status === "running" || runs[0].status === "queued"
                  ? "is-pulse"
                  : runs[0].status === "succeeded"
                    ? "is-done"
                    : "is-idle")
              }
            >
              <span className="sp-tl-marker" aria-hidden="true">
                {runs[0].status === "running" || runs[0].status === "queued" ? (
                  <Loader2 size={11} className="sp-spin" />
                ) : runs[0].status === "succeeded" ? (
                  <Check size={11} strokeWidth={2.75} />
                ) : null}
              </span>
              <div className="sp-tl-body">
                <strong>
                  {zh ? "最近任务：" : "Last run: "}
                  {stepLabel(runs[0].step, zh)}
                </strong>
                <small>{runStatusLabel(runs[0].status, zh)}</small>
              </div>
            </div>
          )}

          {/* Step 5: Readiness */}
          <div
            className={
              "sp-tl-item " +
              (readiness?.ready && !site?.demoOnly ? "is-done" : "is-idle")
            }
          >
            <span className="sp-tl-marker" aria-hidden="true">
              {readiness?.ready && !site?.demoOnly ? (
                <Check size={11} strokeWidth={2.75} />
              ) : null}
            </span>
            <div className="sp-tl-body">
              <strong>
                {readiness?.ready && !site?.demoOnly
                  ? zh
                    ? "发布前体检与节点预检就绪"
                    : "Pre-launch & edge checks ready"
                  : zh
                    ? `发布前预检待处理 ${totalBlockers} 项`
                    : `${totalBlockers} pre-launch check(s) remaining`}
              </strong>
            </div>
          </div>

          {/* Step 6: SEO & Multilingual Metadata */}
          <div
            className={
              "sp-tl-item " +
              (pages.length > 0 && approvedPages === pages.length
                ? "is-done"
                : "is-idle")
            }
          >
            <span className="sp-tl-marker" aria-hidden="true">
              {pages.length > 0 && approvedPages === pages.length ? (
                <Check size={11} strokeWidth={2.75} />
              ) : null}
            </span>
            <div className="sp-tl-body">
              <strong>
                {zh ? "SEO 与多语言元数据配置" : "SEO & multilingual metadata"}
              </strong>
              <small>
                {(site?.language ?? "en").toUpperCase()}
                {" · "}
                {previewHost ||
                  (zh ? "私有预览环境" : "Private preview host")}
              </small>
            </div>
          </div>
        </div>

        {feedback && (
          <div
            className={
              "sp-cockpit-feedback " +
              (feedback.kind === "ok" ? "is-ok" : "is-warn")
            }
            role="status"
          >
            {feedback.text}
          </div>
        )}

        {/* Bottom Spacious AI Instruction Composer (matching 02) */}
        <form
          className="sp-cockpit-composer is-spacious"
          onSubmit={(e) => void handleSubmitInstruction(e)}
        >
          <div className="sn-composer-input-wrap">
            <Sparkles size={14} className="sn-composer-sparkle" aria-hidden="true" />
            <textarea
              className="sp-composer-input"
              rows={3}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              disabled={role === "viewer" || submitting || !selectedPage}
              placeholder={
                zh
                  ? "发送指令微调当前页，如：“精简首屏副标题并突出交付周期”"
                  : "Send instructions to refine this page…"
              }
              aria-label={zh ? "向 AI 发送精修指令" : "AI refinement instructions"}
            />
          </div>

          <div className="sp-composer-foot">
            <div className="sn-composer-left-tools">
              <div className="sn-upload-menu-wrap" ref={uploadMenuRef}>
                <button
                  type="button"
                  className={
                    "sn-composer-attach" + (uploadMenuOpen ? " is-active" : "")
                  }
                  aria-expanded={uploadMenuOpen}
                  aria-haspopup="menu"
                  title={zh ? "上传素材、产品表、PDF 或抓取旧站" : "Upload files or import data"}
                  onClick={() => setUploadMenuOpen((v) => !v)}
                >
                  <Paperclip size={13} aria-hidden="true" />
                </button>
                {uploadMenuOpen && (
                  <div
                    className="sp-glass sp-popover sn-upload-popover"
                    role="menu"
                    aria-label={zh ? "快速上传资料" : "Quick upload"}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      className="sp-popover-item"
                      onClick={() => {
                        setUploadMenuOpen(false);
                        openDrawer("assets");
                      }}
                    >
                      <span>{zh ? "上传图片与高清素材" : "Upload images & media"}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="sp-popover-item"
                      onClick={() => {
                        setUploadMenuOpen(false);
                        openDrawer("products");
                      }}
                    >
                      <span>{zh ? "导入产品 Excel 报价表" : "Import product Excel"}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="sp-popover-item"
                      onClick={() => {
                        setUploadMenuOpen(false);
                        openDrawer("facts");
                      }}
                    >
                      <span>{zh ? "添加公司事实与资质" : "Add company facts"}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="sp-popover-item"
                      onClick={() => {
                        setUploadMenuOpen(false);
                        openDrawer("website-reads");
                      }}
                    >
                      <span>{zh ? "抓取旧官网迁移资料" : "Scrape legacy website"}</span>
                    </button>
                  </div>
                )}
              </div>
              <button
                type="button"
                className={
                  "sn-composer-chip" + (agentStep === "refine" ? " is-active" : "")
                }
                onClick={() => setAgentStep("refine")}
              >
                {zh ? "精修" : "Refine"}
              </button>
              <button
                type="button"
                className={
                  "sn-composer-chip" + (agentStep === "review" ? " is-active" : "")
                }
                onClick={() => setAgentStep("review")}
              >
                {zh ? "审查" : "Review"}
              </button>
              <label className="sp-consent-inline">
                <input
                  type="checkbox"
                  checked={consent}
                  disabled={role === "viewer" || submitting || !selectedPage}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                <span>{zh ? "同意执行" : "Confirm"}</span>
              </label>
            </div>
            <button
              type="submit"
              className="sp-composer-send"
              title={
                !consent
                  ? zh
                    ? "请先勾选左侧「同意执行」再发送"
                    : "Check Confirm first to run AI"
                  : undefined
              }
              disabled={
                role === "viewer" || submitting || !selectedPage || !consent
              }
            >
              <span>
                {submitting
                  ? zh
                    ? "提交中…"
                    : "Sending…"
                  : zh
                    ? "发送"
                    : "Send"}
              </span>
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          </div>
        </form>
      </aside>

      {/* Right Stage: Twin Desktop + Mobile Live Preview + Optional X-Ray Layer */}
      <div className="sp-cockpit-stage" data-device-mode={deviceMode}>
        <div className="sp-stage-viewport">
          {/* Desktop Browser Frame */}
          {deviceMode !== "mobile" && (
            <div className="sp-glass sp-device-desktop">
              <header className="sp-browser-chrome">
                <div className="sp-traffic-lights" aria-hidden="true">
                  <span className="tl-red" />
                  <span className="tl-amber" />
                  <span className="tl-green" />
                </div>

                <div className="sp-browser-url" title={previewHost}>
                  <Globe2 size={12} aria-hidden="true" />
                  <span>{previewHost}</span>
                  <button
                    type="button"
                    className="sp-url-refresh"
                    aria-label={zh ? "刷新实时预览" : "Refresh preview"}
                    onClick={() => setPreviewNonce((n) => n + 1)}
                  >
                    <RefreshCw
                      size={12}
                      className={previewLoading ? "sp-spin" : ""}
                      aria-hidden="true"
                    />
                  </button>
                </div>

                <div className="sp-chrome-tools">
                  <div
                    className="sp-device-switch"
                    role="group"
                    aria-label={zh ? "预览设备模式" : "Preview layout"}
                  >
                    <button
                      type="button"
                      className={deviceMode === "dual" ? "is-active" : ""}
                      title={zh ? "桌面 + 手机双生同屏" : "Desktop + Mobile twin"}
                      onClick={() => setDeviceMode("dual")}
                    >
                      <Columns2 size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className={deviceMode === "desktop" ? "is-active" : ""}
                      title={zh ? "仅桌面端" : "Desktop only"}
                      onClick={() => setDeviceMode("desktop")}
                    >
                      <Monitor size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      title={zh ? "仅移动端" : "Mobile only"}
                      onClick={() => setDeviceMode("mobile")}
                    >
                      <Smartphone size={13} aria-hidden="true" />
                    </button>
                  </div>

                  {selectedPage && (
                    <Link
                      to={`/sites/${id}/canvas?page=${selectedPage.id}`}
                      className="sp-chrome-ext-btn"
                      title={zh ? "打开全屏可视化画布" : "Open full canvas"}
                    >
                      <ExternalLink size={13} aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </header>

              <div
                ref={desktopBodyRef}
                className="sp-browser-body"
                data-desktop-scale={desktopScale}
              >
                {selectedPage && previewHtml ? (
                  <iframe
                    key={`${selectedPage.id}-${previewNonce}`}
                    className="sp-preview-iframe"
                    sandbox="allow-same-origin"
                    title={
                      zh
                        ? `桌面端实时预览：${selectedPage.title}`
                        : `Desktop preview: ${selectedPage.title}`
                    }
                    srcDoc={previewHtml}
                    onLoad={(e) => {
                      try {
                        e.currentTarget.contentWindow?.scrollTo(0, 0);
                      } catch {
                        // ignore cross-origin restrictions
                      }
                    }}
                  />
                ) : (
                  <div className="sp-preview-empty">
                    {previewLoading ? (
                      <>
                        <Loader2 size={22} className="sp-spin" aria-hidden="true" />
                        <span>{zh ? "正在渲染页面预览…" : "Rendering preview…"}</span>
                      </>
                    ) : (
                      <>
                        <Globe2 size={26} aria-hidden="true" />
                        <strong>
                          {zh ? "当前站点尚未生成网页草稿" : "No generated pages yet"}
                        </strong>
                        <p>
                          {zh
                            ? "前往建站向导一键生成页面后，即可在此进行双端预览与 X-Ray 事实透视。"
                            : "Generate pages from the Site Guide to inspect live previews here."}
                        </p>
                        <Link
                          to={`/sites/${id}?tab=guide`}
                          className="sp-enter-btn"
                        >
                          <span>{zh ? "前往建站向导" : "Open Site Guide"}</span>
                          <ArrowRight size={13} aria-hidden="true" />
                        </Link>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Overlapping Mobile Phone Live Twin Frame (Realistic iPhone 16 Pro Hardware) */}
          {deviceMode !== "desktop" && (
            <div
              className={
                "sp-device-mobile" + (deviceMode === "mobile" ? " is-solo" : "")
              }
            >
              {/* Physical titanium side hardware buttons */}
              <span className="sp-phone-hw-btn is-mute" aria-hidden="true" />
              <span className="sp-phone-hw-btn is-vol-up" aria-hidden="true" />
              <span className="sp-phone-hw-btn is-vol-dn" aria-hidden="true" />
              <span className="sp-phone-hw-btn is-power" aria-hidden="true" />

              {deviceMode === "mobile" && (
                <div className="sp-phone-solo-bar">
                  <button
                    type="button"
                    className="sp-mini-btn"
                    onClick={() => setDeviceMode("dual")}
                  >
                    <Columns2 size={12} aria-hidden="true" />
                    <span>{zh ? "切回双端" : "Twin view"}</span>
                  </button>
                  <button
                    type="button"
                    className={
                      "sp-chrome-xray-pill" + (xrayEnabled ? " is-on" : "")
                    }
                    onClick={toggleXray}
                  >
                    <Zap size={12} aria-hidden="true" />
                    <span>{xrayEnabled ? "X-Ray ON" : "X-Ray OFF"}</span>
                  </button>
                </div>
              )}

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
                  {selectedPage && previewHtml ? (
                    <iframe
                      key={`mob-${selectedPage.id}-${previewNonce}`}
                      className="sp-preview-iframe-mobile"
                      sandbox="allow-same-origin"
                      title={
                        zh
                          ? `移动端实时预览：${selectedPage.title}`
                          : `Mobile preview: ${selectedPage.title}`
                      }
                      srcDoc={previewHtml}
                      onLoad={(e) => {
                        try {
                          e.currentTarget.contentWindow?.scrollTo(0, 0);
                        } catch {
                          // ignore cross-origin restrictions
                        }
                      }}
                    />
                  ) : (
                    <div className="sp-phone-empty">
                      <Smartphone size={20} aria-hidden="true" />
                      <span>{zh ? "移动端预览" : "Mobile preview"}</span>
                    </div>
                  )}
                </div>

                <span className="sp-phone-home-indicator" aria-hidden="true" />
              </div>
            </div>
          )}

          {/* X-Ray Fact-Binding Overlay: COMPLETELY UNMOUNTED when xrayEnabled === false */}
          {xrayEnabled && selectedPage && (
            <div
              className="sp-xray-layer"
              aria-label={zh ? "X-Ray 事实透视标注层" : "X-Ray fact binding overlay"}
            >
              {/* Crisp Dual-Theme SVG Leader Lines */}
              <svg
                className="sp-xray-svg"
                viewBox="0 0 1000 620"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {xrayCallouts.map((c) => {
                  const geo = SLOT_LEADER_GEOMETRY[c.slot];
                  const tone =
                    c.kind === "pending"
                      ? "is-amber"
                      : c.kind === "confirmed"
                        ? "is-teal"
                        : "is-indigo";
                  return (
                    <g key={c.id} className={`sp-xray-leader ${tone}`}>
                      <path d={geo.path} fill="none" className="sp-xray-line-glow" />
                      <path d={geo.path} fill="none" className="sp-xray-line" />
                      <circle
                        cx={geo.targetX}
                        cy={geo.targetY}
                        r="3.2"
                        className="sp-xray-target-ring"
                      />
                      <circle
                        cx={geo.targetX}
                        cy={geo.targetY}
                        r="1.6"
                        className="sp-xray-target-dot"
                      />
                    </g>
                  );
                })}
              </svg>

              {/* Interactive Floating Glass X-Ray Fact Cards (pointer-events: auto ONLY on cards) */}
              {xrayCallouts.map((c) => {
                const isPending = c.kind === "pending";
                const isConfirmed = c.kind === "confirmed";
                const busy = confirmingFactId === c.factId;
                const flashed = justConfirmedId === c.factId;
                return (
                  <div
                    key={c.id}
                    className={
                      `sp-glass sp-xray-card slot-${c.slot} ` +
                      (isPending
                        ? "is-pending"
                        : isConfirmed
                          ? "is-confirmed"
                          : "is-ready") +
                      (flashed ? " is-flash" : "")
                    }
                    data-xray-kind={c.kind}
                  >
                    <div className="sp-xray-card-row">
                      <span className="sp-xray-icon" aria-hidden="true">
                        {isPending ? (
                          <AlertTriangle size={11} />
                        ) : (
                          <CheckCircle2 size={11} />
                        )}
                      </span>
                      <div className="sp-xray-copy" title={c.detail}>
                        <strong className="sp-xray-title">{c.title}</strong>
                      </div>

                      {isPending && c.factId ? (
                        <button
                          type="button"
                          className="sp-xray-confirm-btn"
                          disabled={busy || Boolean(c.demoOnly) || role !== "admin"}
                          title={
                            c.demoOnly
                              ? zh
                                ? "私有演示资料不能确认"
                                : "Demo fact cannot be confirmed"
                              : role !== "admin"
                                ? zh
                                  ? "需管理员权限"
                                  : "Admin required"
                                : zh
                                  ? "一键确认并锁定此事实"
                                  : "Confirm and lock fact"
                          }
                          onClick={() => void handleConfirmFact(c)}
                        >
                          {busy
                            ? zh
                              ? "确认中…"
                              : "Saving…"
                            : c.demoOnly
                              ? zh
                                ? "演示只读"
                                : "Demo"
                              : zh
                                ? "一键确认"
                                : "Confirm"}
                        </button>
                      ) : (
                        <span className="sp-xray-badge">{c.badge}</span>
                      )}
                    </div>

                    {c.slot === "mid-specs" && c.chips && c.chips.length > 0 && (
                      <div className="sp-xray-chips">
                        {c.chips.map((ch) => (
                          <span key={ch} className="sp-xray-chip">
                            {ch}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
