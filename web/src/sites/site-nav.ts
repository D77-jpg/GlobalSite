/**
 * Single source of truth for "where can I go inside one site".
 *
 * Before this module the same five destinations were spelled three different
 * ways: the sidebar (实时画布 / 建站向导 / 页面结构 / 精修与审核 / 发布上线), the
 * site toolbar segmented control (向导 / 结构 / 页面 / 风格 / 业务 / 记录) and the
 * toolbar action buttons (画布 / 发布 / 预览网站), while settings, review and the
 * interview lived behind a fourth "More" popover. The site workspace now reads
 * this list only; the toolbar keeps the site name and one preview affordance.
 *
 * Deep links stay on `?tab=` so existing URLs, bookmarks and API-free preview
 * routes keep working.
 */

export type SiteNavGroup = "build" | "operate";

export type SiteNavItem = {
  key: string;
  group: SiteNavGroup;
  label: { zh: string; en: string };
  /** Which route this destination lives on. */
  target: "tab" | "canvas" | "publishing" | "inquiry";
  tab?: string;
};

export const SITE_NAV: readonly SiteNavItem[] = [
  {
    key: "guide",
    group: "build",
    label: { zh: "建站向导", en: "Site guide" },
    target: "tab",
    tab: "guide",
  },
  {
    key: "planning",
    group: "build",
    label: { zh: "网站栏目", en: "Website pages" },
    target: "tab",
    tab: "planning",
  },
  {
    key: "pages",
    group: "build",
    label: { zh: "编辑页面", en: "Edit pages" },
    target: "tab",
    tab: "pages",
  },
  {
    key: "design",
    group: "build",
    label: { zh: "设计方向", en: "Design direction" },
    target: "tab",
    tab: "design",
  },
  {
    key: "business",
    group: "build",
    label: { zh: "客户和业务", en: "Customers & business" },
    target: "tab",
    tab: "business",
  },
  {
    key: "interview",
    group: "build",
    label: { zh: "补充资料", en: "Add information" },
    target: "tab",
    tab: "interview",
  },
  {
    key: "quality",
    group: "build",
    label: { zh: "检查网站", en: "Check website" },
    target: "tab",
    tab: "quality",
  },
  {
    key: "canvas",
    group: "operate",
    label: { zh: "实时画布", en: "Canvas" },
    target: "canvas",
  },
  {
    key: "publishing",
    group: "operate",
    label: { zh: "发布上线", en: "Publishing" },
    target: "publishing",
  },
  {
    key: "runs",
    group: "operate",
    label: { zh: "本站记录", en: "Site history" },
    target: "tab",
    tab: "runs",
  },
  {
    key: "settings",
    group: "operate",
    label: { zh: "站点设置", en: "Site settings" },
    target: "tab",
    tab: "settings",
  },
  {
    key: "inquiry",
    group: "operate",
    label: { zh: "询盘设置", en: "Inquiry settings" },
    target: "inquiry",
  },
] as const;

export const SITE_NAV_GROUPS: Record<SiteNavGroup, { zh: string; en: string }> = {
  build: { zh: "建站", en: "Build" },
  operate: { zh: "站点运维", en: "Site operations" },
};

/**
 * S45: the one-stop workspace is the primary entry, so these destinations are
 * folded into a single "complete management" folder. The list itself stays the
 * single source of truth: every deep link below keeps working, nothing is
 * removed and no permission or gate changes.
 */
export const SITE_NAV_FOLDER = {
  zh: "完整管理",
  en: "Complete management",
} as const;

export function siteNavHref(item: SiteNavItem, siteId: string) {
  if (item.target === "canvas") return `/sites/${siteId}/canvas`;
  if (item.target === "publishing") return `/sites/${siteId}/publishing`;
  if (item.target === "inquiry") return `/sites/${siteId}/inquiry-settings`;
  return `/sites/${siteId}?tab=${item.tab ?? "guide"}`;
}

/**
 * Page editing owns its own route (`/pages/:id`), so both the `pages` tab and
 * the page editor highlight the same entry.
 */
export function isSiteNavActive(
  item: SiteNavItem,
  pathname: string,
  tab: string,
) {
  if (item.target === "canvas") return pathname.endsWith("/canvas");
  if (item.target === "publishing") return /\/publishing\/?$/.test(pathname);
  if (item.target === "inquiry") return pathname.includes("/inquiry-settings");
  if (pathname.startsWith("/pages/")) return item.key === "pages";
  const onSiteRoot = /^\/sites\/[a-f0-9]{24}\/?$/.test(pathname);
  return onSiteRoot && tab === (item.tab ?? "guide");
}
