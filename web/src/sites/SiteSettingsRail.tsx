import { Link } from "react-router-dom";
import { ArrowRight, Monitor, Rocket, ScanSearch } from "lucide-react";
import type { Locale } from "../i18n";
import { publishingMessages } from "../publishing-i18n";
import { Badge, type Row, type T } from "./shared";

/**
 * Right-hand summary for the site settings screen. It only restates state the
 * parent already loaded (site, pages, sources, readiness) so the form never
 * hides how far the website has actually come, and gives one honest next step.
 */
export function SiteSettingsRail({
  site,
  pages,
  facts,
  readiness,
  locale,
  t,
  onTab,
}: {
  site: Row;
  pages: Row[];
  facts: Row[];
  readiness?: Row | null;
  locale: Locale;
  t: T;
  onTab: (tab: string) => void;
}) {
  const zh = locale === "zh",
    text = (a: string, b: string) => (zh ? a : b);
  const issueLabel = (code: string) => {
    const pub = publishingMessages[code as keyof typeof publishingMessages];
    if (pub) return pub[zh ? 0 : 1];
    return t(code);
  };
  const planned = site.plan?.nodes?.length ?? 0;
  const drafted = pages.filter((p: Row) =>
    site.plan?.nodes?.some((n: Row) => n.key === p.nodeKey),
  ).length;
  const approved = pages.filter((p: Row) => p.status === "approved").length;
  const candidates = facts.filter((f: Row) => f.status === "candidate").length;
  const confirmed = facts.filter((f: Row) => f.status === "confirmed").length;
  const siteIssues: Row[] = readiness?.issues ?? [];
  const pageIssues: Row[] = (readiness?.pages ?? []).flatMap(
    (p: Row) => p.issues ?? [],
  );
  const allIssueCodes = Array.from(
    new Set(
      [...siteIssues, ...pageIssues]
        .map((issue: Row) => String(issue.code ?? ""))
        .filter(Boolean),
    ),
  );
  const blockingCount = siteIssues.length + pageIssues.length;
  const isReady = Boolean(readiness?.ready) && !site.demoOnly;
  return (
    <div className="mac-rail-stack">
      <section className="mac-rail-card">
        <header className="mac-rail-head">
          <span className="mac-rail-eyebrow">
            {text("站点概况", "Site overview")}
          </span>
          <Badge status={site.status} t={t} />
        </header>
        <h2 className="mac-rail-title">{site.name}</h2>
        <p className="mac-rail-sub">
          {(site.targetMarkets ?? []).join(", ")} ·{" "}
          {String(site.language ?? "en").toUpperCase()}
        </p>
        <dl className="mac-rail-metrics">
          <div>
            <dt>{t("products")}</dt>
            <dd>{site.productIds?.length ?? 0}</dd>
          </div>
          <div>
            <dt>{t("pages")}</dt>
            <dd>
              {drafted}
              <span>/{planned || "—"}</span>
            </dd>
          </div>
          <div>
            <dt>{t("approved")}</dt>
            <dd>{approved}</dd>
          </div>
          <div>
            <dt>{text("已确认资料", "Confirmed facts")}</dt>
            <dd>{confirmed}</dd>
          </div>
        </dl>
        {(site.demoMode || site.demoOnly) && (
          <p className="mac-rail-tag is-warn">
            {site.demoOnly
              ? text("隔离演示站，不能发布", "Isolated demo, cannot publish")
              : text("演示模式：含候选事实", "Demo mode: cites candidate facts")}
          </p>
        )}
      </section>

      <section className="mac-rail-card">
        <header className="mac-rail-head">
          <span className="mac-rail-eyebrow">
            <ScanSearch size={12} aria-hidden="true" />
            {t("readiness")}
          </span>
          <span
            className={
              "mac-rail-state " + (isReady ? "is-ok" : "is-warn")
            }
          >
            {isReady ? t("ready") : t("notReady")}
          </span>
        </header>
        {!readiness ? (
          <p className="mac-rail-note" role="status">
            {t("loading")}
          </p>
        ) : site.demoOnly ? (
          <p className="mac-rail-note">
            {text(
              "隔离演示站仅供预览体验，不能构建或发布上线。",
              "This isolated demo site is for preview only and cannot be built or published.",
            )}
          </p>
        ) : !isReady ? (
          <>
            <p className="mac-rail-note">
              {blockingCount > 0
                ? text(
                    `还有 ${allIssueCodes.length} 类（共 ${blockingCount} 项）阻断检查，处理完才能构建发布。`,
                    `${blockingCount} blocking checks across ${allIssueCodes.length} categories remain before publishing.`,
                  )
                : text(
                    "仍有页面未完成审批或检查，处理完才能构建发布。",
                    "Some pages still need review or approval before publishing.",
                  )}
            </p>
            {allIssueCodes.length > 0 && (
              <ul className="mac-rail-issues">
                {allIssueCodes.slice(0, 4).map((code) => (
                  <li key={code}>{issueLabel(code)}</li>
                ))}
              </ul>
            )}
            {allIssueCodes.length > 4 && (
              <p className="mac-rail-note">
                {text(
                  `另有 ${allIssueCodes.length - 4} 类`,
                  `${allIssueCodes.length - 4} more`,
                )}
              </p>
            )}
          </>
        ) : (
          <p className="mac-rail-note is-ok">
            {text(
              "检查已通过，可以构建并发布。",
              "All checks pass. This site can be built and published.",
            )}
          </p>
        )}
        {candidates > 0 && (
          <Link className="mac-rail-link" to="/facts?status=candidate">
            {text(`${candidates} 条资料待确认`, `${candidates} facts need confirming`)}
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
        )}
      </section>

      <section className="mac-rail-card is-next">
        <header className="mac-rail-head">
          <span className="mac-rail-eyebrow">
            {text("下一步", "Next step")}
          </span>
        </header>
        <p className="mac-rail-note">
          {text(
            "设置只是底料。返回建站向导，按当前进度继续出方案、生成页面并审批。",
            "Settings are only the raw material. Go back to the site guide and continue with the plan, pages and approvals.",
          )}
        </p>
        <button
          type="button"
          className="gs-btn gs-btn-primary mac-rail-cta"
          onClick={() => onTab("guide")}
        >
          {text("回到建站向导", "Back to the site guide")}
          <ArrowRight size={14} aria-hidden="true" />
        </button>
        <div className="mac-rail-links">
          <Link to={"/sites/" + site.id + "/canvas"}>
            <Monitor size={13} aria-hidden="true" />
            {text("画布", "Canvas")}
          </Link>
          <Link to={"/sites/" + site.id + "/publishing"}>
            <Rocket size={13} aria-hidden="true" />
            {text("发布上线", "Publishing")}
          </Link>
          <Link to={"/sites/" + site.id + "/preview"}>
            {t("previewSite")}
          </Link>
        </div>
      </section>
    </div>
  );
}
