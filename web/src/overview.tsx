import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Box,
  Check,
  Files,
  Globe2,
  Inbox,
  ListChecks,
  Plus,
  Rocket,
  UploadCloud,
  Workflow,
} from "lucide-react";
import { api, ApiError } from "./api";
import { messages, errors, type Locale } from "./i18n";
import { st } from "./sites-i18n";
import { Badge, KpiCard } from "./ui/primitives";

type Site = {
  id: string;
  name: string;
  language?: string;
  templateId?: string;
  designDirection?: { key: string; detailNodeKey?: string } | null;
  targetMarkets?: string[];
  planConfirmed: boolean;
  productIds: string[];
  plan: { nodes: { key: string; type?: string }[]; strategy?: unknown } | null;
};
type Run = {
  id: string;
  step: string;
  status: string;
  active: boolean;
  updatedAt: string;
  qualityAcceptedAt?: string | null;
  steps: { key?: string; status: string }[];
};
type Page = {
  id: string;
  title: string;
  path: string;
  status: string;
  nodeKey?: string;
  issues?: unknown[];
};
type Version = { number: number; status: string };
type InquirySummary = {
  nonDuplicate: number;
  responseRate: number;
  byStatus: { new: number; following: number; resolved: number; spam: number };
};

function useResource<T>(path: string, poll = false) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<unknown>();
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const value = await api<T>(path);
        if (current) {
          setData(value);
          setError(undefined);
        }
      } catch (e) {
        if (current) setError(e);
      } finally {
        if (current && poll) schedule();
      }
    }
    function schedule() {
      timer = setTimeout(() => {
        if (document.visibilityState === "visible") void load();
        else schedule();
      }, 10000);
    }
    void load();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [path, poll, revision]);
  const retry = useCallback(() => refresh((n) => n + 1), []);
  return { data, error, retry };
}

function Feedback({
  locale,
  error,
  retry,
}: {
  locale: Locale;
  error?: unknown;
  retry: () => void;
}) {
  const t = messages[locale];
  return error ? (
    <div className="notice error" role="alert">
      <span>
        {error instanceof ApiError
          ? (errors[error.code]?.[locale === "zh" ? 0 : 1] ?? t.failed)
          : t.failed}
      </span>
      <button className="gs-btn gs-btn-sm" onClick={retry}>
        {t.retry}
      </button>
    </div>
  ) : (
    <p className="muted" role="status">
      {t.loading}
    </p>
  );
}

