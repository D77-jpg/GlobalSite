import { useMemo, useState } from "react";
import { useAgentRuns } from "../sites/shared";
import { translationProgress, translationLabel } from "./locale-translation";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Check,
  Loader2,
  Map as MapIcon,
  Rocket,
  Search,
  ShieldCheck,
  Wrench,
  Zap,
} from "lucide-react";
import { api, ApiError } from "../api";
import type { Locale } from "../i18n";
import { siteMessages } from "../sites-i18n";
import { useSpatialShell } from "./SpatialShellContext";

type Role = "admin" | "editor" | "viewer";

type RunRow = {
  id: string;
  step: string;
  steps?: { status: string }[];
  status: string;
  createdAt?: string;
  completedAt?: string;
  errorCode?: string | null;
};

const STEP_LABELS: Record<string, [string, string]> = {
  research: ["规划网站结构", "Plan site structure"],
  design: ["生成视觉与样稿方向", "Design direction"],
  content: ["生成页面内容", "Generate page content"],
  review: ["视觉与质量审查", "Quality review"],
  refine: ["单页定向精修", "Refine page"],
  rewrite: ["整页内容重写", "Rewrite page"],
};

const STATUS_LABELS: Record<
  string,
  { zh: string; en: string; tone: "is-teal" | "is-amber" | "is-danger" | "" }
> = {
  paused: { zh: "已暂停", en: "Paused", tone: "is-amber" },
  queued: { zh: "待处理", en: "Queued", tone: "is-amber" },
  running: { zh: "进行中", en: "Running", tone: "is-amber" },
  succeeded: { zh: "已完成", en: "Completed", tone: "is-teal" },
  failed: { zh: "未完成", en: "Failed", tone: "is-danger" },
  cancelled: { zh: "已取消", en: "Cancelled", tone: "" },
};

