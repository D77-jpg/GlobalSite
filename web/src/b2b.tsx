import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "./api";
import { st } from "./sites-i18n";
import type { Locale } from "./i18n";
type Row = Record<string, any>;
export function BuyerWorkspace({
  site,
  products,
  locale,
  canEdit,
  onSave,
}: {
  site: Row;
  products: Row[];
  locale: Locale;
  canEdit: boolean;
  onSave: () => void;
}) {
  const t = st(locale),
    [profile, setProfile] = useState(
      site.buyerProfile ?? {
        businessModel: "wholesale",
        audiences: [],
        buyerNeeds: [],
        primaryAction: "quote",
        referenceUrls: [],
      },
    ),
    [coverage, setCoverage] = useState<Row>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false),
    [fillingGap, setFillingGap] = useState<string | null>(null),
    [gapValue, setGapValue] = useState(""),
    [gapQuote, setGapQuote] = useState(""),
    [gapSaved, setGapSaved] = useState("");
  function reloadCoverage() {
    void api<Row>("/sites/" + site.id + "/buyer-readiness")
      .then(setCoverage)
      .catch(() => setError(t("failedGeneric")));
  }
  useEffect(() => {
    reloadCoverage();
  }, [site.id, site.revision, site.planRevision]);
  async function save() {
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const data = Object.fromEntries(
        [
          "businessBrief",
          "name",
          "templateId",
          "targetMarkets",
          "language",
          "brandColor",
          "logoId",
          "productIds",
          "status",
        ].map((k) => [k, site[k]]),
      );
      await api("/sites/" + site.id, "PATCH", {
        revision: site.revision,
        data: {
          ...data,
          ...(site.brandChannels ? { brandChannels: site.brandChannels } : {}),
          buyerProfile: {
            ...profile,
            ...Object.fromEntries(
              ["audiences", "buyerNeeds", "referenceUrls"].map((k) => [
                k,
                profile[k].map((v: string) => v.trim()).filter(Boolean),
              ]),
            ),
          },
        },
      });
      setSaved(true);
      onSave();
    } catch (e) {
      setError(t(e instanceof ApiError ? e.code : "failedGeneric"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="b2b-workspace">
      <section className="catalog-panel">
        <h2>{t("buyerProfile")}</h2>
        <p>{t("buyerProfileHint")}</p>
        <fieldset disabled={!canEdit || busy}>
          <div className="catalog-grid">
            <label>
              {t("businessModel")}
              <select
                value={profile.businessModel}
                onChange={(e) =>
                  setProfile({ ...profile, businessModel: e.target.value })
                }
              >
                {[
                  "wholesale",
                  "private_label",
                  "manufacturer",
                  "distributor",
                ].map((v) => (
                  <option key={v} value={v}>
                    {t(v)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("primaryAction")}
              <select
                value={profile.primaryAction}
                onChange={(e) =>
                  setProfile({ ...profile, primaryAction: e.target.value })
                }
              >
                {["quote", "catalogue", "sample"].map((v) => (
                  <option key={v} value={v}>
                    {t(v)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {(["audiences", "buyerNeeds", "referenceUrls"] as const).map((k) => (
            <label key={k}>
              {t(k)}
              <textarea
                rows={k === "buyerNeeds" ? 4 : 3}
                value={profile[k].join("\n")}
                onChange={(e) =>
                  setProfile({ ...profile, [k]: e.target.value.split("\n") })
                }
              />
            </label>
          ))}
          {canEdit && (
            <button
              onClick={() => void save()}
              disabled={
                busy || !profile.audiences.some((v: string) => v.trim())
              }
            >
              {t("saveBuyerProfile")}
            </button>
          )}
        </fieldset>
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
        {saved && <p role="status">{t("saved")}</p>}
      </section>
      <section className="catalog-panel">
        <h2>{t("procurementCoverage")}</h2>
        <p>{t("coverageHint")}</p>
        {coverage && (
          <>
            <div className="studio-coverage">
              <strong className="b2b-coverage">{coverage.coverage}%</strong>
              <progress
                max={100}
                value={coverage.coverage}
                aria-label={t("procurementCoverage")}
              />
            </div>
            <p>
              {t(
                coverage.canPublish ? "procurementReady" : "procurementMissing",
              )}
            </p>
            <div className="catalog-actions">
              <Link to="/facts">{t("facts")}</Link>
              <Link to="/products">{t("products")}</Link>
            </div>
            {gapSaved && <p role="status">{gapSaved}</p>}
            <ul className="b2b-gap-list">
              {coverage.gaps.map((g: Row, i: number) => {
                const gapKey = `${g.type}:${g.subjectId ?? "org"}`;
                const open = fillingGap === gapKey;
                return (
                  <li key={i}>
                    <span
                      className={
                        "catalog-badge " +
                        (g.severity === "required" ? "blocked" : "draft")
                      }
                    >
                      {t(g.severity)}
                    </span>
                    <strong>{t(g.type)}</strong>
                    <small>
                      {g.subjectId
                        ? (products.find((p) => p.id === g.subjectId)?.name ??
                          t("products"))
                        : t("organizationFact")}
                    </small>
                    {canEdit && (
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => {
                          setFillingGap(open ? null : gapKey);
                          setGapValue("");
                          setGapQuote("");
                          setGapSaved("");
                        }}
                      >
                        {t("quickFillFact")}
                      </button>
                    )}
                    {open && canEdit && (
                      <div className="gap-quick-form">
                        <label>
                          {t("factValueLabel")}
                          <input
                            maxLength={1200}
                            value={gapValue}
                            onChange={(e) => setGapValue(e.target.value)}
                          />
                        </label>
                        <label>
                          {t("factQuoteLabel")}
                          <input
                            maxLength={1200}
                            value={gapQuote}
                            onChange={(e) => setGapQuote(e.target.value)}
                          />
                        </label>
                        <button
                          type="button"
                          disabled={
                            busy || !gapValue.trim() || !gapQuote.trim()
                          }
                          onClick={() => {
                            setBusy(true);
                            setError("");
                            void api("/facts", "POST", {
                              subjectType: g.subjectId
                                ? "product"
                                : "organization",
                              ...(g.subjectId
                                ? { subjectId: g.subjectId }
                                : {}),
                              type: g.type,
                              value: gapValue.trim(),
                              source: {
                                kind: "manual",
                                quote: gapQuote.trim(),
                                label: "Buyer readiness quick fill",
                              },
                            })
                              .then(() => {
                                setFillingGap(null);
                                setGapValue("");
                                setGapQuote("");
                                setGapSaved(t("gapFilled"));
                                reloadCoverage();
                              })
                              .catch((e) =>
                                setError(
                                  t(
                                    e instanceof ApiError
                                      ? e.code
                                      : "failedGeneric",
                                  ),
                                ),
                              )
                              .finally(() => setBusy(false));
                          }}
                        >
                          {t("saveCandidateFact")}
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <h3>{t("pageBriefs")}</h3>
            {coverage.pageBriefs.map((b: Row) => (
              <details key={b.nodeKey}>
                <summary>
                  {site.plan.nodes.find((n: Row) => n.key === b.nodeKey)
                    ?.title ?? b.nodeKey}
                </summary>
                <ul>
                  {b.questions.map((q: string) => (
                    <li key={q}>{q}</li>
                  ))}
                </ul>
                <p>{b.sections.map((s: string) => t(s)).join(" · ")}</p>
              </details>
            ))}
          </>
        )}
      </section>
    </div>
  );
}
export function SiteQuality({
  site,
  locale,
  canEdit,
  canApprove,
  consent,
  runs,
  onRun,
}: {
  site: Row;
  locale: Locale;
  canEdit: boolean;
  canApprove: boolean;
  consent: boolean;
  runs: Row[];
  onRun: (step: string, instructions: string) => Promise<void>;
}) {
  const t = st(locale),
    [instructions, setInstructions] = useState(""),
    [selectedReport, setSelectedReport] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const reviews = runs.filter((r) => r.step === "review"),
    latest = reviews.find((r) => r.status === "succeeded"),
    refinement = runs.find((r) => r.step === "refine"),
    active = runs.some(
      (r) =>
        r.active && ["content", "rewrite", "refine", "review"].includes(r.step),
    );
  async function start(step: string) {
    setBusy(true);
    setError("");
    try {
      await onRun(step, instructions);
    } catch (e) {
      setError(t(e instanceof ApiError ? e.code : "failedGeneric"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="catalog-panel mac-form-card mac-quality-card">
      <header className="mac-form-card-head">
        <div>
          <h2>{t("siteQuality")}</h2>
          <p>{t("siteQualityHint")}</p>
        </div>
      </header>
      <div className="mac-form-card-body mac-quality-body">
        <label className="mac-quality-field">
          <span>{t("refineInstructions")}</span>
          <textarea
            rows={4}
            placeholder={
              locale === "zh"
                ? "例如：检查手机端首屏排版、突出 OEM 定制能力与询盘入口"
                : "e.g. check mobile hero legibility and highlight OEM inquiry entry"
            }
            value={instructions}
            maxLength={1000}
            onChange={(e) => setInstructions(e.target.value)}
            disabled={!canEdit || busy}
          />
        </label>
        <div className="catalog-actions mac-quality-actions">
          <button
            className="gs-btn gs-btn-primary"
            disabled={
              !canEdit || !consent || !site.planConfirmed || busy || active
            }
            onClick={() => void start("review")}
          >
            {t("reviewSite")}
          </button>
          <button
            className="gs-btn secondary"
            disabled={!canEdit || !consent || !latest || busy || active}
            onClick={() => void start("refine")}
          >
            {t("refineSite")}
          </button>
          <Link className="gs-btn" to={"/sites/" + site.id + "/publishing"}>
            {t("buildPublish")}
          </Link>
        </div>
      </div>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      {refinement && (
        <div className="notice" role="status">
          <strong>
            {t("refine")} · {t(refinement.status)}
          </strong>
          <p>
            {t("refineProgress")}:{" "}
            {
              refinement.steps.filter((u: Row) => u.status === "succeeded")
                .length
            }
            /{refinement.steps.length}
          </p>
          {refinement.errorCode && <p>{t(refinement.errorCode)}</p>}
        </div>
      )}
      {reviews.length > 0 && (
        <label>
          {locale === "zh" ? "审查记录" : "Review history"}
          <select
            aria-label={locale === "zh" ? "审查记录" : "Review history"}
            value={
              (reviews.find((r) => r.id === selectedReport) ?? reviews[0]).id
            }
            onChange={(e) => setSelectedReport(e.target.value)}
          >
            {reviews.map((r) => (
              <option key={r.id} value={r.id}>
                {new Date(r.createdAt).toLocaleString(locale)} · {t(r.status)}
              </option>
            ))}
          </select>
        </label>
      )}
      {!reviews.length ? (
        <div className="mac-empty-card is-compact">
          <p>{t("noQualityReview")}</p>
        </div>
      ) : (
        reviews
          .filter(
            (r) =>
              r.id ===
              (reviews.find((x) => x.id === selectedReport) ?? reviews[0])?.id,
          )
          .map((r) => (
            <article className="b2b-review" key={r.id}>
              <h3>
                {new Date(r.createdAt).toLocaleString()} · {t(r.status)}
              </h3>
              {r.qualityAcceptedAt ? (
                <p role="status">{t("qualityAccepted")}</p>
              ) : (
                r.status === "succeeded" &&
                canApprove && (
                  <button
                    disabled={busy}
                    onClick={() => {
                      setBusy(true);
                      setError("");
                      void api(
                        "/agent-runs/" + r.id + "/accept-review",
                        "POST",
                        {},
                      )
                        .then(() => {
                          r.qualityAcceptedAt = new Date().toISOString();
                        })
                        .catch((e) =>
                          setError(
                            t(e instanceof ApiError ? e.code : "failedGeneric"),
                          ),
                        )
                        .finally(() => setBusy(false));
                    }}
                  >
                    {t("acceptQuality")}
                  </button>
                )
              )}
              {r.errorCode && <p role="alert">{t(r.errorCode)}</p>}
              {r.steps.map((u: Row, i: number) => (
                <details key={u.key} open={r.id === latest?.id && i === 0}>
                  <summary>
                    {site.plan.nodes.find((n: Row) => n.key === u.key)?.title ??
                      u.key}{" "}
                    · {t(u.status)}
                  </summary>
                  {u.output && (
                    <>
                      <p>
                        {u.output.reviewMode === "structural"
                          ? t("structuralReviewSummary")
                          : u.output.summary}
                      </p>
                      {u.output.reviewMode === "structural" && (
                        <p className="notice">{t("structuralReview")}</p>
                      )}
                      {u.output.requiresHumanVisualReview && (
                        <p className="notice">{t("humanVisualReview")}</p>
                      )}
                      <ul>
                        {u.output.findings?.map((f: Row, i: number) => (
                          <li key={i}>
                            <strong>{t(f.severity)}</strong> ·{" "}
                            {u.output.reviewMode === "structural"
                              ? t("structuralFinding_" + f.code)
                              : f.recommendation}
                          </li>
                        ))}
                      </ul>
                      <div className="b2b-screen-grid">
                        {u.output.screenshots?.map((s: Row) => (
                          <a
                            key={s.width}
                            href={s.url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <span>{s.width}px</span>
                            <img
                              src={s.url}
                              alt={t("reviewScreenshot") + " " + s.width + "px"}
                              loading="lazy"
                            />
                          </a>
                        ))}
                      </div>
                      <ul>
                        {u.output.metrics?.map((m: Row) => (
                          <li key={m.width}>
                            {m.width}px ·{" "}
                            {t(m.overflow ? "overflowDetected" : "noOverflow")}{" "}
                            · {t("brokenImages")}: {m.brokenImages}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </details>
              ))}
            </article>
          ))
      )}
    </section>
  );
}