export function MissionOverview({
  locale,
  organization,
  role,
}: {
  locale: Locale;
  organization?: string;
  role: "admin" | "editor" | "viewer";
}) {
  const t = messages[locale];
  const zh = locale === "zh";
  const sites = useResource<{ items: Site[]; hasMore: boolean }>(
    "/sites?limit=100",
  );
  const leads = useResource<InquirySummary>("/inquiries/summary");
  const [selected, setSelected] = useState("");
  const site =
    sites.data?.items.find((s) => s.id === selected) ?? sites.data?.items[0];

  return (
    <div className="mac-overview-wrap">
      <header className="mac-toolbar mac-toolbar-flush">
        <div className="mac-toolbar-left">
          <h1 className="mac-toolbar-title">
            {site?.name ?? organization ?? t.workspace}
          </h1>
          {site?.language && (
            <span className="mac-toolbar-count">
              {site.language.toUpperCase()}
            </span>
          )}
        </div>
        <div className="mac-toolbar-right">
          {sites.data && sites.data.items.length > 1 && site && (
            <select
              className="mac-inline-select"
              aria-label={t.activeSite}
              value={site.id}
              onChange={(e) => setSelected(e.target.value)}
            >
              {sites.data.items.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          {site && (
            <Link
              className="gs-btn gs-btn-sm"
              to={"/sites/" + site.id + "/canvas"}
            >
              {zh ? "打开画布" : "Open canvas"}
            </Link>
          )}
          {site ? (
            <Link
              className="gs-btn gs-btn-sm gs-btn-primary"
              to={"/sites/" + site.id}
            >
              {zh ? "继续建站" : "Continue site"}
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
          ) : (
            role !== "viewer" && (
              <Link
                className="gs-btn gs-btn-sm gs-btn-primary"
                to="/sites/new"
              >
                <Plus size={13} aria-hidden="true" />
                {zh ? "创建网站" : "Create website"}
              </Link>
            )
          )}
        </div>
      </header>

      {/* Main Command Stage */}
      {!sites.data ? (
        <Feedback locale={locale} {...sites} />
      ) : !site ? (
        <section className="gs-stack">
          <div className="gs-launch-grid">
            <Link className="gs-launch-card" to="/website-reads">
              <span className="gs-kpi-icon">
                <Globe2 size={18} aria-hidden="true" />
              </span>
              <h3>
                {zh
                  ? "从旧网站整理资料"
                  : "Use information from an existing site"}
              </h3>
              <p>
                {zh
                  ? "已有官网？可以读取公开的公司和产品信息，整理后由你核对。没有旧网站也可以开始。"
                  : "Already have a website? Read its public company and product information, then check the results. This is optional."}
              </p>
              <span className="gs-launch-cta">
                {zh ? "填写旧网站地址" : "Enter website address"}{" "}
                <ArrowRight size={14} />
              </span>
            </Link>
            <Link className="gs-launch-card" to="/products">
              <span className="gs-kpi-icon">
                <UploadCloud size={18} aria-hidden="true" />
              </span>
              <h3>
                {zh
                  ? "放上产品、图片和画册"
                  : "Add products, images, and catalogues"}
              </h3>
              <p>
                {zh
                  ? "可以手动添加产品，也可以导入产品表、上传图片和 PDF。重要参数用于网站前需要核对。"
                  : "Add products manually, import a spreadsheet, or upload images and PDFs. Check important details before using them on your website."}
              </p>
              <span className="gs-launch-cta">
                {zh ? "添加产品资料" : "Add product information"}{" "}
                <ArrowRight size={14} />
              </span>
            </Link>
            <Link className="gs-launch-card" to="/sites/new">
              <span className="gs-kpi-icon">
                <Rocket size={18} aria-hidden="true" />
              </span>
              <h3>{zh ? "开始做网站" : "Start my website"}</h3>
              <p>
                {zh
                  ? "告诉我们你卖什么、卖给谁，再选择产品。之后按步骤选网页和样式、生成并检查内容。"
                  : "Tell us what you sell and who you sell to, then choose products. Follow the steps to choose pages and a design, generate content, and check it."}
              </p>
              <span className="gs-launch-cta">
                {zh ? "创建网站" : "Create website"} <ArrowRight size={14} />
              </span>
            </Link>
          </div>
        </section>
      ) : (
        <SiteCommandCockpit
          key={site.id}
          site={site}
          locale={locale}
          leads={leads.data}
          refreshSite={sites.retry}
        />
      )}
    </div>
  );
}

function SiteCommandCockpit({
  site,
  locale,
  leads,
  refreshSite,
}: {
  site: Site;
  locale: Locale;
  leads?: InquirySummary;
  refreshSite: () => void;
}) {
  const t = messages[locale];
  const zh = locale === "zh";
  const siteText = st(locale);
  const base = "/sites/" + site.id;

  const runs = useResource<{ items: Run[] }>(
    base + "/agent-runs?limit=5",
    true,
  );
  const pages = useResource<{ items: Page[] }>(base + "/pages");
  const versions = useResource<Version[]>(base + "/versions");

  const settledRun = runs.data?.items.find(
    (r) => !r.active && r.status === "succeeded",
  );
  const completion = settledRun
    ? settledRun.id + ":" + settledRun.updatedAt
    : "";
  const lastCompletion = useRef<string>();
  const refreshPages = pages.retry;

  useEffect(() => {
    if (!runs.data) return;
    if (
      completion &&
      lastCompletion.current !== undefined &&
      lastCompletion.current !== completion
    ) {
      refreshSite();
      refreshPages();
    }
    lastCompletion.current = completion;
  }, [completion, runs.data, refreshSite, refreshPages]);

  const rows = pages.data?.items;
  const readyVersion = versions.data?.find((v) => v.status === "ready");
  const planCount = site.plan?.nodes.length ?? 0;
  const approved = rows?.filter((p) => p.status === "approved").length ?? 0;
  const review = rows?.filter((p) => p.status !== "approved") ?? [];
  const needsDesign = site.templateId === "adaptive" && !site.designDirection;
  const draftedPlanPages = rows?.filter((page) =>
    site.plan?.nodes.some((node) => node.key === page.nodeKey),
  );
  const needsPilot = Boolean(
    (draftedPlanPages?.length ?? 0) < planCount &&
      site.plan?.strategy &&
      site.designDirection,
  );
  const pilotKeys = [
    site.plan?.nodes.find((node) => node.type === "home")?.key,
    site.designDirection?.detailNodeKey,
  ].filter(Boolean);
  const pilotApproved =
    pilotKeys.length === 2 &&
    pilotKeys.every((key) =>
      rows?.some(
        (page) =>
          page.nodeKey === key &&
          page.status === "approved" &&
          !page.issues?.length,
      ),
    );
  const pilotReviewRecorded =
    pilotKeys.length === 2 &&
    pilotKeys.every((key) =>
      runs.data?.items.some(
        (run) =>
          run.step === "review" &&
          run.status === "succeeded" &&
          run.qualityAcceptedAt &&
          run.steps.some((unit) => unit.key === key),
      ),
    );

  const steps = [
    {
      num: 1,
      title: zh ? "选择要展示的产品" : "Choose products to show",
      desc: zh
        ? `已选 ${site.productIds.length} 款产品。公司介绍、联系方式和产品参数仍需核对。`
        : `${site.productIds.length} products selected. Company details, contact information, and specifications still need checking.`,
      done: site.productIds.length > 0,
      to: base + "?tab=business",
      cta: zh ? "选产品和补资料" : "Products & information",
    },
    {
      num: 2,
      title: zh ? "选网页和喜欢的样式" : "Choose pages and a design",
      desc:
        site.planConfirmed && !needsDesign
          ? zh
            ? `已确认 ${planCount} 个网页，网站样式已选定。`
            : `${planCount} pages confirmed and a design selected.`
          : site.planConfirmed
            ? zh
              ? `已确认 ${planCount} 个网页，接下来选择首页设计。`
              : `${planCount} pages confirmed. Choose a homepage design next.`
            : zh
              ? "先让 AI 建议网站需要哪些页面，再由你选择和确认。"
              : "Ask AI to suggest pages, then choose and confirm what to include.",
      done: site.planConfirmed && !needsDesign,
      to:
        base +
        "?tab=" +
        (site.planConfirmed && needsDesign ? "design" : "planning"),
      cta:
        site.planConfirmed && needsDesign
          ? zh
            ? "选首页设计"
            : "Choose a design"
          : zh
            ? "看网站页面"
            : "View website pages",
    },
    {
      num: 3,
      title: zh ? "生成网页，检查文字和图片" : "Generate and check webpages",
      desc: needsPilot
        ? zh
          ? "先检查并审核通过首页和代表详情页，再由管理员确认当前截图，之后继续生成其余网页。"
          : "Check and approve the homepage and representative detail page, then ask an administrator to confirm current screenshots before generating the remaining pages."
        : zh
          ? `已审核通过 ${approved} / ${planCount} 页。生成后检查文字、图片和参数，再确认通过。`
          : `${approved} / ${planCount} pages approved. Check generated text, images, and specifications before approval.`,
      done: planCount > 0 && approved === planCount,
      to:
        base +
        "?tab=" +
        (needsPilot && pilotApproved && !pilotReviewRecorded
          ? "quality"
          : "pages"),
      cta: needsPilot
        ? !pilotApproved
          ? zh
            ? "检查首页和详情页"
            : "Check homepage & detail"
          : !pilotReviewRecorded
            ? zh
              ? "检查并确认截图"
              : "Check & confirm screenshots"
            : zh
              ? "继续处理其余网页"
              : "Continue remaining pages"
        : zh
          ? "检查页面"
          : "Check pages",
    },
    {
      num: 4,
      title: zh ? "检查后预览和上线" : "Check, preview, and publish",
      desc: readyVersion
        ? zh
          ? `已有预览版本 v${readyVersion.number}。预览不代表已经上线，正式上线前还需完成检查。`
          : `Preview v${readyVersion.number} is ready. A preview is not a live website; finish the checks before publishing.`
        : zh
          ? "核对公司与产品资料、通过网页审核和截图检查后，生成预览版本，再选择上线方式。"
          : "Check company and product details, approve pages, and inspect screenshots. Create a preview, then choose how to publish.",
      done: false,
      to: base + "/publishing",
      cta: zh ? "预览和上线" : "Preview & publish",
    },
  ];

  const currentIdx = steps.findIndex((s) => !s.done);

  return (
    <div className="gs-stack">
      {/* Unified Architectural Metric Strip */}
      <section className="gs-metric-strip" aria-label={t.siteOperations}>
        <KpiCard
          icon={Box}
          label={t.selectedProducts}
          value={site.productIds.length}
          sub={zh ? "已选用于网站" : "Selected for this website"}
          to={base + "?tab=settings"}
        />
        <KpiCard
          icon={ListChecks}
          label={zh ? "已审核通过网页" : "Approved webpages"}
          value={`${approved} / ${planCount}`}
          sub={
            review.length
              ? zh
                ? `${review.length} 页待审核`
                : `${review.length} pending review`
              : !rows?.length
                ? zh
                  ? "还没有生成网页"
                  : "No webpages generated yet"
                : zh
                  ? "现有网页已审核通过"
                  : "Existing pages approved"
          }
          to={base + "?tab=pages"}
        />
        <KpiCard
          icon={Inbox}
          label={zh ? "有效询盘 / 跟进率" : "Leads & response"}
          value={leads ? leads.nonDuplicate : "—"}
          sub={
            leads
              ? zh
                ? `待跟进 ${leads.byStatus.new} · 处理率 ${leads.responseRate}%`
                : `${leads.byStatus.new} new · ${leads.responseRate}% handled`
              : t.loading
          }
          to="/inquiries"
        />
        <KpiCard
          icon={Rocket}
          label={t.previewVersion}
          value={
            readyVersion
              ? "v" + readyVersion.number
              : versions.data
                ? t.noneYet
                : "—"
          }
          sub={
            readyVersion
              ? zh
                ? "点击立即打开预览"
                : "Click to open preview"
              : zh
                ? "生成可浏览的网站版本"
                : "Create a browsable website version"
          }
          to={readyVersion ? base + "/preview" : base + "/publishing"}
        />
      </section>

      {/* Main 2-Column Executive Cockpit */}
      <div className="gs-hub-main">
        {/* Left: Guided 4-Step Launch Engine */}
        <section className="gs-card">
          <div className="gs-card-header">
            <h2 className="gs-card-title">
              <Workflow size={17} aria-hidden="true" />
              {site.name} · {zh ? "接下来怎么做" : "What to do next"}
            </h2>
            <div className="gs-row">
              {site.language && (
                <Badge tone="accent">{site.language.toUpperCase()}</Badge>
              )}
              <Link className="gs-btn gs-btn-sm" to={base}>
                {zh ? "继续做网站" : "Continue my website"}
                <ArrowUpRight size={13} />
              </Link>
            </div>
          </div>
          <ol className="gs-pipeline">
            {steps.map((s, idx) => {
              const isActive = idx === currentIdx;
              return (
                <li key={s.num}>
                  <Link
                    to={s.to}
                    className={
                      "gs-pipeline-step" +
                      (s.done ? " is-done" : isActive ? " is-active" : "")
                    }
                  >
                    <span className="gs-pipeline-num">
                      {s.done ? <Check size={14} /> : s.num}
                    </span>
                    <div className="gs-pipeline-copy">
                      <strong>{s.title}</strong>
                      <span>{s.desc}</span>
                    </div>
                    <Badge
                      tone={s.done ? "ok" : isActive ? "accent" : "neutral"}
                    >
                      {s.cta}
                    </Badge>
                    <ArrowRight size={14} />
                  </Link>
                </li>
              );
            })}
          </ol>
        </section>

        {/* Right: Review Queue + Live Agent Feed */}
        <div className="gs-stack">
          <section className="gs-card">
            <div className="gs-card-header">
              <h2 className="gs-card-title">
                <Files size={17} aria-hidden="true" />
                {t.reviewQueue}
              </h2>
              <Link
                className="gs-btn gs-btn-sm gs-btn-ghost"
                to={base + "?tab=pages"}
              >
                {t.allPages}
                <ArrowUpRight size={13} />
              </Link>
            </div>
            {pages.error || !rows ? (
              <Feedback locale={locale} {...pages} />
            ) : review.length ? (
              <ul className="gs-list">
                {review.slice(0, 4).map((p) => (
                  <li key={p.id}>
                    <Link className="gs-list-row" to={"/pages/" + p.id}>
                      <div className="gs-list-row-copy">
                        <strong>{p.title}</strong>
                        <small>{p.path}</small>
                      </div>
                      <Badge tone="warn">{siteText(p.status)}</Badge>
                      <ArrowRight size={14} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">
                {rows.length ? t.reviewClear : t.noPagesYet}
              </p>
            )}
          </section>

          <section className="gs-card">
            <div className="gs-card-header">
              <h2 className="gs-card-title">
                <Activity size={17} aria-hidden="true" />
                {zh ? "最近的处理记录" : "Recent activity"}
              </h2>
              <Link
                className="gs-btn gs-btn-sm gs-btn-ghost"
                to={"/agent?site=" + site.id}
              >
                {zh ? "查看全部记录" : "View all activity"}
                <ArrowUpRight size={13} />
              </Link>
            </div>
            {runs.error || !runs.data ? (
              <Feedback locale={locale} {...runs} />
            ) : runs.data.items.length ? (
              <ul className="gs-list">
                {runs.data.items.slice(0, 4).map((run) => {
                  const tone =
                    run.status === "succeeded"
                      ? "ok"
                      : run.status === "failed"
                        ? "danger"
                        : run.status === "paused"
                          ? "warn"
                          : "info";
                  return (
                    <li key={run.id}>
                      <Link
                        className="gs-list-row"
                        to={"/agent?site=" + site.id}
                      >
                        <div className="gs-list-row-copy">
                          <strong>
                            {siteText(
                              run.step === "rewrite" ? "rewriteStep" : run.step,
                            )}
                          </strong>
                          <small>
                            {new Date(run.updatedAt).toLocaleString(locale, {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </small>
                        </div>
                        <Badge tone={tone}>{siteText(run.status)}</Badge>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="muted">{t.noTasks}</p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
