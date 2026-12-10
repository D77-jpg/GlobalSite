import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { GlobalSiteLogo } from "./ui/GlobalSiteLogo";
import {
  Check,
  Globe2,
  Layers3,
  Menu,
  MessageCircle,
  MousePointer2,
  Play,
  Rocket,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  SquarePen,
  X,
  Zap,
} from "lucide-react";
import type { Locale } from "./i18n";

const copy = {
  zh: {
    skip: "跳至主要内容",
    home: "首页",
    solutions: "产品优势",
    industries: "适用行业",
    workflow: "建站流程",
    login: "登录工作台",
    create: "开始创建网站",
    language: "Switch to English",
    open: "打开导航",
    close: "关闭导航",
    nav: "主导航",
    eyebrow: "AI WEBSITE BUILDER FOR GLOBAL BUSINESS",
    headline: "让你的产品，",
    headline2: "被世界看见。",
    accent: "从想法到外贸独立站。",
    intro:
      "为外贸企业打造的 AI 建站工作空间。把产品与业务资料，变成面向海外买家的专业网站。",
    explore: "了解如何建站",
    checks: ["专注 B2B 外贸", "面向全球买家", "无需编写代码"],
    art: "连接全球市场的地球背景",
    concept: "三个真实独立站首页 · 点击查看",
    siteScreenshot: "首页真实截图",
    what: "WHAT WE DO",
    valueTitle: "不止展示产品。",
    valueTitle2: "让买家读懂你的生意。",
    valueIntro:
      "从产品资料、网站结构到页面内容，AI 帮你搭起第一版。你在画布中调整、核对与拍板，让网站真正表达你的品牌。",
    features: [
      ["从资料快速起步", "整理产品与业务信息，建立网站方向。"],
      ["围绕采购决策", "呈现产品、应用与询盘入口。"],
      ["为海外市场准备", "多语言内容与基础 SEO 设置。"],
      ["品牌由你掌握", "在可视画布中编辑、预览与审核。"],
    ],
    industryEyebrow: "BUILT AROUND YOUR BUSINESS",
    industryTitle: "不同的行业。",
    industryTitle2: "同样专业的第一印象。",
    industryIntro: "从你的业务出发，组织适合买家的内容。",
    industryAction: "为我的行业建站",
    industryNames: [
      "工业与机械",
      "建筑与建材",
      "材料与零部件",
      "电子与电气",
      "更多出口行业",
    ],
    industryNote: "行业图片为概念示意。网站内容以你提供并确认的资料为准。",
    how: "HOW IT WORKS",
    howTitle: "把建站，",
    howTitle2: "变成清晰的每一步。",
    steps: [
      ["说说你的业务", "提供产品、资料与目标市场。"],
      ["AI 规划与设计", "生成网站结构、内容和设计提案。"],
      ["在画布中拍板", "调整页面，核对事实并完成审核。"],
      ["准备面向世界", "审核通过后构建、预览与发布。"],
    ],
    globalEyebrow: "LOCAL EXPERTISE. GLOBAL POSSIBILITIES.",
    globalTitle: "生意在这里。",
    globalTitle2: "下一站，是世界。",
    globalText: "把你的专业，转化为海外买家看得懂的网站。",
    capabilities: [
      ["8", "种网站语言"],
      ["AI + 画布", "从生成到精修"],
      ["审核后发布", "每一步由你确认"],
    ],
    ctaTitle: "让世界，看见你的生意。",
    ctaText: "从你的业务和产品开始，创建属于你的外贸独立站。",
    ctaNote: "已有账号？",
    workspace: "进入工作台",
    footer: "为外贸生意，打开新的可能。",
    rights: "保留所有权利。",
  },
  en: {
    skip: "Skip to main content",
    home: "Home",
    solutions: "Solutions",
    industries: "Industries",
    workflow: "How it works",
    login: "Log in",
    create: "Create my website",
    language: "切换到中文",
    open: "Open navigation",
    close: "Close navigation",
    nav: "Main navigation",
    eyebrow: "AI WEBSITE BUILDER FOR GLOBAL BUSINESS",
    headline: "Your products.",
    headline2: "A world of possibility.",
    accent: "Build your export website.",
    intro:
      "An AI website workspace built for B2B exporters. Turn your products and business knowledge into a professional website for global buyers.",
    explore: "See how it works",
    checks: ["B2B focused", "Global ready", "No coding needed"],
    art: "A connected globe behind three real website screenshots",
    concept: "Three live websites · Explore the originals",
    siteScreenshot: "homepage screenshot",
    what: "WHAT WE DO",
    valueTitle: "More than a website.",
    valueTitle2: "A window into your business.",
    valueIntro:
      "From product information to site structure and page content, AI helps create your first draft. Refine, verify and approve it on the canvas to make it your own.",
    features: [
      [
        "A faster starting point",
        "Build a direction from your products and business.",
      ],
      [
        "Built for B2B buyers",
        "Connect products, applications and inquiry journeys.",
      ],
      [
        "Ready to go global",
        "Multilingual content and essential SEO settings.",
      ],
      ["Made to be yours", "Edit, preview and review on a visual canvas."],
    ],
    industryEyebrow: "BUILT AROUND YOUR BUSINESS",
    industryTitle: "Different industries.",
    industryTitle2: "One professional first impression.",
    industryIntro: "Your business shapes the content your buyers see.",
    industryAction: "Build for my industry",
    industryNames: [
      "Industrial & machinery",
      "Building & construction",
      "Materials & components",
      "Electronics & electrical",
      "More export industries",
    ],
    industryNote:
      "Industry images are illustrative. Your website uses the information you provide and confirm.",
    how: "HOW IT WORKS",
    howTitle: "From your idea",
    howTitle2: "to a global website.",
    steps: [
      [
        "Tell us your business",
        "Share products, resources and target markets.",
      ],
      [
        "AI plans & designs",
        "Explore a site structure, content and design proposals.",
      ],
      ["Make it yours", "Refine on the canvas, verify facts and review pages."],
      ["Get ready to launch", "Build, preview and publish after approval."],
    ],
    globalEyebrow: "LOCAL EXPERTISE. GLOBAL POSSIBILITIES.",
    globalTitle: "Rooted in your business.",
    globalTitle2: "Ready for the world.",
    globalText:
      "Turn what you know best into a website your overseas buyers understand.",
    capabilities: [
      ["8", "website languages"],
      ["AI + canvas", "create and refine"],
      ["Review first", "you approve each step"],
    ],
    ctaTitle: "Your next first impression goes global.",
    ctaText:
      "Start with your business and products. Build an export website that is yours.",
    ctaNote: "Already have an account?",
    workspace: "Enter workspace",
    footer: "Open new possibilities for your export business.",
    rights: "All rights reserved.",
  },
};

