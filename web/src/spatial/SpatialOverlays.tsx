import {
  lazy,
  Suspense,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  BookOpenCheck,
  Boxes,
  Building2,
  ChartNoAxesCombined,
  ExternalLink,
  FileStack,
  Globe2,
  Loader2,
  Rocket,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { api } from "../api";
import type { Locale } from "../i18n";
import {
  useSpatialShell,
  type SpatialDrawerKind,
  type SpatialSettingsTab,
} from "./SpatialShellContext";

const ProductsPage = lazy(() =>
  import("../catalog").then((m) => ({ default: m.ProductsPage })),
);
const AssetsPage = lazy(() =>
  import("../catalog").then((m) => ({ default: m.AssetsPage })),
);
const FactsPage = lazy(() =>
  import("../catalog").then((m) => ({ default: m.FactsPage })),
);
const WebsitePage = lazy(() =>
  import("../catalog").then((m) => ({ default: m.WebsitePage })),
);
const AgentWorkbench = lazy(() =>
  import("../agent-workbench").then((m) => ({ default: m.AgentWorkbench })),
);
const PublishPage = lazy(() =>
  import("../publishing").then((m) => ({ default: m.PublishPage })),
);
const InquirySettingsPage = lazy(() =>
  import("../inquiries").then((m) => ({ default: m.InquirySettingsPage })),
);
const SiteSettingsEmbed = lazy(() =>
  import("../sites").then((m) => ({ default: m.SiteSettingsEmbed })),
);

type Role = "admin" | "editor" | "viewer";

type Props = {
  locale: Locale;
  role: Role;
  organizationName?: string;
  renderOrgSettingsTab?: (
    tab: "ai" | "organization" | "members" | "usage" | "security",
  ) => ReactNode;
};

type KbCounts = {
  products: number | null;
  assets: number | null;
  facts: number | null;
};

const KB_DRAWER_TABS: Array<{
  kind: Exclude<SpatialDrawerKind, "runs">;
  zh: string;
  en: string;
  href: string;
}> = [
  { kind: "products", zh: "产品库", en: "Products", href: "/products" },
  { kind: "assets", zh: "素材与图片", en: "Media", href: "/assets" },
  { kind: "facts", zh: "公司事实", en: "Facts", href: "/facts" },
  {
    kind: "website-reads",
    zh: "旧站抓取",
    en: "Legacy Scraper",
    href: "/website-reads",
  },
];

function OverlayFallback({ zh }: { zh: boolean }) {
  return (
    <div className="sp-overlay-loading" role="status">
      <Loader2 size={18} className="sp-spin" aria-hidden="true" />
      <span>{zh ? "正在加载面板…" : "Loading panel…"}</span>
    </div>
  );
}

export function SpatialOverlays({
  locale,
  role,
  organizationName,
  renderOrgSettingsTab,
}: Props) {
  const zh = locale === "zh";
  const {
    currentSiteId,
    currentSite,
    drawer,
    openDrawer,
    closeDrawer,
    modal,
    settingsTab,
    setSettingsTab,
    closeModal,
  } = useSpatialShell();

  const [counts, setCounts] = useState<KbCounts>({
    products: null,
    assets: null,
    facts: null,
  });

  const isKbDrawer =
    drawer === "products" ||
    drawer === "assets" ||
    drawer === "facts" ||
    drawer === "website-reads";

  // Refresh lightweight counts whenever KB drawer opens
  useEffect(() => {
    if (!isKbDrawer) return;
    let alive = true;
    void Promise.all([
      api<{ items?: unknown[]; total?: number }>("/products?limit=100").catch(
        () => null,
      ),
      api<{ items?: unknown[]; total?: number }>(
        "/assets?kind=image&limit=100",
      ).catch(() => null),
      api<{ items?: unknown[]; total?: number }>("/facts?limit=100").catch(
        () => null,
      ),
    ]).then(([p, a, f]) => {
      if (!alive) return;
      setCounts({
        products: p ? (p.total ?? p.items?.length ?? 0) : null,
        assets: a ? (a.total ?? a.items?.length ?? 0) : null,
        facts: f ? (f.total ?? f.items?.length ?? 0) : null,
      });
    });
    return () => {
      alive = false;
    };
  }, [isKbDrawer, drawer]);

  // If settings modal opens on site-scoped tab without a selected site, fall back to organization
  useEffect(() => {
    if (
      modal === "settings" &&
      !currentSiteId &&
      (settingsTab === "site" || settingsTab === "inquiry")
    ) {
      setSettingsTab("organization");
    }
  }, [modal, currentSiteId, settingsTab, setSettingsTab]);

  if (!drawer && !modal) return null;

  // Layer 2A: Right-Sliding 70% Frosted-Glass Knowledge Base Drawer
  if (isKbDrawer && drawer) {
    const activeTabMeta = KB_DRAWER_TABS.find((item) => item.kind === drawer);
    return (
      <div
        className="sp-overlay-backdrop is-drawer"
        role="presentation"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) closeDrawer();
        }}
      >
        <section
          className="sp-glass sp-drawer-sheet"
          role="dialog"
          aria-modal="true"
          aria-label={zh ? "企业知识库" : "Knowledge Base"}
        >
          <header className="sp-drawer-head">
            <div className="sp-drawer-head-top">
              <div className="sp-drawer-title">
                <h2>
                  {zh
                    ? "企业知识库 · Knowledge Base"
                    : "Knowledge Base"}
                </h2>
              </div>
              <div className="sp-drawer-head-actions">
                {activeTabMeta && (
                  <Link
                    to={activeTabMeta.href}
                    className="sp-overlay-icon-btn"
                    title={zh ? "在独立页面中打开" : "Open full page"}
                    onClick={closeDrawer}
                  >
                    <ExternalLink size={14} aria-hidden="true" />
                  </Link>
                )}
                <button
                  type="button"
                  className="sp-overlay-icon-btn"
                  aria-label={zh ? "关闭抽屉" : "Close drawer"}
                  onClick={closeDrawer}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div
              className="sp-drawer-tabs"
              role="tablist"
              aria-label={zh ? "切换知识库分类" : "Knowledge base tabs"}
            >
              {KB_DRAWER_TABS.map((tab) => {
                const count =
                  tab.kind === "products"
                    ? counts.products
                    : tab.kind === "assets"
                      ? counts.assets
                      : tab.kind === "facts"
                        ? counts.facts
                        : null;
                const Icon =
                  tab.kind === "products"
                    ? Boxes
                    : tab.kind === "assets"
                      ? FileStack
                      : tab.kind === "facts"
                        ? BookOpenCheck
                        : Globe2;
                return (
                  <button
                    key={tab.kind}
                    type="button"
                    role="tab"
                    aria-selected={drawer === tab.kind}
                    className={
                      "sp-drawer-tab" + (drawer === tab.kind ? " is-active" : "")
                    }
                    onClick={() => openDrawer(tab.kind)}
                  >
                    <Icon size={13} aria-hidden="true" />
                    <span>{zh ? tab.zh : tab.en}</span>
                    {count !== null && (
                      <span className="sp-drawer-tab-count">{count}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </header>

          <div className="sp-drawer-body">
            <Suspense fallback={<OverlayFallback zh={zh} />}>
              {drawer === "products" && (
                <ProductsPage locale={locale} role={role} />
              )}
              {drawer === "assets" && (
                <AssetsPage locale={locale} role={role} />
              )}
              {drawer === "facts" && <FactsPage locale={locale} role={role} />}
              {drawer === "website-reads" && (
                <WebsitePage locale={locale} role={role} />
              )}
            </Suspense>
          </div>
        </section>
      </div>
    );
  }

  // Layer 2B: Floating Glass Agent Runs & Task Control Panel
  if (drawer === "runs") {
    return (
      <div
        className="sp-overlay-backdrop is-modal"
        role="presentation"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) closeDrawer();
        }}
      >
        <section
          className="sp-glass sp-modal-sheet is-runs"
          role="dialog"
          aria-modal="true"
          aria-label={zh ? "生成记录与任务控制" : "Agent Runs & Task Control"}
        >
          <header className="sp-modal-head">
            <div className="sp-modal-title-group">
              <div className="sp-traffic-lights" aria-hidden="true">
                <span className="tl-red" />
                <span className="tl-amber" />
                <span className="tl-green" />
              </div>
              <Activity size={15} className="sp-modal-title-icon" aria-hidden="true" />
              <h2>
                {zh
                  ? "生成记录与任务控制 · Agent Runs"
                  : "Agent Runs & Task Control"}
              </h2>
            </div>
            <div className="sp-drawer-head-actions">
              <Link
                to="/agent"
                className="sp-overlay-icon-btn"
                title={zh ? "在独立页面中打开" : "Open full page"}
                onClick={closeDrawer}
              >
                <ExternalLink size={14} aria-hidden="true" />
              </Link>
              <button
                type="button"
                className="sp-overlay-icon-btn"
                aria-label={zh ? "关闭浮层" : "Close"}
                onClick={closeDrawer}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </header>
          <div className="sp-modal-body">
            <Suspense fallback={<OverlayFallback zh={zh} />}>
              <AgentWorkbench locale={locale} role={role} />
            </Suspense>
          </div>
        </section>
      </div>
    );
  }

  // Layer 3A: Centered Focused Pre-Launch & Publish Deploy Modal
  if (modal === "publish") {
    return (
      <div
        className="sp-overlay-backdrop is-modal"
        role="presentation"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) closeModal();
        }}
      >
        <section
          className="sp-glass sp-modal-sheet is-publish"
          role="dialog"
          aria-modal="true"
          aria-label={zh ? "检查与发布上线" : "Pre-Launch & Publish"}
        >
          <header className="sp-modal-head">
            <div className="sp-modal-title-group">
              <div className="sp-traffic-lights" aria-hidden="true">
                <span className="tl-red" />
                <span className="tl-amber" />
                <span className="tl-green" />
              </div>
              <Rocket size={15} className="sp-modal-title-icon" aria-hidden="true" />
              <h2>
                {zh ? "发布上线" : "Publish"}
                {currentSite?.name ? ` · ${currentSite.name}` : ""}
              </h2>
            </div>
            <div className="sp-drawer-head-actions">
              {currentSiteId && (
                <Link
                  to={`/sites/${currentSiteId}/publishing`}
                  className="sp-overlay-icon-btn"
                  title={zh ? "在独立页面中打开" : "Open full page"}
                  onClick={closeModal}
                >
                  <ExternalLink size={14} aria-hidden="true" />
                </Link>
              )}
              <button
                type="button"
                className="sp-overlay-icon-btn"
                aria-label={zh ? "关闭发布窗口" : "Close publish modal"}
                onClick={closeModal}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </header>
          <div className="sp-modal-body">
            <Suspense fallback={<OverlayFallback zh={zh} />}>
              {currentSiteId ? (
                <PublishPage
                  key={currentSiteId}
                  locale={locale}
                  role={role}
                  siteId={currentSiteId}
                  embedded
                />
              ) : (
                <div className="sp-overlay-loading">
                  <span>
                    {zh
                      ? "请先创建或选择一个网站后再发布。"
                      : "Select or create a website first."}
                  </span>
                </div>
              )}
            </Suspense>
          </div>
        </section>
      </div>
    );
  }

  // Layer 3B: Centered Unified System Settings Modal
  if (modal === "settings") {
    const siteItems: Array<{
      id: SpatialSettingsTab;
      label: string;
      icon: typeof Settings;
    }> = currentSiteId
      ? [
          {
            id: "site",
            label: zh ? "站点设置" : "Site Settings",
            icon: Settings,
          },
          {
            id: "inquiry",
            label: zh ? "询盘设置" : "Inquiry Settings",
            icon: SlidersHorizontal,
          },
        ]
      : [];

    const orgItems: Array<{
      id: SpatialSettingsTab;
      label: string;
      icon: typeof Settings;
    }> = [
      { id: "ai", label: zh ? "AI 服务商" : "AI Providers", icon: Sparkles },
      {
        id: "organization",
        label: zh ? "组织设置" : "Organization",
        icon: Building2,
      },
      ...(role === "admin"
        ? [{ id: "members" as const, label: zh ? "成员管理" : "Members", icon: Users }]
        : []),
      {
        id: "usage",
        label: zh ? "套餐与用量" : "Plan & Usage",
        icon: ChartNoAxesCombined,
      },
      { id: "security", label: zh ? "个人安全" : "Security", icon: ShieldCheck },
    ];

    return (
      <div
        className="sp-overlay-backdrop is-modal"
        role="presentation"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) closeModal();
        }}
      >
        <section
          className="sp-glass sp-modal-sheet is-settings"
          role="dialog"
          aria-modal="true"
          aria-label={zh ? "系统设置" : "System Settings"}
        >
          <header className="sp-modal-head">
            <div className="sp-modal-title-group">
              <div className="sp-traffic-lights" aria-hidden="true">
                <span className="tl-red" />
                <span className="tl-amber" />
                <span className="tl-green" />
              </div>
              <h2>
                {zh ? "系统设置 · System Settings" : "System Settings"}
              </h2>
            </div>
            <button
              type="button"
              className="sp-overlay-icon-btn"
              aria-label={zh ? "关闭系统设置" : "Close settings"}
              onClick={closeModal}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </header>

          <div className="sp-settings-modal-grid">
            <nav
              className="sp-settings-modal-nav"
              aria-label={zh ? "设置分类导航" : "Settings sections"}
            >
              {siteItems.length > 0 && (
                <div className="sp-settings-nav-group">
                  <div className="sp-settings-nav-label">
                    {zh ? "站点级配置" : "Site Configuration"}
                  </div>
                  {siteItems.map(({ id: tabId, label, icon: Icon }) => (
                    <button
                      key={tabId}
                      type="button"
                      className={
                        "sp-settings-nav-item" +
                        (settingsTab === tabId ? " is-active" : "")
                      }
                      onClick={() => setSettingsTab(tabId)}
                    >
                      <Icon size={14} aria-hidden="true" />
                      <span>{label}</span>
                      {settingsTab === tabId && (
                        <span className="sp-settings-active-dot" aria-hidden="true" />
                      )}
                    </button>
                  ))}
                </div>
              )}

              <div className="sp-settings-nav-group">
                <div className="sp-settings-nav-label">
                  {zh ? "系统与组织" : "System & Organization"}
                </div>
                {orgItems.map(({ id: tabId, label, icon: Icon }) => (
                  <button
                    key={tabId}
                    type="button"
                    className={
                      "sp-settings-nav-item" +
                      (settingsTab === tabId ? " is-active" : "")
                    }
                    onClick={() => setSettingsTab(tabId)}
                  >
                    <Icon size={14} aria-hidden="true" />
                    <span>{label}</span>
                    {settingsTab === tabId && (
                      <span className="sp-settings-active-dot" aria-hidden="true" />
                    )}
                  </button>
                ))}
              </div>

              <div className="sp-settings-nav-foot">
                <span>{currentSite?.name || organizationName || "GlobalSite"}</span>
              </div>
            </nav>

            <div className="sp-modal-body sp-settings-modal-content">
              <Suspense fallback={<OverlayFallback zh={zh} />}>
                {settingsTab === "site" && currentSiteId && (
                  <SiteSettingsEmbed
                    key={currentSiteId}
                    siteId={currentSiteId}
                    locale={locale}
                    role={role}
                  />
                )}
                {settingsTab === "inquiry" && currentSiteId && (
                  <InquirySettingsPage
                    key={currentSiteId}
                    locale={locale}
                    role={role}
                    siteId={currentSiteId}
                  />
                )}
                {(settingsTab === "ai" ||
                  settingsTab === "organization" ||
                  settingsTab === "members" ||
                  settingsTab === "usage" ||
                  settingsTab === "security") &&
                  renderOrgSettingsTab?.(settingsTab)}
              </Suspense>
            </div>
          </div>
        </section>
      </div>
    );
  }

  return null;
}
