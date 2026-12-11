import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowUpRight,
  Box,
  ChevronRight,
  Clock,
  Compass,
  Globe2,
  LayoutGrid,
  List,
  Map as MapIcon,
  Monitor,
  Plus,
  Rocket,
  Search,
  Settings,
  SlidersHorizontal,
  Wrench,
} from "lucide-react";
import { api } from "../api";
import type { Locale } from "../i18n";
import { SiteCardPreview } from "../sites/SiteCardPreview";
import { templateLabels } from "../sites/shared";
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
    return { label: zh ? "待审核" : "Review", tone: "is-amber" };
  }
  if (status === "archived") {
    return { label: zh ? "已归档" : "Archived", tone: "" };
  }
  return { label: status, tone: "" };
}

export function SpatialSitesView({
  locale,
  role,
}: {
  locale: Locale;
  role: Role;
}) {
  const zh = locale === "zh";
  const { selectSite, openModal, openDrawer, overlayTick } = useSpatialShell();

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
  }, [overlayTick]);

  // Fetch real page counts for visible sites so approval bars & ring gauge reflect real data
  useEffect(() => {
    if (!sites.length) return;
    let alive = true;
    void Promise.all(
      sites.slice(0, 12).map(async (s) => {
        try {
          const res = await api<{ items?: Array<{ status: string }> }>(
            `/sites/${s.id}/pages`,
          );
          const list = res.items ?? [];
          return [
            s.id,
            {
              total: list.length,
              approved: list.filter((p) => p.status === "approved").length,
            },
          ] as const;
        } catch {
          return [
            s.id,
            { total: s.plan?.nodes?.length ?? 0, approved: 0 },
          ] as const;
        }
      }),
    ).then((entries) => {
      if (!alive) return;
      setPageStatsBySite(Object.fromEntries(entries));
    });
    return () => {
      alive = false;
    };
  }, [sites]);

  const counts = useMemo(() => {
    let draft = 0;
    let published = 0;
    let archived = 0;
    for (const s of sites) {
      if (s.status === "published" || s.status === "live") published += 1;
      else if (s.status === "archived") archived += 1;
      else draft += 1;
    }
    return { all: sites.length, draft, published, archived };
  }, [sites]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = sites.filter((s) => {
      if (statusFilter === "published" && s.status !== "published" && s.status !== "live")
        return false;
      if (statusFilter === "draft" && s.status !== "draft") return false;
      if (statusFilter === "archived" && s.status !== "archived") return false;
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
  }, [sites, search, statusFilter, sortDesc]);

  const activeSite =
    filtered.find((s) => s.id === selectedId) ?? filtered[0] ?? sites[0] ?? null;

  const activeStats = activeSite
    ? (pageStatsBySite[activeSite.id] ?? {
        total: activeSite.plan?.nodes?.length ?? 0,
        approved: 0,
      })
    : { total: 0, approved: 0 };

  // Compute real readiness progress strictly from real data (planConfirmed, products, pages, approved)
  const readinessPct = useMemo(() => {
    if (!activeSite) return 0;
    let score = 0;
    if ((activeSite.productIds?.length ?? 0) > 0) score += 25;
    if (activeSite.planConfirmed) score += 25;
    if (activeStats.total > 0) score += 25;
    if (activeStats.total > 0) {
      score += Math.round((activeStats.approved / activeStats.total) * 25);
    }
    return Math.min(100, score);
  }, [activeSite, activeStats]);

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
          <p className="sn-page-sub">
            {zh
              ? `${counts.all} 个站点 · ${counts.draft} 待审核 · ${counts.published} 已发布`
              : `${counts.all} sites · ${counts.draft} in review · ${counts.published} live`}
          </p>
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
          <div className="sn-filter-bar">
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
                  ["draft", zh ? `待审核 (${counts.draft})` : `Review (${counts.draft})`],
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
          </div>

          {/* Site Cards Grid + New Site Dashed Ghost Card */}
          {loading ? (
            <div className="sn-glass-panel sn-empty-state" role="status">
              <p>{zh ? "正在加载站点…" : "Loading sites…"}</p>
            </div>
          ) : (
            <div
              className={
                "sn-sites-grid" + (viewMode === "list" ? " is-list" : "")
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
                const badge = statusBadge(s.status, zh);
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
                            <span className="sn-badge">
                              {(s.language ?? "en").toUpperCase()}
                            </span>
                            <span className="sn-badge">{styleLabel(s)}</span>
                            <span className={"sn-badge " + badge.tone}>
                              {badge.label}
                              {stats.total > 0
                                ? ` · ${stats.approved}/${stats.total}`
                                : ""}
                            </span>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="sn-btn is-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          selectSite(s.id);
                          openModal("settings", "site");
                        }}
                      >
                        <Settings size={13} aria-hidden="true" />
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
                        <span className="sn-site-preview-tag">
                          <Monitor size={11} aria-hidden="true" />
                          <span>
                            {zh ? "桌面端 | 移动端 预览" : "Desktop | Mobile"}
                          </span>
                        </span>
                      </div>
                      <SiteCardPreview
                        siteId={s.id}
                        name={s.name}
                        plannedPages={stats.total}
                        locale={locale}
                      />
                    </div>

                    <div className="sn-site-progress">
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
                    </div>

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
                              ? `已确认 ${stats.total} 页`
                              : `${stats.total} confirmed`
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

                    <div className="sn-site-card-foot">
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
                      <Link
                        to={`/sites/${s.id}/preview`}
                        className="sn-site-preview-link"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span>{zh ? "预览网站" : "Preview"}</span>
                        <ArrowUpRight size={13} aria-hidden="true" />
                      </Link>
                    </div>
                  </article>
                );
              })}

              {role !== "viewer" && (
                <Link to="/sites/new" className="sn-new-site-card">
                  <strong>
                    <Plus size={16} aria-hidden="true" />
                    <span>{zh ? "新建独立站" : "Create New Website"}</span>
                  </strong>
                  <small>
                    {zh
                      ? "导入产品与资料，搭建新的出海品牌独立站"
                      : "Launch a new brand storefront from your catalog"}
                  </small>
                </Link>
              )}
            </div>
          )}
        </div>

        {/* Right Sticky Site Information & Overview Rail (matching 03) */}
        <aside
          className="sn-sites-rail"
          aria-label={zh ? "站点信息与概览" : "Site overview"}
        >
          {activeSite ? (
            <>
              <div className="sn-rail-head">
                <h2>{zh ? "站点信息与概览" : "Site Overview"}</h2>
                <p>
                  {activeSite.name} · {(activeSite.language ?? "en").toUpperCase()}
                </p>
              </div>

              {/* Real Readiness Ring Gauge */}
              <div className="sn-readiness-box">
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
                      ? `上线完成度：${readinessPct}%`
                      : `Launch progress: ${readinessPct}%`}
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
                  </ul>
                </div>
              </div>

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
                  <Link
                    to={`/sites/${activeSite.id}?tab=planning`}
                    className="sn-quick-row"
                  >
                    <MapIcon size={14} aria-hidden="true" />
                    <span>{zh ? "页面结构与内容" : "Structure & Pages"}</span>
                    <ChevronRight size={13} aria-hidden="true" />
                  </Link>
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
                          ? `已确认 ${activeStats.total} 页`
                          : `${activeStats.total} confirmed`
                        : zh
                          ? "待确认"
                          : "Pending"}
                    </dd>
                  </div>
                  <div className="sn-kv-row">
                    <dt>{zh ? "部署状态" : "Status"}</dt>
                    <dd>{statusBadge(activeSite.status, zh).label}</dd>
                  </div>
                </dl>
              </div>
            </>
          ) : (
            <div className="sn-empty-state">
              <span className="sn-empty-icon" aria-hidden="true">
                <Globe2 size={20} />
              </span>
              <h3>{zh ? "尚未创建站点" : "No sites yet"}</h3>
              <p>
                {zh
                  ? "创建第一个品牌独立站，开启全景画布建站流程。"
                  : "Create your first website to get started."}
              </p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
