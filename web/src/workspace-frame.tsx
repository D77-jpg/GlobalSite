import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  ArrowUpRight,
  BookOpenCheck,
  Boxes,
  Briefcase,
  Building2,
  ChartNoAxesCombined,
  FileStack,
  Globe2,
  Inbox,
  Layers3,
  LayoutDashboard,
  LayoutGrid,
  MessageSquarePlus,
  Monitor,
  Network,
  Palette,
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
  isSiteNavActive,
  siteNavHref,
} from "./sites/site-nav";
import { readPage } from "./current-site";
import { messages, type Key, type Locale } from "./i18n";
import {
  SpatialShellProvider,
  useSpatialShell,
} from "./spatial/SpatialShellContext";
import { SpatialHud } from "./spatial/SpatialHud";
import { SpatialOverlays } from "./spatial/SpatialOverlays";

type Props = {
  locale: Locale;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onToggleLocale: () => void;
  userName: string;
  role: "admin" | "editor" | "viewer";
  organizationName?: string;
  languageButton?: ReactNode;
  themeButton?: ReactNode;
  renderOrgSettingsTab?: (
    tab: "ai" | "organization" | "members" | "usage" | "security",
  ) => ReactNode;
  children: ReactNode;
};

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

function SpatialCommandModal({
  locale,
  role,
}: {
  locale: Locale;
  role: "admin" | "editor" | "viewer";
}) {
  const zh = locale === "zh";
  const t = (key: Key) => messages[locale][key];
  const navigate = useNavigate();
  const { currentSiteId, commandOpen, setCommandOpen, openDrawer, openModal } =
    useSpatialShell();
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const isMac =
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || "");

  const items = useMemo(() => {
    const refinePath = currentSiteId
      ? readPage(currentSiteId)
        ? `/pages/${readPage(currentSiteId)}`
        : `/sites/${currentSiteId}?tab=pages`
      : "/sites";

    const list: Array<{
      path: string;
      label: string;
      group: string;
      icon: LucideIcon;
    }> = [
      {
        path: "/sites",
        label: zh ? "我的网站" : "My Sites",
        group: zh ? "顶层视图" : "Views",
        icon: Globe2,
      },
      {
        path: "/workspace",
        label: zh ? "工作台概览" : "Overview",
        group: zh ? "顶层视图" : "Views",
        icon: LayoutDashboard,
      },
      {
        path: "/inquiries",
        label: zh ? "客户询盘管理中心" : "Customer Inquiries",
        group: zh ? "顶层视图" : "Views",
        icon: Inbox,
      },
      ...(currentSiteId
        ? [
            {
              path: `/sites/${currentSiteId}/spatial`,
              label: zh ? "全景画布（节点流视图）" : "Spatial Canvas",
              group: zh ? "核心工作台" : "Spatial Workbench",
              icon: LayoutGrid,
            },
            {
              path: `/sites/${currentSiteId}/cockpit`,
              label: zh ? "精修驾驶舱（双端预览 + X-Ray）" : "AI Cockpit + X-Ray",
              group: zh ? "核心工作台" : "Spatial Workbench",
              icon: Sparkles,
            },
            ...SITE_NAV.map((item) => ({
              path:
                item.key === "pages" && readPage(currentSiteId)
                  ? refinePath
                  : siteNavHref(item, currentSiteId),
              label: item.label[zh ? "zh" : "en"],
              group: zh ? "当前站点" : "Current Site",
              icon: siteNavIcon[item.key] ?? Layers3,
            })),
          ]
        : []),
      ...(role !== "viewer"
        ? [
            {
              path: "/sites/new",
              label: zh ? "创建新网站" : "Create New Website",
              group: zh ? "快捷操作" : "Actions",
              icon: Plus,
            },
          ]
        : []),
      {
        path: "/products",
        label: zh ? "产品库" : "Product Library",
        group: zh ? "企业知识库" : "Knowledge Base",
        icon: Boxes,
      },
      {
        path: "/assets",
        label: zh ? "素材与图片" : "Media & Assets",
        group: zh ? "企业知识库" : "Knowledge Base",
        icon: FileStack,
      },
      {
        path: "/facts",
        label: zh ? "公司事实库" : "Company Facts",
        group: zh ? "企业知识库" : "Knowledge Base",
        icon: BookOpenCheck,
      },
      {
        path: "/website-reads",
        label: zh ? "旧站抓取与迁移" : "Legacy Website Scraper",
        group: zh ? "企业知识库" : "Knowledge Base",
        icon: Globe2,
      },
      {
        path: "/agent",
        label: zh ? "生成记录与任务控制" : "Generation Runs",
        group: zh ? "执行记录" : "Runs",
        icon: Activity,
      },
      {
        path: "/organization",
        label: t("organization"),
        group: zh ? "系统设置" : "Settings",
        icon: Building2,
      },
      {
        path: "/members",
        label: t("members"),
        group: zh ? "系统设置" : "Settings",
        icon: Users,
      },
      {
        path: "/usage",
        label: t("usage"),
        group: zh ? "系统设置" : "Settings",
        icon: ChartNoAxesCombined,
      },
      {
        path: "/security",
        label: t("security"),
        group: zh ? "系统设置" : "Settings",
        icon: ShieldCheck,
      },
      ...(role === "admin"
        ? [
            {
              path: "/ai",
              label: t("ai"),
              group: zh ? "系统设置" : "Settings",
              icon: Sparkles,
            },
          ]
        : []),
    ];
    return list;
  }, [currentSiteId, role, zh]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        item.path.toLowerCase().includes(q),
    );
  }, [items, query]);

  useEffect(() => {
    if (commandOpen) {
      setQuery("");
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [commandOpen]);

  const triggerItem = (path: string) => {
    setCommandOpen(false);
    if (path === "/products") return openDrawer("products");
    if (path === "/assets") return openDrawer("assets");
    if (path === "/facts") return openDrawer("facts");
    if (path === "/website-reads") return openDrawer("website-reads");
    if (path === "/agent") return openDrawer("runs");
    if (path === "/ai") return openModal("settings", "ai");
    if (path === "/organization") return openModal("settings", "organization");
    if (path === "/members") return openModal("settings", "members");
    if (path === "/usage") return openModal("settings", "usage");
    if (path === "/security") return openModal("settings", "security");
    if (currentSiteId && path === `/sites/${currentSiteId}/publishing`) {
      return openModal("publish");
    }
    navigate(path);
  };

  if (!commandOpen) return null;

  return (
    <div
      className="sp-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={zh ? "全局搜索与导航" : "Quick command & navigation"}
      onClick={() => setCommandOpen(false)}
    >
      <div
        className="sp-glass sp-command-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sp-command-input-row">
          <Search size={16} aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            placeholder={
              zh
                ? `搜索页面、知识库或系统设置… (${isMac ? "⌘K" : "Ctrl K"})`
                : `Search views, knowledge base, or settings… (${isMac ? "⌘K" : "Ctrl K"})`
            }
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" && filtered.length) {
                e.preventDefault();
                setActiveIdx((i) => (i + 1) % filtered.length);
              } else if (e.key === "ArrowUp" && filtered.length) {
                e.preventDefault();
                setActiveIdx((i) => (i - 1 + filtered.length) % filtered.length);
              } else if (e.key === "Enter" && filtered[activeIdx]) {
                e.preventDefault();
                triggerItem(filtered[activeIdx].path);
              }
            }}
          />
          <button
            type="button"
            className="sp-icon-btn"
            aria-label={zh ? "关闭" : "Close"}
            onClick={() => setCommandOpen(false)}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
        <ul className="sp-command-list">
          {filtered.map((item, idx) => {
            const Icon = item.icon;
            return (
              <li key={item.path + item.label}>
                <button
                  type="button"
                  data-path={item.path}
                  className={
                    "sp-command-item" +
                    (idx === activeIdx ? " is-highlighted" : "")
                  }
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => triggerItem(item.path)}
                >
                  <Icon size={15} aria-hidden="true" />
                  <span className="sp-command-label">{item.label}</span>
                  <span className="sp-command-group">{item.group}</span>
                  <ArrowUpRight size={13} aria-hidden="true" />
                </button>
              </li>
            );
          })}
          {filtered.length === 0 && (
            <li className="sp-command-empty" role="status">
              {zh ? "没有匹配的功能入口" : "No matching destinations"}
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}

function SiteSubStrip({ locale }: { locale: Locale }) {
  const zh = locale === "zh";
  const location = useLocation();
  const { currentSiteId } = useSpatialShell();
  const onSiteWorkspace = /^\/sites\/[a-f0-9]{24}\/?$/.test(location.pathname);
  const onLibrary = /^\/(?:products|assets|facts|website-reads)(?:\/|$)/.test(
    location.pathname,
  );
  const tab = new URLSearchParams(location.search).get("tab") ?? "guide";

  if (onLibrary) {
    const libraryTabs = [
      { path: "/products", label: zh ? "产品库" : "Products", Icon: Boxes },
      { path: "/assets", label: zh ? "素材与图片" : "Media", Icon: FileStack },
      {
        path: "/facts",
        label: zh ? "公司事实库" : "Company Facts",
        Icon: BookOpenCheck,
      },
      {
        path: "/website-reads",
        label: zh ? "旧站抓取" : "Legacy Scraper",
        Icon: Globe2,
      },
      { path: "/agent", label: zh ? "生成记录" : "Runs", Icon: Activity },
    ];
    return (
      <nav
        className="sp-context-strip"
        aria-label={zh ? "企业知识库切换" : "Knowledge Base navigation"}
      >
        <div className="sp-glass sp-context-pills">
          {libraryTabs.map(({ path, label, Icon }) => {
            const active = location.pathname.startsWith(path);
            return (
              <Link
                key={path}
                to={path}
                className={"sp-context-pill" + (active ? " is-active" : "")}
              >
                <Icon size={13} aria-hidden="true" />
                <span>{label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    );
  }

  if (!onSiteWorkspace || !currentSiteId) return null;

  const quickTabs = SITE_NAV.filter((item) =>
    [
      "guide",
      "planning",
      "pages",
      "design",
      "business",
      "quality",
      "settings",
      "runs",
    ].includes(item.key),
  );

  return (
    <nav
      className="sp-context-strip"
      aria-label={zh ? "当前站点模块" : "Site modules"}
    >
      <div className="sp-glass sp-context-pills">
        {quickTabs.map((item) => {
          const Icon = siteNavIcon[item.key] ?? Layers3;
          const active = isSiteNavActive(item, location.pathname, tab);
          return (
            <Link
              key={item.key}
              to={siteNavHref(item, currentSiteId)}
              className={"sp-context-pill" + (active ? " is-active" : "")}
            >
              <Icon size={13} aria-hidden="true" />
              <span>{item.label[zh ? "zh" : "en"]}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

function SpatialFrameBody({
  locale,
  theme,
  onToggleTheme,
  onToggleLocale,
  userName,
  role,
  organizationName,
  renderOrgSettingsTab,
  children,
}: Props) {
  const zh = locale === "zh";
  const location = useLocation();
  const navigate = useNavigate();
  const [logoutError, setLogoutError] = useState(false);

  const onPageEditor = /^\/pages\/[a-f0-9]{24}\/?$/.test(location.pathname);
  const onSiteRoot = /^\/sites\/[a-f0-9]{24}\/?$/.test(location.pathname);
  const isSpatialFull = /^\/sites\/[a-f0-9]{24}\/(?:spatial|cockpit)\/?$/.test(
    location.pathname,
  );
  const splitStage =
    location.pathname === "/sites" ||
    location.pathname === "/assets" ||
    location.pathname === "/products" ||
    location.pathname === "/facts" ||
    location.pathname === "/agent" ||
    /^\/sites\/[a-f0-9]{24}\/publishing\/?$/.test(location.pathname) ||
    onSiteRoot ||
    onPageEditor;

  const formLayout =
    /^\/(?:settings|organization|ai|members|usage|security|crm|website-reads)(?:\/|$)/.test(
      location.pathname,
    ) ||
    location.pathname === "/sites/new" ||
    location.pathname === "/products/new" ||
    location.pathname === "/products/imports" ||
    /^\/products\/[a-f0-9]{24}(?:\/|$)/.test(location.pathname) ||
    /\/inquiry-settings\/?$/.test(location.pathname);

  const signOut = () => {
    setLogoutError(false);
    void api("/auth/logout", "POST")
      .then(() => navigate("/login"))
      .catch(() => setLogoutError(true));
  };

  return (
    <div
      className="workspace ws-shell product-shell mac-shell sp-shell"
      data-page={location.pathname.split("/")[1] || "overview"}
      data-content-layout={formLayout ? "form" : "workbench"}
      data-split-stage={splitStage ? "true" : "false"}
      data-grouped-canvas="true"
      data-studio-bench="false"
    >
      <svg className="sp-crosshair-overlay" aria-hidden="true">
        <defs>
          <pattern
            id="sp-cross-pattern"
            width="132"
            height="132"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 60 66 H 72 M 66 60 V 72"
              className="sp-cross-mark"
              fill="none"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#sp-cross-pattern)" />
      </svg>

      <a className="skip-link" href="#main">
        {zh ? "跳到主要内容" : "Skip to main content"}
      </a>

      <SpatialHud
        locale={locale}
        theme={theme}
        onToggleTheme={onToggleTheme}
        onToggleLocale={onToggleLocale}
        userName={userName}
        role={role}
        organizationName={organizationName}
        onSignOut={signOut}
      />

      {logoutError && (
        <div className="sp-toast-alert" role="alert">
          {zh ? "退出失败，请重试。" : "Could not sign out. Please retry."}
        </div>
      )}

      <div className={"sp-stage mac-stage" + (isSpatialFull ? " is-spatial-full" : "")}>
        {!isSpatialFull && <SiteSubStrip locale={locale} />}
        <main
          id="main"
          className={
            "content sp-content" + (isSpatialFull ? " is-spatial-full" : "")
          }
        >
          {children}
        </main>
      </div>

      <SpatialCommandModal locale={locale} role={role} />
      <SpatialOverlays
        locale={locale}
        role={role}
        organizationName={organizationName}
        renderOrgSettingsTab={renderOrgSettingsTab}
      />
    </div>
  );
}

export function WorkspaceFrame(props: Props) {
  return (
    <SpatialShellProvider>
      <SpatialFrameBody {...props} />
    </SpatialShellProvider>
  );
}
