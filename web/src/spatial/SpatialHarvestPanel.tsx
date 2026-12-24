import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Globe2,
  Link2,
  Loader2,
  Radar,
  Search,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import { api, ApiError } from "../api";
import type { Locale } from "../i18n";

type HarvestMode = "shopify" | "web_search" | "direct_url";

export type HarvestJob = {
  id: string;
  status: "queued" | "running" | "complete" | "failed";
  sourceMode: HarvestMode;
  keywords: string;
  domains: string[];
  directUrls: string[];
  productId: string | null;
  limit: number;
  minWidth: number;
  exclusions: string;
  progress: number;
  stage:
    | "queued"
    | "probing"
    | "filtering"
    | "dedup"
    | "saving"
    | "complete"
    | "failed";
  stats: {
    scanned: number;
    blockedBlacklist: number;
    skippedQualityOrDup: number;
    saved: number;
    errors: number;
  };
  assetIds: string[];
  logs: string[];
  errorCode: string | null;
  createdAt: string;
};

const STAGE_ORDER = ["probing", "filtering", "dedup", "saving"] as const;

export function SpatialHarvestPanel({
  locale,
  products,
  onClose,
  onHarvestComplete,
}: {
  locale: Locale;
  products: Array<{ id: string; name: string }>;
  onClose: () => void;
  onHarvestComplete: () => void;
}) {
  const zh = locale === "zh";
  const [sourceMode, setSourceMode] = useState<HarvestMode>("shopify");
  const [domainsText, setDomainsText] = useState("");
  const [keywords, setKeywords] = useState("");
  const [directUrlsText, setDirectUrlsText] = useState("");
  const [exclusions, setExclusions] = useState("");
  const [productId, setProductId] = useState("");
  const [limit, setLimit] = useState(12);
  const [minWidth, setMinWidth] = useState(1000);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [activeJob, setActiveJob] = useState<HarvestJob | null>(null);
  const [history, setHistory] = useState<HarvestJob[]>([]);

  const loadHistory = useCallback(() => {
    void api<{ items?: HarvestJob[] }>("/assets/harvest-jobs?limit=8")
      .then((res) => {
        const list = res.items ?? [];
        setHistory(list);
        const running = list.find(
          (j) => j.status === "queued" || j.status === "running",
        );
        if (running) setActiveJob((prev) => prev ?? running);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    if (
      !activeJob ||
      activeJob.status === "complete" ||
      activeJob.status === "failed"
    ) {
      return;
    }
    let alive = true;
    const timer = window.setInterval(() => {
      void api<HarvestJob>(`/assets/harvest-jobs/${activeJob.id}`)
        .then((job) => {
          if (!alive) return;
          setActiveJob(job);
          if (job.status === "complete" || job.status === "failed") {
            loadHistory();
            if (job.status === "complete" && job.stats.saved > 0) {
              onHarvestComplete();
            }
          }
        })
        .catch(() => undefined);
    }, 1500);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [activeJob, loadHistory, onHarvestComplete]);

  async function handleStartHarvest(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg("");

    const domains = domainsText
      .split(/[\n,;，；\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const directUrls = directUrlsText
      .split(/[\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (sourceMode === "shopify" && domains.length === 0) {
      setErrorMsg(
        zh
          ? "请至少输入一个公开 Shopify 标杆站域名（例如 example-brand.com）。"
          : "Enter at least one public Shopify store domain.",
      );
      return;
    }
    if (sourceMode === "web_search" && !keywords.trim()) {
      setErrorMsg(
        zh ? "请输入产品英文或行业搜索关键词。" : "Enter search keywords.",
      );
      return;
    }
    if (sourceMode === "direct_url" && directUrls.length === 0) {
      setErrorMsg(
        zh
          ? "请每行粘贴一个公开高清图片或商品链接。"
          : "Paste at least one public image or product URL.",
      );
      return;
    }

    setSubmitting(true);
    try {
      const job = await api<HarvestJob>("/assets/harvest", "POST", {
        sourceMode,
        keywords: keywords.trim(),
        domains: sourceMode === "shopify" ? domains.slice(0, 8) : [],
        directUrls: sourceMode === "direct_url" ? directUrls.slice(0, 20) : [],
        ...(productId ? { productId } : {}),
        limit,
        minWidth,
        exclusions: exclusions.trim(),
      });
      setActiveJob(job);
      loadHistory();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setErrorMsg(
        code === "URL_UNSAFE"
          ? zh
            ? "仅支持公开 HTTPS/HTTP 域名，已拦截内网或非法地址。"
            : "Only public domains are allowed; private or invalid URLs are blocked."
          : zh
            ? "采图任务提交失败，请检查填写内容。"
            : "Could not start harvest job. Check your inputs.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const stageIdx = (stage: HarvestJob["stage"]) => {
    if (stage === "complete") return 4;
    if (stage === "failed") return -1;
    const idx = STAGE_ORDER.indexOf(stage as (typeof STAGE_ORDER)[number]);
    return idx === -1 ? 0 : idx;
  };

  const currentIdx = activeJob ? stageIdx(activeJob.stage) : -1;

  return (
    <section
      className="sn-harvest-panel"
      aria-label={zh ? "素材声呐采集工作台" : "Sonar Asset Harvester"}
    >
      <div className="sn-harvest-head">
        <div className="sn-harvest-title">
          <Radar size={15} aria-hidden="true" />
          <strong>
            {zh ? "多源素材声呐采集 · 四级画质与去重门禁" : "Multi-Source Sonar Harvester"}
          </strong>
          <span className="sn-harvest-pill-tag">
            {zh ? "入库后可一键 OEM 去标净化" : "Ready for 1-click OEM purify"}
          </span>
        </div>
        <button
          type="button"
          className="sn-btn is-sm is-ghost"
          onClick={onClose}
          aria-label={zh ? "关闭采集面板" : "Close harvester"}
        >
          <X size={13} aria-hidden="true" />
          <span>{zh ? "收起" : "Close"}</span>
        </button>
      </div>

      <div className="sn-harvest-mode-tabs" role="tablist">
        {(
          [
            ["shopify", Globe2, zh ? "标杆独立站 (Shopify)" : "Shopify Stores"],
            ["web_search", Search, zh ? "全网高清图搜索" : "Web HD Search"],
            ["direct_url", Link2, zh ? "粘贴图片/商品直链" : "Direct URLs"],
          ] as const
        ).map(([mode, Icon, label]) => (
          <button
            key={mode}
            type="button"
            role="tab"
            aria-selected={sourceMode === mode}
            className={
              "sn-harvest-tab" + (sourceMode === mode ? " is-active" : "")
            }
            onClick={() => {
              setSourceMode(mode);
              setErrorMsg("");
              if (mode === "direct_url" && minWidth > 800) setMinWidth(600);
              if (mode !== "direct_url" && minWidth < 1000) setMinWidth(1000);
            }}
          >
            <Icon size={13} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <form className="sn-harvest-form" onSubmit={(e) => void handleStartHarvest(e)}>
        <div className="sn-harvest-grid">
          {sourceMode === "shopify" && (
            <label className="sn-harvest-field is-wide">
              <span>
                {zh
                  ? "标杆站域名（每行或逗号分隔，自动读取 /products.json 高清原图）"
                  : "Benchmark Shopify domains (one per line or comma-separated)"}
              </span>
              <textarea
                rows={2}
                className="sn-input sn-harvest-textarea"
                value={domainsText}
                onChange={(e) => setDomainsText(e.target.value)}
                placeholder={
                  zh
                    ? "例如：americanbarbell.com, repfitness.com 或同行业任意 Shopify 标杆域名"
                    : "e.g., store-a.com, store-b.com"
                }
              />
            </label>
          )}

          {(sourceMode === "shopify" || sourceMode === "web_search") && (
            <label className="sn-harvest-field is-wide">
              <span>
                {sourceMode === "shopify"
                  ? zh
                    ? "筛选关键词（留空则采集全站热销，填词按全词命中优先排序）"
                    : "Filter keywords (optional; ranks exact matches first)"
                  : zh
                    ? "搜索关键词（支持多组词，逗号分隔，建议英文产品词）"
                    : "Search keywords (comma-separated)"}
              </span>
              <input
                type="text"
                className="sn-input"
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
                placeholder={
                  zh
                    ? "例如：cnc titanium manifold, stainless valve, luxury rigid box"
                    : "e.g., titanium cnc part, rigid gift box, industrial pump"
                }
              />
            </label>
          )}

          {sourceMode === "direct_url" && (
            <label className="sn-harvest-field is-wide">
              <span>
                {zh
                  ? "高清图片直链或 Shopify 商品页链接（每行一条，最多 20 条）"
                  : "Direct HD image URLs or Shopify product page URLs (one per line, max 20)"}
              </span>
              <textarea
                rows={3}
                className="sn-input sn-harvest-textarea"
                value={directUrlsText}
                onChange={(e) => setDirectUrlsText(e.target.value)}
                placeholder="https://cdn.example-brand.com/products/hero-01.jpg"
              />
            </label>
          )}

          <label className="sn-harvest-field">
            <span>{zh ? "黑名单排除词（命中即拦截）" : "Blacklist exclusions"}</span>
            <input
              type="text"
              className="sn-input"
              value={exclusions}
              onChange={(e) => setExclusions(e.target.value)}
              placeholder={
                zh
                  ? "如：used, cartoon, logo, banner"
                  : "e.g., used, cartoon, watermark"
              }
            />
          </label>

          <label className="sn-harvest-field">
            <span>{zh ? "自动关联到产品（可选）" : "Attach to product (optional)"}</span>
            <select
              className="sn-input"
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
            >
              <option value="">
                {zh ? "仅存入组织素材库" : "Media library only"}
              </option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>

          <label className="sn-harvest-field is-compact">
            <span>{zh ? "最低宽度 (px)" : "Min width (px)"}</span>
            <input
              type="number"
              min={600}
              max={2400}
              step={100}
              className="sn-input"
              value={minWidth}
              onChange={(e) => setMinWidth(Number(e.target.value) || 1000)}
            />
          </label>

          <label className="sn-harvest-field is-compact">
            <span>{zh ? "最多入库张数" : "Max images"}</span>
            <input
              type="number"
              min={1}
              max={30}
              className="sn-input"
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value) || 12)}
            />
          </label>
        </div>

        {errorMsg && (
          <div className="sn-harvest-error" role="alert">
            <ShieldAlert size={14} aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="sn-harvest-actions">
          <span className="sn-field-meta">
            {zh
              ? "四级门禁：≥18KB · 分辨率与比例校验 · MD5+dHash 相似图去重 · 入库自动标为 RAW 待去标"
              : "4-stage gate: >=18KB, resolution/aspect ratio, MD5+dHash dedup, tagged RAW for OEM purify"}
          </span>
          <button
            type="submit"
            className="sn-btn is-sm is-primary"
            disabled={submitting}
          >
            {submitting ? (
              <Loader2 size={13} className="sp-spin" aria-hidden="true" />
            ) : (
              <Sparkles size={13} aria-hidden="true" />
            )}
            <span>
              {submitting
                ? zh
                  ? "任务入队中…"
                  : "Queueing…"
                : zh
                  ? "启动声呐采图"
                  : "Start Sonar Harvest"}
            </span>
          </button>
        </div>
      </form>

      {activeJob && (
        <div className="sn-harvest-telemetry">
          <div className="sn-harvest-steps" aria-label={zh ? "采集四步状态" : "Harvest pipeline"}>
            {(
              [
                [0, zh ? "01 源站探测" : "01 Probe"],
                [1, zh ? "02 黑名单拦截" : "02 Blacklist"],
                [2, zh ? "03 画质/dHash去重" : "03 Quality & dHash"],
                [3, zh ? "04 入库待净化" : "04 Saved (RAW)"],
              ] as const
            ).map(([idx, label]) => {
              const done = activeJob.status === "complete" || currentIdx > idx;
              const active =
                activeJob.status === "running" && currentIdx === idx;
              return (
                <div
                  key={idx}
                  className={
                    "sn-harvest-step" +
                    (done ? " is-done" : active ? " is-active" : "")
                  }
                >
                  {done ? (
                    <CheckCircle2 size={12} aria-hidden="true" />
                  ) : active ? (
                    <Loader2 size={12} className="sp-spin" aria-hidden="true" />
                  ) : null}
                  <span>{label}</span>
                </div>
              );
            })}
          </div>

          <div className="sn-harvest-stats">
            <div className="sn-harvest-stat">
              <strong>{activeJob.stats.scanned}</strong>
              <span>{zh ? "已扫描" : "Scanned"}</span>
            </div>
            <div className="sn-harvest-stat">
              <strong>{activeJob.stats.blockedBlacklist}</strong>
              <span>{zh ? "黑名单拦截" : "Blocked"}</span>
            </div>
            <div className="sn-harvest-stat">
              <strong>{activeJob.stats.skippedQualityOrDup}</strong>
              <span>{zh ? "画质/去重筛除" : "Filtered / Dup"}</span>
            </div>
            <div className="sn-harvest-stat is-accent">
              <strong>{activeJob.stats.saved}</strong>
              <span>{zh ? "成功入库" : "Saved"}</span>
            </div>
          </div>

          {activeJob.logs.length > 0 && (
            <div className="sn-harvest-logs" role="log" aria-live="polite">
              {activeJob.logs.slice(-6).map((line, i) => (
                <div key={i} className="sn-harvest-log-line">
                  {line}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {history.length > 1 && (
        <div className="sn-harvest-history">
          <span className="sn-field-meta">
            {zh ? "最近采集记录：" : "Recent jobs:"}
          </span>
          <div className="sn-harvest-history-list">
            {history.slice(0, 4).map((job) => (
              <button
                key={job.id}
                type="button"
                className={
                  "sn-restage-pill" +
                  (activeJob?.id === job.id ? " is-active" : "")
                }
                onClick={() => setActiveJob(job)}
              >
                {job.sourceMode} · {job.stats.saved}
                {zh ? "张" : " img"} ({job.status})
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
