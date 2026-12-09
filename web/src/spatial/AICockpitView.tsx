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
  ArrowLeft,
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
  RefreshCw,
  ShieldCheck,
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

const SLOT_LEADER_GEOMETRY: Record<
  XraySlot,
  { path: string; targetX: number; targetY: number }
> = {
  "top-brand": {
    path: "M 516 56 L 194 56 L 164 46",
    targetX: 164,
    targetY: 46,
  },
  "mid-specs": {
    path: "M 278 492 L 382 492 L 414 514",
    targetX: 414,
    targetY: 514,
  },
  "bottom-lead": {
    path: "M 654 512 L 708 512 L 736 488",
    targetX: 736,
    targetY: 488,
  },
  "bottom-ready": {
    path: "M 654 574 L 712 574 L 736 548",
    targetX: 736,
    targetY: 548,
  },
};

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
  const pageMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pageMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (pageMenuRef.current && !pageMenuRef.current.contains(e.target as Node)) {
        setPageMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPageMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [pageMenuOpen]);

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
        if (alive) setPreviewHtml(res.html ? trustedPreview(res.html) : "");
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
      <aside className="sp-glass sp-cockpit-rail">
        <header className="sp-cockpit-rail-head">
          <span className="sp-cockpit-bot-icon" aria-hidden="true">
            <Bot size={17} />
          </span>
          <div className="sp-cockpit-rail-title">
            <h1>AI Command Cockpit</h1>
            <p>
              {activeRun
                ? zh
                  ? `执行中 · ${stepLabel(activeRun.step, true)}`
                  : `Running · ${stepLabel(activeRun.step, false)}`
                : zh
                  ? `${pages.length} 页草稿 · 已核对 ${confirmedFacts}/${facts.length} 事实`
                  : `${pages.length} pages · ${confirmedFacts}/${facts.length} facts verified`}
            </p>
          </div>
        </header>

        {/* Page Selector Strip + Compact All-Pages Dropdown (e.g. 1/14 ▾) */}
        {pages.length > 0 && (
          <div className="sp-cockpit-pages-bar">
            <div
              className="sp-cockpit-pages"
              role="tablist"
              aria-label={zh ? "切换精修页面" : "Switch page"}
            >
              {pages.map((p) => {
                const active = p.id === selectedPage?.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={
                      "sp-cockpit-page-pill" +
                      (active ? " is-active" : "") +
                      (p.status === "approved" ? " is-approved" : "")
                    }
                    onClick={() => selectPage(p.id)}
                  >
                    <span
                      className={
                        "sp-mini-dot " +
                        (p.status === "approved" ? "is-ok" : "is-warn")
                      }
                      aria-hidden="true"
                    />
                    <span>{p.presentation?.navigationLabel || p.title}</span>
                  </button>
                );
              })}
            </div>

            <div className="sp-page-picker-wrap" ref={pageMenuRef}>
              <button
                type="button"
                className="sp-page-picker-btn"
                aria-expanded={pageMenuOpen}
                aria-haspopup="listbox"
                title={zh ? "快速切换站点全部页面" : "Jump to any page"}
                onClick={() => setPageMenuOpen((v) => !v)}
              >
                <span>
                  {Math.max(
                    1,
                    pages.findIndex((p) => p.id === selectedPage?.id) + 1,
                  )}
                  /{pages.length}
                </span>
                <ChevronDown size={12} aria-hidden="true" />
              </button>

              {pageMenuOpen && (
                <div
                  className="sp-glass sp-popover sp-page-picker-menu"
                  role="listbox"
                  aria-label={zh ? "全部页面" : "All pages"}
                >
                  {pages.map((p, idx) => {
                    const active = p.id === selectedPage?.id;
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
          </div>
        )}

        {/* Real Execution & Verification Timeline */}
        <div className="sp-timeline">
          {/* Step 1: Products */}
          <div className={"sp-tl-item " + (products.length > 0 ? "is-done" : "is-idle")}>
            <span className="sp-tl-marker" aria-hidden="true">
              <Check size={11} />
            </span>
            <div className="sp-tl-body">
              <strong>
                {zh
                  ? `已接入 ${products.length} 款产品参数`
                  : `${products.length} products connected`}
              </strong>
              {products.length > 0 && (
                <div className="sp-tl-thumbs">
                  {products.slice(0, 5).map((p) => {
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
                    ? "参数已入库，可用于详情页与规格表"
                    : "Catalog synced for product & spec blocks"
                  : zh
                    ? "尚未选用产品，可前往产品库补充"
                    : "No products linked yet"}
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
              ) : (
                <Check size={11} />
              )}
            </span>
            <div className="sp-tl-body">
              <strong>
                {pendingFacts > 0
                  ? zh
                    ? `正在核验事实依据 · ${pendingFacts} 条待确认`
                    : `${pendingFacts} fact(s) pending confirmation`
                  : zh
                    ? `已确认 ${confirmedFacts} 条企业与产品事实`
                    : `${confirmedFacts} facts confirmed`}
              </strong>
              <small>
                {pendingFacts > 0
                  ? zh
                    ? "开启右上角 X-Ray 透视可直接一键确认"
                    : "Toggle X-Ray on to confirm directly over preview"
                  : zh
                    ? "深度事实绑定已就绪"
                    : "Fact grounding ready"}
              </small>
            </div>
          </div>

          {/* Step 3: Pages & Approval */}
          <div
            className={
              "sp-tl-item " +
              (pages.length > 0 && approvedPages === pages.length
                ? "is-done"
                : pages.length > 0
                  ? "is-done"
                  : "is-idle")
            }
          >
            <span className="sp-tl-marker" aria-hidden="true">
              <Check size={11} />
            </span>
            <div className="sp-tl-body">
              <strong>
                {pages.length > 0
                  ? zh
                    ? `页面结构与内容初稿已生成 (${pages.length} 页)`
                    : `${pages.length} page draft(s) generated`
                  : zh
                    ? "等待首次生成网站页面"
                    : "Waiting for initial page generation"}
              </strong>
              <small>
                {pages.length > 0
                  ? zh
                    ? `已批准 ${approvedPages}/${pages.length} 页`
                    : `${approvedPages}/${pages.length} approved`
                  : zh
                    ? "前往建站向导一键启动生成"
                    : "Start generation from Site Guide"}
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
                ) : (
                  <Check size={11} />
                )}
              </span>
              <div className="sp-tl-body">
                <strong>
                  {zh ? "最近任务：" : "Last run: "}
                  {stepLabel(runs[0].step, zh)}
                </strong>
                <small>{runs[0].status}</small>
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
              <ShieldCheck size={11} />
            </span>
            <div className="sp-tl-body">
              <strong>
                {readiness?.ready && !site?.demoOnly
                  ? zh
                    ? "发布前体检与构建预检已就绪"
                    : "Pre-launch checks passed"
                  : zh
                    ? `上线前尚有 ${totalBlockers} 项体检待完成`
                    : `${totalBlockers} pre-launch check(s) remaining`}
              </strong>
              <small>
                {zh
                  ? "支持 Cloudflare 上线或离线导出 ZIP"
                  : "Supports Cloudflare deploy or ZIP export"}
              </small>
            </div>
          </div>
        </div>

        {/* Single-Page Quick Actions */}
        <div className="sp-cockpit-quickbar">
          {selectedPage && (
            <button
              type="button"
              className="sp-mini-btn is-primary"
              disabled={!canApproveCurrent || approvingPage}
              onClick={() => void handleApproveCurrentPage()}
            >
              <CheckCircle2 size={13} aria-hidden="true" />
              <span>
                {selectedPage.status === "approved"
                  ? zh
                    ? "当前页已批准"
                    : "Approved"
                  : approvingPage
                    ? zh
                      ? "批准中…"
                      : "Approving…"
                    : zh
                      ? "批准当前页"
                      : "Approve Page"}
              </span>
            </button>
          )}
          {selectedPage && (
            <Link
              to={`/pages/${selectedPage.id}`}
              className="sp-mini-btn"
              title={zh ? "打开逐块表单精细编辑" : "Open block editor"}
            >
              <FileEdit size={13} aria-hidden="true" />
              <span>{zh ? "块级精编" : "Blocks"}</span>
            </Link>
          )}
          <Link to={`/sites/${id}/spatial`} className="sp-mini-btn">
            <ArrowLeft size={13} aria-hidden="true" />
            <span>{zh ? "画布" : "Canvas"}</span>
          </Link>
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

        {/* Bottom AI Instruction Composer */}
        <form
          className="sp-cockpit-composer"
          onSubmit={(e) => void handleSubmitInstruction(e)}
        >
          <div className="sp-composer-mode-row">
            <button
              type="button"
              className={
                "sp-composer-mode" + (agentStep === "refine" ? " is-active" : "")
              }
              onClick={() => setAgentStep("refine")}
            >
              <Sparkles size={12} aria-hidden="true" />
              <span>{zh ? "单页精修" : "Refine"}</span>
            </button>
            <button
              type="button"
              className={
                "sp-composer-mode" + (agentStep === "review" ? " is-active" : "")
              }
              onClick={() => setAgentStep("review")}
            >
              <ShieldCheck size={12} aria-hidden="true" />
              <span>{zh ? "视觉与质量审查" : "Review"}</span>
            </button>
          </div>

          <textarea
            className="sp-composer-input"
            rows={2}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            disabled={role === "viewer" || submitting || !selectedPage}
            placeholder={
              zh
                ? "发送指令微调当前页，如：“精简首屏副标题并突出交付周期优势”"
                : "Send instructions for this page (e.g. tighten hero copy & highlight lead time)"
            }
            aria-label={zh ? "向 AI 发送精修指令" : "AI refinement instructions"}
          />

          <div className="sp-composer-foot">
            <label className="sp-consent-inline">
              <input
                type="checkbox"
                checked={consent}
                disabled={role === "viewer" || submitting || !selectedPage}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>{zh ? "确认提交 AI 处理" : "Confirm AI run"}</span>
            </label>
            <button
              type="submit"
              className="sp-composer-send"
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

                  <button
                    type="button"
                    className={
                      "sp-chrome-xray-pill" + (xrayEnabled ? " is-on" : "")
                    }
                    aria-pressed={xrayEnabled}
                    onClick={toggleXray}
                  >
                    <Zap size={12} aria-hidden="true" />
                    <span>{xrayEnabled ? "X-Ray ON" : "X-Ray OFF"}</span>
                  </button>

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

              <div className="sp-browser-body">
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

          {/* Overlapping Mobile Phone Live Twin Frame */}
          {deviceMode !== "desktop" && (
            <div
              className={
                "sp-device-mobile" + (deviceMode === "mobile" ? " is-solo" : "")
              }
            >
              <div className="sp-phone-status" aria-hidden="true">
                <span>9:41</span>
                <span className="sp-phone-notch" />
                <span>5G</span>
              </div>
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
                  />
                ) : (
                  <div className="sp-phone-empty">
                    <Smartphone size={20} aria-hidden="true" />
                    <span>{zh ? "移动端预览" : "Mobile preview"}</span>
                  </div>
                )}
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

                    {c.chips && c.chips.length > 0 && (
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