const featureIcons = [Zap, Layers3, Globe2, SlidersHorizontal];
const stepIcons = [MessageCircle, Layers3, SquarePen, Rocket];
const showcasedSites = [
  { slug: "genesisbags", domain: "genesisbags.com", name: "Genesis Bags" },
  { slug: "ironhue", domain: "ironhue.com", name: "IRONHUE" },
  { slug: "velaturo", domain: "velaturo.com", name: "VELATURO" },
];

export function ProductHome({
  locale,
  setLocale,
}: {
  locale: Locale;
  setLocale: (value: Locale) => void;
}) {
  const c = copy[locale];
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.title;
    document.title =
      locale === "zh"
        ? "GlobalSite · AI 外贸独立站"
        : "GlobalSite · AI websites for global business";
    return () => {
      document.title = previous;
    };
  }, [locale]);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menuOpen]);

  return (
    <div className="product-home" data-locale={locale}>
      <a className="ph-skip" href="#main-content">
        {c.skip}
      </a>
      <div className="ph-dark-top">
        <header className="ph-header ph-container">
          <Link className="ph-brand" to="/" aria-label="GlobalSite">
            <span className="ph-brand-mark is-logo" aria-hidden="true">
              <GlobalSiteLogo size={28} />
            </span>
            GlobalSite<span className="ph-brand-ai">AI</span>
          </Link>
          <nav
            id="product-navigation"
            className={`ph-nav${menuOpen ? " is-open" : ""}`}
            aria-label={c.nav}
          >
            <a
              className="ph-nav-home"
              href="#home"
              onClick={() => setMenuOpen(false)}
            >
              {c.home}
            </a>
            <a href="#solutions" onClick={() => setMenuOpen(false)}>
              {c.solutions}
            </a>
            <a href="#industries" onClick={() => setMenuOpen(false)}>
              {c.industries}
            </a>
            <a href="#workflow" onClick={() => setMenuOpen(false)}>
              {c.workflow}
            </a>
          </nav>
          <div className="ph-header-actions">
            <button
              className="ph-language"
              onClick={() => setLocale(locale === "zh" ? "en" : "zh")}
              aria-label={c.language}
            >
              <Globe2 size={15} aria-hidden="true" />
              <span>{locale === "zh" ? "EN" : "中文"}</span>
            </button>
            <Link className="ph-login" to="/workspace">
              {c.login}
            </Link>
            <Link
              className="ph-button ph-header-cta"
              to="/register?next=%2Fsites%2Fnew"
            >
              {c.create}
            </Link>
            <button
              ref={menuButton}
              className="ph-menu"
              aria-controls="product-navigation"
              aria-expanded={menuOpen}
              aria-label={menuOpen ? c.close : c.open}
              onClick={() => setMenuOpen(!menuOpen)}
            >
              {menuOpen ? (
                <X size={22} aria-hidden="true" />
              ) : (
                <Menu size={22} aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        <main id="main-content">
          <section
            className="ph-hero ph-container"
            id="home"
            aria-labelledby="product-title"
          >
            <div className="ph-hero-copy">
              <p className="ph-eyebrow">{c.eyebrow}</p>
              <h1 id="product-title">
                {c.headline}
                <br />
                {c.headline2}
                <span>{c.accent}</span>
              </h1>
              <p className="ph-hero-intro">{c.intro}</p>
              <div className="ph-hero-actions">
                <Link className="ph-button" to="/register?next=%2Fsites%2Fnew">
                  {c.create}
                  <MousePointer2 size={17} aria-hidden="true" />
                </Link>
                <a className="ph-button ph-button-outline" href="#workflow">
                  <Play size={15} aria-hidden="true" />
                  {c.explore}
                </a>
              </div>
              <ul className="ph-checks">
                {c.checks.map((item) => (
                  <li key={item}>
                    <Check size={16} aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <figure className="ph-hero-visual">
              <img
                className="ph-hero-globe"
                src="/assets/product/global-globe.webp"
                width="1536"
                height="1024"
                alt={c.art}
                fetchPriority="high"
              />
              <figcaption>{c.concept}</figcaption>
            </figure>
            <div className="ph-site-showcase">
              {showcasedSites.map((site) => (
                <a
                  className={`ph-site-card ph-site-${site.slug}`}
                  href={`https://${site.domain}/`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${site.name} · ${site.domain} · ${c.siteScreenshot}`}
                  key={site.slug}
                >
                  <span className="ph-site-bar">
                    <span className="ph-site-dots" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                    <span className="ph-site-domain">{site.domain}</span>
                  </span>
                  <img
                    src={`/assets/product/site-${site.slug}-home.webp`}
                    width="1440"
                    height="960"
                    alt={`${site.name} · ${c.siteScreenshot}`}
                  />
                </a>
              ))}
            </div>
          </section>

          <div className="ph-light-content">
            <section
              className="ph-value ph-container"
              id="solutions"
              aria-labelledby="value-title"
            >
              <div className="ph-section-intro">
                <div>
                  <p className="ph-eyebrow">{c.what}</p>
                  <h2 id="value-title">
                    {c.valueTitle}
                    <br />
                    {c.valueTitle2}
                  </h2>
                </div>
                <p className="ph-section-description">{c.valueIntro}</p>
              </div>
              <div className="ph-features">
                {c.features.map(([title, detail], index) => {
                  const Icon = featureIcons[index];
                  return (
                    <article key={title}>
                      <Icon size={29} strokeWidth={1.5} aria-hidden="true" />
                      <h3>{title}</h3>
                      <p>{detail}</p>
                    </article>
                  );
                })}
              </div>
            </section>

            <section
              className="ph-industries ph-container"
              id="industries"
              aria-labelledby="industry-title"
            >
              <div className="ph-industry-heading">
                <div>
                  <p className="ph-eyebrow">{c.industryEyebrow}</p>
                  <h2 id="industry-title">
                    {c.industryTitle}
                    <br />
                    {c.industryTitle2}
                  </h2>
                </div>
                <p>{c.industryIntro}</p>
              </div>
              <div className="ph-industry-grid">
                {c.industryNames.map((name, index) => (
                  <Link
                    className={`ph-industry ph-industry-${index}`}
                    to="/sites/new"
                    key={name}
                    aria-label={`${name} · ${c.industryAction}`}
                  >
                    <span className="ph-industry-image" aria-hidden="true" />
                    <span className="ph-industry-name">{name}</span>
                    <span className="ph-industry-link" aria-hidden="true">
                      <MousePointer2 size={18} />
                    </span>
                  </Link>
                ))}
              </div>
              <p className="ph-industry-note">{c.industryNote}</p>
            </section>

            <section
              className="ph-workflow"
              id="workflow"
              aria-labelledby="workflow-title"
            >
              <div className="ph-container ph-workflow-layout">
                <div>
                  <p className="ph-eyebrow">{c.how}</p>
                  <h2 id="workflow-title">
                    {c.howTitle}
                    <br />
                    {c.howTitle2}
                  </h2>
                </div>
                <ol className="ph-steps">
                  {c.steps.map(([title, detail], index) => {
                    const Icon = stepIcons[index];
                    return (
                      <li key={title}>
                        <span className="ph-step-icon">
                          <Icon
                            size={26}
                            strokeWidth={1.4}
                            aria-hidden="true"
                          />
                        </span>
                        <h3>{title}</h3>
                        <p>{detail}</p>
                      </li>
                    );
                  })}
                </ol>
              </div>
            </section>

            <section className="ph-global" aria-labelledby="global-title">
              <div className="ph-container">
                <div className="ph-global-copy">
                  <p className="ph-eyebrow">{c.globalEyebrow}</p>
                  <h2 id="global-title">
                    {c.globalTitle}
                    <br />
                    {c.globalTitle2}
                  </h2>
                  <p className="ph-global-description">{c.globalText}</p>
                  <dl className="ph-capabilities">
                    {c.capabilities.map(([value, label]) => (
                      <div key={value}>
                        <dt>{value}</dt>
                        <dd>{label}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
                <Globe2
                  className="ph-global-globe"
                  size={350}
                  strokeWidth={0.35}
                  aria-hidden="true"
                />
              </div>
            </section>

            <section
              className="ph-start"
              id="start"
              aria-labelledby="start-title"
            >
              <div className="ph-container">
                <span className="ph-start-icon">
                  <Sparkles size={22} aria-hidden="true" />
                </span>
                <h2 id="start-title">{c.ctaTitle}</h2>
                <p>{c.ctaText}</p>
                <Link className="ph-button" to="/register?next=%2Fsites%2Fnew">
                  {c.create}
                  <MousePointer2 size={17} aria-hidden="true" />
                </Link>
                <p className="ph-start-login">
                  {c.ctaNote} <Link to="/workspace">{c.workspace}</Link>
                </p>
              </div>
            </section>
          </div>
        </main>
      </div>
      <footer className="ph-footer">
        <div className="ph-container">
          <Link className="ph-brand" to="/">
            <span className="ph-brand-mark is-logo" aria-hidden="true">
              <GlobalSiteLogo size={26} />
            </span>
            GlobalSite<span className="ph-brand-ai">AI</span>
          </Link>
          <p>{c.footer}</p>
          <small>
            © {new Date().getFullYear()} GlobalSite. {c.rights}
          </small>
          <a href="#solutions">
            <ShieldCheck size={15} aria-hidden="true" />
            {c.solutions}
          </a>
        </div>
      </footer>
    </div>
  );
}
