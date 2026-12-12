import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Eye,
  Layers,
  Loader2,
  Lock,
  Monitor,
  Plus,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Unlock,
  X,
} from "lucide-react";
import { api, ApiError } from "../api";
import { errors, type Locale } from "../i18n";
import { trustedPreview } from "../trusted-preview";
import { useSpatialShell } from "./SpatialShellContext";

type Bilingual = { en: string; zh: string };

type SkillCategory =
  | "industrial"
  | "medtech_energy"
  | "consumer_home"
  | "architecture";

type SkillSummary = {
  id: string;
  version: string;
  pack: "flagship" | "precision" | "atelier" | "monolith";
  category?: SkillCategory;
  previewHeroPath?: string;
  storefrontTheme: string | null;
  tier: "free" | "pro" | "addon";
  addonPriceUsd?: number | null;
  benchmarkRef?: string | null;
  rtlReady?: boolean;
  name: Bilingual;
  tagline: Bilingual;
  industries: Bilingual[];
  highlights: Bilingual[];
  bundleHash: string;
  unlocked: boolean;
  unlockReason: string;
  blueprintSummary?: {
    maxHomeBlocks: number;
    targetHomeWords: number;
    pageTypes: string[];
  };
  artDirectionSummary?: {
    defaultPalette: string;
    lenses: string[];
  };
  guardrailsSummary?: {
    viewports: Array<number | { name?: string; width: number; height?: number }>;
    requireFullBleedHomeHero: boolean;
    requireZeroEllipsisTrustBar: boolean;
  };
};

type DemoPageKey = "home" | "product" | "oem";

type SkillDemoPayload = {
  skillId: string;
  brandName: string;
  pageKey: DemoPageKey;
  path: string;
  creativeHash?: string;
  pages: Array<{ key: DemoPageKey; path: string; label: Bilingual }>;
  html: string;
};

type TierFilter = "all" | "free" | "pro" | "addon";
type CategoryFilter = "all" | SkillCategory;

const DEMO_DOMAINS: Record<string, string> = {
  "industrial-flagship": "keller-flow-systems.demo",
  "industrial-precision": "hermann-motion.demo",
  "home-atelier": "atelier-nord.demo",
  "architectural-monolith": "krag-monolith.demo",
  "medtech-clinical": "aurelia-medtech.demo",
  "energy-grid": "helios-grid.demo",
  "consumer-flagship": "forma-objects.demo",
  "auto-components": "kronos-drivetrain.demo",
};

function resolveActiveSkillId(
  site: {
    skillId?: string | null;
    storefrontTheme?: string | null;
    designDirection?: { composition?: { pack?: string } } | null;
  } | null,
): string | null {
  if (!site) return null;
  if (site.skillId) return site.skillId;
  if (site.storefrontTheme === "flagship-editorial") return "industrial-flagship";
  if (site.storefrontTheme === "precision-industrial") return "industrial-precision";
  if (site.storefrontTheme === "editorial-brand") return "home-atelier";
  const pack = site.designDirection?.composition?.pack;
  if (pack === "flagship") return "industrial-flagship";
  if (pack === "precision") return "industrial-precision";
  if (pack === "atelier") return "home-atelier";
  if (pack === "monolith") return "architectural-monolith";
  return null;
}

