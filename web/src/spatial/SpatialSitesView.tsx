import { TranslateDrafts } from "./TranslateDrafts";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowUpRight,
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Copy,
  FileText,
  Globe2,
  Languages,
  LayoutGrid,
  List,
  Loader2,
  Map as MapIcon,
  Monitor,
  Plus,
  Rocket,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Wrench,
} from "lucide-react";
import { api } from "../api";
import type { Locale } from "../i18n";
import { SiteCardPreview } from "../sites/SiteCardPreview";
import { templateLabels } from "../sites/shared";
import { publicationState, contentProgress } from "./site-progress";
import { useSpatialShell } from "./SpatialShellContext";

type Role = "admin" | "editor" | "viewer";

type SiteItem = {
  id: string;
  name: string;
  status: string;
  language?: string;
  templateId?: string;
  storefrontTheme?: string;
  skillId?: string;
  targetMarkets?: string[];
  productIds?: string[];
  planConfirmed?: boolean;
  demoOnly?: boolean;
  isLocaleClone?: boolean;
  localeGroupId?: string | null;
  updatedAt?: string;
  plan?: { nodes?: unknown[] };
};

type SitePageSummary = {
  total: number;
  approved: number;
};

const THEME_LABELS: Record<string, [string, string]> = {
  "flagship-editorial": ["瑞士旗舰", "Swiss Flagship"],
  "precision-industrial": ["德系工业", "German Industrial"],
  "editorial-brand": ["品牌画册", "Editorial Brand"],
  "wholesale-catalog": ["批发目录", "Wholesale Catalog"],
};

