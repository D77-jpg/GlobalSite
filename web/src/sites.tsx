import { rememberSite } from "./current-site";
import { RunList } from "./agent-tasks";
export { RunList } from "./agent-tasks";
import { SiteCanvasWorkspace } from "./site-canvas-workspace";
import {
  SiteBlueprintCanvas,
  SiteLiveInspector,
} from "./site-studio-visuals";
import { SiteDesign } from "./site-design";
import { SohoWorkbench } from "./sites/SohoWorkbench";
import { BuyerWorkspace, SiteQuality } from "./b2b";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  CheckCheck,
  ChevronRight,
  Globe2,
  LayoutGrid,
  Monitor,
  Network,
  Palette,
  Plus,
  Rocket,
  SlidersHorizontal,
  Workflow,
} from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useSpatialShell } from "./spatial/SpatialShellContext";
import { api } from "./api";
import { st } from "./sites-i18n";
import { publishingMessages } from "./publishing-i18n";
import type { Locale } from "./i18n";
import {
  Badge,
  Frame,
  Notice,
  templateLabels,
  useAction,
  useAgentRuns,
  useLoad,
  useSitePipeline,
  type Props,
  type Row,
} from "./sites/shared";
import { SiteForm } from "./sites/SiteForm";
import { PlanEditor } from "./sites/PlanEditor";
import { SiteCardPreview } from "./sites/SiteCardPreview";
import { SiteSettingsRail } from "./sites/SiteSettingsRail";
import { SITE_NAV } from "./sites/site-nav";
import { Interview, IssueList } from "./sites/SiteHelpers";
import {
  DemoModeBanner,
  LogoStudio,
  SiteAiOptions,
} from "./sites/SiteStudioExtras";
export { useLoad, useAgentRuns } from "./sites/shared";
export { PageReview } from "./sites/PageReview";

export function LatestSitePreview({ locale }: { locale: Locale }) {
  const { id } = useParams();
  const t = st(locale);
  const versions = useLoad("/sites/" + id + "/versions");
  const pages = useLoad(versions.data && !versions.data.some((v: Row) => v.status === "ready") ? "/sites/" + id + "/pages" : "");
  const ready = versions.data?.find((v: Row) => v.status === "ready");
  useEffect(() => {
    if (ready)
      window.location.replace(
        "/api/v1/site-versions/" + ready.id + "/preview/",
      );
  }, [ready]);
  return (
    <Frame title={t("previewSite")} t={t} error={versions.error}>
      {versions.data && !ready ? (
        <section className="sn-glass-panel sn-preview-empty">
          <h2>{locale === "zh" ? "暂无可预览的构建版本" : "No preview build yet"}</h2>
          <p>{t("previewNeedsBuild")}</p>
          <div className="sn-page-head-actions">
            {pages.data?.items?.length > 0 && (
              <Link className="sn-btn" to={"/sites/" + id + "/cockpit"}>
                {locale === "zh" ? "查看草稿" : "View drafts"}
              </Link>
            )}
            <Link className="sn-btn is-primary" to={"/sites/" + id + "/publishing"}>
              {t("buildPublish")}
            </Link>
          </div>
        </section>
      ) : (
        !versions.error && <p>{t("loading")}</p>
      )}
    </Frame>
  );
}
const themeDisplayNames: Record<string, [string, string]> = {
  "flagship-editorial": ["瑞士旗舰", "Swiss Flagship"],
  "precision-industrial": ["德系工业", "German Industrial"],
  "editorial-brand": ["品牌画册", "Editorial Brand"],
  "wholesale-catalog": ["批发目录", "Wholesale Catalog"],
};

