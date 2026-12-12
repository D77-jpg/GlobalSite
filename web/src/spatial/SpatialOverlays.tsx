import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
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

const SpatialKbDrawers = lazy(() =>
  import("./SpatialKbDrawers").then((m) => ({ default: m.SpatialKbDrawers })),
);
const SpatialRunsModal = lazy(() =>
  import("./SpatialRunsModal").then((m) => ({ default: m.SpatialRunsModal })),
);
const SpatialPublishModal = lazy(() =>
  import("./SpatialPublishModal").then((m) => ({
    default: m.SpatialPublishModal,
  })),
);
const SpatialSettingsPanels = lazy(() =>
  import("./SpatialSettingsPanels").then((m) => ({
    default: m.SpatialSettingsPanels,
  })),
);
const SpatialSitemapDrawer = lazy(() =>
  import("./SpatialSitemapDrawer").then((m) => ({
    default: m.SpatialSitemapDrawer,
  })),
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
  kind: Exclude<SpatialDrawerKind, "runs" | "sitemap">;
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

  const settingsNav = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = settingsNav.current;
    if (!nav) return;
    const revealActive = () => nav.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    const observer = new ResizeObserver(revealActive);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [modal, settingsTab, currentSiteId]);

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

  useEffect(() => {
    if (!isKbDrawer) return;
    let alive = true;
    setCounts({ products: null, assets: null, facts: null });
    void Promise.all([
      api<{ items?: unknown[]; total?: number }>("/products?limit=100").catch(
        () => null,
      ),
      api<{ total: number }>("/assets?limit=1").catch(
        () => null,
      ),
      api<{ items?: unknown[]; total?: number }>("/facts?limit=100").catch(
        () => null,
      ),
    ]).then(([p, a, f]) => {
      if (!alive) return;
      setCounts((current) => ({
        products: current.products ?? p?.total ?? p?.items?.length ?? null,
        assets: current.assets ?? a?.total ?? null,
        facts: current.facts ?? f?.total ?? f?.items?.length ?? null,
      }));
    });
    return () => {
      alive = false;
    };
  }, [isKbDrawer]);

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

  // Layer 2A: Right-Sliding 70% Smokey Frosted-Glass Knowledge Base Drawer (05–08)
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
                <h2>{zh ? "企业知识库" : "Knowledge Base"}</h2>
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
              className="sn-drawer-tab-row"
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
                      "sn-drawer-tab-btn" +
                      (drawer === tab.kind ? " is-active" : "")
                    }
                    onClick={() => openDrawer(tab.kind)}
                  >
                    <Icon size={13} aria-hidden="true" />
                    <span>
                      {zh ? tab.zh : tab.en}
                      {count !== null ? ` (${count})` : ""}
                    </span>
                  </button>
                );
              })}
            </div>
          </header>

          <div className="sp-drawer-body">
            <Suspense fallback={<OverlayFallback zh={zh} />}>
              <SpatialKbDrawers
                kind={drawer}
                locale={locale}
                role={role}
                onCountsChange={(patch) =>
                  setCounts((old) => ({ ...old, ...patch }))
                }
              />
            </Suspense>
          </div>
        </section>
      </div>
    );
  }

  // Layer 2C: Right-Sliding Frosted-Glass Sitemap & Navigation Drawer
  if (drawer === "sitemap") {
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
          aria-label={zh ? "栏目与导航结构" : "Sitemap & Navigation"}
        >
          <header className="sp-drawer-head">
            <div className="sp-drawer-head-top">
              <div className="sp-drawer-title">
                <h2>
                  {zh ? "栏目与导航结构" : "Sitemap & Navigation"}
                  {currentSite?.name ? ` · ${currentSite.name}` : ""}
                </h2>
              </div>
              <div className="sp-drawer-head-actions">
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
          </header>
          <div className="sp-drawer-body">
            <Suspense fallback={<OverlayFallback zh={zh} />}>
              <SpatialSitemapDrawer
                siteId={currentSiteId ?? ""}
                locale={locale}
                role={role}
              />
            </Suspense>
          </div>
        </section>
      </div>
    );
  }

  // Layer 2B: Centered Frosted-Glass Agent Runs & Single-Step Control Modal (09)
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
          aria-label={zh ? "生成记录与任务控制" : "Generation Runs"}
        >
          <header className="sp-modal-head">
            <div className="sp-modal-title-group">
              <Activity
                size={15}
                className="sp-modal-title-icon"
                aria-hidden="true"
              />
              <h2>{zh ? "生成记录与任务控制" : "Generation Runs"}</h2>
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
          <div className="sp-modal-body sp-settings-modal-content is-native">
            <Suspense fallback={<OverlayFallback zh={zh} />}>
              <SpatialRunsModal locale={locale} role={role} />
            </Suspense>
          </div>
        </section>
      </div>
    );
  }

  // Layer 3A: Centered Pre-Launch Checklist & Cloudflare Deploy Modal (10)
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
          aria-label={zh ? "发布上线" : "Publish"}
        >
          <header className="sp-modal-head">
            <div className="sp-modal-title-group">
              <Rocket
                size={15}
                className="sp-modal-title-icon"
                aria-hidden="true"
              />
              <h2>
                {zh ? "发布上线" : "Publish"}
                {currentSite?.name && <span className="sn-publish-site">{currentSite.name}</span>}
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
          <div className="sp-modal-body sp-settings-modal-content is-native">
            <Suspense fallback={<OverlayFallback zh={zh} />}>
              {currentSiteId ? (
                <SpatialPublishModal
                  key={currentSiteId}
                  siteId={currentSiteId}
                  organizationName={organizationName}
                  locale={locale}
                  role={role}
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

  // Layer 3B: Centered Unified System Settings Modal (11–15)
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
      { id: "ai", label: zh ? "AI 设置" : "AI settings", icon: Sparkles },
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
              <div className="sp-win-dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
              <h2>{zh ? "系统设置" : "System Settings"}</h2>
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
              ref={settingsNav}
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
                      aria-current={settingsTab === tabId ? "page" : undefined}
                      onClick={() => setSettingsTab(tabId)}
                    >
                      <Icon size={14} aria-hidden="true" />
                      <span>{label}</span>
                      {settingsTab === tabId && (
                        <span
                          className="sp-settings-active-dot"
                          aria-hidden="true"
                        />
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
                    aria-current={settingsTab === tabId ? "page" : undefined}
                    onClick={() => setSettingsTab(tabId)}
                  >
                    <Icon size={14} aria-hidden="true" />
                    <span>{label}</span>
                    {settingsTab === tabId && (
                      <span
                        className="sp-settings-active-dot"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                ))}
              </div>

              <div className="sp-settings-nav-foot">
                <span>
                  {currentSite?.name || organizationName || "GlobalSite"}
                </span>
              </div>
            </nav>

            <div className="sp-modal-body sp-settings-modal-content is-native">
              <Suspense fallback={<OverlayFallback zh={zh} />}>
                <SpatialSettingsPanels
                  key={`${settingsTab}-${currentSiteId ?? "org"}`}
                  tab={settingsTab}
                  siteId={currentSiteId}
                  locale={locale}
                  role={role}
                />
              </Suspense>
            </div>
          </div>
        </section>
      </div>
    );
  }

  return null;
}
