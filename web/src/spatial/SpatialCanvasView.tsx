import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowUpRight,
  BookOpenCheck,
  Boxes,
  Check,
  CheckCheck,
  FileStack,
  GitBranch,
  Globe2,
  Layers3,
  Minus,
  Plus,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { api, ApiError } from "../api";
import { rememberPage, rememberSite } from "../current-site";
import type { Locale } from "../i18n";
import { siteMessages } from "../sites-i18n";
import { trustedPreview } from "../trusted-preview";
import { useSpatialShell } from "./SpatialShellContext";
import {
  buildCubicBezierPath,
  computeAnchorPoint,
  extractPageFactIds,
  stepZoom,
  type Point,
  type SpatialFactItem,
  type SpatialPageItem,
  type SpatialReadiness,
  type ZoomLevel,
} from "./spatial-flow";

type Role = "admin" | "editor" | "viewer";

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

type AssetRow = {
  id: string;
  filename?: string;
  originalName?: string;
};

type FlowEdge = {
  id: string;
  kind: "kb" | "sub";
  d: string;
  from: Point;
  to: Point;
  active?: boolean;
};

export function SpatialCanvasView({
  locale,
  role,
}: {
  locale: Locale;
  role: Role;
}) {
  const { id = "" } = useParams();
  const zh = locale === "zh";
  const navigate = useNavigate();
  const {
    setActiveCockpitPageId,
    setCommandOpen,
    refreshSites,
    drawer,
    openDrawer,
    overlayTick,
  } = useSpatialShell();

  const [site, setSite] = useState<SiteDetail | null>(null);
  const [pages, setPages] = useState<SpatialPageItem[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [facts, setFacts] = useState<SpatialFactItem[]>([]);
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [imageCount, setImageCount] = useState(0);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, true>>({});
  const imageAssetIds = useMemo(() => new Set(assets.map((a) => a.id)), [assets]);
  const [readiness, setReadiness] = useState<SpatialReadiness | null>(null);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState("");
  const [toast, setToast] = useState<{ kind: "ok" | "warn"; text: string } | null>(
    null,
  );

  const [zoom, setZoom] = useState<ZoomLevel>(100);
  const [lineageMode, setLineageMode] = useState(false);
  const [showAllSubpages, setShowAllSubpages] = useState(false);
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);
  const [dockPrompt, setDockPrompt] = useState("");
  const [approving, setApproving] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const worldRef = useRef<HTMLDivElement>(null);
  const [worldSize, setWorldSize] = useState({ w: 1200, h: 640 });
  const [edges, setEdges] = useState<FlowEdge[]>([]);

  useEffect(() => {
    if (id) rememberSite(id);
  }, [id]);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    setLoading(true);
    setErrorText("");
    void Promise.all([
      api<SiteDetail>(`/sites/${id}`),
      api<{ items: SpatialPageItem[] }>(`/sites/${id}/pages`),
      api<{ products?: ProductRow[]; facts?: SpatialFactItem[] }>(
        `/sites/${id}/sources`,
      ),
      api<{ items: SpatialFactItem[] }>("/facts?limit=100").catch(() => ({
        items: [],
      })),
      api<{ items: AssetRow[]; total?: number }>("/assets?kind=image&limit=100").catch(() => ({
        items: [],
        total: 0,
      })),
      api<SpatialReadiness>(`/sites/${id}/readiness`).catch(() => null),
    ])
      .then(([siteRes, pagesRes, sourcesRes, allFactsRes, assetsRes, readyRes]) => {
        if (!alive) return;
        setSite(siteRes);
        setPages(pagesRes.items ?? []);
        setProducts(sourcesRes.products ?? []);
        const siteProductIds = new Set(siteRes.productIds ?? []);
        const factMap = new Map<string, SpatialFactItem>();
        for (const f of sourcesRes.facts ?? []) factMap.set(f.id, f);
        for (const f of allFactsRes.items ?? []) {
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
        setAssets(assetsRes.items ?? []);
        setImageCount(assetsRes.total ?? assetsRes.items.length);
        setReadiness(readyRes);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        const code = err instanceof ApiError ? err.code : "";
        setErrorText(
          siteMessages[code as keyof typeof siteMessages]?.[zh ? 0 : 1] ??
            (zh ? "未能加载画布数据，请重试。" : "Failed to load spatial canvas."),
        );
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [id, reloadTick, overlayTick, zh]);

  const homePage = useMemo(
    () =>
      pages.find((p) => p.type === "home" || p.path === "/") ?? pages[0] ?? null,
    [pages],
  );

  const allSubpages = useMemo(
    () => pages.filter((p) => p.id !== homePage?.id),
    [pages, homePage],
  );

  const visibleSubpages = useMemo(
    () => (showAllSubpages ? allSubpages.slice(0, 8) : allSubpages.slice(0, 4)),
    [allSubpages, showAllSubpages],
  );

  // Lazy-fetch live preview HTML for hero + visible subpages (max 5)
  const previewTargets = useMemo(() => {
    const ids: string[] = [];
    if (homePage?.id) ids.push(homePage.id);
    for (const p of visibleSubpages.slice(0, 4)) ids.push(p.id);
    return ids;
  }, [homePage?.id, visibleSubpages]);

  useEffect(() => {
    if (!previewTargets.length) return;
    let alive = true;
    const missing = previewTargets.filter((pid) => !(pid in previews));
    if (!missing.length) return;
    void Promise.all(
      missing.map((pid) =>
        api<{ html?: string; creativeHash?: string | null }>(`/pages/${pid}/preview`)
          .then(
            (res) =>
              [
                pid,
                res.html
                  ? trustedPreview(res.html, {
                      hideScrollbar: true,
                      creativeCssUrl: res.creativeHash
                        ? `/api/v1/pages/${pid}/creative.css?v=${res.creativeHash}`
                        : null,
                    })
                  : "",
              ] as const,
          )
          .catch(() => [pid, ""] as const),
      ),
    ).then((pairs) => {
      if (!alive) return;
      setPreviews((prev) => {
        const next = { ...prev };
        for (const [pid, html] of pairs) {
          if (html) next[pid] = html;
        }
        return next;
      });
    });
    return () => {
      alive = false;
    };
  }, [previewTargets, previews]);

  // Measure actual port DOM anchors in unscaled world coordinates
  const recomputeEdges = useCallback(() => {
    const worldEl = worldRef.current;
    if (!worldEl) return;
    const worldRect = worldEl.getBoundingClientRect();
    if (worldRect.width <= 0 || worldRect.height <= 0) return;

    const w = worldEl.offsetWidth;
    const h = worldEl.offsetHeight;
    setWorldSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));

    const getPort = (name: string): Point | null => {
      const el = worldEl.querySelector<HTMLElement>(`[data-port="${name}"]`);
      if (!el) return null;
      return computeAnchorPoint(el.getBoundingClientRect(), worldRect, zoom);
    };

    const nextEdges: FlowEdge[] = [];
    const heroIn = getPort("hero-in");
    if (heroIn) {
      for (const kb of ["kb-products", "kb-facts", "kb-assets"] as const) {
        const from = getPort(kb);
        if (from) {
          nextEdges.push({
            id: `${kb}->hero`,
            kind: "kb",
            from,
            to: heroIn,
            d: buildCubicBezierPath(from, heroIn),
            active: lineageMode || hoveredNode === kb || hoveredNode === "hero",
          });
        }
      }
    }

    const heroOut = getPort("hero-out");
    if (heroOut) {
      visibleSubpages.forEach((sp, idx) => {
        const portName = `sub-${idx}`;
        const to = getPort(portName);
        if (to) {
          nextEdges.push({
            id: `hero->${sp.id}`,
            kind: "sub",
            from: heroOut,
            to,
            d: buildCubicBezierPath(heroOut, to),
            active:
              lineageMode || hoveredNode === sp.id || hoveredNode === "hero",
          });
        }
      });
    }

    setEdges(nextEdges);
  }, [zoom, visibleSubpages, lineageMode, hoveredNode]);

  useLayoutEffect(() => {
    recomputeEdges();
    const raf = requestAnimationFrame(recomputeEdges);
    const timer = window.setTimeout(recomputeEdges, 220);
    const worldEl = worldRef.current;
    let observer: ResizeObserver | null = null;
    if (worldEl && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => recomputeEdges());
      observer.observe(worldEl);
    }
    window.addEventListener("resize", recomputeEdges);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      observer?.disconnect();
      window.removeEventListener("resize", recomputeEdges);
    };
  }, [recomputeEdges, loading, pages.length, showAllSubpages]);

  const openCockpit = useCallback(
    (pageId?: string, promptText?: string) => {
      const targetId = pageId || homePage?.id || "";
      if (targetId && id) {
        rememberPage(id, targetId);
        setActiveCockpitPageId(targetId);
      }
      const params = new URLSearchParams();
      if (targetId) params.set("page", targetId);
      if (promptText?.trim()) params.set("prompt", promptText.trim());
      const qs = params.toString();
      navigate(`/sites/${id}/cockpit${qs ? `?${qs}` : ""}`);
    },
    [id, homePage?.id, navigate, setActiveCockpitPageId],
  );

  const confirmedFacts = facts.filter((f) => f.status === "confirmed").length;
  const candidateFacts = facts.filter((f) => f.status === "candidate").length;
  const approvedPagesCount = pages.filter((p) => p.status === "approved").length;
  const approvablePages = useMemo(
    () =>
      pages.filter(
        (p) => p.status !== "approved" && (p.issues?.length ?? 0) === 0,
      ),
    [pages],
  );
  const homeBoundFactCount = extractPageFactIds(homePage).length;
  const blockerCount =
    (readiness?.issues?.length ?? 0) +
    (readiness?.pages ?? []).reduce((s, p) => s + (p.issues?.length ?? 0), 0);

  async function handleBatchApprove() {
    if (approving || !id) return;
    if (role !== "admin") {
      setToast({
        kind: "warn",
        text: zh
          ? "仅组织管理员可执行批量审批。"
          : "Only organization admins can batch approve pages.",
      });
      return;
    }
    if (site?.demoOnly) {
      setToast({
        kind: "warn",
        text: zh
          ? "当前为私有演示站，演示内容不能审批或发布。"
          : "Demo sites cannot be approved or published.",
      });
      return;
    }
    if (approvablePages.length === 0) {
      setToast({
        kind: "warn",
        text: zh
          ? "当前没有满足审批条件（0 阻断且未批准）的页面。"
          : "No unapproved pages currently pass all checks.",
      });
      return;
    }
    setApproving(true);
    setToast(null);
    try {
      await api(`/sites/${id}/pages/batch-approve`, "POST", {
        items: approvablePages.map((p) => ({ id: p.id, revision: p.revision })),
      });
      setToast({
        kind: "ok",
        text: zh
          ? `已批量批准 ${approvablePages.length} 个页面。`
          : `Approved ${approvablePages.length} page(s).`,
      });
      setReloadTick((n) => n + 1);
      refreshSites();
    } catch (err: unknown) {
      const code = err instanceof ApiError ? err.code : "";
      setToast({
        kind: "warn",
        text:
          siteMessages[code as keyof typeof siteMessages]?.[zh ? 0 : 1] ??
          (zh ? "批量审批未完成，请先确认必需事实。" : "Batch approval failed."),
      });
    } finally {
      setApproving(false);
    }
  }

  function handleDockSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = dockPrompt.trim();
    if (!trimmed) {
      setCommandOpen(true);
      return;
    }
    setDockPrompt("");
    openCockpit(homePage?.id, trimmed);
  }

  if (loading && !site) {
    return (
      <section className="sp-canvas-stage is-loading" aria-busy="true">
        <div className="sp-glass sp-canvas-loader">
          <Sparkles size={18} aria-hidden="true" />
          <span>{zh ? "正在装载空间画布与数据流…" : "Loading spatial canvas…"}</span>
        </div>
      </section>
    );
  }

  if (errorText && !site) {
    return (
      <section className="sp-canvas-stage is-loading">
        <div className="sp-glass sp-canvas-loader">
          <span>{errorText}</span>
          <button
            type="button"
            className="sp-mini-btn"
            onClick={() => setReloadTick((n) => n + 1)}
          >
            {zh ? "重试" : "Retry"}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      className={"sp-canvas-stage" + (lineageMode ? " is-lineage" : "")}
      aria-label={zh ? "全景画布" : "Spatial Canvas"}
    >
      {toast && (
        <div
          className={
            "sp-glass sp-floating-toast " +
            (toast.kind === "ok" ? "is-ok" : "is-warn")
          }
          role="status"
        >
          <span>{toast.text}</span>
          <button
            type="button"
            className="sp-toast-close"
            aria-label={zh ? "关闭提示" : "Dismiss"}
            onClick={() => setToast(null)}
          >
            ×
          </button>
        </div>
      )}

      {/* Zoomable Spatial Canvas Viewport */}
      <div className="sp-canvas-viewport">
        <div
          ref={worldRef}
          className="sp-canvas-world"
          data-zoom={zoom}
        >
          {/* Native Zero-Dependency SVG Cubic Bézier Layer */}
          <svg
            className="sp-flow-svg"
            viewBox={`0 0 ${worldSize.w} ${worldSize.h}`}
            aria-hidden="true"
          >
            <defs>
              <linearGradient
                id="sp-grad-kb"
                gradientUnits="userSpaceOnUse"
                x1="0"
                y1="0"
                x2={worldSize.w}
                y2="0"
              >
                <stop offset="0%" className="sp-stop-kb-start" />
                <stop offset="100%" className="sp-stop-kb-end" />
              </linearGradient>
              <linearGradient
                id="sp-grad-sub"
                gradientUnits="userSpaceOnUse"
                x1="0"
                y1="0"
                x2={worldSize.w}
                y2="0"
              >
                <stop offset="0%" className="sp-stop-sub-start" />
                <stop offset="100%" className="sp-stop-sub-end" />
              </linearGradient>
              <filter
                id="sp-edge-glow"
                filterUnits="userSpaceOnUse"
                x="-40"
                y="-40"
                width={worldSize.w + 80}
                height={worldSize.h + 80}
              >
                <feGaussianBlur stdDeviation="2.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {edges.map((edge) => (
              <g
                key={edge.id}
                className={
                  "sp-edge-group " +
                  (edge.kind === "kb" ? "is-kb" : "is-sub") +
                  (edge.active ? " is-active" : "")
                }
              >
                <path
                  d={edge.d}
                  className="sp-edge-halo"
                  fill="none"
                />
                <path
                  d={edge.d}
                  className="sp-edge-stroke"
                  stroke={
                    edge.kind === "kb" ? "url(#sp-grad-kb)" : "url(#sp-grad-sub)"
                  }
                  fill="none"
                />
                <path
                  d={edge.d}
                  className="sp-edge-pulse"
                  fill="none"
                />
                <circle
                  cx={edge.from.x}
                  cy={edge.from.y}
                  r="3.2"
                  className="sp-edge-dot"
                />
                <circle
                  cx={edge.to.x}
                  cy={edge.to.y}
                  r="3.5"
                  className="sp-edge-dot is-target"
                />
              </g>
            ))}
          </svg>

          {/* Column 1: Knowledge Base Input Nodes */}
          <div className="sp-col-kb">
            <div className="sp-kb-frame">
              <div className="sp-kb-eyebrow">
                {zh ? "企业知识库" : "KNOWLEDGE BASE"}
              </div>

              {/* Node 1: Product Library */}
              <article
                className={
                  "sp-glass sp-node sp-kb-node" +
                  (drawer === "products" ? " is-drawer-active" : "")
                }
                onMouseEnter={() => setHoveredNode("kb-products")}
                onMouseLeave={() => setHoveredNode(null)}
              >
                <button
                  type="button"
                  className="sp-kb-link"
                  onClick={() => openDrawer("products")}
                >
                  <header className="sp-node-head">
                    <span className="sp-node-title">
                      <Boxes size={14} aria-hidden="true" />
                      {zh
                        ? `${products.length} 款产品库`
                        : `${products.length} Products`}
                    </span>
                    <span
                      className={
                        "sp-pill-badge " +
                        (products.length > 0 ? "is-teal" : "is-amber")
                      }
                    >
                      {products.length > 0
                        ? zh
                          ? "已解析 ✓"
                          : "Parsed ✓"
                        : zh
                          ? "待导入"
                          : "Empty"}
                    </span>
                  </header>
                  <div className="sp-kb-thumbs">
                    {products.length > 0 ? (
                      products.slice(0, 4).map((p) => {
                        const candidates = [
                          ...(p.primaryImageId ? [p.primaryImageId] : []),
                          ...(p.assetIds ?? []),
                        ];
                        const imgId =
                          candidates.find(
                            (cid) => imageAssetIds.has(cid) && !brokenThumbs[cid],
                          ) ?? null;
                        return (
                          <div
                            key={p.id}
                            className="sp-kb-thumb"
                            title={p.name}
                          >
                            {imgId ? (
                              <img
                                src={`/api/v1/assets/${imgId}?variant=thumb`}
                                alt={p.name}
                                loading="lazy"
                                onError={() =>
                                  setBrokenThumbs((prev) =>
                                    prev[imgId] ? prev : { ...prev, [imgId]: true },
                                  )
                                }
                              />
                            ) : (
                              <span className="sp-kb-thumb-fallback">
                                {(p.sku || p.name).slice(0, 4).toUpperCase()}
                              </span>
                            )}
                          </div>
                        );
                      })
                    ) : (
                      <div className="sp-kb-empty-row">
                        {zh ? "点击导入产品目录或表格" : "Import product catalog"}
                      </div>
                    )}
                  </div>
                  <span className="sp-kb-manage-hint">
                    <span>{zh ? "管理产品库" : "Manage products"}</span>
                    <ArrowUpRight size={11} aria-hidden="true" />
                  </span>
                </button>
                <span
                  className="sp-port sp-port-right is-kb"
                  data-port="kb-products"
                  aria-hidden="true"
                />
              </article>

              {/* Node 2: Company Facts */}
              <article
                className={
                  "sp-glass sp-node sp-kb-node" +
                  (drawer === "facts" ? " is-drawer-active" : "")
                }
                onMouseEnter={() => setHoveredNode("kb-facts")}
                onMouseLeave={() => setHoveredNode(null)}
              >
                <button
                  type="button"
                  className="sp-kb-link"
                  onClick={() => openDrawer("facts")}
                >
                  <header className="sp-node-head">
                    <span className="sp-node-title">
                      <BookOpenCheck size={14} aria-hidden="true" />
                      {zh
                        ? `${facts.length} 条公司事实`
                        : `${facts.length} Facts`}
                    </span>
                    <span
                      className={
                        "sp-pill-badge " +
                        (candidateFacts > 0
                          ? "is-amber"
                          : confirmedFacts > 0
                            ? "is-teal"
                            : "is-muted")
                      }
                    >
                      {candidateFacts > 0
                        ? zh
                          ? `${candidateFacts} 待核对`
                          : `${candidateFacts} pending`
                        : confirmedFacts > 0
                          ? zh
                            ? "✓ 已确认"
                            : "✓ Confirmed"
                          : zh
                            ? "待补充"
                            : "Empty"}
                    </span>
                  </header>
                  <div className="sp-kb-fact-lines">
                    {facts.length > 0 ? (
                      facts.slice(0, 3).map((f) => (
                        <div key={f.id} className="sp-kb-fact-line">
                          <span
                            className={
                              "sp-mini-dot " +
                              (f.status === "confirmed" ? "is-ok" : "is-warn")
                            }
                            aria-hidden="true"
                          />
                          <span className="sp-kb-fact-text">
                            {f.value || f.key || "—"}
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="sp-kb-empty-row">
                        {zh ? "填公司名片或从画册提取事实" : "Add company facts"}
                      </div>
                    )}
                  </div>
                  <span className="sp-kb-manage-hint">
                    <span>{zh ? "核对与管理" : "Review facts"}</span>
                    <ArrowUpRight size={11} aria-hidden="true" />
                  </span>
                </button>
                <span
                  className="sp-port sp-port-right is-kb"
                  data-port="kb-facts"
                  aria-hidden="true"
                />
              </article>

              {/* Node 3: High-Res Media Assets */}
              <article
                className={
                  "sp-glass sp-node sp-kb-node" +
                  (drawer === "assets" ? " is-drawer-active" : "")
                }
                onMouseEnter={() => setHoveredNode("kb-assets")}
                onMouseLeave={() => setHoveredNode(null)}
              >
                <button
                  type="button"
                  className="sp-kb-link"
                  onClick={() => openDrawer("assets")}
                >
                  <header className="sp-node-head">
                    <span className="sp-node-title">
                      <FileStack size={14} aria-hidden="true" />
                      {zh
                        ? `${imageCount} 张图片`
                        : `${imageCount} Images`}
                    </span>
                    <span
                      className={
                        "sp-pill-badge " +
                        (assets.length > 0 ? "is-teal" : "is-muted")
                      }
                    >
                      {assets.length > 0
                        ? zh
                          ? "✓ 已同步"
                          : "✓ Synced"
                        : zh
                          ? "待上传"
                          : "Empty"}
                    </span>
                  </header>
                  <div className="sp-kb-thumbs">
                    {assets.length > 0 ? (
                      assets.slice(0, 4).map((a) => (
                        <div
                          key={a.id}
                          className="sp-kb-thumb"
                          title={a.originalName || a.filename || ""}
                        >
                          <img
                            src={`/api/v1/assets/${a.id}?variant=thumb`}
                            alt={a.originalName || a.filename || "media"}
                            loading="lazy"
                          />
                        </div>
                      ))
                    ) : (
                      <div className="sp-kb-empty-row">
                        {zh ? "点击拖拽上传产品实拍与场景图" : "Upload product images"}
                      </div>
                    )}
                  </div>
                  <span className="sp-kb-manage-hint">
                    <span>{zh ? "管理素材库" : "Manage media"}</span>
                    <ArrowUpRight size={11} aria-hidden="true" />
                  </span>
                </button>
                <span
                  className="sp-port sp-port-right is-kb"
                  data-port="kb-assets"
                  aria-hidden="true"
                />
              </article>
            </div>
          </div>

          {/* Column 2: Center Hero Live Preview Node */}
          <div className="sp-col-hero">
            <article
              className={
                "sp-glass sp-node sp-hero-node" +
                (homePage?.status === "approved" ? " is-approved" : "")
              }
              data-node-id={homePage?.id ?? "hero-empty"}
              onMouseEnter={() => setHoveredNode("hero")}
              onMouseLeave={() => setHoveredNode(null)}
              onDoubleClick={() => {
                if (homePage) openCockpit(homePage.id);
              }}
            >
              <span
                className="sp-port sp-port-left is-kb"
                data-port="hero-in"
                aria-hidden="true"
              />
              {visibleSubpages.length > 0 && (
                <span
                  className="sp-port sp-port-right is-sub"
                  data-port="hero-out"
                  aria-hidden="true"
                />
              )}

              <header className="sp-hero-head">
                <div className="sp-hero-title-group">
                  <strong>
                    {site?.name ?? "GlobalSite"} · {zh ? "首页 /" : "Home /"}
                  </strong>
                  <span className="sp-pill-badge is-muted">
                    {zh ? "INDEX" : "INDEX"}
                  </span>
                </div>
                <div className="sp-hero-actions">
                  <span
                    className={
                      "sp-pill-badge " +
                      (homePage?.status === "approved"
                        ? "is-teal"
                        : homePage
                          ? "is-amber"
                          : "is-muted")
                    }
                  >
                    {homePage?.status === "approved"
                      ? zh
                        ? "● 已批准"
                        : "● Approved"
                      : homePage
                        ? zh
                          ? "● 待审核"
                          : "● Pending"
                        : zh
                          ? "未生成"
                          : "No draft"}
                  </span>
                  {homePage ? (
                    <button
                      type="button"
                      className="sp-enter-btn"
                      onClick={() => openCockpit(homePage.id)}
                    >
                      <span>{zh ? "进入精修" : "Refine"}</span>
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </button>
                  ) : (
                    <Link
                      to={`/sites/${id}?tab=guide`}
                      className="sp-enter-btn"
                    >
                      <span>{zh ? "一键建站" : "Start build"}</span>
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </header>

              <div className="sp-hero-preview-box">
                {homePage && previews[homePage.id] ? (
                  <iframe
                    className="sp-node-iframe is-hero"
                    sandbox="allow-same-origin"
                    title={homePage.title}
                    srcDoc={previews[homePage.id]}
                  />
                ) : homePage ? (
                  <div className="sp-node-placeholder">
                    <Globe2 size={26} aria-hidden="true" />
                    <strong>
                      {homePage.presentation?.headline || homePage.title}
                    </strong>
                    <p>
                      {homePage.presentation?.summary ||
                        (zh
                          ? "双击卡片或点击右上角「进入精修 ↗」打开双端实时预览。"
                          : "Double-click or click Refine to open live preview.")}
                    </p>
                  </div>
                ) : (
                  <div className="sp-node-placeholder">
                    <Sparkles size={26} aria-hidden="true" />
                    <strong>
                      {zh
                        ? "资料已接入画布，尚未生成网页草稿"
                        : "Knowledge connected — ready to generate pages"}
                    </strong>
                    <p>
                      {zh
                        ? "前往建站向导一键规划栏目、生成两套样稿并展开整站节点流。"
                        : "Open the site guide to plan sections and generate your pages."}
                    </p>
                    <Link
                      to={`/sites/${id}?tab=guide`}
                      className="sp-enter-btn"
                    >
                      <span>{zh ? "前往建站向导" : "Open Site Guide"}</span>
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </Link>
                  </div>
                )}
              </div>

              <footer className="sp-hero-foot">
                <span
                  className={
                    "sp-foot-chip " +
                    (homeBoundFactCount > 0 ? "is-teal" : "is-muted")
                  }
                >
                  <Check size={12} aria-hidden="true" />
                  {homeBoundFactCount > 0
                    ? zh
                      ? `已绑定 ${homeBoundFactCount} 条事实`
                      : `${homeBoundFactCount} facts bound`
                    : zh
                      ? `已确认 ${confirmedFacts}/${facts.length} 条事实`
                      : `${confirmedFacts}/${facts.length} facts confirmed`}
                </span>
                <span
                  className={
                    "sp-foot-chip " +
                    (pages.length > 0 && approvedPagesCount === pages.length
                      ? "is-teal"
                      : blockerCount > 0
                        ? "is-amber"
                        : "is-muted")
                  }
                >
                  {pages.length > 0
                    ? zh
                      ? `整站审批 ${approvedPagesCount}/${pages.length}`
                      : `Approved ${approvedPagesCount}/${pages.length}`
                    : zh
                      ? "等待首次生成"
                      : "Awaiting first run"}
                </span>
                <span className="sp-foot-hint">
                  {zh ? "双击进入精修" : "Double-click to refine"}
                </span>
              </footer>
            </article>
            {allSubpages.length > 4 && (
              <button
                type="button"
                className="sp-glass sp-more-subs-btn is-centered"
                onClick={() => setShowAllSubpages((v) => !v)}
              >
                <Layers3 size={13} aria-hidden="true" />
                <span>
                  {showAllSubpages
                    ? zh
                      ? "收起其余子页面"
                      : "Show fewer subpages"
                    : zh
                      ? `展开其余 ${allSubpages.length - 4} 个子页面`
                      : `Show ${allSubpages.length - 4} more subpages`}
                </span>
              </button>
            )}
          </div>

          {/* Column 3: Subpage Nodes */}
          <div className="sp-col-subs">
            {visibleSubpages.length > 0 ? (
              <>
                {visibleSubpages.map((sp, idx) => {
                  const refCount = extractPageFactIds(sp).length;
                  const issueCount = sp.issues?.length ?? 0;
                  const approved = sp.status === "approved";
                  return (
                    <article
                      key={sp.id}
                      className={
                        "sp-glass sp-node sp-sub-node" +
                        (idx % 2 === 1 ? " is-offset" : "") +
                        (approved ? " is-approved" : "")
                      }
                      data-node-id={sp.id}
                      onMouseEnter={() => setHoveredNode(sp.id)}
                      onMouseLeave={() => setHoveredNode(null)}
                      onDoubleClick={() => openCockpit(sp.id)}
                    >
                      <span
                        className="sp-port sp-port-left is-sub"
                        data-port={`sub-${idx}`}
                        aria-hidden="true"
                      />
                      <header className="sp-sub-head">
                        <div
                          className="sp-sub-title-stack"
                          title={`${sp.title} (${sp.path})`}
                        >
                          <strong className="sp-sub-name">
                            {sp.presentation?.navigationLabel || sp.title}
                          </strong>
                          <code className="sp-sub-path">{sp.path}</code>
                        </div>
                        <span
                          className={
                            "sp-pill-badge " +
                            (approved ? "is-teal" : "is-amber")
                          }
                        >
                          {approved
                            ? zh
                              ? "● 已批准"
                              : "● Approved"
                            : issueCount > 0
                              ? zh
                                ? `● ${issueCount} 项待补`
                                : `● ${issueCount} issue`
                              : zh
                                ? "● 待审核"
                                : "● Pending"}
                        </span>
                      </header>

                      <div className="sp-sub-preview-box">
                        {previews[sp.id] ? (
                          <iframe
                            className="sp-node-iframe is-sub"
                            sandbox="allow-same-origin"
                            title={sp.title}
                            srcDoc={previews[sp.id]}
                          />
                        ) : (
                          <div className="sp-sub-wireframe">
                            <strong>{sp.presentation?.headline || sp.title}</strong>
                            <span>
                              {sp.blocks?.length ?? 0}{" "}
                              {zh ? "个内容区块" : "blocks"}
                            </span>
                          </div>
                        )}
                        <button
                          type="button"
                          className="sp-sub-hover-cta"
                          onClick={() => openCockpit(sp.id)}
                        >
                          <span>{zh ? "进入精修" : "Refine"}</span>
                          <ArrowUpRight size={13} aria-hidden="true" />
                        </button>
                      </div>

                      {lineageMode && (
                        <footer className="sp-sub-lineage">
                          <span>
                            {zh
                              ? `关联 ${refCount} 条事实 · v${sp.revision}`
                              : `${refCount} refs · v${sp.revision}`}
                          </span>
                        </footer>
                      )}
                    </article>
                  );
                })}
              </>
            ) : (
              <div className="sp-glass sp-node sp-sub-empty">
                <Layers3 size={18} aria-hidden="true" />
                <strong>{zh ? "子页面流节点" : "Subpage Nodes"}</strong>
                <p>
                  {zh
                    ? "完成栏目规划后，产品目录、产品详情与采购指南页将自动在此展开连线。"
                    : "Generated catalog, product, and buyer guide pages appear here."}
                </p>
                <Link to={`/sites/${id}?tab=guide`} className="sp-mini-btn">
                  {zh ? "去建站向导" : "Open Site Guide"}
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Floating ⌘K AI Command Dock */}
      <div className="sp-dock-wrap">
        <form className="sp-glass sp-command-dock" onSubmit={handleDockSubmit}>
          <button
            type="button"
            className="sp-dock-orb"
            title={zh ? "打开命令面板 (Ctrl+K)" : "Command palette (Ctrl+K)"}
            onClick={() => setCommandOpen(true)}
          >
            <Sparkles size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="sp-dock-kbd"
            onClick={() => setCommandOpen(true)}
          >
            ⌘K
          </button>
          <input
            type="text"
            className="sp-dock-input"
            value={dockPrompt}
            onChange={(e) => setDockPrompt(e.target.value)}
            placeholder={
              zh
                ? "输入指令，如：优化首屏标题"
                : "Ask AI, e.g. tighten hero headline"
            }
            aria-label={zh ? "指挥建站 Agent" : "Command site Agent"}
          />

          <div className="sp-dock-modes">
            <button
              type="button"
              className={"sp-dock-btn" + (!lineageMode ? " is-active" : "")}
              onClick={() => {
                setLineageMode(false);
                setZoom(100);
              }}
            >
              {zh ? "画布视图" : "Canvas"}
            </button>
            <button
              type="button"
              className={"sp-dock-btn" + (lineageMode ? " is-active" : "")}
              aria-pressed={lineageMode}
              onClick={() => setLineageMode((v) => !v)}
            >
              <GitBranch size={13} aria-hidden="true" />
              <span>{zh ? "数据溯源" : "Lineage"}</span>
            </button>
            <button
              type="button"
              className="sp-dock-btn"
              onClick={() => openDrawer("sitemap")}
            >
              <Layers3 size={13} aria-hidden="true" />
              <span>{zh ? "栏目结构" : "Sitemap"}</span>
            </button>
            <button
              type="button"
              className="sp-dock-btn"
              disabled={approving}
              onClick={() => void handleBatchApprove()}
            >
              <CheckCheck size={13} aria-hidden="true" />
              <span>
                {approving
                  ? zh
                    ? "审批中…"
                    : "Approving…"
                  : zh
                    ? `批量审批${approvablePages.length ? ` (${approvablePages.length})` : ""}`
                    : `Approve${approvablePages.length ? ` (${approvablePages.length})` : ""}`}
              </span>
            </button>
          </div>
        </form>
      </div>

      {/* Bottom-Right Zoom & Minimap Widget */}
      <aside
        className="sp-zoom-hud"
        aria-label={zh ? "画布缩放与小地图" : "Canvas zoom and minimap"}
      >
        <div className="sp-glass sp-zoom-controls">
          <button
            type="button"
            className="sp-zoom-btn"
            aria-label={zh ? "放大画布" : "Zoom in"}
            disabled={zoom >= 125}
            onClick={() => setZoom((z) => stepZoom(z, 1))}
          >
            <Plus size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="sp-zoom-btn"
            aria-label={zh ? "缩小画布" : "Zoom out"}
            disabled={zoom <= 75}
            onClick={() => setZoom((z) => stepZoom(z, -1))}
          >
            <Minus size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="sp-zoom-pct"
            title={zh ? "重置为 100%" : "Reset zoom to 100%"}
            onClick={() => setZoom(100)}
          >
            {zoom === 100 ? (
              "100%"
            ) : (
              <>
                <span>{zoom}%</span>
                <RotateCcw size={10} aria-hidden="true" />
              </>
            )}
          </button>
        </div>

        <div className="sp-glass sp-minimap" aria-hidden="true">
          <svg viewBox="0 0 120 68" className="sp-minimap-svg">
            <rect x="8" y="8" width="22" height="12" rx="3" className="mm-kb" />
            <rect x="8" y="28" width="22" height="12" rx="3" className="mm-kb" />
            <rect x="8" y="48" width="22" height="12" rx="3" className="mm-kb" />
            <rect
              x="44"
              y="20"
              width="32"
              height="28"
              rx="4"
              className="mm-hero"
            />
            {visibleSubpages.slice(0, 4).map((sp, i) => {
              const y = 6 + i * 16;
              return (
                <g key={sp.id}>
                  <path
                    d={`M 76 34 C 83 34, 83 ${y + 5}, 90 ${y + 5}`}
                    className="mm-edge"
                    fill="none"
                  />
                  <rect
                    x="90"
                    y={y}
                    width="22"
                    height="10"
                    rx="2.5"
                    className="mm-sub"
                  />
                </g>
              );
            })}
            <path d="M 30 14 C 37 14, 37 34, 44 34" className="mm-edge-kb" fill="none" />
            <path d="M 30 34 L 44 34" className="mm-edge-kb" fill="none" />
            <path d="M 30 54 C 37 54, 37 34, 44 34" className="mm-edge-kb" fill="none" />
          </svg>
        </div>
      </aside>
    </section>
  );
}
