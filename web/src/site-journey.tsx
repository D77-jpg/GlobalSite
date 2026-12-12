import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Box,
  Sparkles,
  Globe2,
} from "lucide-react";
import { api, ApiError } from "./api";
import { useLoad } from "./sites";
import { st, siteMessages } from "./sites-i18n";
import type { Locale } from "./i18n";

const copy = {
  zh: {
    title: "创建你的网站",
    sub: "告诉我们你卖什么、卖给谁。AI 会帮你安排网站页面，之后由你检查和调整。",
    back: "返回站点",
    basics: "业务与目标",
    products: "选用产品",
    name: "站点名称",
    nameHint: "填写对外展示的品牌或企业名称",
    language: "网站语言",
    languageHint: "独立站页面文案、导航、询盘表单与目录将按所选语言输出",
    markets: "目标市场",
    marketHint: "多个市场用逗号分隔，例如 United States, Germany",
    audience: "面向哪些客户",
    audienceHint: "例如宠物用品进口商、零售品牌",
    needs: "描述你的业务与建站目标",
    needsHint: "例如展示猫窝、猫抓板和玩具，吸引批发商询价",
    next: "下一步，选择产品",
    previous: "上一步",
    create: "创建并进入建站向导",
    createFastTrack: "创建并安排网站页面",
    fastTrackTitle: "创建后先规划网站页面（可选）",
    fastTrackSub:
      "勾选后，AI 会根据所填资料建议网站需要哪些页面。之后仍需你选择样式、核对资料和网页，完成检查后才能正式上线。",
    fastTrackConsent:
      "同意创建后将所选资料交给 AI 安排网站页面，并使用 AI 额度。",
    fastTrackRefUrl: "旧网站或喜欢的网站地址（可选，只参考页面安排）",
    fastTrackRefHint:
      "请填公开的 https:// 网址。只参考页面安排，不复制别人的公司或产品信息。",
    creating: "正在创建…",
    look: "基础版式",
    lookHint: "选择接近业务的起点，后续可调整内容与页面结构。",
    machinery: "机械设备",
    hardware: "建材五金",
    bags: "消费品与包装",
    pickTitle: "哪些产品要出现在网站上？",
    pickSub: "从现有产品库选用，最多 50 个。也可以先创建站点，稍后补充。",
    search: "搜索产品名称或编号",
    searchButton: "搜索",
    selected: "已选产品",
    noProducts: "还没有可选产品",
    addProducts: "前往产品库添加",
    loading: "正在读取产品…",
    retry: "重新加载",
    more: "下一批产品",
    first: "返回首批",
    none: "没有匹配的产品",
    choose: "选择",
    limit: "最多选择 50 个产品，请先取消部分选择。",
    selectedOnly: "只看已选",
    all: "查看全部",
    nextTitle: "创建后会发生什么",
    nextSub: "放上资料 → 选网页和样式 → 生成并核对 → 检查、预览和上线",
    error: "未能保存，请检查填写内容后重试。",
    saved: "站点已创建。请继续进入建站向导。",
    resume: "进入建站向导",
    guide: "建站进度",
    guideSub: "从当前步骤继续。已经填过的内容会保留。",
    prepare: "放上产品和公司资料",
    prepareSub:
      "选产品、补公司介绍和联系方式。重要信息用于网站前，要由管理员核对确认。",
    planning: "选网站页面和喜欢的样式",
    planningSub: "先确认页面结构，再选择首页设计。",
    writing: "生成网页，检查文字和图片",
    writingSub:
      "按选定的页面和样式生成内容，再逐页检查和修改，确认后提交审核。",
    preview: "检查后预览和上线",
    previewSub:
      "核对资料和网页、检查电脑和手机截图后，生成预览，再选择上线方式。",
    open: "打开",
    current: "当前步骤",
    done: "已完成",
    sourcesAdded: "已有建站资料",
    later: "后续步骤",
    start: "规划网站页面",
    viewPlan: "确认页面结构",
    design: "选择首页设计",
    generate: "生成网站内容",
    checkPilot: "检查首页和详情页",
    checkPilotScreenshots: "检查并确认这两页的截图",
    continuePages: "继续处理其余网页",
    pilotHint:
      "先检查并审核通过首页和代表详情页，再由管理员确认当前截图。生成其余网页时，系统会再次核对内容是否与截图一致。",
    review: "检查页面",
    publish: "预览和上线",
    working: "查看处理进度",
    resumeRun: "查看未完成的处理",
    consent: "同意本次将所选资料交给 AI 处理，并使用 AI 额度。",
    data: "选用产品",
    facts: "已核对资料",
    pages: "已生成页面",
    approved: "已审核通过网页",
    settings: "补充产品和业务介绍",
    confirmFacts: "核对公司资料",
    needProducts: "先选择产品、填写业务介绍或补充公司资料，再安排网站页面。",
    wait: "正在读取建站进度…",
    aiSettings: "查看 AI 设置",
    quota: "查看 AI 用量",
    ready:
      "已选产品不代表资料已核对。正式上线前，管理员仍需确认资料、网页和当前截图检查结果。",
    taskHint: "处理中可以离开页面，回来后继续查看进度。",
  },
  en: {
    title: "Create your website",
    sub: "Tell us what you sell and who you sell to. AI will suggest website pages for you to check and adjust.",
    back: "Back to sites",
    basics: "Business & goals",
    products: "Select products",
    name: "Site name",
    nameHint: "Use your public brand or company name",
    language: "Website language",
    languageHint:
      "Navigation, copy, inquiry form and catalogue will match this language",
    markets: "Target markets",
    marketHint: "Separate markets with commas, e.g. United States, Germany",
    audience: "Who are your buyers?",
    audienceHint: "For example, pet product importers and retail brands",
    needs: "Describe your business and website goals",
    needsHint:
      "For example, showcase cat beds, scratchers and toys to attract wholesale inquiries",
    next: "Continue to products",
    previous: "Back",
    create: "Create and open the site guide",
    createFastTrack: "Create and plan website pages",
    fastTrackTitle: "Suggest pages after creation (optional)",
    fastTrackSub:
      "AI will suggest pages from your information. You will still choose a design, check details and pages, and complete the checks before publishing.",
    fastTrackConsent:
      "Send selected information to the configured AI service to plan website pages after creation and use AI credits.",
    fastTrackRefUrl:
      "Existing website or a site you like (optional, page structure only)",
    fastTrackRefHint:
      "Use a public https:// address. Only page structure is referenced; company and product claims are not copied.",
    creating: "Creating…",
    look: "Starting layout",
    lookHint:
      "Choose a starting point for your business. Content and page structure can be adjusted later.",
    machinery: "Machinery",
    hardware: "Building & hardware",
    bags: "Consumer goods & packaging",
    pickTitle: "Which products belong on this site?",
    pickSub:
      "Select up to 50 products from your library. You can also add them after creating the site.",
    search: "Search product name or SKU",
    searchButton: "Search",
    selected: "Selected products",
    noProducts: "No products available yet",
    addProducts: "Add products to your library",
    loading: "Loading products…",
    retry: "Retry",
    more: "Next products",
    first: "First products",
    none: "No matching products",
    choose: "Select",
    limit: "Select up to 50 products. Remove a selection to add another.",
    selectedOnly: "Selected only",
    all: "Show all",
    nextTitle: "What happens next",
    nextSub:
      "Add information → Choose pages and a design → Generate and check → Preview and publish",
    error: "Could not save. Check your entries and retry.",
    saved: "Your site was created. Continue to the site guide.",
    resume: "Open site guide",
    guide: "Build your website step by step",
    guideSub:
      "Follow these steps to build your website. Your progress is saved along the way.",
    prepare: "Add products and company information",
    prepareSub:
      "Choose products and add your company introduction and contact details. An administrator must check important information before it is used.",
    planning: "Choose pages and a design",
    planningSub:
      "Confirm which pages to include, then choose a homepage design.",
    writing: "Generate and check webpages",
    writingSub:
      "Generate content from your chosen pages and design. Check and edit each page, then submit it for approval.",
    preview: "Check, preview, and publish",
    previewSub:
      "Check information, pages, and desktop and mobile screenshots. Create a preview, then choose how to publish.",
    open: "Open",
    current: "Current step",
    done: "Complete",
    sourcesAdded: "Information added",
    later: "Upcoming",
    start: "Plan my website pages",
    viewPlan: "Confirm website pages",
    design: "Choose a homepage design",
    generate: "Generate website content",
    checkPilot: "Check homepage and detail page",
    checkPilotScreenshots: "Check and confirm both pages' screenshots",
    continuePages: "Continue with the remaining pages",
    pilotHint:
      "Check and approve the homepage and representative detail page, then ask an administrator to confirm the current screenshots. Generating the remaining pages checks again that the content still matches the screenshots.",
    review: "Check and edit webpages",
    publish: "Preview and publish",
    working: "View progress",
    resumeRun: "View unfinished activity",
    consent:
      "I agree to send selected site sources to the organization's AI provider and use AI credits.",
    data: "Selected products",
    facts: "Checked information",
    pages: "Drafted pages",
    approved: "Reviewed pages",
    settings: "Add products and business details",
    confirmFacts: "Check company information",
    needProducts:
      "Choose products, describe your business, or add company information before planning your pages.",
    wait: "Loading your progress…",
    aiSettings: "View AI settings",
    quota: "View AI usage",
    ready:
      "Selecting products does not confirm their details. Before publishing, an administrator must confirm information, pages, and the current screenshot checks.",
    taskHint:
      "You can leave while tasks run. Progress is saved with your site.",
  },
};
export function SiteCreation({
  locale,
  role,
}: {
  locale: Locale;
  role: "admin" | "editor" | "viewer";
}) {
  const c = copy[locale],
    navigate = useNavigate(),
    messages = st(locale);
  const [step, setStep] = useState(0),
    [ids, setIds] = useState<string[]>([]),
    [selected, setSelected] = useState<Record<string, string>>({}),
    [query, setQuery] = useState(""),
    [cursor, setCursor] = useState(""),
    [filter, setFilter] = useState(""),
    [onlySelected, setOnlySelected] = useState(false),
    [busy, setBusy] = useState(false),
    [fastTrack, setFastTrack] = useState(false),
    [refUrl, setRefUrl] = useState(""),
    [error, setError] = useState(""),
    [createdId, setCreatedId] = useState("");
  const saving = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [step]);

  const products = useLoad(
    "/products?" +
      new URLSearchParams({
        limit: "30",
        q: query,
        ...(cursor ? { cursor } : {}),
      }),
  );
  const form = useForm({
    defaultValues: {
      name: "",
      language: "en",
      targetMarkets: "United States",
      audience: "",
      needs: "",
      templateId: "adaptive",
    },
  });
  if (role === "viewer") return <Navigate to="/sites" replace />;
  async function submit(value: {
    name: string;
    language: string;
    targetMarkets: string;
    audience: string;
    needs: string;
    templateId: string;
  }) {
    if (saving.current) return;
    if (step === 0) {
      setStep(1);
      return;
    }
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const rawRef = refUrl.trim();
      const cleanRef =
        rawRef && !/^https?:\/\//i.test(rawRef) ? "https://" + rawRef : rawRef;
      const referenceUrls =
        cleanRef && /^https:\/\/[^\s]+$/i.test(cleanRef) ? [cleanRef] : [];
      const site = await api<{ id: string }>("/sites", "POST", {
        name: value.name.trim(),
        templateId: value.templateId,
        targetMarkets: value.targetMarkets
          .split(/[,，]/)
          .map((v) => v.trim())
          .filter(Boolean),
        language: value.language || "en",
        brandColor: "#126a54",
        logoId: null,
        productIds: ids,
        businessBrief: value.needs.trim(),
        status: "draft",
        ...(value.audience.trim() || referenceUrls.length
          ? {
              buyerProfile: {
                businessModel: "wholesale",
                audiences: value.audience.trim()
                  ? [value.audience.trim()]
                  : ["Wholesale buyers"],
                buyerNeeds: [],
                primaryAction: "quote",
                referenceUrls,
              },
            }
          : {}),
      });
      if (fastTrack) {
        try {
          await api(
            "/sites/" + site.id + "/pipelines",
            "POST",
            { consent: true },
            { "Idempotency-Key": "fast-track-" + crypto.randomUUID() },
          );
        } catch {
          // Degrade safely into the one-stop workbench if AI provider is not configured or needs facts first.
        }
      }
      setCreatedId(site.id);
      navigate("/sites/" + site.id + "?tab=guide", { replace: true });
    } catch (e) {
      setError(
        e instanceof ApiError
          ? messages(e.code in siteMessages ? e.code : "failedGeneric")
          : c.error,
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="site-creation">
      <Link className="journey-back" to="/sites">
        <ArrowLeft size={16} />
        {c.back}
      </Link>
      <header>
        <span className="journey-eyebrow">GlobalSite</span>
        <h1>{c.title}</h1>
        <p>{c.sub}</p>
      </header>
      <ol className="creation-steps" aria-label={c.title}>
        {[c.basics, c.products].map((label, i) => (
          <li key={label} aria-current={step === i ? "step" : undefined}>
            <span>{i < step ? <Check size={15} /> : i + 1}</span>
            {label}
          </li>
        ))}
      </ol>
      {createdId ? (
        <div role="status">
          {c.saved}
          <Link to={"/sites/" + createdId + "?tab=guide"}>{c.resume}</Link>
        </div>
      ) : (
        <form onSubmit={form.handleSubmit(submit)}>
          <fieldset disabled={busy}>
            {step === 0 ? (
              <section className="creation-surface">
                <h2 ref={heading} tabIndex={-1}>
                  {c.basics}
                </h2>
                <label>
                  {c.name}
                  <input
                    required
                    maxLength={120}
                    placeholder={c.nameHint}
                    {...form.register("name")}
                  />
                </label>
                <label>
                  {c.language}
                  <select {...form.register("language")}>
                    <option value="en">English</option>
                    <option value="es">Español (Spanish)</option>
                    <option value="fr">Français (French)</option>
                    <option value="de">Deutsch (German)</option>
                    <option value="ja">日本語 (Japanese)</option>
                    <option value="ar">العربية (Arabic · RTL)</option>
                    <option value="pt">Português (Portuguese)</option>
                    <option value="ko">한국어 (Korean)</option>
                    <option value="ru">Русский (Russian)</option>
                    <option value="zh">简体中文 (Chinese)</option>
                  </select>
                  <small>{c.languageHint}</small>
                </label>
                <label>
                  {c.markets}
                  <input
                    required
                    maxLength={800}
                    {...form.register("targetMarkets")}
                  />
                  <div className="mac-market-chips" role="group" aria-label={c.markets}>
                    {[
                      "United States",
                      "Germany",
                      "United Kingdom",
                      "France",
                      "Japan",
                      "Australia",
                      "Middle East",
                      "Southeast Asia",
                    ].map((mkt) => {
                      const current = form
                        .watch("targetMarkets")
                        .split(/[,，]/)
                        .map((s) => s.trim())
                        .filter(Boolean);
                      const active = current.includes(mkt);
                      return (
                        <button
                          key={mkt}
                          type="button"
                          className={"mac-chip-btn" + (active ? " is-active" : "")}
                          onClick={() => {
                            const next = active
                              ? current.filter((x) => x !== mkt)
                              : [...current, mkt];
                            form.setValue(
                              "targetMarkets",
                              next.length ? next.join(", ") : mkt,
                              { shouldDirty: true },
                            );
                          }}
                        >
                          {mkt}
                        </button>
                      );
                    })}
                  </div>
                  <small>{c.marketHint}</small>
                </label>
                <label>
                  {c.audience}
                  <input
                    required
                    maxLength={100}
                    placeholder={c.audienceHint}
                    {...form.register("audience")}
                  />
                </label>
                <label>
                  {c.needs}
                  <textarea
                    maxLength={2000}
                    rows={3}
                    placeholder={c.needsHint}
                    {...form.register("needs")}
                  />
                </label>
              </section>
            ) : (
              <section className="creation-surface">
                <h2 ref={heading} tabIndex={-1}>
                  {c.pickTitle}
                </h2>
                <p>{c.pickSub}</p>
                <div className="creation-search">
                  <input
                    aria-label={c.search}
                    maxLength={120}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        setCursor("");
                        setQuery(filter);
                        setOnlySelected(false);
                      }
                    }}
                    placeholder={c.search}
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  />
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setCursor("");
                      setQuery(filter);
                      setOnlySelected(false);
                    }}
                  >
                    {c.searchButton}
                  </button>
                </div>
                <div className="creation-selection">
                  <strong>
                    {c.selected} {ids.length}/50
                  </strong>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setOnlySelected(!onlySelected)}
                  >
                    {onlySelected ? c.all : c.selectedOnly}
                  </button>
                </div>
                {Boolean(products.error) && (
                  <p role="alert">
                    {c.error}{" "}
                    <button type="button" onClick={products.reload}>
                      {c.retry}
                    </button>
                  </p>
                )}
                {onlySelected ? (
                  <div className="creation-product-list">
                    {ids.map((id) => (
                      <label key={id}>
                        <input
                          type="checkbox"
                          checked
                          onChange={() => setIds(ids.filter((x) => x !== id))}
                        />
                        <Box size={20} />
                        <span>{selected[id]}</span>
                      </label>
                    ))}
                  </div>
                ) : products.error ? null : !products.data ? (
                  <p role="status">{c.loading}</p>
                ) : products.data.items.length ? (
                  <div className="creation-product-list">
                    {products.data.items
                      .filter(
                        (p: Record<string, unknown>) => p.status !== "archived",
                      )
                      .map((p: { id: string; name: string; sku: string }) => (
                        <label key={p.id}>
                          <input
                            type="checkbox"
                            checked={ids.includes(p.id)}
                            disabled={!ids.includes(p.id) && ids.length >= 50}
                            onChange={(e) => {
                              setIds((old) =>
                                e.target.checked
                                  ? [...old, p.id]
                                  : old.filter((x) => x !== p.id),
                              );
                              setSelected((old) => ({
                                ...old,
                                [p.id]: p.name,
                              }));
                            }}
                          />
                          <Box size={20} />
                          <span>
                            {p.name}
                            <small>{p.sku}</small>
                          </span>
                        </label>
                      ))}
                  </div>
                ) : (
                  <div className="creation-empty">
                    <Box size={28} />
                    <p>{query ? c.none : c.noProducts}</p>
                    <Link
                      to="/products"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {c.addProducts}
                    </Link>
                  </div>
                )}
                {!onlySelected && (
                  <div className="creation-paging">
                    {cursor && (
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setCursor("")}
                      >
                        {c.first}
                      </button>
                    )}
                    {products.data?.hasMore && (
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setCursor(products.data.nextCursor)}
                      >
                        {c.more}
                      </button>
                    )}
                  </div>
                )}
                <div className="provider-routing-panel">
                  <strong>{c.fastTrackTitle}</strong>
                  <p className="muted">{c.fastTrackSub}</p>
                  <label>
                    {c.fastTrackRefUrl}
                    <input
                      type="url"
                      maxLength={300}
                      placeholder="https://example.com"
                      value={refUrl}
                      onChange={(e) => setRefUrl(e.target.value)}
                    />
                    <small>{c.fastTrackRefHint}</small>
                  </label>
                  <label className="check-field">
                    <input
                      type="checkbox"
                      checked={fastTrack}
                      onChange={(e) => setFastTrack(e.target.checked)}
                    />
                    {c.fastTrackConsent}
                  </label>
                </div>
              </section>
            )}
            <footer className="creation-footer">
              {step === 1 && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setStep(0)}
                >
                  {c.previous}
                </button>
              )}
              <button type="submit" className="primary">
                {busy
                  ? c.creating
                  : step === 0
                    ? c.next
                    : fastTrack
                      ? c.createFastTrack
                      : c.create}
                <ArrowRight size={16} />
              </button>
            </footer>
          </fieldset>
          {error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
      <aside className="creation-after">
        <Sparkles size={18} />
        <div>
          <strong>{c.nextTitle}</strong>
          <p>{c.nextSub}</p>
        </div>
      </aside>
    </div>
  );
}

