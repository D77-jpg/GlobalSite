import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  ArrowUpRight,
  BookOpenCheck,
  Boxes,
  Briefcase,
  Building2,
  ChartNoAxesCombined,
  ChevronRight,
  FileStack,
  Globe2,
  Inbox,
  Layers3,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  MessageSquarePlus,
  Monitor,
  Network,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Plus,
  Rocket,
  ScanSearch,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { api } from "./api";
import {
  SITE_NAV,
  SITE_NAV_FOLDER,
  SITE_NAV_GROUPS,
  isSiteNavActive,
  siteNavHref,
  type SiteNavGroup,
} from "./sites/site-nav";
import { rememberSite, readPage, readSite } from "./current-site";
import { messages, type Locale, type Key } from "./i18n";

type SiteSummary = {
  id: string;
  name: string;
  productIds?: string[];
  planConfirmed?: boolean;
  storefrontTheme?: string | null;
  designDirection?: { key?: string } | null;
};

type Props = {
  locale: Locale;
  userName: string;
  role: "admin" | "editor" | "viewer";
  organizationName?: string;
  languageButton: ReactNode;
  themeButton?: ReactNode;
  children: ReactNode;
};

const copy = {
  zh: {
    work: "工作空间",
    hub: "工作台",
    allSites: "我的网站",
    agent: "生成记录",
    currentSite: "当前站点",
    canvas: "实时画布",
    studio: "建站向导",
    blueprint: "页面结构",
    refine: "精修与审核",
    publish: "发布上线",
    library: "资料库",
    products: "产品库",
    assets: "素材与图片",
    facts: "公司资料",
    leads: "客户询盘",
    website: "旧站抓取",
    checklist: "建站清单",
    stepProducts: "准备产品与图片",
    stepPlan: "确认站点结构",
    stepCanvas: "画布查看与微调",
    ai: "AI 设置",
    team: "账户与团队",
    newSite: "新建",
    search: "查找功能",
    searchLabel: "搜索页面、站点功能或设置…",
    noResults: "没有匹配的功能",
    close: "关闭",
    skip: "跳到主要内容",
    menu: "打开导航",
    logoutError: "退出失败，请重试。",
    expandNav: "展开侧栏",
    collapseNav: "收起侧栏",
  },
  en: {
    work: "Workspace",
    hub: "Overview",
    allSites: "My sites",
    agent: "Runs",
    currentSite: "Current site",
    canvas: "Canvas",
    studio: "Site guide",
    blueprint: "Pages",
    refine: "Edit page",
    publish: "Publishing",
    library: "Library",
    products: "Products",
    assets: "Assets",
    facts: "Facts",
    leads: "Inquiries",
    website: "Website reads",
    checklist: "Site checklist",
    stepProducts: "Add products & media",
    stepPlan: "Confirm site structure",
    stepCanvas: "Inspect on canvas",
    ai: "AI settings",
    team: "Account & team",
    newSite: "New",
    search: "Quick find",
    searchLabel: "Search workspaces, tools, or settings…",
    noResults: "No matching pages",
    close: "Close",
    skip: "Skip to content",
    menu: "Open navigation",
    logoutError: "Could not sign out. Please retry.",
    expandNav: "Expand sidebar",
    collapseNav: "Collapse sidebar",
  },
};

/** Icons for the one site destination list (see sites/site-nav.ts). */
const siteNavIcon: Record<string, LucideIcon> = {
  guide: LayoutGrid,
  planning: Network,
  pages: Layers3,
  design: Palette,
  business: Briefcase,
  interview: MessageSquarePlus,
  quality: ScanSearch,
  canvas: Monitor,
  publishing: Rocket,
  runs: Activity,
  settings: Settings,
  inquiry: SlidersHorizontal,
};

function Modal({
  label,
  close,
  children,
  drawer = false,
}: {
  label: string;
  close: () => void;
  children: ReactNode;
  drawer?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={drawer ? "ws-drawer" : "ws-palette"}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div>{children}</div>
    </dialog>
  );
}