export function SitesPage({ locale, role }: Props) {
  const t = st(locale),
    zh = locale === "zh",
    [cursorHistory, setCursorHistory] = useState<string[]>([""]),
    cursor = cursorHistory[cursorHistory.length - 1],
    load = useLoad("/sites" + (cursor ? "?cursor=" + cursor : "")),
    items: Row[] = load.data?.items ?? [],
    [selectedId, setSelectedId] = useState<string>("");
  const activeSite =
    items.find((s) => s.id === selectedId) ?? items[0] ?? null;
  const themeLabel = (s: Row) => {
    const key = String(s.storefrontTheme ?? "");
    return (
      themeDisplayNames[key]?.[zh ? 0 : 1] ??
      templateLabels[s.templateId]?.[zh ? 0 : 1] ??
      (zh ? "标准风格" : "Standard")
    );
  };
  return (
    <div className="catalog mac-split-view mac-sites-split">
      <section className="mac-main-sheet" aria-label={t("sites")}>
        <header className="mac-toolbar">
          <div className="mac-toolbar-left">
            <h1 className="mac-toolbar-title">{t("sites")}</h1>
            {items.length > 0 && (
              <span className="mac-count-badge">
                {zh ? `${items.length} 个站点` : `${items.length} sites`}
              </span>
            )}
          </div>
          <div className="mac-toolbar-right">
            {role !== "viewer" && (
              <Link className="gs-btn gs-btn-sm gs-btn-primary" to="/sites/new">
                <Plus size={14} aria-hidden="true" />
                {t("create")}
              </Link>
            )}
          </div>
        </header>

        <div className="mac-sheet-body">
          <Notice t={t} error={load.error} />
          {!load.data ? (
            !load.error && (
              <p className="mac-empty-inline" role="status">
                {t("loading")}
              </p>
            )
          ) : !items.length ? (
            <div className="mac-empty-card">
              <span className="mac-sq-icon mac-sq-blue" aria-hidden="true">
                <Globe2 size={20} />
              </span>
              <strong>{t("noSites")}</strong>
              <p>{t(role === "viewer" ? "noSitesViewer" : "noSitesAction")}</p>
              {role !== "viewer" && (
                <Link className="button primary" to="/sites/new">
                  <Plus size={14} aria-hidden="true" />
                  {t("create")}
                </Link>
              )}
            </div>
          ) : (
            <div className="mac-sites-grid">
              {items.map((s: Row) => {
                const isSelected = activeSite?.id === s.id;
                const markets: string[] = Array.isArray(s.targetMarkets)
                  ? s.targetMarkets
                  : [];
                return (
                  <article
                    key={s.id}
                    className={
                      "mac-site-card" + (isSelected ? " is-selected" : "")
                    }
                    onClick={() => setSelectedId(s.id)}
                  >
                    <div className="mac-site-card-chrome">
                      <span className="mac-site-pill">
                        {String(s.language ?? "en").toUpperCase()}
                      </span>
                      <span className="mac-site-pill is-theme">
                        {themeLabel(s)}
                      </span>
                      <span className="mac-site-status">
                        <Badge status={s.status} t={t} />
                      </span>
                    </div>
                    <SiteCardPreview
                      siteId={s.id}
                      name={s.name}
                      plannedPages={s.plan?.nodes?.length ?? 0}
                      locale={locale}
                    />
                    <div className="mac-site-card-head">
                      <div className="mac-site-avatar" aria-hidden="true">
                        {s.name.slice(0, 1).toUpperCase()}
                      </div>
                      <div className="mac-site-title">
                        <h2>
                          <Link to={"/sites/" + s.id}>{s.name}</Link>
                        </h2>
                        <p>
                          {templateLabels[s.templateId]?.[zh ? 0 : 1]}
                          {" · "}
                          {s.planConfirmed
                            ? zh
                              ? "结构已确认"
                              : "Plan confirmed"
                            : zh
                              ? "待确认结构"
                              : "Plan pending"}
                        </p>
                      </div>
                    </div>
                    {markets.length > 0 && (
                      <div className="mac-site-tags">
                        {markets.slice(0, 4).map((m) => (
                          <span key={m} className="mac-tag-chip">
                            {m}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="mac-site-card-foot">
                      {s.plan?.nodes?.length ? (
                        <>
                          <Link
                            className="gs-btn gs-btn-sm gs-btn-primary"
                            to={"/sites/" + s.id + "/spatial"}
                          >
                            <LayoutGrid size={13} aria-hidden="true" />
                            {zh ? "进入全景画布" : "Spatial Canvas"}
                          </Link>
                          <Link
                            className="gs-btn gs-btn-sm"
                            to={"/sites/" + s.id + "/cockpit"}
                          >
                            <Monitor size={13} aria-hidden="true" />
                            {zh ? "精修驾驶舱" : "AI Cockpit"}
                          </Link>
                          <Link
                            className="gs-btn gs-btn-sm"
                            to={"/sites/" + s.id + "?tab=guide"}
                          >
                            {zh ? "建站向导" : "Guide"}
                          </Link>
                        </>
                      ) : (
                        <>
                          <Link
                            className="gs-btn gs-btn-sm gs-btn-primary"
                            to={"/sites/" + s.id + "/spatial"}
                          >
                            <LayoutGrid size={13} aria-hidden="true" />
                            {zh ? "进入全景画布" : "Spatial Canvas"}
                          </Link>
                          <Link
                            className="gs-btn gs-btn-sm"
                            to={"/sites/" + s.id + "?tab=guide"}
                          >
                            {zh ? "建站向导" : "Guide"}
                          </Link>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
              {role !== "viewer" && (
                <Link
                  to="/sites/new"
                  className="sp-new-site-ghost"
                  aria-label={zh ? "新建独立站" : "Create new website"}
                >
                  <span className="sp-new-site-plus" aria-hidden="true">
                    +
                  </span>
                  <strong>{zh ? "新建独立站" : "New Website"}</strong>
                  <small>
                    {zh
                      ? "创建一个新的品牌独立站"
                      : "Create a new brand website"}
                  </small>
                </Link>
              )}
            </div>
          )}

          {(cursor || load.data?.hasMore) && (
            <nav className="studio-pagination" aria-label={t("sitePagination")}>
              <button
                className="secondary"
                disabled={!cursor}
                onClick={() => setCursorHistory((h) => h.slice(0, -1))}
              >
                {t("prevPage")}
              </button>
              <span>{cursorHistory.length}</span>
              <button
                className="secondary"
                disabled={!load.data?.hasMore}
                onClick={() =>
                  setCursorHistory((h) => [...h, load.data.nextCursor])
                }
              >
                {t("nextPage")}
              </button>
            </nav>
          )}
        </div>
      </section>

      <aside
        className="mac-inspector-sheet"
        aria-label={zh ? "站点详情" : "Site details"}
      >
        {activeSite ? (
          <div className="mac-inspector-body">
            <div className="mac-inspector-site-hero">
              <div className="mac-site-avatar is-lg" aria-hidden="true">
                {activeSite.name.slice(0, 1).toUpperCase()}
              </div>
              <div className="mac-inspector-site-copy">
                <strong>{activeSite.name}</strong>
                <span>
                  {templateLabels[activeSite.templateId]?.[zh ? 0 : 1]}
                </span>
              </div>
            </div>

            <div className="mac-inspector-section">
              <h3>{zh ? "快捷入口" : "Shortcuts"}</h3>
              <div className="mac-launch-list">
                <Link
                  className="mac-launch-row"
                  to={"/sites/" + activeSite.id + "/spatial"}
                >
                  <span className="mac-sq-icon mac-sq-slate" aria-hidden="true">
                    <LayoutGrid size={14} />
                  </span>
                  <span>{zh ? "全景画布" : "Spatial Canvas"}</span>
                  <ChevronRight size={14} aria-hidden="true" />
                </Link>
                <Link
                  className="mac-launch-row"
                  to={"/sites/" + activeSite.id + "/cockpit"}
                >
                  <span className="mac-sq-icon mac-sq-slate" aria-hidden="true">
                    <Monitor size={14} />
                  </span>
                  <span>{zh ? "精修驾驶舱" : "AI Cockpit"}</span>
                  <ChevronRight size={14} aria-hidden="true" />
                </Link>
                <Link
                  className="mac-launch-row"
                  to={"/sites/" + activeSite.id + "?tab=planning"}
                >
                  <span className="mac-sq-icon mac-sq-slate" aria-hidden="true">
                    <Network size={14} />
                  </span>
                  <span>{zh ? "栏目结构" : "Sitemap"}</span>
                  <ChevronRight size={14} aria-hidden="true" />
                </Link>
                <Link
                  className="mac-launch-row"
                  to={"/sites/" + activeSite.id + "/publishing"}
                >
                  <span className="mac-sq-icon mac-sq-slate" aria-hidden="true">
                    <Rocket size={14} />
                  </span>
                  <span>{zh ? "发布上线" : "Publish"}</span>
                  <ChevronRight size={14} aria-hidden="true" />
                </Link>
                <Link
                  className="mac-launch-row"
                  to={"/sites/" + activeSite.id + "/inquiry-settings"}
                >
                  <span className="mac-sq-icon mac-sq-slate" aria-hidden="true">
                    <SlidersHorizontal size={14} />
                  </span>
                  <span>{zh ? "询盘设置" : "Inquiry Settings"}</span>
                  <ChevronRight size={14} aria-hidden="true" />
                </Link>
              </div>
            </div>

            <div className="mac-inspector-section">
              <h3>{zh ? "站点信息" : "Site Information"}</h3>
              <dl className="gs-inspector-meta">
                <div>
                  <dt>{zh ? "视觉风格" : "Style"}</dt>
                  <dd>{themeLabel(activeSite)}</dd>
                </div>
                <div>
                  <dt>{zh ? "站点语言" : "Language"}</dt>
                  <dd>{String(activeSite.language ?? "en").toUpperCase()}</dd>
                </div>
                <div>
                  <dt>{zh ? "目标市场" : "Markets"}</dt>
                  <dd>
                    {Array.isArray(activeSite.targetMarkets) &&
                    activeSite.targetMarkets.length
                      ? activeSite.targetMarkets.join(", ")
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt>{zh ? "选用产品" : "Products"}</dt>
                  <dd>
                    {Array.isArray(activeSite.productIds)
                      ? activeSite.productIds.length
                      : 0}
                  </dd>
                </div>
                <div>
                  <dt>{zh ? "站点地图" : "Sitemap"}</dt>
                  <dd>
                    {activeSite.planConfirmed
                      ? zh
                        ? "已确认"
                        : "Confirmed"
                      : zh
                        ? "待确认"
                        : "Pending"}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        ) : (
          <div className="mac-inspector-empty">
            <span className="mac-sq-icon mac-sq-slate" aria-hidden="true">
              <Globe2 size={18} />
            </span>
            <strong>{zh ? "选择站点查看详情" : "Select a site"}</strong>
            <p>
              {zh
                ? "在左侧选择任意站点，即可快速进入画布、页面审核或发布设置。"
                : "Select a site on the left to inspect its theme, structure, and publishing status."}
            </p>
          </div>
        )}
      </aside>
    </div>
  );
}
const workspaceTabs = [
  "guide",
  "design",
  "planning",
  "interview",
  "business",
  "pages",
  "quality",
  "runs",
  "settings",
];

export function SiteWorkspace({ locale, role }: Props) {
  const { id } = useParams(),
    t = st(locale),
    [query, setQuery] = useSearchParams(),
    [taskHistory, setTaskHistory] = useState({ siteId: id, cursors: [""] }),
    taskTrail =
      taskHistory.siteId === id && query.get("tab") === "runs"
        ? taskHistory.cursors
        : [""],
    taskCursor = taskTrail[taskTrail.length - 1],
    load = useLoad("/sites/" + id),
    sources = useLoad("/sites/" + id + "/sources"),
    siteAssets = useLoad("/assets?limit=100"),
    pipelineList = useSitePipeline(id ?? null),
    runs = useAgentRuns(id ?? null, taskCursor, () => pipelineList.reload()),
    pages = useLoad("/sites/" + id + "/pages"),
    ready = useLoad("/sites/" + id + "/readiness"),
    requestedTab = query.get("tab") ?? "guide",
    tab = workspaceTabs.includes(requestedTab) ? requestedTab : "guide",
    [consent, setConsent] = useState(false),
    [focusPageId, setFocusPageId] = useState<string | null>(null),
    a = useAction();
  const navigate = useNavigate();
  const { openModal, openDrawer } = useSpatialShell();
  useEffect(() => {
    if (id) rememberSite(id);
  }, [id]);
  // Redirect retired legacy S15-S44 site tabs into the unified Spatial views, drawers, and modals
  useEffect(() => {
    if (!id || tab === "guide") return;
    if (tab === "pages") {
      navigate(`/sites/${id}/cockpit`, { replace: true });
      return;
    }
    if (tab === "design") {
      const pipeStatus = pipelineList.data?.active?.status;
      if (pipeStatus === "waiting_design_choice" || pipeStatus === "designing") {
        navigate(`/sites/${id}?tab=guide`, { replace: true });
      } else {
        navigate("/skills", { replace: true });
      }
      return;
    }
    if (tab === "settings" || tab === "interview") {
      navigate(`/sites/${id}/spatial`, { replace: true });
      openModal("settings", "site");
      return;
    }
    if (tab === "quality") {
      navigate(`/sites/${id}/spatial`, { replace: true });
      openModal("publish");
      return;
    }
    if (tab === "runs") {
      navigate(`/sites/${id}/spatial`, { replace: true });
      openDrawer("runs");
      return;
    }
    if (tab === "planning") {
      navigate(`/sites/${id}/spatial`, { replace: true });
      openDrawer("sitemap");
    }
  }, [id, tab, navigate, openModal, openDrawer, pipelineList.data?.active?.status]);
  function setTab(next: string) {
    if (next === "pages") {
      navigate(`/sites/${id}/cockpit`);
      return;
    }
    if (next === "settings" || next === "interview") {
      openModal("settings", "site");
      return;
    }
    if (next === "quality" || next === "publish") {
      openModal("publish");
      return;
    }
    if (next === "runs") {
      openDrawer("runs");
      return;
    }
    if (next === "planning") {
      openDrawer("sitemap");
      return;
    }
    if (next === "design") {
      navigate("/skills");
      return;
    }
    setQuery((previous) => {
      const params = new URLSearchParams(previous);
      params.set("tab", next);
      return params;
    });
  }
  const runFingerprint = runs.data?.items
    .map((r: Row) => r.id + ":" + r.status)
    .join("|");
  const prevRunFingerprint = useRef<{ siteId?: string; fp?: string }>({});
  useEffect(() => {
    if (prevRunFingerprint.current.siteId !== id) {
      prevRunFingerprint.current = { siteId: id, fp: runFingerprint };
      return;
    }
    if (runFingerprint === undefined) return;
    if (prevRunFingerprint.current.fp === undefined) {
      prevRunFingerprint.current.fp = runFingerprint;
      return;
    }
    if (prevRunFingerprint.current.fp === runFingerprint) return;
    prevRunFingerprint.current.fp = runFingerprint;
    load.reload();
    pages.reload();
    ready.reload();
    sources.reload();
    pipelineList.reload();
  }, [id, runFingerprint]);
  if (!load.data)
    return (
      <Frame title={t("sites")} t={t} error={load.error}>
        {!load.error && <p role="status">{t("loading")}</p>}
      </Frame>
    );
  const site = load.data,
    canEdit = role !== "viewer";
  async function queue(step: string, pageKey?: string, instructions?: string) {
    await api(
      "/sites/" + id + "/agent-runs",
      "POST",
      {
        step,
        consent: true,
        ...(pageKey ? { pageKey } : {}),
        ...(instructions ? { instructions } : {}),
      },
      { "Idempotency-Key": crypto.randomUUID() },
    );
    runs.reload();
    if (tab !== "guide")
      setTab(["review", "refine"].includes(step) ? "quality" : "runs");
  }
  const zh = locale === "zh";
  const sectionLabel =
    SITE_NAV.find((item) => item.target === "tab" && item.tab === tab)?.label[
      zh ? "zh" : "en"
    ] ?? t(tab);
  const designRun = (runs.data?.items ?? []).find(
    (item: Row) => item.step === "design" && item.status === "succeeded",
  );
  const directions = designRun?.steps?.[0]?.output?.directions ?? [];
  const isThreeCol = tab === "planning";
  const showInspector = isThreeCol;
  const sitePages = pages.data?.items ?? [];
  const pagesLoaded = Boolean(pages.data);
  const approvedPages = sitePages.filter(
    (page: Row) => page.status === "approved",
  ).length;
  return (
    <div
      className="catalog sites-workspace mac-split-view mac-site-split"
      data-tab={tab}
    >
      <section className="mac-main-sheet" aria-label={site.name}>
        <header className="mac-toolbar">
          <div className="mac-toolbar-left">
            <h1 className="mac-toolbar-title">{site.name}</h1>
            <span className="mac-toolbar-section">{sectionLabel}</span>
          </div>
          <div className="mac-toolbar-right">
            <Link
              className="gs-btn gs-btn-sm gs-btn-ghost"
              to={"/sites/" + id + "/preview"}
            >
              {zh ? "预览网站" : "Preview"}
              <ArrowUpRight size={13} aria-hidden="true" />
            </Link>
          </div>
        </header>
        <div className="mac-sheet-body">
          <DemoModeBanner site={site} locale={locale} />
          <div className={"gs-studio-stage-main project-tab-" + tab}>
            {canEdit && ["interview", "quality"].includes(tab) && (
            <label className="catalog-check sites-consent">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              {t("consent")}
            </label>
          )}
          <Notice
            t={t}
            error={
              a.error ??
              runs.error ??
              pages.error ??
              ready.error ??
              sources.error ??
              pipelineList.error
            }
            saved={a.saved}
          />
          {tab === "guide" && (
            <>
              <SohoWorkbench
                site={site}
                sources={sources.data}
                pages={pages.data?.items}
                runs={runs.data?.items}
                readiness={ready.data}
                pipelineList={pipelineList.data}
                locale={locale}
                role={role}
                canEdit={canEdit}
                t={t}
                onReloadAll={() => {
                  load.reload();
                  sources.reload();
                  pages.reload();
                  ready.reload();
                  runs.reload();
                  pipelineList.reload();
                }}
                setTab={setTab}
              />
              {sitePages.length > 0 && (
                <details className="soho-preview-fold">
                  <summary>
                    {zh ? "查看当前网页" : "Preview your current web pages"}
                  </summary>
                  <SiteCanvasWorkspace
                    key={site.id}
                    site={site}
                    pages={pages.data?.items}
                    runs={runs.data?.items}
                    locale={locale}
                    canEdit={canEdit}
                    busy={a.busy}
                    onQueue={(step, instructions) =>
                      a.run(() => queue(step, undefined, instructions))
                    }
                    onNavigateTab={setTab}
                  />
                </details>
              )}
            </>
          )}
          {tab === "design" && (
            <>
              <section className="mac-design-summary">
                <div className="mac-design-summary-head">
                  <span className="mac-sq-icon mac-sq-indigo" aria-hidden="true">
                    <Palette size={16} />
                  </span>
                  <div>
                    <strong>
                      {zh ? "当前视觉系统" : "Active Visual System"}
                    </strong>
                    <p>
                      {themeDisplayNames[String(site.storefrontTheme ?? "")]?.[
                        zh ? 0 : 1
                      ] ??
                        templateLabels[site.templateId]?.[zh ? 0 : 1] ??
                        (zh ? "标准 B2B 模板" : "Standard B2B")}
                      {" · "}
                      {String(site.language ?? "en").toUpperCase()}
                    </p>
                  </div>
                  <Link
                    className="gs-btn gs-btn-sm"
                    to={"/sites/" + id + "/canvas"}
                  >
                    <Monitor size={13} aria-hidden="true" />
                    {zh ? "在画布中试穿风格" : "Preview themes in canvas"}
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </Link>
                </div>
              </section>
              <SiteDesign
                site={site}
                runs={runs.data?.items ?? []}
                locale={locale}
                canEdit={canEdit}
                onSave={() => {
                  load.reload();
                  runs.reload();
                  pages.reload();
                  ready.reload();
                }}
              />
            </>
          )}
          {tab === "business" && (
            <BuyerWorkspace
              key={site.revision}
              site={site}
              products={sources.data?.products ?? []}
              locale={locale}
              canEdit={canEdit}
              onSave={() => load.reload()}
            />
          )}
          {tab === "quality" && (
            <SiteQuality
              site={site}
              locale={locale}
              canEdit={canEdit}
              canApprove={role === "admin"}
              consent={consent}
              runs={runs.data?.items ?? []}
              onRun={(step, instructions) =>
                queue(step, undefined, instructions)
              }
            />
          )}
          {tab === "planning" && (
            <div className="gs-stack">
              <SiteBlueprintCanvas
                key={site.id + "-tree"}
                site={site}
                pages={pages.data?.items}
                locale={locale}
                mode="tree"
                directions={directions}
                selectedDirection={site.designDirection?.key}
                assets={siteAssets.data?.items ?? []}
                onSelectTab={setTab}
                onFocus={setFocusPageId}
              />
              <div className="gs-stack">
                <details className="gs-studio-fold">
                  <summary>
                    {zh ? "编辑栏目、路径与策略字段" : "Edit sitemap fields"}
                  </summary>
                  <PlanEditor
                    key={site.planRevision}
                    site={site}
                    products={sources.data?.products ?? []}
                    t={t}
                    role={role}
                    done={(r) => {
                      load.set(r);
                      pages.reload();
                      ready.reload();
                    }}
                  />
                </details>
                <aside className="studio-planner-rail gs-plan-tools">
                  <div className="studio-rail-heading">
                    <Workflow size={20} />
                    <h2>{t("planningAgent")}</h2>
                  </div>
                  <section>
                    <h3>{t("sourceMaterial")}</h3>
                    <dl>
                      <div>
                        <dt>{t("products")}</dt>
                        <dd>{sources.data?.products.length ?? "—"}</dd>
                      </div>
                      <div>
                        <dt>{t("confirmedFacts")}</dt>
                        <dd>{sources.data?.facts.length ?? "—"}</dd>
                      </div>
                    </dl>
                    <Link to="?tab=business">
                      {t("business")} <ChevronRight size={14} />
                    </Link>
                  </section>
                  <section>
                    <h3>{t("research")}</h3>
                    <p>{t("researchHint")}</p>
                    {canEdit && (
                      <label className="catalog-check sites-consent">
                        <input
                          type="checkbox"
                          checked={consent}
                          onChange={(e) => setConsent(e.target.checked)}
                        />
                        {t("consent")}
                      </label>
                    )}
                    {canEdit && (
                      <button
                        disabled={!consent || a.busy}
                        onClick={() => void a.run(() => queue("research"))}
                      >
                        <Network size={15} />
                        {t("generateResearch")}
                      </button>
                    )}
                  </section>
                  {runs.data?.items[0] && (
                    <section>
                      <h3>{t("latestActivity")}</h3>
                      <p>
                        {t(
                          runs.data.items[0].step === "rewrite"
                            ? "rewriteStep"
                            : runs.data.items[0].step,
                        )}{" "}
                        · {t(runs.data.items[0].status)}
                      </p>
                      <Link to="?tab=runs">
                        {t("viewExecution")} <ArrowRight size={14} />
                      </Link>
                    </section>
                  )}
                </aside>
              </div>
            </div>
          )}
          {tab === "interview" && (
            <>
              <section className="catalog-panel">
                <h2>{t("interview")}</h2>
                <p>{t("interviewHint")}</p>
                <Link to="/facts?status=candidate">{t("facts")}</Link>
                {canEdit && (
                  <button
                    disabled={!consent || a.busy}
                    onClick={() => void a.run(() => queue("interview"))}
                  >
                    {t("generateInterview")}
                  </button>
                )}
              </section>
              <Interview
                siteId={id!}
                runs={runs.data?.items ?? []}
                t={t}
                canEdit={canEdit}
              />
            </>
          )}
          {tab === "pages" && (
            <>
              <section className="mac-pages-header-card">
                <div className="mac-pages-header-top">
                  <div className="mac-pages-header-copy">
                    <div className="mac-pages-title-row">
                      <h2>
                        {zh ? "逐页检查与批准" : "Review and approve pages"}
                      </h2>
                      <span
                        className="mac-count-badge"
                        aria-label={
                          zh
                            ? `已批准 ${approvedPages} / ${sitePages.length} 页`
                            : `${approvedPages} of ${sitePages.length} pages approved`
                        }
                      >
                        {pagesLoaded ? approvedPages : "—"} /{" "}
                        {pagesLoaded ? sitePages.length : "—"}{" "}
                        {zh ? "已批准" : "approved"}
                      </span>
                    </div>
                    <p>
                      {zh
                        ? "打开每个页面检查文字、图片和参数，确认无误后再批准并前往发布。"
                        : "Review text, images, and specs page by page, then approve before publishing."}
                    </p>
                  </div>
                  <div className="mac-pages-header-actions">
                    {canEdit && (
                      <button
                        className="gs-btn gs-btn-sm gs-btn-primary"
                        disabled={!consent || !site.planConfirmed || a.busy}
                        onClick={() => void a.run(() => queue("content"))}
                      >
                        {t("generateContent")}
                      </button>
                    )}
                    <button
                      className="gs-btn gs-btn-sm"
                      onClick={() => {
                        ready.reload();
                        pages.reload();
                      }}
                    >
                      {t("readiness")}
                    </button>
                  </div>
                </div>
                <div className="mac-pages-header-meta">
                  {canEdit && (
                    <label className="mac-check-row">
                      <input
                        type="checkbox"
                        checked={consent}
                        onChange={(e) => setConsent(e.target.checked)}
                      />
                      <span>{t("consent")}</span>
                    </label>
                  )}
                  <details className="mac-readiness-inline">
                    <summary>
                      <span
                        className={
                          "mac-status-dot " +
                          (ready.data?.ready ? "is-approved" : "is-draft")
                        }
                      >
                        {t(
                          ready.data
                            ? ready.data.ready
                              ? "ready"
                              : "notReady"
                            : "loading",
                        )}
                      </span>
                      <span className="mac-issue-count">
                        {(() => {
                          const totalIssues =
                            (ready.data?.issues?.length ?? 0) +
                            (ready.data?.pages ?? []).reduce(
                              (sum: number, p: Row) =>
                                sum + (p.issues?.length ?? 0),
                              0,
                            );
                          return ready.data?.ready
                            ? "✓"
                            : totalIssues > 0
                              ? `${totalIssues}`
                              : "!";
                        })()}
                      </span>
                    </summary>
                    <IssueList
                      issues={[
                        ...(ready.data?.issues ?? []),
                        ...(ready.data?.pages ?? []).flatMap((p: Row) =>
                          (p.issues ?? []).map((iss: Row) => ({
                            ...iss,
                            message: p.title ? `${p.title}` : iss.message,
                          })),
                        ),
                      ]}
                      t={(key) =>
                        (publishingMessages[
                          key as keyof typeof publishingMessages
                        ]?.[locale === "zh" ? 0 : 1] ?? t(key)) as ReturnType<
                          typeof t
                        >
                      }
                    />
                  </details>
                </div>
              </section>
              {role === "admin" &&
                (() => {
                  const approvable = (pages.data?.items ?? []).filter(
                    (p: Row) =>
                      p.status !== "approved" && (p.issues?.length ?? 0) === 0,
                  );
                  return approvable.length > 0 ? (
                    <div className="studio-batch-bar">
                      <span>
                        <strong>{approvable.length}</strong>{" "}
                        {t("readyToApproveCount")}
                      </span>
                      <button
                        type="button"
                        disabled={a.busy}
                        onClick={() =>
                          void a.run(async () => {
                            await api(
                              "/sites/" + id + "/pages/batch-approve",
                              "POST",
                              {
                                items: approvable.map((p: Row) => ({
                                  id: p.id,
                                  revision: p.revision,
                                })),
                              },
                            );
                            pages.reload();
                            ready.reload();
                          })
                        }
                      >
                        <CheckCheck size={15} />
                        {t("batchApprove")} ({approvable.length})
                      </button>
                    </div>
                  ) : null;
                })()}
              <div className="mac-page-list">
                {!(site.plan?.nodes?.length) && (
                  <div className="mac-empty-card">
                    <h3>{zh ? "还没有规划和生成的网页" : "No planned or generated pages yet"}</h3>
                    <p>
                      {zh
                        ? "请先在建站向导中确认网站方案并启动生成，生成的全部页面草稿将汇总在这里逐页检查与批准。"
                        : "Confirm your sitemap and start building in the Site Guide; generated draft pages will appear here for review and approval."}
                    </p>
                    <button
                      type="button"
                      className="gs-btn gs-btn-primary"
                      onClick={() => setTab("guide")}
                    >
                      {zh ? "前往建站向导" : "Go to site guide"}
                    </button>
                  </div>
                )}
                {site.plan?.nodes.map((n: Row) => {
                  const p = pages.data?.items.find(
                    (p: Row) => p.nodeKey === n.key,
                  );
                  const statusKey = p?.status ?? "missing";
                  const issueCount = p?.issues?.length ?? 0;
                  return (
                    <article className="mac-page-row" key={n.key}>
                      <div className="mac-page-row-head">
                        <div className="mac-page-row-info">
                          <h3>{n.title}</h3>
                          <span className="mac-page-path">{n.path}</span>
                          <span className={"mac-status-dot is-" + statusKey}>
                            {t(statusKey)}
                          </span>
                        </div>
                        <div className="mac-page-row-actions">
                          {canEdit && (
                            <button
                              type="button"
                              className="gs-btn gs-btn-sm"
                              disabled={!consent || !site.planConfirmed || a.busy}
                              aria-label={t("generatePage") + " " + n.title}
                              onClick={() =>
                                void a.run(() => queue("content", n.key))
                              }
                            >
                              {t("generatePage")}
                            </button>
                          )}
                          {p ? (
                            <Link
                              className="gs-btn gs-btn-sm gs-btn-primary"
                              to={"/pages/" + p.id}
                            >
                              {t("editPage")}
                            </Link>
                          ) : (
                            canEdit && (
                              <button
                                type="button"
                                disabled={a.busy}
                                className="gs-btn gs-btn-sm"
                                onClick={() =>
                                  void a.run(async () => {
                                    await api("/sites/" + id + "/pages", "POST", {
                                      nodeKey: n.key,
                                    });
                                    pages.reload();
                                    ready.reload();
                                  })
                                }
                              >
                                {t("newPage")}
                              </button>
                            )
                          )}
                        </div>
                      </div>
                      {p && issueCount > 0 && (
                        <details className="mac-issues-fold">
                          <summary>
                            {zh
                              ? `${issueCount} 项待核对依据`
                              : `${issueCount} items need evidence`}
                          </summary>
                          <IssueList issues={p.issues} t={t} />
                        </details>
                      )}
                    </article>
                  );
                })}
              </div>
            </>
          )}
          {tab === "runs" && (
            <RunList
              runs={runs.data?.items}
              locale={locale}
              siteId={id!}
              site={site}
              onCreated={() => setTaskHistory({ siteId: id, cursors: [""] })}
              canEdit={canEdit}
              refresh={runs.reload}
              page={taskTrail.length}
              hasMore={!!runs.data?.hasMore}
              onNext={() => {
                if (runs.data?.nextCursor)
                  setTaskHistory({
                    siteId: id,
                    cursors: [...taskTrail, runs.data.nextCursor],
                  });
              }}
              onPrevious={() =>
                setTaskHistory({ siteId: id, cursors: taskTrail.slice(0, -1) })
              }
            />
          )}
          {tab === "settings" &&
            (canEdit ? (
              <div className="mac-settings-grid">
                <div className="mac-settings-column">
                  <SiteForm
                    key={site.revision}
                    site={site}
                    t={t}
                    locale={locale}
                    done={load.set}
                  />
                  <SiteAiOptions
                    site={site}
                    role={role}
                    locale={locale}
                    t={t}
                    onSaved={load.set}
                  />
                  <LogoStudio
                    site={site}
                    role={role}
                    locale={locale}
                    t={t}
                    onChanged={load.reload}
                  />
                </div>
                <aside
                  className="mac-settings-rail"
                  aria-label={zh ? "站点概况与发布检查" : "Site summary and readiness"}
                >
                  <SiteSettingsRail
                    site={site}
                    pages={sitePages}
                    facts={sources.data?.facts ?? []}
                    readiness={ready.data}
                    locale={locale}
                    t={t}
                    onTab={setTab}
                  />
                </aside>
              </div>
            ) : (
              <p>{t("readOnly")}</p>
            ))}
        </div>
        </div>
      </section>
      {showInspector && (
        <aside
          className="mac-inspector-sheet studio-inspector"
          aria-label={zh ? "实时预览与进度" : "Live preview and progress"}
        >
          <SiteLiveInspector
            site={site}
            sources={sources.data}
            pages={pages.data?.items}
            runs={runs.data?.items}
            locale={locale}
            mode="tree"
            focusPageId={focusPageId}
            assets={siteAssets.data?.items ?? []}
          />
        </aside>
      )}
    </div>
  );
}

export function SiteSettingsEmbed({
  siteId,
  locale,
  role,
}: {
  siteId: string;
  locale: Locale;
  role: "admin" | "editor" | "viewer";
}) {
  const t = st(locale);
  const zh = locale === "zh";
  const load = useLoad(siteId ? "/sites/" + siteId : "");
  const site = load.data;
  const canEdit = role !== "viewer" && site?.status !== "archived";

  if (!siteId) {
    return (
      <p className="muted">
        {zh ? "请先创建或选择一个站点。" : "Select or create a site first."}
      </p>
    );
  }
  if (!site) {
    return (
      <p className="muted">
        {load.error
          ? zh
            ? "未能加载站点配置。"
            : "Could not load site settings."
          : zh
            ? "正在加载站点配置…"
            : "Loading site settings…"}
      </p>
    );
  }
  if (!canEdit) return <p>{t("readOnly")}</p>;
  return (
    <div className="sp-settings-embed-stack">
      <SiteForm
        key={site.revision}
        site={site}
        t={t}
        locale={locale}
        done={load.set}
      />
      <SiteAiOptions
        site={site}
        role={role}
        locale={locale}
        t={t}
        onSaved={load.set}
      />
      <LogoStudio
        site={site}
        role={role}
        locale={locale}
        t={t}
        onChanged={load.reload}
      />
    </div>
  );
}
