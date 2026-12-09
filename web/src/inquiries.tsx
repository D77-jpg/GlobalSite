import { useCatalogueQuery as useLoad } from "./catalog-query";
import { useEffect, useState } from "react";
import { Inbox } from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { api, ApiError } from "./api";
import { inquiryMessages } from "./inquiry-i18n";
import type { Locale } from "./i18n";
type Row = Record<string, any>;
type Props = { locale: Locale; role: string };
const translator = (locale: Locale) => (key: string) =>
  inquiryMessages[key as keyof typeof inquiryMessages]?.[
    locale === "zh" ? 0 : 1
  ] ?? inquiryMessages.error[locale === "zh" ? 0 : 1];
function Notice({ error, t }: { error: unknown; t: (key: string) => string }) {
  return error ? (
    <p className="notice error" role="alert">
      {t(error instanceof ApiError ? error.code : "error")}
    </p>
  ) : null;
}
function Status({ value, t }: { value: string; t: (key: string) => string }) {
  return (
    <span className={"catalog-badge " + value}>
      {t(value === "ai" ? "aiState" : value)}
    </span>
  );
}
const fmt = (s: string, locale: Locale) =>
  new Date(s).toLocaleString(locale === "zh" ? "zh-CN" : "en");
export function InquiriesPage({ locale, role }: Props) {
  const [params] = useSearchParams();
  const initialSiteId = params.get("siteId") ?? "";
  return (
    <InquiryInbox
      key={initialSiteId}
      locale={locale}
      role={role}
      initialSiteId={initialSiteId}
    />
  );
}
type SiteChoice = { id: string; name: string };
function InquirySitePicker({
  value,
  onChange,
  t,
}: {
  value: string;
  onChange: (id: string) => void;
  t: (key: string) => string;
}) {
  const [sites, setSites] = useState<SiteChoice[]>([]);
  const [request, setRequest] = useState({ cursor: "", attempt: 0 });
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ limit: "100" });
    if (request.cursor) query.set("cursor", request.cursor);
    api<{ items: SiteChoice[]; nextCursor: string | null }>("/sites?" + query)
      .then((page) => {
        if (!active) return;
        setSites((previous) => {
          const merged = new Map(previous.map((site) => [site.id, site]));
          for (const site of page.items) merged.set(site.id, site);
          return [...merged.values()];
        });
        setNextCursor(
          page.nextCursor === request.cursor ? null : page.nextCursor,
        );
        setState("ready");
      })
      .catch(() => {
        if (active) setState("error");
      });
    return () => {
      active = false;
    };
  }, [request]);

  function loadPage(cursor: string) {
    setState("loading");
    setRequest((previous) => ({ cursor, attempt: previous.attempt + 1 }));
  }

  return (
    <div>
      <label>
        {t("site")}
        <select
          value={value}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">{t("allSites")}</option>
          {value && !sites.some((site) => site.id === value) && (
            <option value={value}>{t("selectedSite")}</option>
          )}
          {sites.map((site) => (
            <option key={site.id} value={site.id}>
              {site.name}
            </option>
          ))}
        </select>
      </label>
      {state === "loading" && (
        <span className="ops-caption" role="status">
          {t("loadingSites")}
        </span>
      )}
      {state === "error" && (
        <>
          <p className="ops-caption" role="alert">
            {t("sitesFailed")}
          </p>
          <button
            type="button"
            className="secondary"
            onClick={() => loadPage(request.cursor)}
          >
            {t("retrySites")}
          </button>
        </>
      )}
      {state === "ready" && nextCursor && (
        <button
          type="button"
          className="secondary"
          onClick={() => loadPage(nextCursor)}
        >
          {t("moreSites")}
        </button>
      )}
    </div>
  );
}
function InquiryInbox({
  locale,
  role,
  initialSiteId,
}: {
  locale: Locale;
  role: string;
  initialSiteId: string;
}) {
  const t = translator(locale),
    edit = role !== "viewer",
    [selectedId, setSelectedId] = useState(""),
    [searchText, setSearchText] = useState(""),
    [updating, setUpdating] = useState(false),
    [actionError, setActionError] = useState<unknown>(),
    [filters, setFilters] = useState<Row>({
      siteId: initialSiteId,
      status: "",
      minSpamScore: "",
      maxSpamScore: "",
      from: "",
      to: "",
      includeDuplicates: false,
    }),
    [query, setQuery] = useState(() =>
      initialSiteId
        ? new URLSearchParams({ siteId: initialSiteId }).toString()
        : "",
    ),
    [cursor, setCursor] = useState(""),
    form = useForm<Row>({ defaultValues: filters }),
    summaryQuery = new URLSearchParams(
      Object.entries({
        siteId: filters.siteId,
        from: filters.from
          ? new Date(filters.from + "T00:00:00").toISOString()
          : "",
        to: filters.to
          ? new Date(filters.to + "T23:59:59.999").toISOString()
          : "",
      }).filter(([, v]) => Boolean(v)),
    ).toString(),
    summary = useLoad("/inquiries/summary" + (summaryQuery ? "?" + summaryQuery : "")),
    load = useLoad("/inquiries?" + query + (cursor ? "&cursor=" + cursor : ""));
  function filter(d: Row) {
    setFilters(d);
    setCursor("");
    const q = new URLSearchParams();
    for (const key of ["siteId", "status", "minSpamScore", "maxSpamScore"])
      if (String(d[key] ?? "")) q.set(key, String(d[key]));
    if (d.from) q.set("from", new Date(d.from + "T00:00:00").toISOString());
    if (d.to) q.set("to", new Date(d.to + "T23:59:59.999").toISOString());
    q.set("includeDuplicates", String(!!d.includeDuplicates));
    setQuery(q.toString());
  }
  return (
    <div className="catalog inquiries ops-workspace">
      <header className="catalog-heading ops-header">
        <div>
          <h1>{t("inquiries")}</h1>
          <p>{t("sub")}</p>
        </div>
        <a
          className="button secondary"
          href={"/api/v1/inquiries/export?" + query}
        >
          {t("export")}
        </a>
      </header>
      <Notice error={load.error ?? actionError} t={t} />
      {summary.data && (
        <section className="funnel-strip" aria-label={t("inbox")}>
          <div className="funnel-card">
            <span className="funnel-label">{t("summaryTotal")}</span>
            <strong className="funnel-value">{summary.data.nonDuplicate}</strong>
          </div>
          <div className="funnel-card">
            <span className="funnel-label">{t("summaryNew")}</span>
            <strong className="funnel-value">{summary.data.byStatus?.new ?? 0}</strong>
          </div>
          <div className="funnel-card">
            <span className="funnel-label">{t("summaryResponseRate")}</span>
            <strong className="funnel-value">{summary.data.responseRate}%</strong>
          </div>
          <div className="funnel-card">
            <span className="funnel-label">{t("summarySpam")}</span>
            <strong className="funnel-value">{summary.data.byStatus?.spam ?? 0}</strong>
          </div>
          {!!summary.data.topSources?.length && (
            <div className="funnel-card funnel-sources">
              <span className="funnel-label">{t("summaryTopSources")}</span>
              <span className="funnel-source-list">
                {summary.data.topSources
                  .slice(0, 3)
                  .map((s: Row) => `${s.source} (${s.count})`)
                  .join(" · ")}
              </span>
            </div>
          )}
        </section>
      )}
      <form
        className="catalog-panel inquiry-filters"
        onSubmit={form.handleSubmit(filter)}
      >
        <div className="catalog-grid">
          <InquirySitePicker
            t={t}
            value={form.watch("siteId")}
            onChange={(siteId) => {
              form.setValue("siteId", siteId);
              filter({ ...form.getValues(), siteId });
            }}
          />
          <label>
            {locale === "zh"
              ? "搜索买家 / 公司 / 留言"
              : "Search buyer, company or message"}
            <input
              type="search"
              value={searchText}
              placeholder={
                locale === "zh"
                  ? "输入姓名、邮箱、公司名…"
                  : "Name, email, company…"
              }
              onChange={(e) => setSearchText(e.target.value)}
            />
          </label>
        </div>
        <div className="ops-status-tabs" role="group" aria-label={t("status")}>
          {["", "new", "following", "resolved", "spam"].map((status) => (
            <button
              key={status}
              type="button"
              aria-pressed={filters.status === status}
              onClick={() => {
                form.setValue("status", status);
                filter(form.getValues());
              }}
            >
              {t(status || "allStatuses")}
            </button>
          ))}
        </div>
        <details className="ops-advanced">
          <summary>
            {t("advancedFilters")}
            {[
              filters.minSpamScore,
              filters.maxSpamScore,
              filters.from,
              filters.to,
              filters.includeDuplicates,
            ].some(Boolean) && " · " + t("activeFilters")}
          </summary>
          <div className="catalog-grid">
            {["minSpamScore", "maxSpamScore"].map((k) => (
              <label key={k}>
                {t(k === "minSpamScore" ? "minScore" : "maxScore")}
                <input
                  type="number"
                  min="0"
                  max="100"
                  aria-label={t(k === "minSpamScore" ? "minScore" : "maxScore")}
                  {...form.register(k)}
                />
              </label>
            ))}
            <label>
              {t("from")}
              <input
                type="date"
                aria-label={t("from")}
                {...form.register("from")}
              />
            </label>
            <label>
              {t("to")}
              <input
                type="date"
                aria-label={t("to")}
                {...form.register("to")}
              />
            </label>
          </div>
          <label className="inquiry-check">
            <input type="checkbox" {...form.register("includeDuplicates")} />
            {t("duplicates")}
          </label>
          <p className="ops-caption">
            {t("scoreHint")} {t("duplicateHint")}
          </p>
        </details>
        <div className="catalog-actions">
          <button className="primary">{t("filter")}</button>
          <button type="button" className="secondary" onClick={load.reload}>
            {t("refresh")}
          </button>
          {filters.siteId && (
            <Link
              className="button secondary"
              to={"/sites/" + filters.siteId + "/inquiry-settings"}
            >
              {t("configure")}
            </Link>
          )}
        </div>
      </form>
      <section className="gs-stack">
        {!load.data && !load.error && (
          <p role="status" className="ops-loading">
            {t("loading")}
          </p>
        )}
        {load.data && !load.data.items.length ? (
          <div className="gs-inbox-split is-empty-split">
            <div className="gs-inbox-list sp-inbox-empty-list" aria-label={t("inbox")}>
              <div className="gs-row-between">
                <strong>{t("inbox")}</strong>
                <small className="muted">0 {t("thisPage")}</small>
              </div>
              <div className="sp-inbox-empty-well">
                <span className="mac-sq-icon mac-sq-blue" aria-hidden="true">
                  <Inbox size={18} />
                </span>
                <strong>{t("empty")}</strong>
                <p className="muted">
                  {locale === "zh"
                    ? "当前筛选条件下尚无买家询盘记录。"
                    : "No buyer inquiries match the current filters."}
                </p>
              </div>
            </div>

            <article className="gs-inbox-detail sp-inbox-empty-detail">
              <div className="sp-inbox-empty-head">
                <h2>
                  {locale === "zh"
                    ? "询盘详情与智能处理工作台"
                    : "Inquiry Detail & Follow-Up Desk"}
                </h2>
                <p className="muted">
                  {locale === "zh"
                    ? "在站点中启用在线询盘并发布后，海外买家的留言、联系方式与附件会自动汇总到这里。"
                    : "Once online inquiries are enabled on a published site, buyer messages, contacts, and attachments appear here automatically."}
                </p>
              </div>

              <ol className="sp-inbox-steps">
                <li>
                  <span className="sp-step-num">01</span>
                  <div>
                    <strong>
                      {locale === "zh"
                        ? "启用询盘表单与防垃圾拦截"
                        : "Enable inquiry form & anti-spam"}
                    </strong>
                    <small>
                      {locale === "zh"
                        ? "支持 Turnstile 人机验证、隐私说明与指定团队成员接收提醒。"
                        : "Protect submissions with Turnstile verification and route alerts to teammates."}
                    </small>
                  </div>
                </li>
                <li>
                  <span className="sp-step-num">02</span>
                  <div>
                    <strong>
                      {locale === "zh"
                        ? "买家留言加密存档与意向识别"
                        : "Encrypted capture & intent triage"}
                    </strong>
                    <small>
                      {locale === "zh"
                        ? "所有询盘先持久化存档再发送邮件通知，自动区分有效商机与垃圾广告。"
                        : "Every inquiry is stored encrypted before notification with spam & intent triage."}
                    </small>
                  </div>
                </li>
                <li>
                  <span className="sp-step-num">03</span>
                  <div>
                    <strong>
                      {locale === "zh"
                        ? "分栏查看详情与跟进导出"
                        : "Split-view triage & CSV export"}
                    </strong>
                    <small>
                      {locale === "zh"
                        ? "左侧切换买家、右侧查看需求上下文与附件，随时标记状态或导出 CSV。"
                        : "Review buyer context on the right, update follow-up status, or export CSV."}
                    </small>
                  </div>
                </li>
              </ol>

              <div className="sp-inbox-empty-actions">
                <Link
                  className="gs-btn gs-btn-sm gs-btn-primary"
                  to={
                    filters.siteId
                      ? "/sites/" + filters.siteId + "/inquiry-settings"
                      : "/sites"
                  }
                >
                  {locale === "zh" ? "配置站点询盘表单" : "Configure inquiry form"}
                </Link>
              </div>
            </article>
          </div>
        ) : (
          load.data && (() => {
            const needle = searchText.trim().toLowerCase();
            const visibleInquiries = needle
              ? load.data.items.filter((r: Row) =>
                  `${r.contact?.name ?? ""} ${r.contact?.company ?? ""} ${r.contact?.email ?? ""} ${r.message ?? ""} ${r.productName ?? ""}`
                    .toLowerCase()
                    .includes(needle),
                )
              : load.data.items;
            const activeItem =
              visibleInquiries.find((r: Row) => r.id === selectedId) ??
              visibleInquiries[0];
            if (!visibleInquiries.length) {
              return (
                <div className="mac-empty-card is-compact">
                  <strong>{t("empty")}</strong>
                </div>
              );
            }
            return (
              <div className="gs-inbox-split">
                <div className="gs-inbox-list" aria-label={t("inbox")}>
                  <div className="gs-row-between">
                    <strong>{t("inbox")}</strong>
                    <small className="muted">
                      {visibleInquiries.length} {t("thisPage")}
                    </small>
                  </div>
                  {visibleInquiries.map((r: Row) => (
                    <button
                      key={r.id}
                      type="button"
                      className="gs-inbox-item"
                      aria-pressed={activeItem?.id === r.id}
                      onClick={() => setSelectedId(r.id)}
                    >
                      <div className="gs-inbox-item-top">
                        <strong>{r.contact.name}</strong>
                        <Status value={r.status} t={t} />
                      </div>
                      <small className="muted">
                        {[r.contact.company, r.contact.country, fmt(r.receivedAt, locale)]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                      <span className="gs-inbox-item-msg">{r.message}</span>
                    </button>
                  ))}
                </div>
                {activeItem && (
                  <article className="gs-inbox-detail gs-stack">
                    <div className="gs-row-between">
                      <div>
                        <h2>{activeItem.contact.name}</h2>
                        <p className="muted">
                          {[
                            activeItem.contact.company,
                            activeItem.contact.email,
                            activeItem.contact.phone,
                            activeItem.contact.country,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <div className="gs-row">
                        <Status value={activeItem.status} t={t} />
                        <Link
                          className="gs-btn gs-btn-sm gs-btn-primary"
                          to={"/inquiries/" + activeItem.id}
                        >
                          {t("open")}
                        </Link>
                      </div>
                    </div>
                    <div className="gs-card-well">
                      <p className="inquiry-message">{activeItem.message}</p>
                    </div>
                    <div className="gs-row-between">
                      <small className="muted">
                        {t("received")}: {fmt(activeItem.receivedAt, locale)} ·{" "}
                        {t("score")}: {activeItem.spamScore ?? "—"} ·{" "}
                        {t("notification")}: {t(activeItem.notificationStatus)}
                      </small>
                      {edit && (
                        <div className="gs-row">
                          {(["new", "following", "resolved", "spam"] as const).map(
                            (stVal) => (
                              <button
                                key={stVal}
                                type="button"
                                className={
                                  "gs-btn gs-btn-sm" +
                                  (activeItem.status === stVal
                                    ? " gs-btn-primary"
                                    : "")
                                }
                                disabled={
                                  updating || activeItem.status === stVal
                                }
                                onClick={() => {
                                  setUpdating(true);
                                  setActionError(undefined);
                                  void api("/inquiries/" + activeItem.id, "PATCH", {
                                    revision: activeItem.revision,
                                    status: stVal,
                                  })
                                    .then(() => {
                                      load.reload();
                                      summary.reload();
                                    })
                                    .catch((e) => setActionError(e))
                                    .finally(() => setUpdating(false));
                                }}
                              >
                                {t(stVal)}
                              </button>
                            ),
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                )}
              </div>
            );
          })()
        )}
      </section>
      <div className="catalog-actions">
        {cursor && <button onClick={() => setCursor("")}>{t("latest")}</button>}
        {load.data?.hasMore && (
          <button onClick={() => setCursor(load.data.nextCursor)}>
            {t("older")}
          </button>
        )}
      </div>
    </div>
  );
}
export function InquiryDetailPage(props: Props) {
  const { id } = useParams();
  return <InquiryDetailPageBody key={id} {...props} id={id!} />;
}
function InquiryDetailPageBody({ locale, role, id }: Props & { id: string }) {
  const t = translator(locale),
    load = useLoad("/inquiries/" + id),
    [error, setError] = useState<unknown>(),
    [busy, setBusy] = useState(false),
    [note, setNote] = useState(""),
    edit = role !== "viewer",
    d = load.data;
  useEffect(() => {
    if (!d) return;
    const stillWorking =
      d.aiStatus === "pending" ||
      d.notificationStatus === "pending";
    if (!stillWorking) return;
    const timer = setInterval(() => load.reload(), 5000);
    return () => clearInterval(timer);
  }, [d?.aiStatus, d?.notificationStatus]);
  async function action(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
      load.reload();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="catalog inquiries ops-workspace">
      <header className="catalog-heading ops-header">
        <div>
          <h1>{t("details")}</h1>
          {d && (
            <p>
              {d.contact.company} · {fmt(d.receivedAt, locale)}
            </p>
          )}
        </div>
        <Link className="button secondary" to="/inquiries">
          {t("back")}
        </Link>
      </header>
      {!d && !load.error && (
        <p role="status" className="ops-loading">
          {t("loading")}
        </p>
      )}
      <Notice error={error ?? load.error} t={t} />
      {d && (
        <>
          <nav className="ops-section-nav" aria-label={t("sections")}>
            <a href="#inquiry-contact">{t("contact")}</a>
            <a href="#inquiry-message">{t("message")}</a>
            <a href="#inquiry-notes">{t("followUp")}</a>
            <a href="#inquiry-delivery">{t("delivery")}</a>
          </nav>
          <div className="inquiry-reading-layout">
            <div className="inquiry-letter">
              <section id="inquiry-message" className="catalog-panel">
                <h2>{t("message")}</h2>
                <p className="inquiry-message">{d.message}</p>
                {d.productIds.length > 0 && (
                  <>
                    <h3>{t("products")}</h3>
                    <ul>
                      {d.products.map((p: Row) => (
                        <li key={p.id}>
                          <Link to={"/products/" + p.id}>{p.name}</Link>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {d.duplicateOf && (
                  <p>
                    {t("duplicateOf")}{" "}
                    <Link to={"/inquiries/" + d.duplicateOf}>{t("open")}</Link>
                  </p>
                )}
                {d.duplicates.length > 0 && (
                  <>
                    <h3>{t("duplicates")}</h3>
                    {d.duplicates.map((r: Row) => (
                      <article key={r.id}>
                        <p>
                          {fmt(r.receivedAt, locale)} ·{" "}
                          <Link to={"/inquiries/" + r.id}>{t("open")}</Link>
                        </p>
                        <p className="inquiry-message">{r.message}</p>
                      </article>
                    ))}
                  </>
                )}
              </section>
              <section className="catalog-panel">
                <h2>{t("attachments")}</h2>
                {d.attachments.length ? (
                  <ul>
                    {d.attachments.map((a: Row) => (
                      <li key={a.id}>
                        <a href={a.url}>{a.fileName}</a> ·{" "}
                        {(a.bytes / 1024).toFixed(1)} KB
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>{t("notAvailable")}</p>
                )}
              </section>
              <section className="catalog-panel">
                <h2>{t("source")}</h2>
                <p>{t("sourceHint")}</p>
                <dl className="inquiry-details">
                  {[
                    ["page", d.source.pageUrl],
                    ["referrer", d.source.referrer],
                    ["country", d.source.country],
                    [
                      "device",
                      t(
                        d.source.device === "unknown"
                          ? "deviceUnknown"
                          : d.source.device,
                      ),
                    ],
                    [
                      "firstVisit",
                      d.source.firstVisitAt
                        ? fmt(d.source.firstVisitAt, locale)
                        : "",
                    ],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt>{t(k)}</dt>
                      <dd>{v || t("notAvailable")}</dd>
                    </div>
                  ))}
                  {Object.entries(d.source.utm)
                    .filter(([, v]) => Boolean(v))
                    .map(([k, v]) => (
                      <div key={k}>
                        <dt>{t("utm_" + k)}</dt>
                        <dd>{String(v)}</dd>
                      </div>
                    ))}
                </dl>
                {d.source.preview && <p>{t("preview")}</p>}
              </section>
              <section id="inquiry-notes" className="catalog-panel">
                <h2>{t("notes")}</h2>
                {d.notes.map((n: Row) => (
                  <article key={n.id}>
                    <p>{fmt(n.createdAt, locale)}</p>
                    <p className="inquiry-message">{n.text}</p>
                  </article>
                ))}
                {edit && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void action(async () => {
                        await api("/inquiries/" + id + "/notes", "POST", {
                          revision: d.revision,
                          text: note,
                        });
                        setNote("");
                      });
                    }}
                  >
                    <label>
                      {t("noteText")}
                      <textarea
                        aria-label={t("noteText")}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        maxLength={4000}
                        required
                      />
                    </label>
                    <button disabled={busy || !note.trim()}>
                      {t("addNote")}
                    </button>
                  </form>
                )}
              </section>
            </div>
            <aside className="inquiry-followup">
              <div id="inquiry-contact" className="catalog-panel">
                <h2>{d.contact.name}</h2>
                <p>
                  {fmt(d.receivedAt, locale)} ·{" "}
                  <Status value={d.status} t={t} />
                </p>
                <dl className="inquiry-details">
                  <div>
                    <dt>{t("company")}</dt>
                    <dd>{d.contact.company || t("notAvailable")}</dd>
                  </div>
                  <div>
                    <dt>{t("email")}</dt>
                    <dd>
                      {d.contact.email ? (
                        <a href={"mailto:" + d.contact.email}>
                          {d.contact.email}
                        </a>
                      ) : (
                        t("notAvailable")
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("country")}</dt>
                    <dd>{d.contact.country || t("notAvailable")}</dd>
                  </div>
                  <div>
                    <dt>{t("phone")}</dt>
                    <dd>
                      {d.contact.phone ? (
                        <a href={"tel:" + d.contact.phone}>{d.contact.phone}</a>
                      ) : (
                        t("notAvailable")
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("quantity")}</dt>
                    <dd>{d.quantity ?? t("notAvailable")}</dd>
                  </div>
                </dl>
                <p>
                  {t("score")}: {d.spamScore} ·{" "}
                  {t(d.classification === "ai" ? "aiState" : d.classification)}
                </p>
                {d.classification === "pending" && <p>{t("processingHint")}</p>}
                {edit ? (
                  <label>
                    {t("status")}
                    <select
                      aria-label={t("status")}
                      value={d.status}
                      disabled={busy}
                      onChange={(e) =>
                        void action(() =>
                          api("/inquiries/" + id, "PATCH", {
                            revision: d.revision,
                            status: e.target.value,
                          }),
                        )
                      }
                    >
                      {["new", "following", "resolved", "spam"].map((s) => (
                        <option key={s} value={s}>
                          {t(s)}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p>{t("readonly")}</p>
                )}
              </div>
              <section id="inquiry-delivery" className="catalog-panel">
                <h2>{t("notification")}</h2>
                <p>{t(d.notificationStatus)}</p>
                {d.deliveries.map((r: Row) => (
                  <p key={r.id}>
                    {t(r.status)}
                    {r.errorCode ? " · " + t(r.errorCode) : ""}
                  </p>
                ))}
                {edit &&
                  ["failed", "blocked", "development"].includes(
                    d.notificationStatus,
                  ) && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        void action(() =>
                          api(
                            "/inquiries/" + id + "/notifications/retry",
                            "POST",
                            {},
                          ),
                        )
                      }
                    >
                      {t("retry")}
                    </button>
                  )}
              </section>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
export function InquirySettingsPage(props: Props & { siteId?: string }) {
  const params = useParams();
  const id = props.siteId ?? params.id ?? "";
  return <InquirySettingsPageBody key={id} {...props} id={id} />;
}
function InquirySettingsPageBody({ locale, role, id }: Props & { id: string }) {
  const t = translator(locale),
    form = useForm<Row>(),
    [data, setData] = useState<Row>(),
    [site, setSite] = useState<Row>(),
    [members, setMembers] = useState<Row[]>([]),
    [error, setError] = useState<unknown>(),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false),
    [disable, setDisable] = useState(false),
    admin = role === "admin";
  useEffect(() => {
    let live = true;
    void Promise.all([
      api("/sites/" + id),
      api("/sites/" + id + "/inquiry-settings"),
      admin ? api("/members?limit=200") : Promise.resolve({ items: [] }),
    ])
      .then(([s, d, m]) => {
        if (live) {
          setSite(s);
          setData(d);
          setMembers(
            m.items.filter((m: Row) => m.status === "active" && m.userId),
          );
          form.reset({ ...d, turnstileSecret: "" });
        }
      })
      .catch((e) => {
        if (live) setError(e);
      });
    return () => {
      live = false;
    };
  }, [id, admin, form]);
  return (
    <div className="catalog inquiries ops-workspace mac-inquiry-settings-wrap">
      <header className="catalog-heading ops-header">
        <div>
          <h1>{t("settings")}</h1>
          <p>{site?.name}</p>
        </div>
        <div className="mac-editor-top-actions">
          <Link className="gs-btn gs-btn-sm" to={"/sites/" + id + "/publishing"}>
            {t("build")}
          </Link>
          <Link className="gs-btn gs-btn-sm" to={"/inquiries?siteId=" + id}>
            {t("back")}
          </Link>
        </div>
      </header>
      {!admin && (
        <p className="notice" role="note">
          {locale === "zh"
            ? "仅组织管理员可修改站点询盘配置。"
            : "Only organization administrators can change inquiry settings."}
        </p>
      )}
      <Notice error={error} t={t} />
      {saved && (
        <p className="notice success" role="status">
          {t("saved")}
        </p>
      )}
      <form
        id="inquiry-settings-form"
        className="mac-settings-form mac-inquiry-form"
        onSubmit={form.handleSubmit(async (d) => {
          setBusy(true);
          setError(undefined);
          setSaved(false);
          try {
            const next = await api(
              "/sites/" + id + "/inquiry-settings",
              "PUT",
              {
                revision: data?.revision ?? 0,
                enabled: !!d.enabled,
                privacyReviewed: !!d.privacyReviewed,
                aiSpamEnabled: !!d.aiSpamEnabled,
                notificationUserIds: d.notificationUserIds ?? [],
                turnstileSiteKey: disable ? null : d.turnstileSiteKey || null,
                ...(disable
                  ? { turnstileSecret: null }
                  : d.turnstileSecret
                    ? { turnstileSecret: d.turnstileSecret }
                    : {}),
                autoReplyEnabled: !!d.autoReplyEnabled,
                autoReplySubject: d.autoReplySubject?.trim() || null,
                autoReplyBody: d.autoReplyBody?.trim() || null,
              },
            );
            setData(next);
            form.reset({ ...next, turnstileSecret: "" });
            setDisable(false);
            setSaved(true);
          } catch (e) {
            setError(e);
          } finally {
            setBusy(false);
          }
        })}
      >
        <fieldset className="mac-form-fieldset" disabled={!admin || busy || !data}>
          <section className="mac-form-card">
            <header className="mac-form-card-head">
              <div>
                <h2>{t("settings")}</h2>
                <p>{t("privacyHint")}</p>
              </div>
            </header>
            <div className="mac-form-card-body mac-inquiry-group">
              <label className="inquiry-check">
                <input type="checkbox" {...form.register("enabled")} />
                <span>{t("enable")}</span>
              </label>
              <label className="inquiry-check">
                <input type="checkbox" {...form.register("privacyReviewed")} />
                <span>{t("privacyReviewed")}</span>
              </label>
              <label className="inquiry-check">
                <input type="checkbox" {...form.register("aiSpamEnabled")} />
                <span>{t("ai")}</span>
              </label>
              <p className="muted">{t("aiHint")}</p>
            </div>
          </section>

          {admin && (
            <section className="mac-form-card">
              <header className="mac-form-card-head">
                <div>
                  <h2>{t("recipients")}</h2>
                  <p>{t("ownerDefault")}</p>
                </div>
              </header>
              <div className="mac-form-card-body mac-inquiry-group">
                {members.map((m) => (
                  <label key={m.id} className="inquiry-check">
                    <input
                      type="checkbox"
                      value={m.userId}
                      {...form.register("notificationUserIds")}
                    />
                    <span>{m.name || m.email}</span>
                  </label>
                ))}
              </div>
            </section>
          )}

          <details
            className="mac-form-card mac-inspector-fold"
            open={Boolean(data?.turnstileSiteKey || data?.turnstileConfigured)}
          >
            <summary className="mac-form-card-head">
              <div>
                <h2>{t("turnstile")}</h2>
                <p>{t("turnstileHint")}</p>
              </div>
            </summary>
            <div className="mac-form-card-body mac-form-grid mac-channels-grid">
              <label>
                {t("siteKey")}
                <input
                  autoComplete="off"
                  aria-label={t("siteKey")}
                  {...form.register("turnstileSiteKey")}
                />
              </label>
              <label>
                {t("secret")}
                <input
                  type="password"
                  autoComplete="new-password"
                  aria-label={t("secret")}
                  {...form.register("turnstileSecret")}
                />
              </label>
              <label className="inquiry-check is-wide">
                <input
                  type="checkbox"
                  checked={disable}
                  onChange={(e) => setDisable(e.target.checked)}
                />
                <span>{t("disableTurnstile")}</span>
              </label>
            </div>
          </details>

          <section className="mac-form-card">
            <header className="mac-form-card-head">
              <div>
                <h2>{t("autoReplySection")}</h2>
                <p>{t("autoReplyHint")}</p>
              </div>
            </header>
            <div className="mac-form-card-body mac-inquiry-group">
              <label className="inquiry-check">
                <input type="checkbox" {...form.register("autoReplyEnabled")} />
                <span>{t("autoReplyEnable")}</span>
              </label>
              <label>
                {t("autoReplySubject")}
                <input
                  maxLength={140}
                  {...form.register("autoReplySubject")}
                  autoComplete="off"
                />
              </label>
              <label>
                {t("autoReplyBody")}
                <textarea
                  rows={3}
                  maxLength={2000}
                  {...form.register("autoReplyBody")}
                />
              </label>
            </div>
          </section>

          <div className="mac-form-actions">
            <span className="mac-form-state">{t("rebuild")}</span>
            <button className="gs-btn gs-btn-primary" disabled={busy || !data}>
              {t("save")}
            </button>
          </div>
        </fieldset>
      </form>
    </div>
  );
}