export function SpatialSkillsView({
  locale,
  role,
}: {
  locale: Locale;
  role: "admin" | "editor" | "viewer";
}) {
  const zh = locale === "zh";
  const navigate = useNavigate();
  const { currentSiteId, currentSite, refreshSites } = useSpatialShell();

  const [loading, setLoading] = useState(true);
  const [skills, setSkills] = useState<SkillSummary[]>([]);
  const [plan, setPlan] = useState<string>("trial");
  const [selfServeUnlock, setSelfServeUnlock] = useState(false);
  const [tierFilter, setTierFilter] = useState<TierFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");

  // Live thumbnail HTML cache keyed by skillId (home page)
  const [thumbHtml, setThumbHtml] = useState<Record<string, string>>({});
  // Full-screen Live Demo Studio state
  const [showDetails, setShowDetails] = useState(false);
  const [studioSkillId, setStudioSkillId] = useState<string | null>(null);
  const [studioPageKey, setStudioPageKey] = useState<DemoPageKey>("home");
  const [studioDevice, setStudioDevice] = useState<"desktop" | "mobile">("desktop");
  const [studioDemo, setStudioDemo] = useState<SkillDemoPayload | null>(null);
  const [studioLoading, setStudioLoading] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null,
  );
  const [siteDetail, setSiteDetail] = useState<{
    id: string;
    name: string;
    revision: number;
    skillId?: string | null;
    storefrontTheme?: string | null;
    designDirection?: { composition?: { pack?: string } } | null;
  } | null>(null);

  const demoIframeRef = useRef<HTMLIFrameElement>(null);
  const canEdit = role === "admin" || role === "editor";

  const loadSkills = useCallback(async () => {
    try {
      const res = await api<{
        plan: string;
        selfServeUnlockEnabled: boolean;
        items: SkillSummary[];
      }>("/skills");
      setPlan(res.plan ?? "trial");
      setSelfServeUnlock(Boolean(res.selfServeUnlockEnabled));
      setSkills(res.items ?? []);
      return res.items ?? [];
    } catch {
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  const loadCurrentSite = useCallback(async () => {
    if (!currentSiteId) {
      setSiteDetail(null);
      return;
    }
    try {
      const s = await api<{
        id: string;
        name: string;
        revision: number;
        skillId?: string | null;
        storefrontTheme?: string | null;
        designDirection?: { composition?: { pack?: string } } | null;
      }>(`/sites/${currentSiteId}`);
      setSiteDetail(s);
    } catch {
      setSiteDetail(null);
    }
  }, [currentSiteId]);

  useEffect(() => {
    let active = true;
    void loadSkills().then((items) => {
      if (!active || !items.length) return;
      // Fetch real rendered homepages in parallel for live card previews
      void Promise.all(
        items.map(async (item) => {
          try {
            const demo = await api<SkillDemoPayload>(
              `/skills/${item.id}/demo?page=home`,
            );
            if (active && demo.html) {
              const creativeCssUrl = demo.creativeHash
                ? `/api/v1/skills/${item.id}/demo.css?v=${demo.creativeHash}`
                : null;
              setThumbHtml((prev) => ({
                ...prev,
                [item.id]: trustedPreview(demo.html, {
                  hideScrollbar: true,
                  creativeCssUrl,
                }),
              }));
            }
          } catch {
            // Hero photography fallback remains visible
          }
        }),
      );
    });
    return () => {
      active = false;
    };
  }, [loadSkills]);

  useEffect(() => {
    void loadCurrentSite();
  }, [loadCurrentSite]);

  // Fetch active page inside Live Demo Studio
  useEffect(() => {
    if (!studioSkillId) {
      setStudioDemo(null);
      return;
    }
    let active = true;
    setStudioLoading(true);
    void api<SkillDemoPayload>(
      `/skills/${studioSkillId}/demo?page=${studioPageKey}`,
    )
      .then((res) => {
        if (active) setStudioDemo(res);
      })
      .catch(() => {
        if (active) setStudioDemo(null);
      })
      .finally(() => {
        if (active) setStudioLoading(false);
      });
    return () => {
      active = false;
    };
  }, [studioSkillId, studioPageKey]);

  // Esc key closes Live Demo Studio
  useEffect(() => {
    if (!studioSkillId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setStudioSkillId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [studioSkillId]);

  const activeSkillId = useMemo(
    () => resolveActiveSkillId(siteDetail ?? currentSite),
    [siteDetail, currentSite],
  );

  const filteredSkills = useMemo(
    () =>
      skills.filter((s) => {
        if (tierFilter !== "all" && s.tier !== tierFilter) return false;
        if (categoryFilter !== "all" && s.category !== categoryFilter) return false;
        return true;
      }),
    [skills, tierFilter, categoryFilter],
  );

  const studioSkill = useMemo(
    () => skills.find((s) => s.id === studioSkillId) ?? null,
    [skills, studioSkillId],
  );

  const studioSrcDoc = useMemo(() => {
    if (!studioDemo?.html) return "";
    const creativeCssUrl = studioDemo.creativeHash
      ? `/api/v1/skills/${studioDemo.skillId}/demo.css?v=${studioDemo.creativeHash}`
      : null;
    return trustedPreview(studioDemo.html, {
      hideScrollbar: studioDevice === "mobile",
      creativeCssUrl,
    });
  }, [studioDemo, studioDevice]);

  function openLiveDemo(skillId: string, page: DemoPageKey = "home") {
    setStudioSkillId(skillId);
    setStudioPageKey(page);
    setShowDetails(false);
    setStudioDevice(window.matchMedia("(max-width: 640px)").matches ? "mobile" : "desktop");
  }

  function handleDemoIframeLoad() {
    const doc = demoIframeRef.current?.contentDocument;
    if (!doc || !studioDemo) return;
    const onClick = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      const anchor = target?.closest?.("a");
      if (!anchor) return;
      const href = anchor.getAttribute("href") ?? "";
      if (!href) return;
      if (href.startsWith("#")) {
        const el = doc.querySelector(href);
        if (el) {
          ev.preventDefault();
          el.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        return;
      }
      ev.preventDefault();
      if (href === "/" || href === "./") {
        setStudioPageKey("home");
      } else if (href.includes("/products/")) {
        setStudioPageKey("product");
      } else if (href.includes("/oem")) {
        setStudioPageKey("oem");
      }
    };
    doc.addEventListener("click", onClick);
  }

  async function handleApplySkill(skillId: string) {
    if (!siteDetail || !canEdit) return;
    setBusyId(skillId);
    setNotice(null);
    try {
      const updated = await api<{
        id: string;
        name: string;
        revision: number;
        skillId?: string | null;
        storefrontTheme?: string | null;
      }>(`/sites/${siteDetail.id}/skill`, "PUT", {
        skillId,
        revision: siteDetail.revision,
      });
      setSiteDetail((prev) => (prev ? { ...prev, ...updated } : updated));
      refreshSites();
      const picked = skills.find((s) => s.id === skillId);
      setNotice({
        kind: "ok",
        text: zh
          ? `已为「${siteDetail.name}」启用「${picked?.name.zh ?? skillId}」建站包`
          : `Applied "${picked?.name.en ?? skillId}" to ${siteDetail.name}`,
      });
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "ERROR";
      setNotice({
        kind: "err",
        text:
          errors[code]?.[zh ? 0 : 1] ??
          (zh ? "切换建站包失败，请重试" : "Could not apply skill pack"),
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleUnlockAndApply(skillId: string) {
    if (role !== "admin") return;
    setBusyId(skillId);
    setNotice(null);
    try {
      await api(`/skills/${skillId}/entitlement`, "POST", { action: "grant" });
      await loadSkills();
      const picked = skills.find((s) => s.id === skillId);
      setNotice({
        kind: "ok",
        text: zh
          ? `已为当前组织开通「${picked?.name.zh ?? skillId}」使用权`
          : `Unlocked "${picked?.name.en ?? skillId}" for your organization`,
      });
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "ERROR";
      setNotice({
        kind: "err",
        text:
          errors[code]?.[zh ? 0 : 1] ??
          (zh ? "当前环境需先完成订阅开通" : "Subscription required to unlock"),
      });
    } finally {
      setBusyId(null);
    }
  }

  function tierMeta(sk: SkillSummary) {
    if (sk.tier === "free") {
      return {
        cls: "is-free",
        label: zh ? "基础免费" : "Included",
      };
    }
    if (sk.tier === "pro") {
      return {
        cls: "is-pro",
        label: zh ? "专业版 Pro" : "Pro Plan",
      };
    }
    return {
      cls: "is-addon",
      label: sk.addonPriceUsd
        ? zh
          ? `行业增购 $${sk.addonPriceUsd}`
          : `Add-on $${sk.addonPriceUsd}`
        : zh
          ? "行业增购包"
          : "Industry Add-on",
    };
  }

  const tierCounts = useMemo(
    () => ({
      all: skills.length,
      free: skills.filter((s) => s.tier === "free").length,
      pro: skills.filter((s) => s.tier === "pro").length,
      addon: skills.filter((s) => s.tier === "addon").length,
    }),
    [skills],
  );

  const categoryCounts = useMemo(
    () => ({
      all: skills.length,
      industrial: skills.filter((s) => s.category === "industrial").length,
      medtech_energy: skills.filter((s) => s.category === "medtech_energy").length,
      consumer_home: skills.filter((s) => s.category === "consumer_home").length,
      architecture: skills.filter((s) => s.category === "architecture").length,
    }),
    [skills],
  );

  return (
    <div className="skm-page">
      <div className="skm-container">
        {/* Top Marketplace Header */}
        <header className="skm-hero-bar">
          <div className="skm-hero-copy">
            <div className="skm-eyebrow">
              <Layers size={13} aria-hidden="true" />
              <span>{zh ? "SKILL 建站包展厅" : "SKILL PACK SHOWCASE"}</span>
            </div>
            <h1>
              {zh
                ? "按行业预览建站方案"
                : "Explore designs by industry"}
            </h1>
            <p>
              {zh
                ? "先体验样站的桌面和手机效果，再根据你的品牌与产品定制网站。"
                : "Preview each site on desktop and mobile, then tailor the design to your brand and products."}
            </p>
          </div>
          <div className="skm-hero-meta">
            <div className="skm-plan-pill">
              <span className="skm-plan-label">
                {zh ? "当前方案" : "Org Plan"}
              </span>
              <strong>{plan.toUpperCase()}</strong>
            </div>
            {siteDetail && (
              <div className="skm-site-pill">
                <span className="skm-site-dot" aria-hidden="true" />
                <span>
                  {zh ? `目标站点：${siteDetail.name}` : `Site: ${siteDetail.name}`}
                </span>
              </div>
            )}
          </div>
        </header>

        {/* Filter Bar + Feedback Notice */}
        <div className="skm-toolbar">
          <div className="skm-filter-group">
            <div
              className="skm-filter-pills"
              role="tablist"
              aria-label={zh ? "按行业筛选" : "Filter by industry"}
            >
              {(
                [
                  ["all", zh ? `全部行业 (${categoryCounts.all})` : `All Industries (${categoryCounts.all})`],
                  ["industrial", zh ? `工业与汽配 (${categoryCounts.industrial})` : `Industrial & Auto (${categoryCounts.industrial})`],
                  ["medtech_energy", zh ? `医疗与能源 (${categoryCounts.medtech_energy})` : `MedTech & Energy (${categoryCounts.medtech_energy})`],
                  ["consumer_home", zh ? `消费与家居 (${categoryCounts.consumer_home})` : `Consumer & Home (${categoryCounts.consumer_home})`],
                  ["architecture", zh ? `建筑工程 (${categoryCounts.architecture})` : `Architecture (${categoryCounts.architecture})`],
                ] as Array<[CategoryFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={categoryFilter === key}
                  className={"skm-filter-btn" + (categoryFilter === key ? " is-active" : "")}
                  onClick={() => setCategoryFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div
              className="skm-filter-pills is-tier"
              role="tablist"
              aria-label={zh ? "筛选建站包类型" : "Filter skill packs"}
            >
              {(
                [
                  ["all", zh ? `全部 (${tierCounts.all})` : `All (${tierCounts.all})`],
                  ["free", zh ? `免费 (${tierCounts.free})` : `Free (${tierCounts.free})`],
                  ["pro", zh ? `Pro (${tierCounts.pro})` : `Pro (${tierCounts.pro})`],
                  ["addon", zh ? `增购 (${tierCounts.addon})` : `Add-on (${tierCounts.addon})`],
                ] as Array<[TierFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tierFilter === key}
                  className={"skm-filter-btn" + (tierFilter === key ? " is-active" : "")}
                  onClick={() => setTierFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {canEdit && (
            <button
              type="button"
              className="skm-new-site-btn"
              onClick={() => navigate("/sites/new")}
            >
              <Plus size={14} aria-hidden="true" />
              <span>{zh ? "新建站点" : "New site"}</span>
            </button>
          )}
        </div>

        {notice && (
          <div
            className={"skm-notice " + (notice.kind === "ok" ? "is-ok" : "is-err")}
            role="status"
          >
            <span>{notice.text}</span>
            <button
              type="button"
              className="skm-notice-close"
              aria-label={zh ? "关闭提示" : "Dismiss"}
              onClick={() => setNotice(null)}
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Main Showcase Gallery Grid */}
        {loading ? (
          <div className="skm-loading">
            <Loader2 size={20} className="sp-spin" aria-hidden="true" />
            <span>{zh ? "正在加载行业建站包…" : "Loading Skill Packs…"}</span>
          </div>
        ) : (
          <div className="skm-grid">
            {filteredSkills.map((sk) => {
              const isSelected = activeSkillId === sk.id;
              const tier = tierMeta(sk);
              const liveDoc = thumbHtml[sk.id];
              const domain = DEMO_DOMAINS[sk.id] ?? `${sk.id}.demo`;
              const heroFallback =
                sk.previewHeroPath ?? `/assets/skills/${sk.pack}-hero.webp`;

              return (
                <article
                  key={sk.id}
                  className={
                    "skm-card" +
                    (isSelected ? " is-selected" : "") +
                    (!sk.unlocked ? " is-locked" : "")
                  }
                >
                  {/* Visual Live Preview Stage (16:10 Browser Frame) */}
                  <div
                    className="skm-stage-wrap"
                    role="button"
                    tabIndex={0}
                    aria-label={
                      zh
                        ? `实时体验 ${sk.name.zh} 样板站`
                        : `Open live demo for ${sk.name.en}`
                    }
                    onClick={() => openLiveDemo(sk.id, "home")}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openLiveDemo(sk.id, "home");
                      }
                    }}
                  >
                    <div className="skm-chrome-bar">
                      <span className="skm-chrome-dots" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                      </span>
                      <span className="skm-chrome-url">{domain}</span>
                      <span className={"skm-tier-badge " + tier.cls}>
                        {!sk.unlocked && <Lock size={10} aria-hidden="true" />}
                        <span>{tier.label}</span>
                      </span>
                    </div>
                    <div className="skm-thumb-stage">
                      <img
                        src={heroFallback}
                        alt={zh ? sk.name.zh : sk.name.en}
                        className="skm-thumb-fallback"
                        loading="lazy"
                      />
                      {liveDoc && (
                        <iframe
                          title={`${sk.name.en} live preview`}
                          className="skm-thumb-iframe"
                          sandbox="allow-same-origin"
                          srcDoc={liveDoc}
                          tabIndex={-1}
                          loading="lazy"
                        />
                      )}
                      <div className="skm-stage-overlay">
                        <span className="skm-stage-cta">
                          <Eye size={14} aria-hidden="true" />
                          <span>{zh ? "实时体验多页 Live Demo" : "Interactive Live Demo"}</span>
                          <ArrowUpRight size={14} aria-hidden="true" />
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Card Details & Actions */}
                  <div className="skm-card-body">
                    <div className="skm-card-head">
                      <div className="skm-card-title-row">
                        <h2>{zh ? sk.name.zh : sk.name.en}</h2>
                        <span className="skm-ver">v{sk.version}</span>
                      </div>
                      {isSelected && (
                        <span className="skm-active-tag">
                          <Check size={12} aria-hidden="true" />
                          <span>{zh ? "当前站点使用中" : "Active on site"}</span>
                        </span>
                      )}
                    </div>
                    <p className="skm-card-desc">
                      {zh ? sk.tagline.zh : sk.tagline.en}
                    </p>
                    <div className="skm-tags">
                      {(sk.industries ?? []).slice(0, 3).map((ind, idx) => (
                        <span key={idx} className="skm-tag">
                          {zh ? ind.zh : ind.en}
                        </span>
                      ))}
                    </div>
                    <div className="skm-card-foot">
                      <button
                        type="button"
                        className="skm-btn-demo"
                        onClick={() => openLiveDemo(sk.id, "home")}
                      >
                        <Eye size={13} aria-hidden="true" />
                        <span>{zh ? "体验真机效果" : "Live Demo"}</span>
                      </button>

                      {isSelected ? (
                        <button
                          type="button"
                          className="skm-btn-secondary"
                          onClick={() =>
                            currentSiteId
                              ? navigate(`/sites/${currentSiteId}/cockpit`)
                              : navigate("/sites")
                          }
                        >
                          <span>{zh ? "进入驾驶舱" : "Open Cockpit"}</span>
                          <ArrowUpRight size={13} aria-hidden="true" />
                        </button>
                      ) : sk.unlocked ? (
                        siteDetail && canEdit ? (
                          <button
                            type="button"
                            className="skm-btn-apply"
                            disabled={busyId !== null}
                            onClick={() => void handleApplySkill(sk.id)}
                          >
                            {busyId === sk.id ? (
                              <Loader2 size={13} className="sp-spin" aria-hidden="true" />
                            ) : (
                              <Sparkles size={13} aria-hidden="true" />
                            )}
                            <span>{zh ? "应用到当前站点" : "Apply to Site"}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="skm-btn-apply"
                            onClick={() => navigate("/sites/new")}
                          >
                            <Plus size={13} aria-hidden="true" />
                            <span>{zh ? "用此包建站" : "Use for New Site"}</span>
                          </button>
                        )
                      ) : selfServeUnlock && role === "admin" ? (
                        <button
                          type="button"
                          className="skm-btn-unlock"
                          disabled={busyId !== null}
                          onClick={() => void handleUnlockAndApply(sk.id)}
                        >
                          {busyId === sk.id ? (
                            <Loader2 size={13} className="sp-spin" aria-hidden="true" />
                          ) : (
                            <Unlock size={13} aria-hidden="true" />
                          )}
                          <span>{zh ? "试用解锁 (Admin)" : "Unlock for Org"}</span>
                        </button>
                      ) : (
                        <span className="skm-locked-hint">
                          <Lock size={12} aria-hidden="true" />
                          <span>
                            {sk.tier === "pro"
                              ? zh
                                ? "Starter / Growth 可用"
                                : "Pro Plan"
                              : zh
                                ? "需订阅行业增购包"
                                : "Add-on required"}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Full-Screen Interactive Live Demo Studio */}
      {studioSkill && (
        <div
          className="skm-studio-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={
            zh
              ? `${studioSkill.name.zh} 实时效果体验舱`
              : `${studioSkill.name.en} Live Demo Studio`
          }
          onClick={(e) => {
            if (e.target === e.currentTarget) setStudioSkillId(null);
          }}
        >
          <div className="skm-studio-shell">
            {/* Studio Top Bar */}
            <header className="skm-studio-top">
              <div className="skm-studio-brand">
                <strong>
                  {zh ? studioSkill.name.zh : studioSkill.name.en}
                </strong>
                <span className="skm-ver">v{studioSkill.version}</span>
                <span className={"skm-tier-badge " + tierMeta(studioSkill).cls}>
                  {!studioSkill.unlocked && <Lock size={10} aria-hidden="true" />}
                  <span>{tierMeta(studioSkill).label}</span>
                </span>
              </div>

              {/* Multi-Page Switcher */}
              <div
                className="skm-studio-pages"
                role="tablist"
                aria-label={zh ? "切换演示页面" : "Switch demo page"}
              >
                {(
                  studioDemo?.pages ?? [
                    { key: "home" as DemoPageKey, path: "/", label: { en: "Home", zh: "首页" } },
                    { key: "product" as DemoPageKey, path: "/product", label: { en: "Product", zh: "产品详情" } },
                    { key: "oem" as DemoPageKey, path: "/oem", label: { en: "OEM", zh: "工厂 OEM" } },
                  ]
                ).map((pg) => (
                  <button
                    key={pg.key}
                    type="button"
                    role="tab"
                    aria-selected={studioPageKey === pg.key}
                    className={
                      "skm-studio-page-btn" +
                      (studioPageKey === pg.key ? " is-active" : "")
                    }
                    onClick={() => setStudioPageKey(pg.key)}
                  >
                    {zh ? pg.label.zh : pg.label.en}
                  </button>
                ))}
              </div>

              {/* Viewport Toggle & Close */}
              <div className="skm-studio-controls">
                <button type="button" className="sn-btn is-sm skm-show-details" aria-expanded={showDetails}
                  aria-controls="skill-details" onClick={() => setShowDetails((shown) => !shown)}>
                  {showDetails ? (zh ? "返回预览" : "Preview") : (zh ? "方案详情" : "Details")}
                </button>
                <div className="skm-device-toggle">
                  <button
                    type="button"
                    className={studioDevice === "desktop" ? "is-active" : ""}
                    aria-label={zh ? "桌面端预览" : "Desktop preview"}
                    aria-pressed={studioDevice === "desktop"}
                    onClick={() => { setStudioDevice("desktop"); setShowDetails(false); }}
                  >
                    <Monitor size={14} aria-hidden="true" />
                    <span>{zh ? "桌面端" : "Desktop"}</span>
                  </button>
                  <button
                    type="button"
                    className={studioDevice === "mobile" ? "is-active" : ""}
                    aria-label={zh ? "手机端预览" : "Mobile preview"}
                    aria-pressed={studioDevice === "mobile"}
                    onClick={() => { setStudioDevice("mobile"); setShowDetails(false); }}
                  >
                    <Smartphone size={14} aria-hidden="true" />
                    <span>{zh ? "手机端" : "Mobile"}</span>
                  </button>
                </div>
                <button
                  type="button"
                  className="skm-studio-close"
                  aria-label={zh ? "关闭体验舱" : "Close studio"}
                  onClick={() => setStudioSkillId(null)}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            </header>

            {/* Studio Main Body: Interactive Stage + Compact Blueprint Inspector */}
            <div className="skm-studio-body" data-details={showDetails}>
              <div className="skm-studio-stage">
                {studioLoading ? (
                  <div className="skm-studio-loading">
                    <Loader2 size={22} className="sp-spin" aria-hidden="true" />
                    <span>{zh ? "正在渲染真实样板页…" : "Rendering live demo…"}</span>
                  </div>
                ) : studioDevice === "desktop" ? (
                  <div className="skm-studio-browser">
                    <div className="skm-chrome-bar is-studio">
                      <span className="skm-chrome-dots" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                      </span>
                      <span className="skm-chrome-url">
                        {(DEMO_DOMAINS[studioSkill.id] ?? "demo.globalsite") +
                          (studioDemo?.path ?? "/")}
                      </span>
                      <span className="skm-chrome-live-pill">
                        {zh ? "真实引擎渲染" : "Live Engine"}
                      </span>
                    </div>
                    <div className="skm-studio-browser-body">
                      <iframe
                        ref={demoIframeRef}
                        title={`${studioSkill.name.en} interactive desktop demo`}
                        className="skm-studio-iframe"
                        sandbox="allow-same-origin"
                        srcDoc={studioSrcDoc}
                        onLoad={handleDemoIframeLoad}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="skm-studio-phone-wrap">
                    <div className="skm-studio-phone">
                      <div className="skm-phone-statusbar" aria-hidden="true">
                        <span>9:41</span>
                        <span className="skm-phone-island" />
                        <span>5G</span>
                      </div>
                      <div className="skm-phone-screen">
                        <iframe
                          ref={demoIframeRef}
                          title={`${studioSkill.name.en} interactive mobile demo`}
                          className="skm-studio-phone-iframe"
                          sandbox="allow-same-origin"
                          srcDoc={studioSrcDoc}
                          onLoad={handleDemoIframeLoad}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Right Blueprint & Conversion Inspector */}
              <aside className="skm-studio-aside" id="skill-details">
                <div className="skm-aside-section">
                  <h3>{zh ? "建站包定位" : "Skill Overview"}</h3>
                  <p>{zh ? studioSkill.tagline.zh : studioSkill.tagline.en}</p>
                  <p className="skm-originality-note">
                    {zh
                      ? "注：左侧演示为该行业标杆范式；AI 为你的站点建站时会自动原创专属色彩、排版节奏与工业级 Logo，确保每个独立站风格独特。"
                      : "Note: Live Demo shows the industry paradigm; AI crafts a bespoke palette, typography rhythm, and monochrome-first brand mark unique to your site."}
                  </p>
                  <div className="skm-tags">
                    {(studioSkill.industries ?? []).map((ind, idx) => (
                      <span key={idx} className="skm-tag">
                        {zh ? ind.zh : ind.en}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="skm-aside-section">
                  <h3>{zh ? "内置五合一能力" : "5-in-1 Standards Included"}</h3>
                  <ul className="skm-aside-list">
                    {(studioSkill.highlights ?? []).map((h, idx) => (
                      <li key={idx}>
                        <CheckCircle2 size={13} aria-hidden="true" />
                        <span>{zh ? h.zh : h.en}</span>
                      </li>
                    ))}
                    {studioSkill.guardrailsSummary && (
                      <li>
                        <ShieldCheck size={13} aria-hidden="true" />
                        <span>
                          {(() => {
                            const widths = studioSkill.guardrailsSummary.viewports
                              .map((vp) => (typeof vp === "number" ? vp : vp.width))
                              .filter((w) => Number.isFinite(w));
                            const label = widths.length
                              ? widths.map((w) => `${w}px`).join(" / ")
                              : "1440px / 390px";
                            return zh
                              ? `自动视觉门禁：${label} 双端零溢出检测`
                              : `Visual QA guardrails: ${label} zero-overflow`;
                          })()}
                        </span>
                      </li>
                    )}
                  </ul>
                </div>

                <div className="skm-aside-specs">
                  <div>
                    <span>{zh ? "镜头体系" : "Art Lenses"}</span>
                    <strong>
                      {studioSkill.artDirectionSummary?.lenses?.length ?? 3}{" "}
                      {zh ? "类分镜" : "lenses"}
                    </strong>
                  </div>
                  <div>
                    <span>{zh ? "页面蓝图" : "Archetypes"}</span>
                    <strong>
                      {studioSkill.blueprintSummary?.pageTypes?.length ?? 5}{" "}
                      {zh ? "类页面" : "templates"}
                    </strong>
                  </div>
                  <div>
                    <span>{zh ? "多语 / RTL" : "Languages"}</span>
                    <strong>
                      {studioSkill.rtlReady
                        ? zh
                          ? "8 语种 + 阿拉伯语"
                          : "8 langs + RTL"
                        : zh
                          ? "多语种支持"
                          : "Multi-lang"}
                    </strong>
                  </div>
                </div>

                <div className="skm-aside-foot">
                  {activeSkillId === studioSkill.id ? (
                    <div className="skm-aside-active">
                      <Check size={15} aria-hidden="true" />
                      <span>
                        {zh
                          ? `当前站点「${siteDetail?.name ?? ""}」正在使用此建站包`
                          : `Active on ${siteDetail?.name ?? "current site"}`}
                      </span>
                    </div>
                  ) : studioSkill.unlocked ? (
                    siteDetail && canEdit ? (
                      <button
                        type="button"
                        className="skm-aside-primary"
                        disabled={busyId !== null}
                        onClick={() => void handleApplySkill(studioSkill.id)}
                      >
                        {busyId === studioSkill.id ? (
                          <Loader2 size={15} className="sp-spin" aria-hidden="true" />
                        ) : (
                          <Sparkles size={15} aria-hidden="true" />
                        )}
                        <span>
                          {zh
                            ? `应用到「${siteDetail.name}」`
                            : `Apply to ${siteDetail.name}`}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="skm-aside-primary"
                        onClick={() => {
                          setStudioSkillId(null);
                          navigate("/sites/new");
                        }}
                      >
                        <Plus size={15} aria-hidden="true" />
                        <span>{zh ? "用此建站包新建网站" : "Create Site with Pack"}</span>
                      </button>
                    )
                  ) : selfServeUnlock && role === "admin" ? (
                    <button
                      type="button"
                      className="skm-aside-primary"
                      disabled={busyId !== null}
                      onClick={() => void handleUnlockAndApply(studioSkill.id)}
                    >
                      {busyId === studioSkill.id ? (
                        <Loader2 size={15} className="sp-spin" aria-hidden="true" />
                      ) : (
                        <Unlock size={15} aria-hidden="true" />
                      )}
                      <span>
                        {zh ? "为当前组织试用解锁 (Admin)" : "Unlock for Organization"}
                      </span>
                    </button>
                  ) : (
                    <div className="skm-aside-locked">
                      <Lock size={14} aria-hidden="true" />
                      <span>
                        {studioSkill.tier === "pro"
                          ? zh
                            ? "升级 Starter / Growth 套餐即可无限使用专业版建站包"
                            : "Upgrade to Starter or Growth to unlock Pro Skill Packs"
                          : zh
                            ? `该行业增购包定价 $${studioSkill.addonPriceUsd ?? 49}，开通后全组织站点可用`
                            : `Industry Add-on ($${studioSkill.addonPriceUsd ?? 49}) unlocks for your entire org`}
                      </span>
                    </div>
                  )}
                </div>
              </aside>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
