import { useState } from "react";
import {
  Activity,
  ArrowUp,
  Award,
  Check,
  LayoutGrid,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import type { Locale } from "./i18n";
import { st } from "./sites-i18n";
import { Badge } from "./ui/primitives";

type Row = Record<string, any>;

const STEP_OPTIONS: Array<[string, [string, string]]> = [
  ["research", ["规划网站页面", "Plan website pages"]],
  ["design", ["生成两套首页设计", "Generate two homepage designs"]],
  ["content", ["生成网站内容", "Generate website content"]],
  ["review", ["检查页面问题", "Check page issues"]],
  ["refine", ["按检查结果修改", "Revise from the checks"]],
  ["interview", ["列出待补充资料", "List information to add"]],
];

export function SiteCopilot({
  site,
  pages,
  runs,
  locale,
  canEdit,
  busy,
  onQueue,
  onNavigateTab,
}: {
  site: Row;
  pages?: Row[];
  runs?: Row[];
  locale: Locale;
  canEdit: boolean;
  busy: boolean;
  onQueue: (step: string, instructions?: string) => Promise<void>;
  onNavigateTab: (tab: string) => void;
}) {
  const zh = locale === "zh";
  const t = st(locale);
  const activeRun = (runs ?? []).find((r) => r.active);
  const pageList = pages ?? [];

  const recommendedStep = !site.planConfirmed
    ? "research"
    : site.templateId === "adaptive" && !site.designDirection
      ? "design"
      : !pageList.some((page) =>
            site.plan?.nodes.some((node: Row) => node.key === page.nodeKey),
          )
        ? "content"
        : "review";

  const [chosenStep, setChosenStep] = useState<{
    siteId: string;
    step: string;
  }>();
  const step =
    chosenStep && chosenStep.siteId === site.id
      ? chosenStep.step
      : recommendedStep;
  const [goal, setGoal] = useState<"inquiries" | "brand" | "showcase">(
    "inquiries",
  );
  const [instructions, setInstructions] = useState("");
  const [consent, setConsent] = useState(false);
  const selectedAction =
    STEP_OPTIONS.find(([key]) => key === step)?.[1][zh ? 0 : 1] ??
    (zh ? "开始处理" : "Start");

  const goals = [
    {
      id: "inquiries" as const,
      icon: TrendingUp,
      zh: "获取询盘",
      en: "Win inquiries",
      detailZh: "突出产品、规格和询价入口。",
      detailEn: "Put products, specifications, and the inquiry path where buyers look.",
      prompt: zh
        ? "面向海外批发商和进口商。请把产品、联系入口和买家常问的问题写清楚；规格与交期只使用已核对资料。"
        : "Write for overseas wholesalers and importers. Make products, contact options, and common buyer questions clear. Use checked information for specifications and lead times.",
    },
    {
      id: "brand" as const,
      icon: Award,
      zh: "建立信任",
      en: "Establish trust",
      detailZh: "用已核对的资料说明你是谁。",
      detailEn: "Explain who you are with checked company and product information.",
      prompt: zh
        ? "请用已有公司介绍和产品资料说明品牌，版面保持清楚。不要编造认证、客户或案例。"
        : "Present the brand from existing company and product information, with a clear layout. Do not invent certifications, customers, or case studies.",
    },
    {
      id: "showcase" as const,
      icon: LayoutGrid,
      zh: "展示产品",
      en: "Present products",
      detailZh: "按系列展示图片、规格和用途。",
      detailEn: "Show images, specifications, and uses by product group.",
      prompt: zh
        ? "请按产品系列展示图片、规格和用途，并提供明确的询价入口。"
        : "Show product groups with images, specifications, and uses, and give buyers a clear way to request a quote.",
    },
  ];

  const needsPlan = ["design", "content", "review", "refine"].includes(step);
  const blocked = needsPlan && !site.planConfirmed;

  return (
    <aside
      className="gs-copilot-rail"
      aria-label={zh ? "建站助手" : "Website assistant"}
    >
      <div className="gs-copilot-agent-head">
        <span className="gs-copilot-mark" aria-hidden="true">
          <Sparkles size={16} />
        </span>
        <div className="gs-copilot-agent-meta">
          <h2>{zh ? "建站助手" : "Website assistant"}</h2>
          <small>{site.name}</small>
        </div>
        {activeRun && (
          <Badge
            tone={
              activeRun.status === "paused"
                ? "warn"
                : activeRun.status === "failed"
                  ? "danger"
                  : "info"
            }
          >
            {t(activeRun.status)}
          </Badge>
        )}
      </div>

      <p className="gs-copilot-intro">
        {zh
          ? "根据已有产品和公司资料处理。生成结果需要检查后才能使用。"
          : "Uses the products and company information already on file. Check the result before you use it."}
      </p>

      <div className="gs-copilot-facts" aria-label={zh ? "当前资料" : "Current information"}>
        <div className="gs-positioning-tags">
          {(site.targetMarkets ?? []).slice(0, 3).map((m: string) => (
            <span key={m} className="gs-chip">
              {m}
            </span>
          ))}
          <span className="gs-chip">
            {site.productIds?.length ?? 0} {zh ? "个产品" : "products"}
          </span>
          {site.language && (
            <span className="gs-chip">{site.language.toUpperCase()}</span>
          )}
        </div>
        {site.businessBrief && (
          <p className="gs-positioning-brief">{site.businessBrief}</p>
        )}
      </div>

      <div
        className="gs-goal-grid"
        role="group"
        aria-label={zh ? "优先目标" : "Priority"}
      >
        {goals.map(
          ({
            id,
            icon: Icon,
            zh: zLabel,
            en: eLabel,
            detailZh,
            detailEn,
            prompt,
          }) => (
            <button
              key={id}
              type="button"
              className="gs-goal-tile"
              aria-pressed={goal === id}
              onClick={() => {
                setGoal(id);
                setInstructions(prompt);
              }}
            >
              <Icon size={15} aria-hidden="true" />
              <span className="gs-goal-copy">
                <strong>{zh ? zLabel : eLabel}</strong>
                <span>{zh ? detailZh : detailEn}</span>
              </span>
              {goal === id && (
                <Check size={14} className="gs-goal-check" aria-hidden="true" />
              )}
            </button>
          ),
        )}
      </div>

      {/* Direct AI Mission Composer */}
      {canEdit && (
        <form
          className="gs-copilot-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (busy || !consent || blocked) return;
            void onQueue(step, instructions.trim() || undefined).then(() => {
              setInstructions("");
              setConsent(false);
            });
          }}
        >
          <label>
            {zh ? "本次任务" : "This task"}
            <select
              value={step}
              onChange={(e) =>
                setChosenStep({ siteId: site.id, step: e.target.value })
              }
              disabled={busy}
            >
              {STEP_OPTIONS.map(([k, labels]) => (
                <option key={k} value={k}>
                  {labels[zh ? 0 : 1]}
                </option>
              ))}
            </select>
          </label>
          <label className="gs-copilot-brief-label">
            <span>
              {zh ? "补充说明（可选）" : "Additional direction (optional)"}
            </span>
            <textarea
              rows={3}
              maxLength={1000}
              value={instructions}
              disabled={busy}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder={
                zh
                  ? "例如：面向欧洲批发商，首页突出产品图片。"
                  : "For example: sell to European wholesalers and lead the homepage with product images."
              }
            />
          </label>
          {blocked && (
            <p className="gs-copilot-warn">
              {zh
                ? "请先确认页面结构，再做这一步。"
                : "Confirm the page structure before this step."}
            </p>
          )}
          <label className="gs-copilot-consent">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              disabled={busy}
            />
            <span>{t("consent")}</span>
          </label>
          <button
            type="submit"
            className="gs-btn gs-btn-primary gs-btn-lg"
            disabled={busy || !consent || blocked}
          >
            <Sparkles size={14} aria-hidden="true" />
            <span>
              {busy ? (zh ? "正在提交…" : "Submitting…") : selectedAction}
            </span>
            <ArrowUp size={14} aria-hidden="true" />
          </button>
        </form>
      )}

      {/* Compact Recent Runs */}
      {(runs ?? []).length > 0 && (
        <div className="gs-stack-sm">
          <div className="gs-row-between">
            <small className="muted">
              <Activity size={12} aria-hidden="true" />
              {zh ? "最近任务" : "Recent tasks"}
            </small>
            <button
              type="button"
              className="gs-btn gs-btn-sm gs-btn-ghost"
              onClick={() => onNavigateTab("runs")}
            >
              {zh ? "全部" : "All"}
            </button>
          </div>
          <div className="gs-copilot-runs">
            {(runs ?? []).slice(0, 3).map((r) => {
              const done = (r.steps ?? []).filter(
                (s: Row) => s.status === "succeeded",
              ).length;
              const total = (r.steps ?? []).length;
              const tone =
                r.status === "succeeded"
                  ? "ok"
                  : r.status === "failed"
                    ? "danger"
                    : r.status === "paused"
                      ? "warn"
                      : "info";
              return (
                <div key={r.id} className="gs-copilot-run-item">
                  <span>
                    {r.status === "succeeded" && (
                      <Check size={12} aria-hidden="true" />
                    )}{" "}
                    {t(r.step === "rewrite" ? "rewriteStep" : r.step)}
                    {total > 0 ? ` (${done}/${total})` : ""}
                  </span>
                  <Badge tone={tone}>{t(r.status)}</Badge>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </aside>
  );
}
