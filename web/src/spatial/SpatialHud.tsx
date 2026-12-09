import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  BookOpenCheck,
  Boxes,
  Check,
  ChevronDown,
  FileStack,
  Globe2,
  Inbox,
  Languages,
  LayoutGrid,
  LogOut,
  Menu,
  Moon,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { messages, type Key, type Locale } from "../i18n";
import { readPage } from "../current-site";
import { useSpatialShell } from "./SpatialShellContext";

type Props = {
  locale: Locale;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onToggleLocale: () => void;
  userName: string;
  role: "admin" | "editor" | "viewer";
  organizationName?: string;
  onSignOut: () => void;
};

export function SpatialHud({
  locale,
  theme,
  onToggleTheme,
  onToggleLocale,
  userName,
  role,
  organizationName,
  onSignOut,
}: Props) {
  const zh = locale === "zh";
  const t = (key: Key) => messages[locale][key];
  const location = useLocation();
  const navigate = useNavigate();
  const {
    sites,
    currentSiteId,
    currentSite,
    pageStats,
    selectSite,
    setCommandOpen,
    openDrawer,
    openModal,
    modal,
    xrayEnabled,
    toggleXray,
    activeCockpitPageId,
  } = useSpatialShell();

  const [siteMenuOpen, setSiteMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const siteMenuRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSiteMenuOpen(false);
    setUserMenuOpen(false);
    setMobileMenuOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!siteMenuOpen && !userMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        siteMenuRef.current &&
        !siteMenuRef.current.contains(e.target as Node)
      ) {
        setSiteMenuOpen(false);
      }
      if (
        userMenuRef.current &&
        !userMenuRef.current.contains(e.target as Node)
      ) {
        setUserMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSiteMenuOpen(false);
        setUserMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [siteMenuOpen, userMenuOpen]);

  const onSitesPortfolio =
    location.pathname === "/sites" ||
    location.pathname === "/workspace" ||
    location.pathname === "/sites/new";
  const onCockpitView = /^\/sites\/[a-f0-9]{24}\/cockpit\/?$/.test(
    location.pathname,
  );
  const onCockpit =
    onCockpitView ||
    /^\/sites\/[a-f0-9]{24}\/canvas\/?$/.test(location.pathname) ||
    /^\/pages\/[a-f0-9]{24}\/?$/.test(location.pathname);
  const onSpatialCanvas =
    (/^\/sites\/[a-f0-9]{24}\/spatial\/?$/.test(location.pathname) ||
      /^\/sites\/[a-f0-9]{24}\/?$/.test(location.pathname)) &&
    !onCockpit;
  const onInquiries =
    location.pathname.startsWith("/inquiries") ||
    /\/inquiry-settings\/?$/.test(location.pathname);
  const onSettings = /^\/(?:organization|members|usage|security|ai|crm)(?:\/|$)/.test(
    location.pathname,
  );

  const canvasHref = currentSiteId ? `/sites/${currentSiteId}/spatial` : "/sites";
  const lastPageId =
    activeCockpitPageId || (currentSiteId ? readPage(currentSiteId) : "");
  const cockpitHref = currentSiteId
    ? `/sites/${currentSiteId}/cockpit${lastPageId ? `?page=${encodeURIComponent(lastPageId)}` : ""}`
    : "/sites";
  const publishHref = currentSiteId
    ? `/sites/${currentSiteId}/publishing`
    : role !== "viewer"
      ? "/sites/new"
      : "/sites";

  const userInitial = (userName || organizationName || "U")
    .trim()
    .slice(0, 1)
    .toUpperCase();

  const themeLabel = theme === "dark" ? t("switchToLight") : t("switchToDark");

  return (
    <header className="sp-hud" role="banner">
      {/* Left Floating Brand & Active Site Capsule */}
      <div className="sp-hud-left" ref={siteMenuRef}>
        <div className="sp-glass sp-brand-pill">
          <Link
            to="/sites"
            className="sp-brand-logo"
            aria-label={t("app")}
            title={t("app")}
          >
            <span className="sp-brand-mark" aria-hidden="true">
              GS
            </span>
          </Link>
          <button
            type="button"
            className="sp-brand-trigger"
            aria-expanded={siteMenuOpen}
            aria-haspopup="menu"
            onClick={() => setSiteMenuOpen((v) => !v)}
          >
            <span className="sp-brand-title">GlobalSite</span>
            <span className="sp-brand-meta">
              <span className="sp-brand-site">
                {currentSite?.name ??
                  organizationName ??
                  (zh ? "选择或新建站点" : "Select site")}
              </span>
              {currentSite?.language && (
                <span className="sp-brand-lang">
                  · {currentSite.language.toUpperCase()}
                </span>
              )}
              <span className="sp-live-dot" aria-hidden="true" />
            </span>
            <ChevronDown size={13} className="sp-caret" aria-hidden="true" />
          </button>
        </div>

        {siteMenuOpen && (
          <div
            className="sp-glass sp-popover sp-site-popover"
            role="menu"
            aria-label={zh ? "切换站点与快捷入口" : "Switch site & shortcuts"}
          >
            <div className="sp-popover-section-label">
              {zh ? "我的站点" : "My sites"}
            </div>
            {sites.length > 0 ? (
              <div className="sp-popover-list">
                {sites.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    role="menuitem"
                    className={
                      "sp-popover-item" +
                      (s.id === currentSiteId ? " is-active" : "")
                    }
                    onClick={() => selectSite(s.id)}
                  >
                    <span className="sp-popover-item-main">
                      <strong>{s.name}</strong>
                      <small>{(s.language ?? "en").toUpperCase()}</small>
                    </span>
                    {s.id === currentSiteId && (
                      <Check size={14} aria-hidden="true" />
                    )}
                  </button>
                ))}
              </div>
            ) : (
              <p className="sp-popover-empty">
                {zh ? "还没有站点" : "No sites yet"}
              </p>
            )}
            {role !== "viewer" && (
              <Link
                to="/sites/new"
                role="menuitem"
                className="sp-popover-item sp-popover-accent"
              >
                <Plus size={14} aria-hidden="true" />
                <span>{zh ? "创建新网站" : "Create new website"}</span>
              </Link>
            )}

            <div className="sp-popover-divider" />
            <div className="sp-popover-section-label">
              {zh ? "企业知识库" : "Knowledge Base"}
            </div>
            <div className="sp-popover-grid">
              <button
                type="button"
                role="menuitem"
                className="sp-popover-chip"
                onClick={() => {
                  setSiteMenuOpen(false);
                  openDrawer("products");
                }}
              >
                <Boxes size={13} aria-hidden="true" />
                <span>{zh ? "产品库" : "Products"}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="sp-popover-chip"
                onClick={() => {
                  setSiteMenuOpen(false);
                  openDrawer("assets");
                }}
              >
                <FileStack size={13} aria-hidden="true" />
                <span>{zh ? "素材与图片" : "Media"}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="sp-popover-chip"
                onClick={() => {
                  setSiteMenuOpen(false);
                  openDrawer("facts");
                }}
              >
                <BookOpenCheck size={13} aria-hidden="true" />
                <span>{zh ? "公司事实" : "Facts"}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="sp-popover-chip"
                onClick={() => {
                  setSiteMenuOpen(false);
                  openDrawer("website-reads");
                }}
              >
                <Globe2 size={13} aria-hidden="true" />
                <span>{zh ? "旧站抓取" : "Scraper"}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Center Floating 4-View Spatial Switcher Capsule */}
      <nav
        className="sp-glass sp-hud-nav"
        aria-label={zh ? "主视图切换" : "Primary workspace views"}
      >
        <NavLink
          to="/sites"
          className={"sp-hud-tab" + (onSitesPortfolio ? " is-active" : "")}
        >
          <Globe2 size={14} aria-hidden="true" />
          <span>{zh ? "我的网站" : "My Sites"}</span>
        </NavLink>
        <NavLink
          to={canvasHref}
          className={"sp-hud-tab" + (onSpatialCanvas ? " is-active" : "")}
        >
          <LayoutGrid size={14} aria-hidden="true" />
          <span>{zh ? "全景画布" : "Spatial Canvas"}</span>
        </NavLink>
        <NavLink
          to={cockpitHref}
          className={"sp-hud-tab" + (onCockpit ? " is-active" : "")}
        >
          <Wrench size={14} aria-hidden="true" />
          <span>{zh ? "精修驾驶舱" : "AI Cockpit"}</span>
        </NavLink>
        <NavLink
          to="/inquiries"
          className={"sp-hud-tab" + (onInquiries ? " is-active" : "")}
        >
          <Inbox size={14} aria-hidden="true" />
          <span>{zh ? "客户询盘" : "Inquiries"}</span>
        </NavLink>
      </nav>

      {/* Right Ultra-Minimal Action Capsule (1440px-clean) */}
      <div className="sp-hud-right">
        <div className="sp-glass sp-action-pill">
          {onCockpitView ? (
            <button
              type="button"
              className={"sp-xray-toggle" + (xrayEnabled ? " is-on" : "")}
              aria-pressed={xrayEnabled}
              onClick={toggleXray}
            >
              <Zap size={13} aria-hidden="true" />
              <span>
                {zh
                  ? xrayEnabled
                    ? "X-Ray 透视 (开)"
                    : "X-Ray 透视 (关)"
                  : xrayEnabled
                    ? "X-Ray (On)"
                    : "X-Ray (Off)"}
              </span>
            </button>
          ) : currentSiteId && pageStats && pageStats.total > 0 ? (
            <Link
              to={`/sites/${currentSiteId}?tab=pages`}
              className="sp-status-chip"
              title={zh ? "查看与审核页面" : "Review generated pages"}
            >
              <span
                className={
                  "sp-status-dot " +
                  (pageStats.pending === 0 ? "is-ok" : "is-warn")
                }
                aria-hidden="true"
              />
              <span>
                {zh
                  ? `${pageStats.total} 页 · ${pageStats.approved}/${pageStats.total} 已审`
                  : `${pageStats.approved}/${pageStats.total} approved`}
              </span>
            </Link>
          ) : (
            <button
              type="button"
              className="sp-status-chip"
              onClick={() => setCommandOpen(true)}
              aria-label={zh ? "快捷搜索与知识库" : "Quick search & knowledge"}
            >
              <Search size={13} aria-hidden="true" />
              <span>{zh ? "知识库" : "Library"}</span>
              <kbd className="sp-kbd">⌘K</kbd>
            </button>
          )}

          <span className="sp-pill-sep" aria-hidden="true" />

          <button
            type="button"
            className="sp-icon-btn theme-toggle"
            aria-label={themeLabel}
            title={themeLabel}
            onClick={onToggleTheme}
          >
            {theme === "dark" ? (
              <Sun size={15} aria-hidden="true" />
            ) : (
              <Moon size={15} aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            className={
              "sp-icon-btn" +
              (onSettings || modal === "settings" ? " is-active" : "")
            }
            aria-label={t("settings")}
            title={t("settings")}
            onClick={() =>
              openModal("settings", currentSiteId ? "site" : "organization")
            }
          >
            <Settings size={15} aria-hidden="true" />
          </button>

          {/* Avatar Dropdown: houses Language Toggle + Knowledge Base + Sign Out */}
          <div className="sp-avatar-wrap" ref={userMenuRef}>
            <button
              type="button"
              className="sp-avatar-btn"
              aria-expanded={userMenuOpen}
              aria-haspopup="menu"
              aria-label={zh ? "账号与偏好菜单" : "Account & preferences"}
              title={`${userName} · ${t(role)}`}
              onClick={() => setUserMenuOpen((v) => !v)}
            >
              <span className="sp-avatar-circle">{userInitial}</span>
            </button>

            {userMenuOpen && (
              <div
                className="sp-glass sp-popover sp-user-popover"
                role="menu"
                aria-label={zh ? "账号与偏好" : "Account & preferences"}
              >
                <div className="sp-user-card">
                  <span className="sp-avatar-circle is-lg">{userInitial}</span>
                  <div className="sp-user-meta">
                    <strong>{userName}</strong>
                    <span>
                      {organizationName ? `${organizationName} · ` : ""}
                      {t(role)}
                    </span>
                  </div>
                </div>

                <div className="sp-popover-divider" />

                <button
                  type="button"
                  role="menuitem"
                  className="sp-popover-item"
                  onClick={() => {
                    setUserMenuOpen(false);
                    setCommandOpen(true);
                  }}
                >
                  <Search size={14} aria-hidden="true" />
                  <span>{zh ? "全局搜索 / 命令面板" : "Quick find"}</span>
                  <kbd className="sp-kbd">⌘K</kbd>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="sp-popover-item"
                  onClick={() => {
                    setUserMenuOpen(false);
                    openDrawer("products");
                  }}
                >
                  <Boxes size={14} aria-hidden="true" />
                  <span>{zh ? "企业知识库（产品 / 素材 / 事实）" : "Knowledge Base"}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="sp-popover-item"
                  onClick={() => {
                    setUserMenuOpen(false);
                    openDrawer("runs");
                  }}
                >
                  <Activity size={14} aria-hidden="true" />
                  <span>{zh ? "生成记录与任务控制" : "Generation runs"}</span>
                </button>
                {currentSiteId && (
                  <button
                    type="button"
                    role="menuitem"
                    className="sp-popover-item"
                    onClick={() => {
                      setUserMenuOpen(false);
                      openModal("settings", "site");
                    }}
                  >
                    <SlidersHorizontal size={14} aria-hidden="true" />
                    <span>{zh ? "当前站点设置" : "Current site settings"}</span>
                  </button>
                )}

                <div className="sp-popover-divider" />

                <button
                  type="button"
                  role="menuitem"
                  className="sp-popover-item language"
                  aria-label={t("language")}
                  onClick={() => {
                    onToggleLocale();
                    setUserMenuOpen(false);
                  }}
                >
                  <Languages size={14} aria-hidden="true" />
                  <span>
                    {zh ? "切换语言 · English" : "Switch language · 中文"}
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="sp-popover-item is-danger"
                  onClick={() => {
                    setUserMenuOpen(false);
                    onSignOut();
                  }}
                >
                  <LogOut size={14} aria-hidden="true" />
                  <span>{t("signOut")}</span>
                </button>
              </div>
            )}
          </div>

          {currentSiteId ? (
            <button
              type="button"
              className="sp-publish-btn"
              onClick={() => openModal("publish")}
            >
              <span>{zh ? "发布上线" : "Publish"}</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          ) : (
            <Link to={publishHref} className="sp-publish-btn">
              <span>{zh ? "发布上线" : "Publish"}</span>
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          )}
        </div>

        {/* Mobile menu trigger */}
        <button
          type="button"
          className="sp-glass sp-mobile-menu-btn"
          aria-expanded={mobileMenuOpen}
          aria-label={zh ? "打开导航菜单" : "Open navigation"}
          onClick={() => setMobileMenuOpen((v) => !v)}
        >
          {mobileMenuOpen ? (
            <X size={18} aria-hidden="true" />
          ) : (
            <Menu size={18} aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Mobile Glass Navigation Sheet */}
      {mobileMenuOpen && (
        <div
          className="sp-mobile-sheet-backdrop"
          onClick={() => setMobileMenuOpen(false)}
        >
          <nav
            className="sp-glass sp-mobile-sheet"
            aria-label={zh ? "移动端导航" : "Mobile navigation"}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sp-popover-section-label">
              {zh ? "顶层视图" : "Workspace"}
            </div>
            <Link to="/sites" className="sp-popover-item">
              <Globe2 size={15} aria-hidden="true" />
              <span>{zh ? "我的网站" : "My Sites"}</span>
            </Link>
            <Link to={canvasHref} className="sp-popover-item">
              <LayoutGrid size={15} aria-hidden="true" />
              <span>{zh ? "全景画布" : "Spatial Canvas"}</span>
            </Link>
            <Link to={cockpitHref} className="sp-popover-item">
              <Wrench size={15} aria-hidden="true" />
              <span>{zh ? "精修驾驶舱" : "AI Cockpit"}</span>
            </Link>
            <Link to="/inquiries" className="sp-popover-item">
              <Inbox size={15} aria-hidden="true" />
              <span>{zh ? "客户询盘" : "Inquiries"}</span>
            </Link>
            <div className="sp-popover-divider" />
            <div className="sp-popover-section-label">
              {zh ? "知识库与记录" : "Library & Runs"}
            </div>
            <Link to="/products" className="sp-popover-item">
              <Boxes size={15} aria-hidden="true" />
              <span>{zh ? "产品库" : "Products"}</span>
            </Link>
            <Link to="/assets" className="sp-popover-item">
              <FileStack size={15} aria-hidden="true" />
              <span>{zh ? "素材与图片" : "Assets"}</span>
            </Link>
            <Link to="/facts" className="sp-popover-item">
              <BookOpenCheck size={15} aria-hidden="true" />
              <span>{zh ? "公司事实" : "Company Facts"}</span>
            </Link>
            <Link to="/website-reads" className="sp-popover-item">
              <Globe2 size={15} aria-hidden="true" />
              <span>{zh ? "旧站抓取" : "Website Reads"}</span>
            </Link>
            <Link to="/agent" className="sp-popover-item">
              <Activity size={15} aria-hidden="true" />
              <span>{zh ? "生成记录" : "Runs"}</span>
            </Link>
            <div className="sp-popover-divider" />
            <button
              type="button"
              className="sp-popover-item"
              onClick={() => {
                onToggleLocale();
                setMobileMenuOpen(false);
              }}
            >
              <Languages size={15} aria-hidden="true" />
              <span>{zh ? "切换语言 · English" : "Switch language · 中文"}</span>
            </button>
            <button
              type="button"
              className="sp-popover-item"
              onClick={() => {
                navigate("/organization");
                setMobileMenuOpen(false);
              }}
            >
              <Settings size={15} aria-hidden="true" />
              <span>{t("settings")}</span>
            </button>
            <button
              type="button"
              className="sp-popover-item is-danger"
              onClick={onSignOut}
            >
              <LogOut size={15} aria-hidden="true" />
              <span>{t("signOut")}</span>
            </button>
          </nav>
        </div>
      )}
    </header>
  );
}