export function SiteGuide({
  site,
  sources,
  pages,
  runs,
  readiness,
  locale,
  canEdit,
  busy,
  consent,
  setConsent,
  queue,
  setTab,
}: {
  site: Record<string, any>;
  sources?: Record<string, any>;
  pages?: Record<string, any>[];
  runs?: Record<string, any>[];
  readiness?: Record<string, any> | null;
  locale: Locale;
  canEdit: boolean;
  busy: boolean;
  consent: boolean;
  setConsent: (v: boolean) => void;
  queue: (step: string) => Promise<void>;
  setTab: (tab: string) => void;
}) {
  const c = copy[locale],
    t = st(locale);
  if (!sources || !pages || !runs) return <p role="status">{c.wait}</p>;
  const hasSources =
    site.productIds.length > 0 ||
    sources.facts.length > 0 ||
    !!site.businessBrief?.trim();
  const expected = site.plan?.nodes?.length ?? 0;
  const drafted = pages.filter((p) =>
    site.plan?.nodes.some((n: Record<string, any>) => n.key === p.nodeKey),
  );
  const approved = drafted.filter((p) => p.status === "approved").length;
  const needsDesign = site.templateId === "adaptive" && !site.designDirection;
  const needsMorePages = drafted.length < expected;
  const needsPilot = Boolean(
    needsMorePages && site.plan?.strategy && site.designDirection,
  );
  const pilotKeys = [
    site.plan?.nodes.find((n: Record<string, any>) => n.type === "home")?.key,
    site.designDirection?.detailNodeKey,
  ].filter(Boolean);
  const pilotApproved =
    pilotKeys.length === 2 &&
    pilotKeys.every((key) =>
      drafted.some(
        (p) =>
          p.nodeKey === key && p.status === "approved" && !p.issues?.length,
      ),
    );
  // These records guide the next screen. The API still checks the frozen plan
  // and current page hashes before generating the rest of the website.
  const pilotReviewRecorded =
    pilotKeys.length === 2 &&
    pilotKeys.every((key) =>
      runs.some(
        (run) =>
          run.step === "review" &&
          run.status === "succeeded" &&
          run.qualityAcceptedAt &&
          run.steps?.some((unit: Record<string, any>) => unit.key === key),
      ),
    );
  const stage = !hasSources
    ? 0
    : !site.planConfirmed || needsDesign
      ? 1
      : !expected || drafted.length < expected || approved < expected
        ? 2
        : 3;
  const pending = runs.find(
    (r) => r.active && !["paused", "failed"].includes(r.status),
  );
  const last = runs[0];
  const actionable = last && ["failed", "paused"].includes(last.status);
  const planningDone = runs.some(
    (r) => r.step === "research" && r.status === "succeeded",
  );
  let action = c.start,
    target = "research";
  if (stage === 0) {
    action = c.settings;
    target = "settings";
  } else if (stage === 1 && site.planConfirmed && needsDesign) {
    action = c.design;
    target = "design";
  } else if (stage === 1 && planningDone) {
    action = c.viewPlan;
    target = "planning";
  } else if (stage === 2) {
    if (needsPilot) {
      action = !pilotApproved
        ? c.checkPilot
        : !pilotReviewRecorded
          ? c.checkPilotScreenshots
          : c.continuePages;
      target = !pilotApproved
        ? "pages"
        : !pilotReviewRecorded
          ? "quality"
          : "pages";
    } else {
      action = needsMorePages ? c.generate : c.review;
      target = needsMorePages ? "content" : "pages";
    }
  } else if (stage === 3) {
    action = c.publish;
    target = "publishing";
  }
  if (pending) {
    action = c.working;
    target = "runs";
  } else if (actionable) {
    action = c.resumeRun;
    target = "runs";
  }
  const usesAi = ["research", "content"].includes(target);
  // S44: the rail used to show four coarse "steps" while the real site has nine
  // independent gates. Each item below is one gate the API also enforces, so the
  // list cannot claim progress the site does not have.
  const candidateFacts = (sources.facts ?? []).filter(
    (f: Record<string, any>) => f.status === "candidate",
  ).length;
  const readinessReady = readiness ? Boolean(readiness.ready) : null;
  const readinessIssues = readiness?.issues?.length ?? 0;
  type Gate = {
    key: string;
    title: string;
    desc: string;
    state: "done" | "current" | "later";
    reason?: string;
    action?: { label: string; tab?: string; href?: string };
  };
  const baseGates: Gate[] = [
    {
      key: "sources",
      title: c.prepare,
      desc: c.prepareSub,
      state: hasSources ? "done" : "current",
      reason: !hasSources
        ? locale === "zh"
          ? "至少放一个产品或写一段业务介绍。"
          : "Add at least one product or a business summary."
        : candidateFacts > 0
          ? locale === "zh"
            ? `${candidateFacts} 条资料仍是候选，未确认前不能用于发布。`
            : `${candidateFacts} facts are still candidates and cannot be published until confirmed.`
          : undefined,
      action: { label: c.settings, tab: "settings" },
    },
    {
      key: "plan",
      title: locale === "zh" ? "确认页面结构" : "Confirm the page plan",
      desc:
        locale === "zh"
          ? "AI 按你的业务提出栏目，你确认后才会写正文。"
          : "The agent proposes pages from your business; copy is only written after you confirm.",
      state: site.planConfirmed && expected > 0 ? "done" : "current",
      reason: !expected
        ? locale === "zh"
          ? "还没有页面结构，先规划。"
          : "No page plan yet. Plan first."
        : !site.planConfirmed
          ? locale === "zh"
            ? "结构未确认，生成的正文不会被采用。"
            : "The plan is unconfirmed; generated copy will not be kept."
          : undefined,
      action: { label: c.viewPlan, tab: "planning" },
    },
    {
      key: "design",
      title: locale === "zh" ? "选定设计方向" : "Pick a design direction",
      desc:
        locale === "zh"
          ? "确定首页版式、配色与字体，整站沿用。"
          : "Choose homepage layout, palette and type; the rest of the site inherits it.",
      state: needsDesign ? "current" : "done",
      reason: needsDesign
        ? locale === "zh"
          ? "新式站点必须先选定设计才生成页面。"
          : "Adaptive sites must pick a direction before pages are generated."
        : undefined,
      action: needsDesign
        ? { label: c.design, tab: "design" }
        : { label: c.design, tab: "design" },
    },
    {
      key: "pilot",
      title: c.checkPilot,
      desc: needsPilot
        ? locale === "zh"
          ? "先出首页与一个详情页，批准后才铺整站。"
          : "Generate the homepage and one detail page; the rest follows your approval."
        : locale === "zh"
          ? "整站一次生成，无需试点。"
          : "This site generates in one pass; no pilot needed.",
      state: !needsPilot || pilotApproved ? "done" : "current",
      reason:
        needsPilot && !pilotApproved
          ? locale === "zh"
            ? "试点两页未全部批准。"
            : "The two pilot pages are not both approved."
          : undefined,
      action: needsPilot ? { label: c.checkPilot, tab: "pages" } : undefined,
    },
    {
      key: "screens",
      title: c.checkPilotScreenshots,
      desc:
        locale === "zh"
          ? "管理员确认这两页的真实截图，作为整站扩展前提。"
          : "An admin confirms both pilot screenshots before the site expands.",
      state: !needsPilot || pilotReviewRecorded ? "done" : "current",
      reason:
        needsPilot && !pilotReviewRecorded
          ? locale === "zh"
            ? "还没有已接受的截图审查记录。"
            : "No accepted screenshot review yet."
          : undefined,
      action: needsPilot
        ? { label: c.checkPilotScreenshots, tab: "quality" }
        : undefined,
    },
    {
      key: "content",
      title: locale === "zh" ? "生成其余页面" : "Generate the remaining pages",
      desc:
        locale === "zh"
          ? `已生成 ${drafted.length}/${expected || "—"} 页。`
          : `${drafted.length}/${expected || "—"} pages drafted.`,
      state: expected > 0 && drafted.length >= expected ? "done" : "current",
      reason:
        expected > 0 && drafted.length >= expected
          ? undefined
          : locale === "zh"
            ? "还有页面没有正文。"
            : "Some planned pages have no copy yet.",
      action: { label: c.generate, tab: "pages" },
    },
    {
      key: "approve",
      title: locale === "zh" ? "逐页批准" : "Approve every page",
      desc:
        locale === "zh"
          ? `已批准 ${approved}/${expected || "—"} 页。`
          : `${approved}/${expected || "—"} pages approved.`,
      state: expected > 0 && approved >= expected ? "done" : "current",
      reason:
        expected > 0 && approved >= expected
          ? undefined
          : locale === "zh"
            ? "未批准的页面不能构建。"
            : "Unapproved pages cannot be built.",
      action: { label: c.review, tab: "pages" },
    },
    {
      key: "readiness",
      title: locale === "zh" ? "发布前检查" : "Readiness checks",
      desc:
        locale === "zh"
          ? "事实、数字、认证与链接的最后一道门。"
          : "The last gate for facts, numbers, certifications and links.",
      state: readinessReady === true ? "done" : "current",
      reason:
        readinessReady === null
          ? locale === "zh"
            ? "检查结果读取中。"
            : "Reading check results."
          : readinessReady
            ? undefined
            : locale === "zh"
              ? `还有 ${readinessIssues} 项阻断。`
              : `${readinessIssues} blocking checks remain.`,
      action: { label: t("readiness"), tab: "pages" },
    },
    {
      key: "publish",
      title: c.publish,
      desc: c.previewSub,
      state: "later",
      action: { label: c.publish, href: "/sites/" + site.id + "/publishing" },
    },
  ];
  // Only the first unfinished gate is "current"; the rest wait their turn.
  const firstOpen = baseGates.findIndex((gate) => gate.state !== "done");
  const gates: Gate[] = baseGates.map((gate, i) =>
    gate.state === "done" || i !== firstOpen
      ? { ...gate, state: gate.state === "done" ? "done" : "later" }
      : { ...gate, state: "current" },
  );
  return (
    <section className="site-guide">
      <header>
        <span className="journey-eyebrow">
          <Sparkles size={15} />
          {locale === "zh" ? "建站向导" : "Site guide"}
        </span>
        <h2>{c.guide}</h2>
        <p>{c.guideSub}</p>
      </header>
      <div className="guide-layout">
        <ol className="guide-steps guide-gate-list">
          {gates.map((gate, i) => (
            <li
              key={gate.key}
              className={
                gate.state === "done"
                  ? "is-done"
                  : gate.state === "current"
                    ? "is-current"
                    : ""
              }
            >
              <span className="guide-index">
                {gate.state === "done" ? <Check size={17} /> : i + 1}
              </span>
              <div>
                <span className="guide-step-state">
                  {gate.state === "done"
                    ? c.done
                    : gate.state === "current"
                      ? c.current
                      : c.later}
                </span>
                <h3>{gate.title}</h3>
                <p>{gate.desc}</p>
                {gate.action &&
                  (gate.action.href ? (
                    <Link to={gate.action.href}>
                      {gate.action.label}
                      <ArrowRight size={13} />
                    </Link>
                  ) : (
                    <Link to={"?" + "tab=" + gate.action.tab}>
                      {gate.action.label}
                      <ArrowRight size={13} />
                    </Link>
                  ))}
                {gate.reason && (
                  <p className="guide-gate-reason">{gate.reason}</p>
                )}
              </div>
            </li>
          ))}
        </ol>
        <aside className="guide-next">
          <Globe2 size={25} />
          <h3>{site.name}</h3>
          <p>
            {site.targetMarkets.join(", ")} · {site.language?.toUpperCase()}
          </p>
          <dl>
            {[
              [c.data, site.productIds.length],
              [c.facts, sources.facts.length],
              [c.pages, drafted.length],
              [c.approved, approved],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {(pending || actionable) && (
            <p role="status">
              {t((pending ?? last).step)} · {t((pending ?? last).status)}
            </p>
          )}
          {canEdit && usesAi && (
            <label className="guide-consent">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              {c.consent}
            </label>
          )}
          {target === "publishing" ? (
            <Link
              className="button primary"
              to={"/sites/" + site.id + "/publishing"}
            >
              {action}
              <ArrowRight size={15} />
            </Link>
          ) : (
            <button
              className="primary"
              disabled={busy || (usesAi && (!canEdit || !consent))}
              onClick={() => (usesAi ? void queue(target) : setTab(target))}
            >
              {action}
              <ArrowRight size={15} />
            </button>
          )}
          <p className="guide-hint">
            {pending ? c.taskHint : needsPilot ? c.pilotHint : c.ready}
          </p>
          {actionable && (
            <div className="guide-sources">
              <Link to="/ai">{c.aiSettings}</Link>
              <Link to="/usage">{c.quota}</Link>
            </div>
          )}
          <div className="guide-sources">
            <Link to="?tab=business">{c.settings}</Link>
            <Link to="/facts?status=candidate">{c.confirmFacts}</Link>
          </div>
        </aside>
      </div>
    </section>
  );
}
