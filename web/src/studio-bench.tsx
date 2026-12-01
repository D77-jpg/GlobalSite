import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  Eye,
  FileText,
  Home,
  LogOut,
  Palette,
  Search,
  Settings,
  ShieldCheck,
} from "lucide-react";
import type { ReactNode } from "react";
import type { Locale } from "./i18n";
import { orderedNodes } from "./site-plan";

type SiteOption = { id: string; name: string };
type Row = Record<string, any>;

export function StudioTop({
  locale,
  siteId,
  siteName,
  sites,
  mode,
  userName,
  roleLabel,
  languageButton,
  themeButton,
  onSearch,
  onPickSite,
  onSignOut,
}: {
  locale: Locale;
  siteId: string;
  siteName: string;
  sites: SiteOption[];
  mode: "site" | "library" | "account" | "global";
  userName: string;
  roleLabel: string;
  languageButton: ReactNode;
  themeButton?: ReactNode;
  onSearch: () => void;
  onPickSite: (id: string) => void;
  onSignOut: () => void;
}) {
  const zh = locale === "zh";
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const tab = new URLSearchParams(search).get("tab") ?? "guide";
  const siteTabs = [
    ["guide", zh ? "建站向导" : "Guide"],
    ["planning", zh ? "页面结构" : "Pages"],
    ["pages", zh ? "编辑页面" : "Edit"],
  ] as const;
  const globalTabs = [
    ["/workspace", zh ? "工作台" : "Workspace"],
    ["/sites", zh ? "我的网站" : "Sites"],
    ["/products", zh ? "资料库" : "Library"],
    ["/agent", zh ? "生成记录" : "History"],
    ["/organization", zh ? "账户" : "Account"],
  ] as const;
  return (
    <header className="studio-top">
      <div className="studio-top-brand">
        <Link to="/workspace" className="studio-mark" aria-label="GlobalSite">
          GS
        </Link>
        <span className="studio-mark-word">GlobalSite</span>
        <span className="studio-mark-badge">Studio</span>
        {siteId && mode === "site" && (
          <label className="studio-site-pick">
            <span className="studio-sr">{zh ? "当前站点" : "Current site"}</span>
            <select
              aria-label={zh ? "当前站点" : "Current site"}
              value={sites.some((site) => site.id === siteId) ? siteId : ""}
              onChange={(event) => onPickSite(event.target.value)}
            >
              {!sites.some((site) => site.id === siteId) && (
                <option value="">{siteName || (zh ? "当前站点" : "Site")}</option>
              )}
              {sites.map((site) => (
                <option key={site.id} value={site.id}>
                  {site.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {mode === "site" ? (
        <nav className="gs-visual-tabs studio-top-tabs" aria-label={zh ? "建站" : "Studio"}>
          {siteTabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={
                key === "pages"
                  ? /^\/pages\/[a-f0-9]{24}(?:\/|$)/.test(pathname) ||
                    (/^\/sites\/[a-f0-9]{24}\/?$/.test(pathname) &&
                      tab === "pages")
                  : /^\/sites\/[a-f0-9]{24}\/?$/.test(pathname) && tab === key
              }
              onClick={() =>
                navigate(siteId ? `/sites/${siteId}?tab=${key}` : "/sites")
              }
            >
              <strong>{label}</strong>
            </button>
          ))}
          <Link
            to={siteId ? `/sites/${siteId}/preview` : "/workspace"}
            aria-current={pathname.includes("/preview") ? "page" : undefined}
          >
            {zh ? "网站预览" : "Preview"}
          </Link>
        </nav>
      ) : (
        <nav className="gs-visual-tabs studio-top-tabs" aria-label={zh ? "工作区" : "Workspace"}>
          {globalTabs.map(([path, label]) => (
            <Link
              key={path}
              to={path}
              aria-current={
                pathname === path ||
                (path === "/sites" && pathname.startsWith("/sites")) ||
                (path === "/products" &&
                  /^\/(?:products|assets|facts|inquiries|website-reads)(?:\/|$)/.test(
                    pathname,
                  )) ||
                (path === "/organization" &&
                  /^\/(?:organization|members|security|usage|ai|crm|settings)(?:\/|$)/.test(
                    pathname,
                  ))
                  ? "page"
                  : undefined
              }
            >
              {label}
            </Link>
          ))}
        </nav>
      )}
      <div className="studio-top-tools">
        <button type="button" className="studio-icon" aria-label={zh ? "查找功能" : "Search"} onClick={onSearch}>
          <Search size={16} />
        </button>
        {languageButton}
        {themeButton}
        {mode === "site" ? (
          <Link
            className="studio-top-publish"
            to={siteId ? `/sites/${siteId}/publishing` : "/workspace"}
            aria-current={pathname.includes("/publishing") ? "page" : undefined}
          >
            {zh ? "发布网站" : "Publish"}
          </Link>
        ) : null}
        <details className="studio-account">
          <summary
            aria-label={zh ? "账户菜单" : "Account menu"}
            title={zh ? "账户菜单" : "Account menu"}
          >
            <span aria-hidden="true">{userName.slice(0, 1).toUpperCase()}</span>
          </summary>
          <div className="studio-account-menu">
            <div>
              <strong>{userName}</strong>
              <small>{roleLabel}</small>
            </div>
            <Link to="/organization">
              <Settings size={14} aria-hidden="true" />
              {zh ? "账户与团队" : "Account and team"}
            </Link>
            <Link to="/security">
              <ShieldCheck size={14} aria-hidden="true" />
              {zh ? "个人安全" : "Personal security"}
            </Link>
            <button type="button" onClick={onSignOut}>
              <LogOut size={14} aria-hidden="true" />
              {zh ? "退出登录" : "Sign out"}
            </button>
          </div>
        </details>
      </div>
    </header>
  );
}

export function StudioRail({
  locale,
  siteId,
}: {
  locale: Locale;
  siteId: string;
}) {
  const zh = locale === "zh";
  const { pathname, search } = useLocation();
  const tab = new URLSearchParams(search).get("tab") ?? "guide";
  const sitePath = siteId ? `/sites/${siteId}` : "/sites";
  const onEditor = pathname.startsWith("/pages/");
  const items = [
    {
      key: "site",
      to: sitePath + "?tab=guide",
      label: zh ? "网站" : "Site",
      icon: Home,
      active: pathname === sitePath && tab === "guide",
    },
    {
      key: "pages",
      to: sitePath + "?tab=planning",
      label: zh ? "页面" : "Pages",
      icon: FileText,
      active:
        onEditor ||
        (pathname === sitePath && (tab === "planning" || tab === "pages")),
    },
    {
      key: "design",
      to: sitePath + "?tab=design",
      label: zh ? "设计" : "Design",
      icon: Palette,
      active: pathname === sitePath && tab === "design",
    },
    {
      key: "settings",
      to: sitePath + "/publishing",
      label: zh ? "设置" : "Settings",
      icon: Settings,
      active:
        pathname.startsWith(sitePath + "/publishing") ||
        pathname.startsWith(sitePath + "/inquiry-settings"),
    },
  ];
  return (
    <nav className="studio-rail" aria-label={zh ? "站点导航" : "Site navigation"}>
      {items.map(({ key, to, label, icon: Icon, active }) => (
        <Link
          key={key}
          to={to}
          aria-label={label}
          aria-current={active ? "page" : undefined}
          className={active ? "is-active" : undefined}
        >
          <Icon size={18} aria-hidden="true" />
          <span>{label}</span>
        </Link>
      ))}
    </nav>
  );
}

export function StudioPageTree({
  site,
  pages,
  locale,
  onOpenPlan,
}: {
  site: Row;
  pages?: Row[];
  locale: Locale;
  onOpenPlan: () => void;
}) {
  const zh = locale === "zh";
  const nodes = orderedNodes(site.plan?.nodes ?? []);
  return (
    <aside className="studio-pages" aria-label={zh ? "页面结构" : "Pages"}>
      <div className="studio-pages-head">
        <strong>{zh ? "页面结构" : "Pages"}</strong>
        <button type="button" onClick={onOpenPlan}>
          {zh ? "调整" : "Edit"}
        </button>
      </div>
      <nav>
        {nodes.map((node) => {
          const page = (pages ?? []).find((item) => item.nodeKey === node.key);
          const label = node.presentation?.navigationLabel || node.title;
          const depth = String(node.depth ?? 0);
          return page ? (
            <Link
              key={node.key}
              to={"/pages/" + page.id}
              className="studio-page-link"
              data-depth={depth}
            >
              {node.path === "/" ? <Home size={14} /> : <FileText size={14} />}
              <span>{label}</span>
            </Link>
          ) : (
            <button
              key={node.key}
              type="button"
              className="studio-page-link"
              data-depth={depth}
              onClick={onOpenPlan}
            >
              <FileText size={14} />
              <span>{label}</span>
            </button>
          );
        })}
        {!nodes.length && (
          <p>{zh ? "确认页面结构后，页面会列在这里。" : "Pages appear after the structure is confirmed."}</p>
        )}
      </nav>
      <div className="studio-pages-foot">
        <Link to={"/sites/" + site.id + "?tab=runs"}>
          <Activity size={14} />
          {zh ? "生成记录" : "Runs"}
        </Link>
        <Link to="/assets">
          <Settings size={14} />
          {zh ? "资料与图片" : "Files"}
        </Link>
        <Link to="/workspace">
          <Eye size={14} />
          {zh ? "工作台" : "Workspace"}
        </Link>
      </div>
    </aside>
  );
}