export function SpatialRunsModal({
  locale,
  role,
}: {
  locale: Locale;
  role: Role;
}) {
  const zh = locale === "zh";
  const { currentSiteId, currentSite, sites, closeDrawer, openModal } =
    useSpatialShell();

  const siteId = currentSiteId || sites[0]?.id || "";
  const feed = useAgentRuns(siteId);
  const runs: RunRow[] = feed.data?.items ?? [];
  const loading = !!siteId && !feed.data && !feed.error;
  const [filter, setFilter] = useState<"all" | "queued" | "running" | "done" | "paused">("all");
  const [search, setSearch] = useState("");
  const [step, setStep] = useState("research");
  const [instructions, setInstructions] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const counts = useMemo(() => {
    let queued = 0;
    let running = 0;
    let done = 0;
    for (const r of runs) {
      if (r.status === "queued") queued += 1;
      else if (r.status === "running") running += 1;
      else if (r.status !== "paused") done += 1;
    }
    return { all: runs.length, queued, running, done, paused: runs.filter(r=>r.status==="paused").length };
  }, [runs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return runs.filter((r) => {
      if (filter === "paused" && r.status !== "paused") return false;
      if (filter === "queued" && r.status !== "queued") return false;
      if (filter === "running" && r.status !== "running") return false;
      if (filter === "done" && ["queued","running","paused"].includes(r.status))
        return false;
      if (q) {
        const label = r.step === "translate" ? translationLabel[zh ? 0 : 1] : STEP_LABELS[r.step]?.[zh ? 0 : 1] ?? r.step;
        if (!`${label} ${r.step} ${r.status}`.toLowerCase().includes(q))
          return false;
      }
      return true;
    });
  }, [runs, filter, search, zh]);

  async function handleRun(e: React.FormEvent) {
    e.preventDefault();
    if (!siteId || !consent || busy || role === "viewer") return;
    setBusy(true);
    setNotice(null);
    try {
      await api(
        `/sites/${siteId}/agent-runs`,
        "POST",
        {
          step,
          consent: true,
          ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
        },
        { "Idempotency-Key": crypto.randomUUID() },
      );
      setInstructions("");
      setConsent(false);
      setNotice({
        kind: "ok",
        text: zh ? "任务已加入执行队列。" : "Task queued.",
      });
      feed.reload();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setNotice({
        kind: "err",
        text:
          siteMessages[code as keyof typeof siteMessages]?.[zh ? 0 : 1] ??
          (zh ? "无法发起任务，请检查站点状态或 AI 配置。" : "Could not start task."),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sn-runs-grid">
      {/* Left: Workflows & Runs List (matching 09) */}
      <div className="sn-drawer-col">
        <div className="sn-settings-group-title">
          <span>{zh ? "任务与工作流" : "Workflows & Runs"}</span>
          <span className="sn-field-meta">({counts.all})</span>
        </div>

        <div className="sn-seg" role="group">
          {(
            [
              ["all", zh ? `全部 ${counts.all}` : `All ${counts.all}`],
              ["queued", zh ? `待处理 ${counts.queued}` : `Queued ${counts.queued}`],
              ["running", zh ? `进行中 ${counts.running}` : `Running ${counts.running}`],
              ...(counts.paused ? [["paused", zh ? `已暂停 ${counts.paused}` : `Paused ${counts.paused}`] as const] : []),
              ["done", zh ? `已结束 ${counts.done}` : `Done ${counts.done}`],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              className={filter === k ? "is-active" : ""}
              onClick={() => setFilter(k)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="sn-input-icon-wrap">
          <Search size={13} aria-hidden="true" />
          <input
            type="search"
            className="sn-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={zh ? "搜索任务…" : "Search runs…"}
          />
        </div>

        {loading ? (
          <div className="sn-empty-state" role="status">
            <Loader2 size={18} className="sp-spin" />
            <p>{zh ? "正在读取执行记录…" : "Loading runs…"}</p>
          </div>
        ) : !filtered.length ? (
          <div className="sn-empty-state is-glow">
            <span className="sn-empty-icon is-hero">
              <Activity size={24} />
            </span>
            <h3>{zh ? "还没有执行任务" : "No runs yet"}</h3>
            <p>
              {zh
                ? "站点的规划、页面生成与质量审查记录将实时汇总于此。"
                : "Site planning, content generation, and review runs appear here."}
            </p>
            {siteId && (
              <Link
                to={`/sites/${siteId}/spatial`}
                className="sn-btn is-sm"
                onClick={closeDrawer}
              >
                <span>{zh ? "返回全景画布" : "Back to Canvas"}</span>
                <ArrowRight size={13} aria-hidden="true" />
              </Link>
            )}
          </div>
        ) : (
          <div className="sn-settings-group">
            {filtered.map((r) => {
              const stMeta = STATUS_LABELS[r.status] ?? {
                zh: r.status,
                en: r.status,
                tone: "" as const,
              };
              return (
                <div key={r.id} className="sn-list-card">
                  <div className="sn-list-card-copy">
                    <strong>{r.step === "translate" ? translationLabel[zh ? 0 : 1] : STEP_LABELS[r.step]?.[zh ? 0 : 1] ?? r.step}</strong>
                    <small>
                      {r.step === "translate" && translationProgress(r) + " · "}
                      {r.createdAt
                        ? new Date(r.createdAt).toLocaleString(zh ? "zh-CN" : "en-US")
                        : "—"}
                    </small>
                  </div>
                  <span className={"sn-badge " + stMeta.tone}>
                    {r.status === "running" ? (
                      <Loader2 size={10} className="sp-spin" />
                    ) : r.status === "succeeded" ? (
                      <Check size={10} />
                    ) : null}
                    {zh ? stMeta.zh : stMeta.en}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Single-Step Execution Control (matching 09) */}
      <div className="sn-drawer-col is-right">
        <div className="sn-settings-title">
          <h3>{zh ? "单步任务控制" : "Single-Step Control"}</h3>
          <p>
            {currentSite?.name
              ? zh
                ? `当前站点：${currentSite.name}`
                : `Active site: ${currentSite.name}`
              : zh
                ? "请先选择一个站点"
                : "Select a site first"}
          </p>
        </div>

        <form className="sn-settings-group" onSubmit={(e) => void handleRun(e)}>
          <label className="sn-field">
            <span className="sn-label">{zh ? "任务类型" : "Step"}</span>
            <select
              className="sn-select"
              value={step}
              disabled={role === "viewer" || busy || !siteId}
              onChange={(e) => setStep(e.target.value)}
            >
              {Object.entries(STEP_LABELS).map(([k, [cn, en]]) => (
                <option key={k} value={k}>
                  {zh ? cn : en}
                </option>
              ))}
            </select>
          </label>

          <label className="sn-field">
            <span className="sn-label">{zh ? "补充要求" : "Instructions"}</span>
            <textarea
              className="sn-textarea"
              rows={3}
              value={instructions}
              disabled={role === "viewer" || busy || !siteId}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder={
                zh
                  ? "例如：优先优化移动端产品页询价路径"
                  : "e.g. Prioritize mobile inquiry conversion on product pages"
              }
            />
          </label>

          <label className="sn-switch-row">
            <span className="sn-switch">
              <input
                type="checkbox"
                checked={consent}
                disabled={role === "viewer" || busy || !siteId}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span className="sn-switch-track" />
            </span>
            <span className="sn-switch-copy">
              <strong>
                {zh
                  ? "同意本次使用组织 AI 配置并计入用量"
                  : "Confirm AI usage against organization quota"}
              </strong>
              <small>
                {zh
                  ? "生成结果将保留为待审核草稿，不会自动发布。"
                  : "Results stay as draft pages and never auto-publish."}
              </small>
            </span>
          </label>

          {notice && (
            <div
              className={"sn-notice " + (notice.kind === "ok" ? "is-ok" : "is-err")}
              role="status"
            >
              {notice.text}
            </div>
          )}

          <button
            type="submit"
            className="sn-btn is-primary is-full"
            disabled={role === "viewer" || busy || !consent || !siteId}
          >
            <Zap size={14} aria-hidden="true" />
            <span>{busy ? (zh ? "提交中…" : "Starting…") : zh ? "开始执行" : "Run Step"}</span>
          </button>
        </form>

        {siteId && (
          <div>
            <p className="sn-section-label">{zh ? "在工作区继续" : "Continue in Workspace"}</p>
            <div className="sn-quick-grid-2">
              <Link
                to={`/sites/${siteId}?tab=planning`}
                className="sn-quick-row"
                onClick={closeDrawer}
              >
                <MapIcon size={13} aria-hidden="true" />
                <span>{zh ? "规划站点" : "Plan"}</span>
                <ArrowUpRight size={12} aria-hidden="true" />
              </Link>
              <Link
                to={`/sites/${siteId}/cockpit`}
                className="sn-quick-row"
                onClick={closeDrawer}
              >
                <Wrench size={13} aria-hidden="true" />
                <span>{zh ? "内容审核" : "Review"}</span>
                <ArrowUpRight size={12} aria-hidden="true" />
              </Link>
              <Link
                to={`/sites/${siteId}?tab=quality`}
                className="sn-quick-row"
                onClick={closeDrawer}
              >
                <ShieldCheck size={13} aria-hidden="true" />
                <span>{zh ? "质量审查" : "Quality"}</span>
                <ArrowUpRight size={12} aria-hidden="true" />
              </Link>
              <button
                type="button"
                className="sn-quick-row"
                onClick={() => {
                  closeDrawer();
                  openModal("publish");
                }}
              >
                <Rocket size={13} aria-hidden="true" />
                <span>{zh ? "构建与发布" : "Publish"}</span>
                <ArrowUpRight size={12} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