export function WorkspaceFrame({
  locale,
  userName,
  role,
  organizationName,
  languageButton,
  themeButton,
  children,
}: Props) {
  const t = (key: Key) => messages[locale][key];
  const c = copy[locale];
  const location = useLocation();
  const navigate = useNavigate();
  const [popup, setPopup] = useState<"menu" | "search" | null>(null);
  const [query, setQuery] = useState("");
  const [logoutError, setLogoutError] = useState(false);
  const [sites, setSites] = useState<SiteSummary[]>([]);
  const [navPref, setNavPref] = useState<boolean | null>(null);

  const routeSite =
    location.pathname.match(/^\/sites\/([a-f0-9]{24})(?:\/|$)/)?.[1] ?? "";
  const storedSite = readSite();
  const knownStored = sites.some((site) => site.id === storedSite);
  const currentSiteId =
    routeSite || (knownStored ? storedSite : "") || sites[0]?.id || "";

  const tab = new URLSearchParams(location.search).get("tab") ?? "guide";
  const onSiteRoot =
    /^\/sites\/[a-f0-9]{24}\/?$/.test(location.pathname);
  const onPageEditor = /^\/pages\/[a-f0-9]{24}(?:\/|$)/.test(
    location.pathname,
  );
  // Keep sidebar spatial state stable across all routes (never auto-collapse on Page Editor)
  const collapsed = navPref ?? false;

  // Split-pane routes float their white main & inspector cards directly on #F2F2F4
  const splitStage =
    location.pathname === "/sites" ||
    location.pathname === "/assets" ||
    location.pathname === "/products" ||
    location.pathname === "/facts" ||
    location.pathname === "/agent" ||
    /^\/sites\/[a-f0-9]{24}\/publishing\/?$/.test(location.pathname) ||
    onSiteRoot ||
    onPageEditor;

  const groupedCanvas =
    location.pathname === "/workspace" ||
    /^\/(?:organization|ai|members|usage|security|crm|inquiries|website-reads)(?:\/|$)/.test(
      location.pathname,
    ) ||
    location.pathname === "/sites/new" ||
    location.pathname === "/products/new" ||
    location.pathname === "/products/imports" ||
    /^\/products\/[a-f0-9]{24}(?:\/|$)/.test(location.pathname) ||
    /^\/sites\/[a-f0-9]{24}\/inquiry-settings\/?$/.test(location.pathname);

  const isMac =
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || "");
  const [paletteIdx, setPaletteIdx] = useState(0);

  const paletteItems = useMemo(() => {
    const items: Array<{ path: string; label: string; icon: LucideIcon }> = [
      { path: "/workspace", label: c.hub, icon: LayoutDashboard },
      { path: "/sites", label: c.allSites, icon: Globe2 },
      ...(currentSiteId
        ? SITE_NAV.map((item) => ({
            path:
              item.key === "pages" && readPage(currentSiteId)
                ? `/pages/${readPage(currentSiteId)}`
                : siteNavHref(item, currentSiteId),
            label: item.label[locale === "zh" ? "zh" : "en"],
            icon: siteNavIcon[item.key] ?? Layers3,
          }))
        : []),
      ...(role !== "viewer"
        ? [{ path: "/sites/new", label: c.newSite, icon: Plus }]
        : []),
      { path: "/agent", label: c.agent, icon: Activity },
      { path: "/products", label: c.products, icon: Boxes },
      { path: "/assets", label: c.assets, icon: FileStack },
      { path: "/facts", label: c.facts, icon: BookOpenCheck },
      { path: "/website-reads", label: c.website, icon: Globe2 },
      { path: "/inquiries", label: c.leads, icon: Inbox },
      { path: "/organization", label: t("organization"), icon: Building2 },
      { path: "/members", label: t("members"), icon: Users },
      { path: "/security", label: t("security"), icon: ShieldCheck },
      { path: "/usage", label: t("usage"), icon: ChartNoAxesCombined },
      ...(role === "admin"
        ? [
            { path: "/ai", label: c.ai, icon: Sparkles },
            { path: "/crm", label: t("crm"), icon: Plug },
          ]
        : []),
    ];
    return items;
  }, [c, role, t, currentSiteId, locale]);

  const results = paletteItems.filter(
    (item) =>
      !query.trim() ||
      item.label.toLowerCase().includes(query.trim().toLowerCase()) ||
      item.path.toLowerCase().includes(query.trim().toLowerCase()),
  );

  useEffect(() => {
    if (routeSite) rememberSite(routeSite);
  }, [routeSite]);

  const siteReloadBucket =
    location.pathname === "/sites" || location.pathname === "/sites/new"
      ? location.pathname
      : routeSite ?? "default";
  useEffect(() => {
    let alive = true;
    api<{ items: SiteSummary[] }>("/sites?limit=50")
      .then((res) => {
        if (alive) setSites(res.items ?? []);
      })
      .catch(() => {
        if (alive) setSites([]);
      });
    return () => {
      alive = false;
    };
  }, [siteReloadBucket]);

  useEffect(() => {
    setPopup(null);
    setLogoutError(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuery("");
        setPopup((p) => (p === "search" ? null : "search"));
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const signOut = () =>
    void api("/auth/logout", "POST")
      .then(() => navigate("/login"))
      .catch(() => setLogoutError(true));

  const refinePath = currentSiteId
    ? readPage(currentSiteId)
      ? `/pages/${readPage(currentSiteId)}`
      : `/sites/${currentSiteId}?tab=pages`
    : "/sites";

  const activeSiteNavItem = currentSiteId
    ? SITE_NAV.find((item) => isSiteNavActive(item, location.pathname, tab))
    : undefined;
  const currentSectionLabel =
    activeSiteNavItem?.label[locale === "zh" ? "zh" : "en"] ??
    paletteItems.find(
      (item) =>
        location.pathname === item.path ||
        (item.path !== "/workspace" &&
          item.path !== "/sites" &&
          !item.path.includes("?") &&
          location.pathname.startsWith(item.path)),
    )?.label ??
    c.hub;
  const onDeepSiteManage = Boolean(
    activeSiteNavItem && activeSiteNavItem.key !== "guide",
  );

  const renderLink = (
    to: string,
    label: string,
    Icon: LucideIcon,
    active: boolean,
    badge?: string | number,
  ) => (
    <NavLink
      key={to + label}
      to={to}
      aria-label={label}
      title={label}
      className={"mac-nav-item" + (active ? " is-active" : "")}
      onClick={() => setPopup(null)}
    >
      <Icon size={15} aria-hidden="true" />
      <span className="mac-nav-label">{label}</span>
      {badge !== undefined && <span className="mac-nav-count">{badge}</span>}
    </NavLink>
  );

  const sidebarContent = (
    <>
      <div className="mac-sidebar-head">
        <Link
          to="/workspace"
          className="mac-brand"
          aria-label="GlobalSite"
          onClick={() => setPopup(null)}
        >
          <span className="mac-brand-mark" aria-hidden="true">
            GS
          </span>
          <span className="mac-brand-name">GlobalSite</span>
        </Link>
        <div className="mac-sidebar-head-tools">
          <button
            type="button"
            className="mac-icon-btn mac-search-trigger"
            aria-label={c.search}
            title={`${c.search} (Ctrl K)`}
            onClick={() => {
              setQuery("");
              setPopup("search");
            }}
          >
            <Search size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="mac-icon-btn"
            aria-label={collapsed ? c.expandNav : c.collapseNav}
            aria-expanded={!collapsed}
            title={collapsed ? c.expandNav : c.collapseNav}
            onClick={() => setNavPref(!collapsed)}
          >
            {collapsed ? (
              <PanelLeftOpen size={14} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={14} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      <nav className="mac-sidebar-scroll" aria-label={t("workspace")}>
        <div className="mac-nav-section">
          {renderLink(
            "/workspace",
            c.hub,
            LayoutDashboard,
            location.pathname === "/workspace",
          )}
          {renderLink(
            "/sites",
            c.allSites,
            Globe2,
            location.pathname === "/sites" || location.pathname === "/sites/new",
            sites.length > 0 ? sites.length : undefined,
          )}
          {renderLink(
            "/agent",
            c.agent,
            Activity,
            location.pathname === "/agent",
          )}
        </div>

        {currentSiteId && (
          <div className="mac-nav-section">
            <div className="mac-nav-heading">
              <span>{c.currentSite}</span>
              {role !== "viewer" && (
                <Link to="/sites/new" onClick={() => setPopup(null)}>
                  + {c.newSite}
                </Link>
              )}
            </div>
            {sites.length > 1 && (
              <div className="mac-site-select-wrap">
                <select
                  className="mac-site-select"
                  aria-label={c.currentSite}
                  value={currentSiteId}
                  onChange={(e) => {
                    const next = e.target.value;
                    rememberSite(next);
                    navigate(`/sites/${next}?tab=guide`);
                    setPopup(null);
                  }}
                >
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {!collapsed && (
              renderLink(
                `/sites/${currentSiteId}?tab=guide`,
                sites.find((s) => s.id === currentSiteId)?.name ?? c.studio,
                LayoutGrid,
                onSiteRoot && tab === "guide",
              )
            )}
            {collapsed
              ? SITE_NAV.map((item) =>
                  renderLink(
                    item.key === "pages" && readPage(currentSiteId)
                      ? refinePath
                      : siteNavHref(item, currentSiteId),
                    item.label[locale === "zh" ? "zh" : "en"],
                    siteNavIcon[item.key] ?? Layers3,
                    isSiteNavActive(item, location.pathname, tab),
                  ),
                )
              : (
                  <details
                    className="mac-nav-manage"
                    open={onDeepSiteManage || undefined}
                  >
                    <summary className="mac-nav-heading mac-nav-manage-summary">
                      <span>{SITE_NAV_FOLDER[locale === "zh" ? "zh" : "en"]}</span>
                      <ChevronRight size={13} aria-hidden="true" />
                    </summary>
                    {(["build", "operate"] as SiteNavGroup[]).map((group) => (
                      <div className="mac-nav-subgroup" key={group}>
                        <div className="mac-nav-subheading">
                          {SITE_NAV_GROUPS[group][locale === "zh" ? "zh" : "en"]}
                        </div>
                        {SITE_NAV.filter((item) => item.group === group).map(
                          (item) =>
                            renderLink(
                              item.key === "pages" && readPage(currentSiteId)
                                ? refinePath
                                : siteNavHref(item, currentSiteId),
                              item.label[locale === "zh" ? "zh" : "en"],
                              siteNavIcon[item.key] ?? Layers3,
                              isSiteNavActive(item, location.pathname, tab),
                            ),
                        )}
                      </div>
                    ))}
                  </details>
                )}
          </div>
        )}

        <div className="mac-nav-section">
          <div className="mac-nav-heading">
            <span>{c.library}</span>
          </div>
          {renderLink(
            "/products",
            c.products,
            Boxes,
            location.pathname.startsWith("/products"),
          )}
          {renderLink(
            "/assets",
            c.assets,
            FileStack,
            location.pathname.startsWith("/assets"),
          )}
          {renderLink(
            "/facts",
            c.facts,
            BookOpenCheck,
            location.pathname.startsWith("/facts"),
          )}
          {renderLink(
            "/inquiries",
            c.leads,
            Inbox,
            location.pathname.startsWith("/inquiries"),
          )}
          {renderLink(
            "/website-reads",
            c.website,
            Globe2,
            location.pathname.startsWith("/website-reads"),
          )}
        </div>
      </nav>

      <footer className="mac-sidebar-foot">
        <Link
          to="/organization"
          className="mac-foot-org"
          title={`${organizationName || userName} · ${t(role)}`}
          onClick={() => setPopup(null)}
        >
          <span className="mac-live-dot" aria-hidden="true" />
          <span>{organizationName || userName}</span>
        </Link>
        <div className="mac-foot-actions">
          {themeButton}
          {languageButton}
          <Link
            to="/organization"
            aria-label={t("settings")}
            title={t("settings")}
            onClick={() => setPopup(null)}
          >
            <Settings size={14} aria-hidden="true" />
          </Link>
          <button
            type="button"
            aria-label={t("signOut")}
            title={t("signOut")}
            onClick={signOut}
          >
            <LogOut size={14} aria-hidden="true" />
          </button>
        </div>
      </footer>
      {logoutError && <p role="alert">{c.logoutError}</p>}
    </>
  );

  return (
    <div
      className="workspace ws-shell product-shell mac-shell"
      data-page={location.pathname.split("/")[1] || "overview"}
      data-content-layout={
        /^\/(?:settings|organization|ai|members|usage|security|crm|website-reads)(?:\/|$)/.test(
          location.pathname,
        ) ||
        location.pathname === "/sites/new" ||
        location.pathname === "/products/new" ||
        location.pathname === "/products/imports" ||
        /^\/products\/[a-f0-9]{24}(?:\/|$)/.test(location.pathname) ||
        /\/inquiry-settings\/?$/.test(location.pathname)
          ? "form"
          : "workbench"
      }
      data-nav-collapsed={collapsed}
      data-split-stage={splitStage ? "true" : "false"}
      data-grouped-canvas={groupedCanvas ? "true" : "false"}
      data-studio-bench="false"
    >
      <a className="skip-link" href="#main">
        {c.skip}
      </a>

      <header className="mac-mobile-bar">
        <button
          type="button"
          className="mac-icon-btn"
          aria-expanded={popup === "menu"}
          aria-label={c.menu}
          onClick={() => setPopup("menu")}
        >
          <Menu size={18} aria-hidden="true" />
        </button>
        <div className="mac-mobile-title">
          <span className="mac-brand-mark" aria-hidden="true">
            GS
          </span>
          <span>{currentSectionLabel}</span>
        </div>
        <button
          type="button"
          className="mac-icon-btn"
          aria-label={c.search}
          onClick={() => {
            setQuery("");
            setPopup("search");
          }}
        >
          <Search size={16} aria-hidden="true" />
        </button>
      </header>

      <aside className="mac-sidebar">{sidebarContent}</aside>

      <div className="main-shell mac-stage">
        <main className="content" id="main" tabIndex={-1}>
          {children}
        </main>
      </div>

      {popup === "menu" && (
        <Modal label={t("workspace")} close={() => setPopup(null)} drawer>
          <div className="mac-sidebar">
            <button
              type="button"
              className="ws-close"
              aria-label={c.close}
              onClick={() => setPopup(null)}
            >
              <X size={18} />
            </button>
            {sidebarContent}
          </div>
        </Modal>
      )}

      {popup === "search" && (
        <Modal label={c.searchLabel} close={() => setPopup(null)}>
          <div className="ws-search-field">
            <Search size={16} />
            <input
              autoFocus
              aria-label={c.searchLabel}
              placeholder={`${c.searchLabel} (${isMac ? "⌘K" : "Ctrl K"})`}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPaletteIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" && results.length) {
                  e.preventDefault();
                  setPaletteIdx((i) => (i + 1) % results.length);
                } else if (e.key === "ArrowUp" && results.length) {
                  e.preventDefault();
                  setPaletteIdx((i) => (i - 1 + results.length) % results.length);
                } else if (e.key === "Enter" && results[paletteIdx]) {
                  e.preventDefault();
                  const picked = results[paletteIdx];
                  setPopup(null);
                  navigate(picked.path);
                }
              }}
            />
            <button
              type="button"
              aria-label={c.close}
              onClick={() => setPopup(null)}
            >
              <X size={16} />
            </button>
          </div>
          <ul className="ws-results">
            {results.map(({ path, label, icon: Icon }, idx) => (
              <li key={path}>
                <button
                  type="button"
                  data-path={path}
                  className={idx === paletteIdx ? "is-highlighted" : ""}
                  onMouseEnter={() => setPaletteIdx(idx)}
                  onClick={() => {
                    setPopup(null);
                    navigate(path);
                  }}
                >
                  <Icon size={16} />
                  <span>{label}</span>
                  <ArrowUpRight size={14} />
                </button>
              </li>
            ))}
            {!results.length && (
              <li className="ws-empty" role="status">
                {c.noResults}
              </li>
            )}
          </ul>
        </Modal>
      )}
    </div>
  );
}