function formatRelativeTime(iso: string | undefined, zh: boolean): string {
  if (!iso) return "—";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "—";
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (mins < 1) return zh ? "刚刚" : "Just now";
  if (mins < 60) return zh ? `${mins} 分钟前` : `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return zh ? `${hrs} 小时前` : `${hrs}h ago`;
  return new Date(ts).toLocaleDateString(zh ? "zh-CN" : "en-US");
}

function statusBadge(
  status: string,
  zh: boolean,
): { label: string; tone: "is-teal" | "is-amber" | "" } {
  if (status === "published" || status === "live") {
    return { label: zh ? "已发布" : "Published", tone: "is-teal" };
  }
  if (status === "draft") {
    return { label: zh ? "未发布" : "Not published", tone: "is-amber" };
  }
  if (status === "archived") {
    return { label: zh ? "已归档" : "Archived", tone: "" };
  }
  return { label: zh ? "发布状态待核实" : "Launch unverified", tone: "" };
}

export function SpatialSitesView({
  locale,
  role,
}: {
  locale: Locale;
  role: Role;
}) {
  const zh = locale === "zh";
  const { selectSite, openModal, openDrawer, refreshSites, overlayTick } = useSpatialShell();

  const [sites, setSites] = useState<SiteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "draft" | "published" | "archived"
  >("all");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [sortDesc, setSortDesc] = useState(true);
  const [pageStatsBySite, setPageStatsBySite] = useState<
    Record<string, SitePageSummary>
  >({});
  const [publication, setPublication] = useState<Record<string, string>>({});
  const [previewSite, setPreviewSite] = useState("");
  const [reloadNonce, setReloadNonce] = useState(0);
  // S53 Multilingual Clone + GEO Growth Toolbox state
  const [cloneLang, setCloneLang] = useState("de");
  const [cloning, setCloning] = useState(false);
  const [geoTitle, setGeoTitle] = useState("");
  const [geoKeyword, setGeoKeyword] = useState("");
  const [geoExpanding, setGeoExpanding] = useState(false);
  const [llmsText, setLlmsText] = useState<string | null>(null);
  const [llmsLoading, setLlmsLoading] = useState(false);
  const [copiedLlms, setCopiedLlms] = useState(false);
  const [growthNotice, setGrowthNotice] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(false);
    void api<{ items?: SiteItem[] }>("/sites?limit=50")
      .then((res) => {
        if (!alive) return;
        const list = res.items ?? [];
        setSites(list);
        setSelectedId((prev) =>
          prev && list.some((s) => s.id === prev) ? prev : (list[0]?.id ?? ""),
        );
      })
      .catch(() => {
        if (alive) setError(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [overlayTick, reloadNonce]);

  // The site lifecycle flag does not track deployments. Limit concurrent history requests.
  useEffect(() => {
    let alive = true;
    const queue = [...sites];
    async function worker() {
      while (alive && queue.length) {
        const site = queue.shift()!;
        const rows = site.status === "archived" ? [] : await api<{ status: string }[]>(
          "/sites/" + site.id + "/deployments",
        ).catch(() => undefined);
        if (alive) setPublication((prev) => ({ ...prev, [site.id]: publicationState(site.status, rows) }));
      }
    }
    void Promise.all(Array.from({ length: Math.min(4, sites.length) }, worker));
    return () => { alive = false; };
  }, [sites]);

  const onPages = useCallback((id: string, pages: { status: string }[]) => {
    setPageStatsBySite((prev) => ({ ...prev, [id]: {
      total: pages.length, approved: pages.filter((p) => p.status === "approved").length,
    } }));
  }, []);

  const counts = useMemo(() => {
    let draft = 0;
    let published = 0;
    let archived = 0;
    for (const s of sites) {
      if (publication[s.id] === "published") published += 1;
      else if (publication[s.id] === "archived") archived += 1;
      else if (publication[s.id] === "draft") draft += 1;
    }
    return { all: sites.length, draft, published, archived, pending: sites.length - draft - published - archived };
  }, [sites, publication]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = sites.filter((s) => {
      if (statusFilter !== "all" && publication[s.id] !== statusFilter) return false;
      if (q) {
        const hay = `${s.name} ${(s.targetMarkets ?? []).join(" ")} ${s.language ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      const ta = Date.parse(a.updatedAt ?? "") || 0;
      const tb = Date.parse(b.updatedAt ?? "") || 0;
      return sortDesc ? tb - ta : ta - tb;
    });
  }, [sites, search, statusFilter, sortDesc, publication]);

  const activeSite =
    filtered.find((s) => s.id === selectedId) ?? filtered[0] ?? null;

  const activeId = activeSite?.id;
  const targetLang = cloneLang === activeSite?.language ? (cloneLang === "de" ? "fr" : "de") : cloneLang;
  useEffect(() => {
    let alive = true;
    setPreviewSite("");
    if (activeId) void api<{ status: string }[]>("/sites/" + activeId + "/versions")
      .then((versions) => {
        if (alive && versions.some((v) => v.status === "ready")) setPreviewSite(activeId);
      }).catch(() => undefined);
    return () => { alive = false; };
  }, [activeId, overlayTick]);

  const activeStats = activeId ? pageStatsBySite[activeId] : undefined;
  const readinessPct = activeSite && activeStats ? contentProgress(activeSite, activeStats) : 0;
  const ringCircumference = 2 * Math.PI * 24;
  const ringOffset = ringCircumference * (1 - readinessPct / 100);

  const SKILL_LABELS: Record<string, [string, string]> = {
    "industrial-flagship": ["工业旗舰展厅", "Industrial Flagship"],
    "industrial-precision": ["精密工程目录", "Precision Engineering"],
    "home-atelier": ["美学品牌画廊", "Design Atelier"],
    "architectural-monolith": ["建筑建材工程", "Architectural Monolith"],
    "medtech-clinical": ["医疗器械与诊断", "MedTech & Clinical"],
    "energy-grid": ["新能源储能与光伏", "Energy & BESS Grid"],
    "consumer-flagship": ["智能硬件与消费旗舰", "Consumer Hardware"],
    "auto-components": ["汽车零部件与新能源三电", "Automotive Tier-1"],
  };
  const styleLabel = (s: SiteItem) => {
    const sk = String(s.skillId ?? "");
    if (sk && SKILL_LABELS[sk]) return SKILL_LABELS[sk][zh ? 0 : 1];
    const key = String(s.storefrontTheme ?? "");
    return (
      THEME_LABELS[key]?.[zh ? 0 : 1] ??
      templateLabels[s.templateId ?? ""]?.[zh ? 0 : 1] ??
      (zh ? "标准风格" : "Standard")
    );
  };

  return (
    <div className="sn-page">
      <header className="sn-page-head">
        <div>
          <h1>{zh ? "我的网站" : "My Sites"}</h1>
          {sites.length > 0 && <p className="sn-page-sub">
            {zh
              ? `${counts.all} 个站点 · ${counts.draft} 未发布 · ${counts.published} 已发布`
              : `${counts.all} sites · ${counts.draft} unpublished · ${counts.published} live`}
            {counts.pending > 0 && (zh ? " · " + counts.pending + " 待核实" : " · " + counts.pending + " unverified")}
          </p>}
        </div>
        <div className="sn-page-head-actions">
          {role !== "viewer" && (
            <Link to="/sites/new" className="sn-btn is-primary">
              <Plus size={14} aria-hidden="true" />
              <span>{zh ? "创建新网站" : "New Website"}</span>
            </Link>
          )}
        </div>
      </header>

      {error && (
        <div className="sn-notice is-err" role="alert">
          {zh ? "站点列表加载失败，请刷新重试。" : "Failed to load websites."}
        </div>
      )}

      <div className="sn-sites-layout">
        <div className="sn-sites-main">
          {/* Glass Filter Bar (matching 03) */}
          {(sites.length > 1 || statusFilter !== "all" || search) && <div className="sn-filter-bar">
            <div className="sn-input-icon-wrap sn-filter-search">
              <Search size={14} aria-hidden="true" />
              <input
                type="search"
                className="sn-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={zh ? "搜索站点…" : "Search sites…"}
                aria-label={zh ? "搜索站点" : "Search sites"}
              />
            </div>

            <div className="sn-seg" role="group" aria-label={zh ? "视图切换" : "View"}>
              <button
                type="button"
                className={viewMode === "grid" ? "is-active" : ""}
                aria-label={zh ? "卡片视图" : "Grid view"}
                onClick={() => setViewMode("grid")}
              >
                <LayoutGrid size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={viewMode === "list" ? "is-active" : ""}
                aria-label={zh ? "列表视图" : "List view"}
                onClick={() => setViewMode("list")}
              >
                <List size={13} aria-hidden="true" />
              </button>
            </div>

            <div className="sn-seg" role="group" aria-label={zh ? "按状态筛选" : "Status"}>
              {(
                [
                  ["all", zh ? `全部 (${counts.all})` : `All (${counts.all})`],
                  ["draft", zh ? `未发布 (${counts.draft})` : `Unpublished (${counts.draft})`],
                  ["published", zh ? `已发布 (${counts.published})` : `Live (${counts.published})`],
                  ["archived", zh ? `归档 (${counts.archived})` : `Archived (${counts.archived})`],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className={statusFilter === k ? "is-active" : ""}
                  onClick={() => setStatusFilter(k)}
                >
                  {label}
                </button>
              ))}
            </div>

            <span className="sn-filter-spacer" />

            <button
              type="button"
              className="sn-btn is-sm"
              onClick={() => setSortDesc((v) => !v)}
            >
              <span>
                {sortDesc
                  ? zh
                    ? "最近更新 ↓"
                    : "Newest ↓"
                  : zh
                    ? "最早更新 ↑"
                    : "Oldest ↑"}
              </span>
            </button>
          </div>}

          {loading ? (
            <div className="sn-glass-panel sn-empty-state" role="status">
              <p>{zh ? "正在加载站点…" : "Loading sites…"}</p>
            </div>
          ) : !sites.length ? (
            !error && <div className="sn-glass-panel sn-empty-state">
              <Globe2 size={28} aria-hidden="true" />
              <h2>{zh ? "尚未创建站点" : "No websites yet"}</h2>
              <p>{role === "viewer" ? (zh ? "请联系管理员创建站点。" : "Ask an admin to create a website.") : (zh ? "准备一份产品目录、几张照片或一段业务介绍，即可创建第一个网站。" : "Start with a catalog, a few photos or a short business introduction.")}</p>
            </div>
          ) : !filtered.length ? (
            <p role="status">{zh ? "没有匹配的站点" : "No matching websites"}</p>
          ) : (
            <div
              className={
                "sn-sites-grid" + (viewMode === "list" || sites.length === 1 ? " is-list" : "")
              }
            >
              {filtered.map((s) => {
                const stats = pageStatsBySite[s.id] ?? {
                  total: s.plan?.nodes?.length ?? 0,
                  approved: 0,
                };
                const pct =
                  stats.total > 0
                    ? Math.round((stats.approved / stats.total) * 100)
                    : 0;
                const badge = statusBadge(publication[s.id] ?? "unknown", zh);
                const selected = activeSite?.id === s.id;
                return (
                  <article
                    key={s.id}
                    className={"sn-site-card" + (selected ? " is-selected" : "")}
                    onClick={() => setSelectedId(s.id)}
                  >
                    <div className="sn-site-card-top">
                      <div className="sn-site-identity">
                        <span className="sn-site-monogram" aria-hidden="true">
                          {s.name.slice(0, 1).toUpperCase()}
                        </span>
                        <div className="sn-site-title-block">
                          <h2>{s.name}</h2>
                          <div className="sn-site-pills">
                            <span className="sn-badge sn-site-meta">
                              {(s.language ?? "en").toUpperCase()}
                            </span>
                            <span className="sn-badge sn-site-meta">{styleLabel(s)}</span>
                            <span className={"sn-badge " + badge.tone}>
                              {badge.label}
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="sn-site-actions">
                        <Link
                          to={`/sites/${s.id}/spatial`}
                          className="sn-btn is-sm is-primary"
                          onClick={(e) => {
                            e.stopPropagation();
                            selectSite(s.id);
                          }}
                        >
                          <LayoutGrid size={13} aria-hidden="true" />
                          <span>{zh ? "进入全景画布" : "Spatial Canvas"}</span>
                        </Link>
                        <Link
                          to={`/sites/${s.id}/cockpit`}
                          className="sn-btn is-sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            selectSite(s.id);
                          }}
                        >
                          <Wrench size={13} aria-hidden="true" />
                          <span>{zh ? "进入精修驾驶舱" : "AI Cockpit"}</span>
                        </Link>
                      </div>
                      <button
                        type="button"
                        className="sn-btn is-sm sn-site-settings"
                        title={zh ? "站点设置" : "Site settings"}
                        onClick={(e) => {
                          e.stopPropagation();
                          selectSite(s.id);
                          openModal("settings", "site");
                        }}
                      >
                        <Settings size={16} aria-hidden="true" />
                        <span>{zh ? "站点设置" : "Settings"}</span>
                      </button>
                    </div>

                    <div className="sn-site-preview-wrap">
                      <div className="sn-site-preview-chrome">
                        <span className="sn-site-preview-dots" aria-hidden="true">
                          <i />
                          <i />
                          <i />
                        </span>
                        <Link
                          to={`/sites/${s.id}/preview`}
                          className="sn-site-preview-link"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Monitor size={13} aria-hidden="true" />
                          <span>{zh ? "预览网站" : "Preview"}</span>
                          <ArrowUpRight size={13} aria-hidden="true" />
                        </Link>
                      </div>
                      <SiteCardPreview
                        siteId={s.id}
                        name={s.name}
                        plannedPages={s.plan?.nodes?.length ?? 0}
                        onPages={onPages}
                        locale={locale}
                      />
                    </div>

                    {pageStatsBySite[s.id] && <div className="sn-site-progress">
                      <div className="sn-site-progress-head">
                        <span>
                          {zh
                            ? `页面审核进度：${stats.approved} / ${stats.total} 页已批准 (${pct}%)`
                            : `Approval progress: ${stats.approved}/${stats.total} (${pct}%)`}
                        </span>
                      </div>
                      <progress
                        className="sn-progress"
                        value={pct}
                        max={100}
                        aria-label={zh ? "页面审核进度" : "Approval progress"}
                      />
                    </div>}

                    <div className="sn-site-meta-grid">
                      <div className="sn-site-meta-cell">
                        <span>
                          <Globe2 size={11} aria-hidden="true" />
                          {zh ? "目标市场" : "Markets"}
                        </span>
                        <strong>
                          {s.targetMarkets?.length
                            ? s.targetMarkets.join(", ")
                            : "—"}
                        </strong>
                      </div>
                      <div className="sn-site-meta-cell">
                        <span>
                          <Box size={11} aria-hidden="true" />
                          {zh ? "选用产品" : "Products"}
                        </span>
                        <strong>
                          {zh
                            ? `${s.productIds?.length ?? 0} 款产品`
                            : `${s.productIds?.length ?? 0} items`}
                        </strong>
                      </div>
                      <div className="sn-site-meta-cell">
                        <span>
                          <MapIcon size={11} aria-hidden="true" />
                          {zh ? "站点地图" : "Sitemap"}
                        </span>
                        <strong>
                          {s.planConfirmed
                            ? zh
                              ? `已确认 ${s.plan?.nodes?.length ?? 0} 页`
                              : `${s.plan?.nodes?.length ?? 0} confirmed`
                            : zh
                              ? "待确认"
                              : "Pending"}
                        </strong>
                      </div>
                      <div className="sn-site-meta-cell">
                        <span>
                          <Clock size={11} aria-hidden="true" />
                          {zh ? "更新时间" : "Updated"}
                        </span>
                        <strong>{formatRelativeTime(s.updatedAt, zh)}</strong>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Sticky Site Information & Overview Rail (matching 03) */}
        {activeSite && filtered.length > 0 && <aside
          className="sn-sites-rail"
          aria-label={zh ? "站点信息与概览" : "Site overview"}
        >
              <div className="sn-rail-head">
                <h2>{zh ? "站点信息与概览" : "Site Overview"}</h2>
                <p>
                  {activeSite.name} · {(activeSite.language ?? "en").toUpperCase()}
                </p>
              </div>

              {/* Real Readiness Ring Gauge */}
              {activeStats && <div className="sn-readiness-box">
                <div className="sn-ring-wrap" aria-hidden="true">
                  <svg viewBox="0 0 58 58" className="sn-ring-svg">
                    <circle cx="29" cy="29" r="24" className="sn-ring-track" />
                    <circle
                      cx="29"
                      cy="29"
                      r="24"
                      className="sn-ring-value"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringOffset}
                    />
                  </svg>
                  <span className="sn-ring-label">{readinessPct}%</span>
                </div>
                <div className="sn-readiness-copy">
                  <strong>
                    {zh
                      ? `内容准备度：${readinessPct}%`
                      : `Content readiness: ${readinessPct}%`}
                  </strong>
                  <ul>
                    <li>
                      <span className="sn-dot" />
                      <span>
                        {zh
                          ? `${activeStats.total} 个页面，已批准 ${activeStats.approved} 页`
                          : `${activeStats.approved}/${activeStats.total} pages approved`}
                      </span>
                    </li>
                    <li>
                      <span className="sn-dot" />
                      <span>
                        {zh
                          ? `已选用 ${activeSite.productIds?.length ?? 0} 款产品`
                          : `${activeSite.productIds?.length ?? 0} products linked`}
                      </span>
                    </li>
                    <li>
                      <span className="sn-dot" />
                      <span>
                        {activeSite.planConfirmed
                          ? zh
                            ? "站点结构已确认"
                            : "Sitemap confirmed"
                          : zh
                            ? "站点结构待确认"
                            : "Sitemap pending"}
                      </span>
                    </li>
                    {previewSite === activeSite.id && <li><span className="sn-dot" />{zh ? "私有预览已就绪" : "Private preview ready"}</li>}
                  </ul>
                </div>
              </div>}

              <div>
                <p className="sn-section-label">
                  {zh ? "快速入口" : "Quick Access"}
                </p>
                <div className="sn-quick-list">
                  <Link
                    to={`/sites/${activeSite.id}/spatial`}
                    className="sn-quick-row"
                    onClick={() => selectSite(activeSite.id)}
                  >
                    <LayoutGrid size={14} aria-hidden="true" />
                    <span>{zh ? "实时画布预览" : "Spatial Canvas"}</span>
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </Link>
                  <Link
                    to={`/sites/${activeSite.id}?tab=guide`}
                    className="sn-quick-row"
                  >
                    <Compass size={14} aria-hidden="true" />
                    <span>{zh ? "建站向导与进度" : "Site Guide"}</span>
                    <ChevronRight size={13} aria-hidden="true" />
                  </Link>
                  <button
                    type="button"
                    className="sn-quick-row"
                    onClick={() => {
                      selectSite(activeSite.id);
                      openDrawer("sitemap");
                    }}
                  >
                    <MapIcon size={14} aria-hidden="true" />
                    <span>{zh ? "栏目与导航结构" : "Sitemap & Navigation"}</span>
                    <ChevronRight size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="sn-quick-row"
                    onClick={() => {
                      selectSite(activeSite.id);
                      openModal("publish");
                    }}
                  >
                    <Rocket size={14} aria-hidden="true" />
                    <span>{zh ? "体检与发布上线" : "Preflight & Publish"}</span>
                    <ChevronRight size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="sn-quick-row"
                    onClick={() => {
                      selectSite(activeSite.id);
                      openModal("settings", "inquiry");
                    }}
                  >
                    <SlidersHorizontal size={14} aria-hidden="true" />
                    <span>{zh ? "询盘及表单设置" : "Inquiry Settings"}</span>
                    <ChevronRight size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="sn-quick-row"
                    onClick={() => {
                      selectSite(activeSite.id);
                      openDrawer("runs");
                    }}
                  >
                    <Activity size={14} aria-hidden="true" />
                    <span>{zh ? "运行日志与历史" : "Generation Runs"}</span>
                    <ChevronRight size={13} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div>
                <p className="sn-section-label">
                  {zh ? "站点基础信息" : "Site Information"}
                </p>
                <dl className="sn-kv-list">
                  <div className="sn-kv-row">
                    <dt>{zh ? "视觉风格" : "Style"}</dt>
                    <dd>{styleLabel(activeSite)}</dd>
                  </div>
                  <div className="sn-kv-row">
                    <dt>{zh ? "网站语言" : "Language"}</dt>
                    <dd>{(activeSite.language ?? "en").toUpperCase()}</dd>
                  </div>
                  <div className="sn-kv-row">
                    <dt>{zh ? "目标市场" : "Markets"}</dt>
                    <dd>
                      {activeSite.targetMarkets?.length
                        ? activeSite.targetMarkets.join(", ")
                        : "—"}
                    </dd>
                  </div>
                  <div className="sn-kv-row">
                    <dt>{zh ? "选用产品" : "Products"}</dt>
                    <dd>{activeSite.productIds?.length ?? 0}</dd>
                  </div>
                  <div className="sn-kv-row">
                    <dt>{zh ? "站点地图" : "Sitemap"}</dt>
                    <dd>
                      {activeSite.planConfirmed
                        ? zh
                          ? `已确认 ${activeSite.plan?.nodes?.length ?? 0} 页`
                          : `${activeSite.plan?.nodes?.length ?? 0} confirmed`
                        : zh
                          ? "待确认"
                          : "Pending"}
                    </dd>
                  </div>
                  <div className="sn-kv-row">
                    <dt>{zh ? "部署状态" : "Status"}</dt>
                    <dd>{statusBadge(publication[activeSite.id] ?? "unknown", zh).label}</dd>
                  </div>
                </dl>
              </div>

              {/* S53: Multilingual Clone (hreflang) & GEO Growth Engine */}
              {!activeSite.demoOnly && (
                <div className="sn-geo-box">
                  <p className="sn-section-label">
                    {zh ? "多语言分站与 GEO 获客" : "Multilingual & GEO Growth"}
                  </p>
                  {growthNotice && (
                    <div
                      className={
                        "sn-notice " +
                        (growthNotice.kind === "ok" ? "is-ok" : "is-err")
                      }
                      role="status"
                    >
                      {growthNotice.text}
                    </div>
                  )}

                  {activeSite.isLocaleClone && activeSite.status !== "archived" && (
                    <TranslateDrafts key={activeSite.id} site={activeSite} role={role} zh={zh}
                      showRuns={() => openDrawer("runs", activeSite.id)} />
                  )}

                  {role !== "viewer" && (
                    <div className="sn-geo-clone-row">
                      <select
                        className="sn-select"
                        aria-label={zh ? "目标语种" : "Target language"}
                        disabled={cloning}
                        value={targetLang}
                        onChange={(e) => setCloneLang(e.target.value)}
                      >
                        {(
                          [
                            ["de", "DE · Deutsch"],
                            ["es", "ES · Español"],
                            ["fr", "FR · Français"],
                            ["ja", "JA · 日本語"],
                            ["ar", "AR · العربية"],
                            ["pt", "PT · Português"],
                            ["ko", "KO · 한국어"],
                            ["ru", "RU · Русский"],
                            ["zh", "ZH · 中文"],
                            ["en", "EN · English"],
                          ] as const
                        )
                          .filter(([code]) => code !== (activeSite.language || "en"))
                          .map(([code, label]) => (
                            <option key={code} value={code}>
                              {label}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        className="sn-btn is-sm is-primary"
                        disabled={cloning}
                        onClick={() => {
                          setCloning(true);
                          setGrowthNotice(null);
                          void api<{
                            site: SiteItem;
                            clonedPages: number;
                          }>(`/sites/${activeSite.id}/clone-locale`, "POST", {
                            targetLanguage: targetLang,
                          })
                            .then((res) => {
                              setGrowthNotice({
                                kind: "ok",
                                text: zh
                                  ? `已克隆 ${targetLang.toUpperCase()} 分站（${res.clonedPages} 页）并绑定 hreflang`
                                  : `Cloned ${targetLang.toUpperCase()} edition (${res.clonedPages} pages) with hreflang`,
                              });
                              setSearch("");
                              setStatusFilter("all");
                              refreshSites();
                              setSelectedId(res.site.id);
                              setReloadNonce((n) => n + 1);
                            })
                            .catch(() => {
                              setGrowthNotice({
                                kind: "err",
                                text: zh
                                  ? "该语种分站可能已存在或暂不可克隆"
                                  : "Target locale already exists or cannot be cloned",
                              });
                            })
                            .finally(() => setCloning(false));
                        }}
                      >
                        {cloning ? (
                          <Loader2 size={12} className="sp-spin" aria-hidden="true" />
                        ) : (
                          <Languages size={12} aria-hidden="true" />
                        )}
                        <span>{zh ? "一键克隆分站" : "Clone Locale"}</span>
                      </button>
                    </div>
                  )}

                  <details className="sn-fold">
                    <summary>
                      <span>
                        <Sparkles size={12} aria-hidden="true" />{" "}
                        {zh
                          ? "GEO 获客工具箱 (llms.txt + 长尾页)"
                          : "GEO Toolbox (llms.txt + Landing Pages)"}
                      </span>
                      <ChevronDown size={13} aria-hidden="true" />
                    </summary>
                    <div className="sn-fold-body">
                      <div className="sn-page-head-actions">
                        <button
                          type="button"
                          className="sn-btn is-sm"
                          disabled={llmsLoading}
                          onClick={() => {
                            setLlmsLoading(true);
                            void api<{ llmsTxt: string }>(
                              `/sites/${activeSite.id}/llms-preview`,
                            )
                              .then((res) => setLlmsText(res.llmsTxt))
                              .catch(() => setLlmsText(null))
                              .finally(() => setLlmsLoading(false));
                          }}
                        >
                          {llmsLoading ? (
                            <Loader2 size={12} className="sp-spin" aria-hidden="true" />
                          ) : (
                            <FileText size={12} aria-hidden="true" />
                          )}
                          <span>{zh ? "预览 llms.txt" : "Preview llms.txt"}</span>
                        </button>
                        {llmsText && (
                          <button
                            type="button"
                            className="sn-btn is-sm"
                            onClick={() => {
                              void navigator.clipboard?.writeText(llmsText).then(() => {
                                setCopiedLlms(true);
                                window.setTimeout(() => setCopiedLlms(false), 1800);
                              });
                            }}
                          >
                            {copiedLlms ? (
                              <Check size={12} aria-hidden="true" />
                            ) : (
                              <Copy size={12} aria-hidden="true" />
                            )}
                            <span>{copiedLlms ? (zh ? "已复制" : "Copied") : zh ? "复制" : "Copy"}</span>
                          </button>
                        )}
                      </div>
                      {llmsText && (
                        <pre className="sn-llms-pre">{llmsText}</pre>
                      )}

                      {role !== "viewer" && (
                        <div className="sn-geo-expand-form">
                          <input
                            className="sn-input"
                            disabled={geoExpanding}
                            value={geoTitle}
                            onChange={(e) => setGeoTitle(e.target.value)}
                            placeholder={
                              zh
                                ? "长尾着陆页标题，如 ISO 13485 OEM 诊断仪器代工"
                                : "Landing page title, e.g. ISO 13485 OEM Analyzers"
                            }
                          />
                          <input
                            className="sn-input"
                            disabled={geoExpanding}
                            value={geoKeyword}
                            onChange={(e) => setGeoKeyword(e.target.value)}
                            placeholder={
                              zh
                                ? "目标采购长尾词，如 OEM benchtop IVD analyzer"
                                : "Target buyer keyword"
                            }
                          />
                          <button
                            type="button"
                            className="sn-btn is-sm is-primary is-full"
                            disabled={
                              geoExpanding ||
                              geoTitle.trim().length < 3 ||
                              geoKeyword.trim().length < 2
                            }
                            onClick={() => {
                              setGeoExpanding(true);
                              setGrowthNotice(null);
                              void api<{
                                createdPages: Array<{ path: string; title: string }>;
                              }>(
                                `/sites/${activeSite.id}/geo-landing-pages`,
                                "POST",
                                {
                                  topics: [
                                    {
                                      title: geoTitle.trim(),
                                      keyword: geoKeyword.trim(),
                                    },
                                  ],
                                },
                              )
                                .then((res) => {
                                  const created = res.createdPages[0];
                                  setGeoTitle("");
                                  setGeoKeyword("");
                                  setGrowthNotice({
                                    kind: "ok",
                                    text: zh
                                      ? `已生成长尾页 ${created?.path ?? ""}，可前往驾驶舱精修`
                                      : `Created landing page ${created?.path ?? ""}`,
                                  });
                                  setReloadNonce((n) => n + 1);
                                })
                                .catch(() => {
                                  setGrowthNotice({
                                    kind: "err",
                                    text: zh
                                      ? "生成长尾着陆页失败，请重试"
                                      : "Could not expand GEO landing page",
                                  });
                                })
                                .finally(() => setGeoExpanding(false));
                            }}
                          >
                            {geoExpanding ? (
                              <Loader2 size={12} className="sp-spin" aria-hidden="true" />
                            ) : (
                              <Plus size={12} aria-hidden="true" />
                            )}
                            <span>{zh ? "生成 GEO 长尾着陆页" : "Create GEO Landing Page"}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </details>
                </div>
              )}
        </aside>}
      </div>
    </div>
  );
}
