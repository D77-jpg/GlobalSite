import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Download,
  Inbox,
  RefreshCw,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { api } from "../api";
import type { Locale } from "../i18n";
import { useSpatialShell } from "./SpatialShellContext";

type Role = "admin" | "editor" | "viewer";

type SiteOption = { id: string; name: string };

type InquiryItem = {
  id: string;
  siteId: string;
  status: string;
  receivedAt: string;
  message: string;
  productName?: string;
  notes?: string;
  spamScore?: number;
  aiSummary?: string;
  aiIntent?: string;
  contact: {
    name: string;
    email?: string;
    company?: string;
    phone?: string;
    country?: string;
  };
};

type InquirySummary = {
  nonDuplicate: number;
  responseRate: number;
  byStatus?: Record<string, number>;
};

const STATUS_META: Record<
  string,
  { zh: string; en: string; tone: "is-teal" | "is-amber" | "is-indigo" | "is-danger" | "" }
> = {
  new: { zh: "新询盘", en: "New", tone: "is-teal" },
  following: { zh: "跟进中", en: "Following", tone: "is-amber" },
  resolved: { zh: "已处理", en: "Resolved", tone: "is-indigo" },
  spam: { zh: "垃圾拦截", en: "Spam", tone: "is-danger" },
};

function fmtTime(iso: string, zh: boolean): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "";
  return new Date(ts).toLocaleString(zh ? "zh-CN" : "en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function SpatialInquiriesView({
  locale,
  role,
}: {
  locale: Locale;
  role: Role;
}) {
  const zh = locale === "zh";
  const [params] = useSearchParams();
  const { currentSiteId, openModal, selectSite } = useSpatialShell();

  const [sites, setSites] = useState<SiteOption[]>([]);
  const [siteCursor, setSiteCursor] = useState({ cursor: "", attempt: 0 });
  const [siteNextCursor, setSiteNextCursor] = useState<string | null>(null);
  const [siteLoadState, setSiteLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [siteId, setSiteId] = useState(params.get("siteId") ?? "");
  const [status, setStatus] = useState("");
  const [searchText, setSearchText] = useState("");
  const [includeDuplicates, setIncludeDuplicates] = useState(false);
  const [showDetail, setShowDetail] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [summary, setSummary] = useState<InquirySummary | null>(null);
  const [items, setItems] = useState<InquiryItem[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notesDraft, setNotesDraft] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let alive = true;
    const q = new URLSearchParams({ limit: "100" });
    if (siteCursor.cursor) q.set("cursor", siteCursor.cursor);
    setSiteLoadState("loading");
    void api<{ items?: SiteOption[]; nextCursor?: string | null }>(
      "/sites?" + q.toString(),
    )
      .then((res) => {
        if (!alive) return;
        const incoming = res.items ?? [];
        setSites((prev) => {
          const merged = new Map(prev.map((s) => [s.id, s]));
          for (const s of incoming) merged.set(s.id, s);
          return [...merged.values()];
        });
        setSiteNextCursor(
          res.nextCursor && res.nextCursor !== siteCursor.cursor
            ? res.nextCursor
            : null,
        );
        setSiteLoadState("ready");
      })
      .catch(() => {
        if (alive) setSiteLoadState("error");
      });
    return () => {
      alive = false;
    };
  }, [siteCursor]);

  const queryString = useMemo(() => {
    const q = new URLSearchParams();
    if (siteId) q.set("siteId", siteId);
    if (status) q.set("status", status);
    q.set("includeDuplicates", String(includeDuplicates));
    return q.toString();
  }, [siteId, status, includeDuplicates]);

  const loadData = useCallback(() => {
    let alive = true;
    setLoading(true);
    setError(false);
    const sumQ = siteId ? `?siteId=${encodeURIComponent(siteId)}` : "";
    void Promise.all([
      api<InquirySummary>("/inquiries/summary" + sumQ).catch(() => null),
      api<{ items?: InquiryItem[] }>("/inquiries?" + queryString),
    ])
      .then(([sum, list]) => {
        if (!alive) return;
        setSummary(sum);
        const rows = list.items ?? [];
        setItems(rows);
        setSelectedId((prev) =>
          prev && rows.some((r) => r.id === prev) ? prev : (rows[0]?.id ?? ""),
        );
      })
      .catch(() => {
        if (alive) setError(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [siteId, queryString]);

  useEffect(() => loadData(), [loadData]);

  const visibleItems = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return items;
    return items.filter((r) =>
      `${r.contact?.name ?? ""} ${r.contact?.company ?? ""} ${r.contact?.email ?? ""} ${r.message ?? ""} ${r.productName ?? ""}`
        .toLowerCase()
        .includes(q),
    );
  }, [items, searchText]);

  const activeItem =
    visibleItems.find((r) => r.id === selectedId) ?? visibleItems[0] ?? null;

  useEffect(() => {
    if (!activeItem) setShowDetail(false);
    setNotesDraft(activeItem?.notes ?? "");
    setNotice("");
  }, [activeItem?.id, activeItem?.notes]);

  async function updateInquiry(patch: { status?: string; notes?: string }) {
    if (!activeItem || role === "viewer" || saving) return;
    setSaving(true);
    setNotice("");
    try {
      const updated = await api<InquiryItem>(
        `/inquiries/${activeItem.id}`,
        "PATCH",
        patch,
      );
      setItems((prev) =>
        prev.map((row) => (row.id === updated.id ? { ...row, ...updated } : row)),
      );
      setNotice(zh ? "已更新询盘状态" : "Inquiry updated");
      loadData();
    } catch {
      setNotice(zh ? "更新失败，请重试" : "Update failed");
    } finally {
      setSaving(false);
    }
  }

  const totalCount = summary?.nonDuplicate ?? 0;
  const newCount = summary?.byStatus?.new ?? 0;
  const followingCount = summary?.byStatus?.following ?? 0;
  const resolvedCount = summary?.byStatus?.resolved ?? 0;
  const spamCount = summary?.byStatus?.spam ?? 0;
  const responseRate = summary?.responseRate ?? 0;
  const pendingFollowUp = newCount + followingCount;

  const targetSiteForConfig = siteId || currentSiteId || sites[0]?.id || "";

  return (
    <div className="sn-page sn-inbox" data-detail={showDetail && !!activeItem}>
      <header className="sn-page-head">
        <div>
          <h1>{zh ? "客户询盘管理中心" : "Customer Inquiries"}</h1>
          <p className="sn-page-sub">
            {zh
              ? `共 ${totalCount} 条有效询盘 · ${pendingFollowUp} 条待跟进`
              : `${totalCount} valid inquiries · ${pendingFollowUp} awaiting follow-up`}
          </p>
        </div>
        <div className="sn-page-head-actions">
          {targetSiteForConfig && (
            <button
              type="button"
              className="sn-btn"
              onClick={() => {
                selectSite(targetSiteForConfig);
                openModal("settings", "inquiry");
              }}
            >
              <SlidersHorizontal size={13} aria-hidden="true" />
              <span>{zh ? "配置询盘表单" : "Inquiry Settings"}</span>
            </button>
          )}
          <a
            className="sn-btn"
            href={`/api/v1/inquiries/export?${queryString}`}
          >
            <Download size={13} aria-hidden="true" />
            <span>{zh ? "导出 CSV" : "Export CSV"}</span>
          </a>
        </div>
      </header>

      {/* 4 Glass KPI Cards (matching 04) */}
      <section className="sn-kpi-grid" aria-label={zh ? "询盘概览指标" : "KPIs"}>
        <div className="sn-kpi-card">
          <div className="sn-kpi-copy">
            <span className="sn-kpi-label">{zh ? "有效询盘" : "Valid Inquiries"}</span>
            <strong className="sn-kpi-value">{totalCount}</strong>
            <span className="sn-kpi-hint is-teal">
              {zh ? `新询盘 ${newCount} 条` : `${newCount} new`}
            </span>
          </div>
        </div>

        <div className="sn-kpi-card">
          <div className="sn-kpi-copy">
            <span className="sn-kpi-label">{zh ? "待跟进" : "Pending Follow-up"}</span>
            <strong className="sn-kpi-value">{pendingFollowUp}</strong>
            <span className="sn-kpi-hint is-amber">
              {zh ? "新询盘与跟进中合计" : "New + following"}
            </span>
          </div>
          <span className="sn-kpi-icon-box is-amber" aria-hidden="true">
            <AlertTriangle size={16} />
          </span>
        </div>

        <div className="sn-kpi-card">
          <div className="sn-kpi-copy">
            <span className="sn-kpi-label">{zh ? "跟进处理率" : "Response Rate"}</span>
            <strong className="sn-kpi-value">{responseRate}%</strong>
            <span className="sn-kpi-hint">
              {zh ? `已处理 ${resolvedCount} 条` : `${resolvedCount} resolved`}
            </span>
          </div>
          <svg viewBox="0 0 48 30" className="sn-arc-gauge" aria-hidden="true">
            <path
              d="M 6 26 A 18 18 0 0 1 42 26"
              fill="none"
              stroke="rgba(148,163,184,0.22)"
              strokeWidth="4.5"
              strokeLinecap="round"
            />
            <path
              d="M 6 26 A 18 18 0 0 1 42 26"
              fill="none"
              stroke="var(--sp-teal)"
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeDasharray="56.5"
              strokeDashoffset={56.5 * (1 - Math.min(100, responseRate) / 100)}
            />
          </svg>
        </div>

        <div className="sn-kpi-card">
          <div className="sn-kpi-copy">
            <span className="sn-kpi-label">{zh ? "垃圾拦截" : "Spam Blocked"}</span>
            <strong className="sn-kpi-value">{spamCount}</strong>
            <span className="sn-kpi-hint">
              {zh ? "Turnstile + AI 过滤" : "Turnstile + AI filter"}
            </span>
          </div>
          <span className="sn-kpi-icon-box" aria-hidden="true">
            <Shield size={16} />
          </span>
        </div>
      </section>

      {/* Single-Row Glass Filter Bar (matching 04) */}
      <div className="sn-filter-bar sn-inbox-filters" data-open={advancedOpen}>
        <select
          className="sn-select sn-filter-search"
          aria-label={zh ? "站点" : "Site"}
          value={siteId}
          onChange={(e) => setSiteId(e.target.value)}
        >
          <option value="">{zh ? "全部站点" : "All sites"}</option>
          {siteId && !sites.some((s) => s.id === siteId) && (
            <option value={siteId}>
              {zh ? "当前选定站点" : "Selected site"}
            </option>
          )}
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        {siteLoadState === "ready" && siteNextCursor && (
          <button
            type="button"
            className="sn-btn is-sm"
            onClick={() =>
              setSiteCursor((prev) => ({
                cursor: siteNextCursor,
                attempt: prev.attempt + 1,
              }))
            }
          >
            {zh ? "加载更多站点" : "Load more sites"}
          </button>
        )}
        {siteLoadState === "error" && (
          <>
            <span className="sn-filter-err" role="alert">
              {zh ? "未能加载这批站点。" : "Could not load this batch of sites."}
            </span>
            <button
              type="button"
              className="sn-btn is-sm"
              onClick={() =>
                setSiteCursor((prev) => ({
                  cursor: prev.cursor,
                  attempt: prev.attempt + 1,
                }))
              }
            >
              {zh ? "重新加载站点" : "Retry sites"}
            </button>
          </>
        )}

        <div className="sn-input-icon-wrap sn-filter-search">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            className="sn-input"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder={
              zh ? "搜索买家姓名、公司、留言…" : "Search buyer, company, message…"
            }
            aria-label={zh ? "搜索询盘" : "Search inquiries"}
          />
        </div>

        <div className="sn-seg" role="group" aria-label={zh ? "询盘状态" : "Status"}>
          {(
            [
              ["", zh ? `全部 (${totalCount})` : `All (${totalCount})`],
              ["new", zh ? `新询盘 (${newCount})` : `New (${newCount})`],
              ["following", zh ? `跟进中 (${followingCount})` : `Following (${followingCount})`],
              ["resolved", zh ? `已处理 (${resolvedCount})` : `Resolved (${resolvedCount})`],
              ["spam", zh ? `垃圾 (${spamCount})` : `Spam (${spamCount})`],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              className={status === val ? "is-active" : ""}
              onClick={() => setStatus(val)}
            >
              {label}
            </button>
          ))}
        </div>

        <span className="sn-filter-spacer" />

        <button
          type="button"
          className="sn-btn is-sm"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((v) => !v)}
        >
          <SlidersHorizontal size={12} aria-hidden="true" />
          <span>{(zh ? "筛选" : "Filters") + (status || includeDuplicates || siteId ? " •" : "")}</span>
        </button>
        <button
          type="button"
          className="sn-btn is-sm"
          onClick={() => loadData()}
        >
          <RefreshCw size={12} aria-hidden="true" />
          <span>{zh ? "刷新" : "Refresh"}</span>
        </button>
      </div>

      {advancedOpen && (
        <div className="sn-filter-bar">
          <label className="sn-switch-row">
            <span className="sn-switch">
              <input
                type="checkbox"
                checked={includeDuplicates}
                onChange={(e) => setIncludeDuplicates(e.target.checked)}
              />
              <span className="sn-switch-track" />
            </span>
            <span className="sn-switch-copy">
              <strong>{zh ? "显示重复提交记录" : "Include duplicate submissions"}</strong>
            </span>
          </label>
        </div>
      )}

      {error && (
        <div className="sn-notice is-err" role="alert">
          {zh ? "询盘数据加载失败，请点击刷新重试。" : "Failed to load inquiries."}
        </div>
      )}

      {/* Master-Detail Split Workspace (matching 04) */}
      <div className="sn-inquiries-split">
        <section
          className="sn-glass-panel"
          aria-label={zh ? "询盘收件箱" : "Inquiry inbox"}
        >
          {loading ? (
            <div className="sn-empty-state" role="status">
              <p>{zh ? "正在加载询盘…" : "Loading inquiries…"}</p>
            </div>
          ) : !visibleItems.length ? (
            <div className="sn-empty-state">
              <span className="sn-empty-icon" aria-hidden="true">
                <Inbox size={20} />
              </span>
              <h3>{zh ? "暂无询盘" : "No inquiries"}</h3>
              <p>
                {zh
                  ? "当前筛选条件下没有匹配的买家询盘。"
                  : "No buyer inquiries match the active filter."}
              </p>
            </div>
          ) : (
            <div className="sn-inquiry-list">
              {visibleItems.map((r) => {
                const meta = STATUS_META[r.status] ?? {
                  zh: r.status,
                  en: r.status,
                  tone: "" as const,
                };
                const active = activeItem?.id === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    className={"sn-inquiry-item" + (active ? " is-active" : "")}
                    onClick={() => { setSelectedId(r.id); setShowDetail(true); }}
                  >
                    <div className="sn-inquiry-item-head">
                      <strong>
                        {r.contact?.name || "—"}
                        {r.contact?.company ? ` · ${r.contact.company}` : ""}
                      </strong>
                      <span className={"sn-badge " + meta.tone}>
                        {zh ? meta.zh : meta.en}
                      </span>
                    </div>
                    <div className="sn-inquiry-item-sub">
                      <span>{r.productName || r.contact?.country || r.contact?.email || "—"}</span>
                      <time dateTime={r.receivedAt}>{fmtTime(r.receivedAt, zh)}</time>
                    </div>
                    <span className="sn-inquiry-item-msg">{r.message}</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <article
          className="sn-glass-panel"
          aria-label={zh ? "询盘详情" : "Inquiry detail"}
        >
          {activeItem ? (
            <>
              <button type="button" className="sn-btn sn-list-back" onClick={() => setShowDetail(false)}>
                {zh ? "返回收件箱" : "Back to inbox"}
              </button>
              <div className="sn-inquiry-detail-head">
                <div>
                  <h2>
                    {activeItem.contact?.name}
                    {activeItem.contact?.company
                      ? ` · ${activeItem.contact.company}`
                      : ""}
                  </h2>
                  <p className="sn-page-sub">
                    {[
                      activeItem.contact?.email,
                      activeItem.contact?.phone,
                      activeItem.contact?.country,
                      fmtTime(activeItem.receivedAt, zh),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <div className="sn-inquiry-detail-actions">
                  {role !== "viewer" && (
                    <>
                      <button
                        type="button"
                        className="sn-btn is-sm"
                        disabled={saving || activeItem.status === "following"}
                        onClick={() => void updateInquiry({ status: "following" })}
                      >
                        {zh ? "标为跟进中" : "Following"}
                      </button>
                      <button
                        type="button"
                        className="sn-btn is-sm"
                        disabled={saving || activeItem.status === "resolved"}
                        onClick={() => void updateInquiry({ status: "resolved" })}
                      >
                        <Check size={12} aria-hidden="true" />
                        <span>{zh ? "标为已处理" : "Resolve"}</span>
                      </button>
                    </>
                  )}
                  <Link
                    to={`/inquiries/${activeItem.id}`}
                    className="sn-btn is-sm is-primary"
                  >
                    <span>{zh ? "完整详情" : "Open detail"}</span>
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </Link>
                </div>
              </div>

              <div className="sn-inquiry-message-card">
                {activeItem.productName && (
                  <span className="sn-badge is-indigo">
                    {zh ? "关联产品：" : "Product: "}
                    {activeItem.productName}
                  </span>
                )}
                <p className="sn-inquiry-message-body">{activeItem.message}</p>
              </div>

              {(activeItem.aiSummary ||
                activeItem.aiIntent ||
                typeof activeItem.spamScore === "number") && (
                <div className="sn-inquiry-triage-bar">
                  <Sparkles size={14} aria-hidden="true" />
                  {activeItem.aiIntent && (
                    <span>
                      {zh ? "意向识别：" : "Intent: "}
                      <strong>{activeItem.aiIntent}</strong>
                    </span>
                  )}
                  {activeItem.aiSummary && <span>{activeItem.aiSummary}</span>}
                  {typeof activeItem.spamScore === "number" && (
                    <span className="sn-badge">
                      {zh
                        ? `垃圾评分 ${activeItem.spamScore}`
                        : `Spam score ${activeItem.spamScore}`}
                    </span>
                  )}
                </div>
              )}

              {role !== "viewer" && (
                <div className="sn-settings-group">
                  <label className="sn-field">
                    <span className="sn-label">{zh ? "跟进备注" : "Internal notes"}</span>
                    <textarea
                      className="sn-textarea"
                      rows={3}
                      value={notesDraft}
                      onChange={(e) => setNotesDraft(e.target.value)}
                      placeholder={
                        zh
                          ? "记录报价、交期确认或客户沟通进展…"
                          : "Add follow-up notes, quote status, or next steps…"
                      }
                    />
                  </label>
                  <div className="sn-page-head-actions">
                    <button
                      type="button"
                      className="sn-btn is-sm is-primary"
                      disabled={saving}
                      onClick={() => void updateInquiry({ notes: notesDraft })}
                    >
                      {saving
                        ? zh
                          ? "保存中…"
                          : "Saving…"
                        : zh
                          ? "保存备注"
                          : "Save notes"}
                    </button>
                    {notice && <span className="sn-field-meta">{notice}</span>}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="sn-empty-state">
              <span className="sn-empty-icon" aria-hidden="true">
                <Inbox size={22} />
              </span>
              <h3>{zh ? "尚未收到买家询盘" : "No buyer inquiries yet"}</h3>
              <p>
                {zh
                  ? "开启站点在线询盘并发布后，海外买家的留言、联系方式与附件将自动显示在这里。"
                  : "Once inquiries are enabled on a published site, buyer messages appear here automatically."}
              </p>
              {targetSiteForConfig && (
                <button
                  type="button"
                  className="sn-btn is-primary"
                  onClick={() => {
                    selectSite(targetSiteForConfig);
                    openModal("settings", "inquiry");
                  }}
                >
                  <SlidersHorizontal size={13} aria-hidden="true" />
                  <span>{zh ? "配置询盘表单" : "Configure Inquiry Form"}</span>
                </button>
              )}
            </div>
          )}
        </article>
      </div>
    </div>
  );
}
