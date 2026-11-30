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
  ["research", ["帮我安排网站页面", "Plan my website pages"]],
  ["design", ["生成两套首页设计", "Generate two homepage designs"]],
  ["content", ["生成网站内容", "Generate website content"]],
  ["review", ["检查网站问题", "Check my website"]],
  ["refine", ["按检查结果修改", "Make changes from the checks"]],
  ["interview", ["列出需要补充的资料", "List information to add"]],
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
      zh: "让客户来询价",
      en: "Get more inquiries",
      prompt: zh
        ? "希望吸引海外批发商和进口商询价。请把产品、联系入口和买家常问的问题讲清楚，规格、交期等以已核对资料为准。"
        : "Help overseas wholesalers and importers request a quote. Make products, contact options, and common buyer questions clear. Use checked information for specifications and delivery times.",
    },
    {
      id: "brand" as const,
      icon: Award,
      zh: "让客户信任我",
      en: "Build customer trust",
      prompt: zh
        ? "希望客户更容易信任我们的品牌。请把公司介绍、产品特色和已有资料讲清楚，版面简洁，不编造认证、客户或案例。"
        : "Help customers trust our brand. Clearly present our company, product strengths, and available information with a simple layout. Do not invent certifications, customers, or case studies.",
    },
    {
      id: "showcase" as const,
      icon: LayoutGrid,
      zh: "把产品展示清楚",
      en: "Show products clearly",
      prompt: zh
        ? "希望客户快速找到合适的产品。请按产品系列展示图片、规格和用途，并清楚地提供询价入口。"
        : "Help customers find the right product. Show product groups, images, specifications, and uses, with a clear way to request a quote.",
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
          ? "选择你要做的事，AI 会根据已有产品和公司资料帮你处理。生成后仍需要你检查。"
          : "Choose what you need. AI uses your products and company information to help. Check the results before using them."}
      </p>

      <div className="gs-copilot-bubble">
        {zh
          ? "你更想让网站帮你做什么？"
          : "What should your website help with?"}
      </div>
      <div
        className="gs-goal-grid"
        role="group"
        aria-label={zh ? "建站目标" : "Website goal"}
      >
        {goals.map(({ id, icon: Icon, zh: zLabel, en: eLabel, prompt }) => (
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
            <strong>{zh ? zLabel : eLabel}</strong>
          </button>
        ))}
      </div>

      {/* Brand Positioning Snapshot */}
      <details className="gs-positioning-box">
        <summary className="gs-positioning-head">
          <Sparkles size={13} aria-hidden="true" />
          <span>{zh ? "已填写的网站信息" : "Your website information"}</span>
        </summary>
        <div className="gs-positioning-tags">
          {(site.targetMarkets ?? []).slice(0, 3).map((m: string) => (
            <span key={m} className="gs-chip">
              {m}
            </span>
          ))}
          <span className="gs-chip">
            {site.productIds?.length ?? 0} {zh ? "款产品" : "products"}
          </span>
          {site.language && (
            <span className="gs-chip">{site.language.toUpperCase()}</span>
          )}
        </div>
        {site.businessBrief && (
          <p className="gs-positioning-brief">{site.businessBrief}</p>
        )}
      </details>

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
            {zh ? "要帮你做什么" : "What would you like help with?"}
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
              {zh ? "补充说明（可选）" : "Extra instructions (optional)"}
            </span>
            <textarea
              rows={3}
              maxLength={1000}
              value={instructions}
              disabled={busy}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder={
                zh
                  ? "例如：主要卖给欧洲批发商，首页多展示产品图片…"
                  : "For example: We sell to European wholesalers. Show more product images on the homepage…"
              }
            />
          </label>
          {blocked && (
            <p className="gs-copilot-warn">
              {zh
                ? "请先确认网站要有哪些页面，再做这一步。"
                : "Confirm which pages your website needs before this step."}
            </p>
          )}
          <label className="gs-copilot-consent">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              disabled={busy}
            />
            <span>
              {zh
                ? "同意本次将所选资料交给 AI 处理，并使用 AI 额度"
                : "Send selected information to the configured AI service and use AI credits"}
            </span>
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
              {zh ? "最近的处理记录" : "Recent activity"}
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
