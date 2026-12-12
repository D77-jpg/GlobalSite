import { useRef, useState } from "react";
import { Languages } from "lucide-react";
import { api, ApiError } from "../api";
import { useAgentRuns } from "../sites/shared";
import {
  translationProgress,
  translationRequest,
  translationStates,
  translationLabel,
  type TranslationRun,
} from "./locale-translation";

export function TranslateDrafts({
  site,
  role,
  zh,
  showRuns,
}: {
  site: {
    id: string;
    isLocaleClone?: boolean;
    status: string;
    demoOnly?: boolean;
    language?: string;
  };
  role: "admin" | "editor" | "viewer";
  zh: boolean;
  showRuns: () => void;
}) {
  const feed = useAgentRuns(site.id);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const key = useRef("");
  const index = zh ? 0 : 1;
  const runs: TranslationRun[] = feed.data?.items ?? [];
  const run = runs.find((r) => r.step === "translate" && r.siteId === site.id);
  const request = translationRequest(site, role, consent, run);
  const live = run && ["queued", "running"].includes(run.status);
  const resume = translationRequest(site, role, true, run)?.resume;
  const language = new Intl.DisplayNames([zh ? "zh-CN" : "en"], {
    type: "language",
  }).of(site.language ?? "en");

  async function start() {
    if (!request || busy || !feed.data) return;
    setBusy(true);
    setMessage("");
    key.current ||= crypto.randomUUID();
    try {
      const queued = await api<TranslationRun>(
        request.path,
        "POST",
        request.body,
        {
          "Idempotency-Key": key.current,
        },
      );
      key.current = "";
      feed.set({
        ...feed.data,
        items: [queued, ...runs.filter((r) => r.id !== queued.id)],
      });
      feed.reload();
      setConsent(false);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : "";
      setMessage(
        code === "NO_TRANSLATABLE_DRAFTS"
          ? zh
            ? "当前分站没有可翻译的草稿。"
            : "No drafts to translate."
          : zh
            ? "暂时无法启动翻译，请检查站点状态后重试。"
            : "Check the site status and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sn-translate" aria-label={translationLabel[index]}>
      <strong>
        {zh ? `当前分站 · ${language}` : `Current edition · ${language}`}
      </strong>
      {run && (
        <div className="sn-translate-state">
          <span role="status">
            {translationStates[run.status]?.[index]} {translationProgress(run)}
          </span>
          <button type="button" className="sn-btn is-sm" onClick={showRuns}>
            {zh ? "查看任务" : "View tasks"}
          </button>
        </div>
      )}
      {run?.status === "paused" && (
        <small>
          {run.errorCode === "AI_UNCONFIGURED"
            ? zh
              ? "请联系管理员启用 AI 服务。"
              : "Ask your administrator to enable AI."
            : zh
              ? "请检查 AI 用量后继续。"
              : "Check AI usage before resuming."}
        </small>
      )}
      {role !== "viewer" && !live && (
        <>
          <label>
            <input
              type="checkbox"
              checked={consent}
              disabled={busy || !feed.data}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <span>
              {zh
                ? `我同意使用 AI 翻译本分站的草稿并按用量付费。译文需人工审核。`
                : `I agree to usage-based charges for AI translation of this edition’s drafts. Review is required.`}
            </span>
          </label>
          <button
            type="button"
            className="sn-btn"
            disabled={!request || busy || !feed.data}
            onClick={() => void start()}
          >
            <Languages size={15} aria-hidden="true" />
            {resume
              ? zh
                ? "继续翻译剩余草稿"
                : "Resume translation"
              : translationLabel[index]}
          </button>
        </>
      )}
      {(message || !!feed.error) && (
        <span role="alert">
          {message || (zh ? "暂时无法读取任务状态。" : "Could not load tasks.")}
        </span>
      )}
    </section>
  );
}
