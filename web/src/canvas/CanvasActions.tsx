import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, FileUp, Sparkles, X } from "lucide-react";
import { api, ApiError } from "../api";
import type { FactRef } from "./draft";

export type Suggestion = {
  id: string;
  status: "queued" | "running" | "succeeded" | "failed" | "paused";
  pageId: string;
  baseSiteRevision: number;
  basePageRevision: number;
  target: string;
  result?: { text: string; refs: FactRef[] };
  errorCode?: string;
};
export type SuggestionContext = {
  siteId: string;
  siteRevision: number;
  pageId: string;
  pageRevision: number;
  blocked: boolean;
};
type Intent = "concise" | "buyer-value" | "qualification" | "custom";
const presets: readonly [Intent, string, string][] = [
  ["concise", "更精炼", "Make it concise"],
  ["buyer-value", "突出采购价值", "Focus on buyer value"],
  ["qualification", "补选型引导", "Help buyers choose"],
];

function aiError(error: unknown, zh: boolean) {
  const code =
    typeof error === "string"
      ? error
      : error instanceof ApiError
        ? error.code
        : "";
  if (code === "REVISION_CONFLICT" || code === "SOURCE_CHANGED")
    return zh
      ? "页面或资料已变化，请重新生成。"
      : "The page or source changed. Generate a new suggestion.";
  if (code === "QUOTA_EXCEEDED")
    return zh
      ? "本期 AI 额度不足。"
      : "There is not enough AI allowance this period.";
  if (code === "AI_UNCONFIGURED")
    return zh
      ? "当前未开通 AI 服务，仍可手动编辑。"
      : "AI is not configured. You can still edit manually.";
  if (code === "AI_VISION_REQUIRED")
    return zh
      ? "未启用图片识读，文件可先入库。"
      : "Image reading is off. The file can still go into your library.";
  if (code === "AI_USAGE_PAUSED" || code === "AI_USAGE_UNKNOWN")
    return zh
      ? "AI 任务已暂停，未完成的建议不会应用。"
      : "The AI task is paused; no suggestion has been applied.";
  if (code === "DOCUMENT_NO_TEXT")
    return zh
      ? "PDF 没有可提取文字；本期不识别扫描件。"
      : "No extractable text. Scanned PDFs are not supported.";
  if (code === "STEP_BUSY")
    return zh
      ? "已有建议正在处理，请稍后重试。"
      : "A suggestion is already in progress. Try again later.";
  return zh
    ? "未能完成 AI 任务。原稿未改动。"
    : "The AI task did not finish. The original is unchanged.";
}

export function SuggestionEditor({
  context,
  target,
  zh,
  apply,
  initialText = "",
}: {
  context: SuggestionContext;
  target: string;
  zh: boolean;
  apply: (text: string) => void;
  initialText?: string;
}) {
  const [intent, setIntent] = useState<Intent>(
    initialText ? "custom" : "concise",
  );
  const [text, setText] = useState(initialText);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState<Suggestion>();
  const [message, setMessage] = useState("");
  const retry = useRef<{ fingerprint: string; id: string }>();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const inProgress =
    busy || job?.status === "queued" || job?.status === "running";
  const matching =
    job?.pageId === context.pageId &&
    job.target === target &&
    job.basePageRevision === context.pageRevision &&
    job.baseSiteRevision === context.siteRevision;
  useEffect(() => {
    if (!job || !["queued", "running"].includes(job.status)) return;
    let live = true;
    const tick = setTimeout(() => {
      void api<Suggestion>(`/canvas-suggestions/${job.id}`)
        .then((next) => {
          if (live) setJob(next);
        })
        .catch((error: unknown) => {
          if (!live) return;
          setJob({ ...job, status: "failed" });
          setMessage(aiError(error, zh));
        });
    }, 1800);
    return () => {
      live = false;
      clearTimeout(tick);
    };
  }, [job, zh]);

  async function queue() {
    if (
      context.blocked ||
      inProgress ||
      !consent ||
      (intent === "custom" && !text.trim())
    )
      return;
    setBusy(true);
    setMessage("");
    setJob(undefined);
    const payload = {
      pageId: context.pageId,
      expectedSiteRevision: context.siteRevision,
      expectedPageRevision: context.pageRevision,
      target,
      intent,
      ...(text.trim() ? { instructions: text.trim() } : {}),
      consent: true,
    };
    const fingerprint = JSON.stringify(payload);
    if (retry.current?.fingerprint !== fingerprint)
      retry.current = { fingerprint, id: crypto.randomUUID() };
    try {
      const next = await api<Suggestion>(
        `/sites/${context.siteId}/canvas-suggestions`,
        "POST",
        payload,
        { "Idempotency-Key": retry.current.id },
      );
      retry.current = undefined;
      if (mounted.current) setJob(next);
    } catch (error) {
      if (mounted.current) setMessage(aiError(error, zh));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <div className="gs-suggestion">
      <div
        className="gs-suggestion-presets"
        aria-label={zh ? "外贸改写方向" : "Trade copy options"}
      >
        {presets.map(([id, cn, en]) => (
          <button
            type="button"
            aria-pressed={intent === id}
            key={id}
            onClick={() => setIntent(id)}
          >
            {zh ? cn : en}
          </button>
        ))}
      </div>
      <label>
        {zh ? "一句话修改要求（可选）" : "One-line instruction (optional)"}
        <input
          value={text}
          maxLength={400}
          onChange={(e) => {
            setText(e.target.value);
            if (e.target.value.trim()) setIntent("custom");
            else if (intent === "custom") setIntent("concise");
          }}
        />
      </label>
      <label className="gs-suggestion-consent">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
        />
        {zh
          ? "同意发送所选文案及已确认依据，生成改写建议（计入 AI 额度）"
          : "Send the selected copy and its approved evidence for a suggestion (uses AI allowance)"}
      </label>
      {context.blocked && (
        <p>
          {zh
            ? "先保存当前草稿，再生成基于该版本的建议。"
            : "Save the current draft before requesting a revision-bound suggestion."}
        </p>
      )}
      <button
        type="button"
        disabled={
          context.blocked ||
          inProgress ||
          !consent ||
          (intent === "custom" && !text.trim())
        }
        onClick={() => void queue()}
      >
        <Sparkles size={14} aria-hidden="true" />
        {inProgress
          ? zh
            ? "正在生成候选…"
            : "Preparing a suggestion…"
          : zh
            ? "生成候选"
            : "Suggest copy"}
      </button>
      {(message || job?.status === "failed" || job?.status === "paused") && (
        <p role="alert">{message || aiError(job?.errorCode, zh)}</p>
      )}
      {job?.status === "succeeded" && (
        <div className="gs-suggestion-result">
          {matching && job.result && !context.blocked ? (
            <>
              <p>{job.result.text}</p>
              <button type="button" onClick={() => apply(job.result!.text)}>
                {zh ? "应用候选到草稿" : "Apply suggestion to draft"}
              </button>
            </>
          ) : (
            <p>{aiError("SOURCE_CHANGED", zh)}</p>
          )}
        </div>
      )}
    </div>
  );
}

type Extraction = {
  id: string;
  status: "queued" | "running" | "complete" | "failed";
  errorCode?: string;
  resultIds?: string[];
};
type Capability = { pdf: boolean; image: boolean };
const types = ["application/pdf", "image/png", "image/jpeg", "image/webp"];
const maxBytes = 10 * 1024 * 1024;

export function ActionCapsule({
  zh,
  onCommand,
  onUpload,
}: {
  zh: boolean;
  onCommand: (text: string) => void;
  onUpload: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [file, setFile] = useState<File>();
  const [capability, setCapability] = useState<Capability>();
  const [consent, setConsent] = useState(false);
  const [assetId, setAssetId] = useState<string>();
  const [run, setRun] = useState<Extraction>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const attempt = useRef("");
  const uploadCall = useRef(false);
  const blocked = busy || run?.status === "queued" || run?.status === "running";

  useEffect(() => {
    if (!expanded) return;
    let live = true;
    void api<Capability>("/facts/extraction-capabilities")
      .then((value) => {
        if (live) setCapability(value);
      })
      .catch(() => {
        if (live) setCapability({ pdf: false, image: false });
      });
    return () => {
      live = false;
    };
  }, [expanded]);
  useEffect(() => {
    if (!run || !["queued", "running"].includes(run.status)) return;
    let live = true;
    const timer = setTimeout(() => {
      void api<Extraction>(`/facts/extractions/${run.id}`)
        .then((row) => {
          if (live) setRun(row);
        })
        .catch((error: unknown) => {
          if (!live) return;
          setRun({ ...run, status: "failed" });
          setMessage(aiError(error, zh));
        });
    }, 2000);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [run, zh]);
  function accept(next?: File) {
    if (blocked || !next) return;
    setExpanded(true);
    setMessage("");
    setFile(undefined);
    setRun(undefined);
    setAssetId(undefined);
    setConsent(false);
    attempt.current = "";
    if (!types.includes(next.type) || !next.size || next.size > maxBytes) {
      setMessage(
        zh
          ? "请选择不超过 10 MB 的 PDF、JPG、PNG 或 WebP。"
          : "Choose a PDF, JPG, PNG or WebP file up to 10 MB.",
      );
      return;
    }
    setFile(next);
  }
  const pdf = file?.type === "application/pdf";
  const canExtract = pdf ? capability?.pdf : capability?.image;
  async function send() {
    if (!file || uploadCall.current) return;
    uploadCall.current = true;
    setBusy(true);
    setMessage("");
    try {
      let id = assetId;
      if (!id) {
        const form = new FormData();
        form.set("kind", pdf ? "document" : "image");
        form.set("file", file);
        id = (await api<{ id: string }>("/assets", "POST", form)).id;
        setAssetId(id);
        onUpload();
      }
      if (consent && canExtract) {
        attempt.current ||= crypto.randomUUID();
        setRun(
          await api<Extraction>(
            `/assets/${id}/canvas-extraction`,
            "POST",
            { consent: true },
            { "Idempotency-Key": attempt.current },
          ),
        );
      }
    } catch (error) {
      setMessage(aiError(error, zh));
    } finally {
      uploadCall.current = false;
      setBusy(false);
    }
  }

  return (
    <aside
      className="decision-capsule"
      aria-label={zh ? "画布助手" : "Canvas assistant"}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        accept(e.dataTransfer.files[0]);
      }}
    >
      {expanded && (
        <div className="decision-capsule-panel">
          <header>
            <strong>
              {zh ? "给画布一个指令" : "Give the canvas an instruction"}
            </strong>
            <button
              className="decision-icon"
              type="button"
              aria-label={zh ? "收起助手" : "Collapse assistant"}
              onClick={() => setExpanded(false)}
            >
              <X size={15} aria-hidden="true" />
            </button>
          </header>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (instruction.trim()) {
                onCommand(instruction.trim());
                setInstruction("");
              }
            }}
          >
            <input
              aria-label={zh ? "画布指令" : "Canvas instruction"}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              maxLength={400}
              placeholder={
                zh
                  ? "例如：让首屏更精炼 / 打开买家体检"
                  : "E.g. Tighten the headline / Open buyer checkup"
              }
            />
            <button type="submit" disabled={!instruction.trim()}>
              {zh ? "执行" : "Go"}
            </button>
          </form>
          {file && (
            <div className="decision-capsule-file">
              <p>{file.name}</p>
              {canExtract ? (
                <label>
                  <input
                    type="checkbox"
                    checked={consent}
                    disabled={blocked}
                    onChange={(e) => setConsent(e.target.checked)}
                  />
                  {zh
                    ? `同意 AI 提取${pdf ? "可读取文字" : "图片识读"}，结果仅作待核对资料`
                    : `Allow AI to ${pdf ? "read the PDF text" : "read this image"} and suggest facts for review`}
                </label>
              ) : (
                <p>
                  {zh
                    ? "暂无提取能力，可先只上传。"
                    : "Extraction is unavailable; upload only."}
                </p>
              )}
              <button
                type="button"
                onClick={() => void send()}
                disabled={
                  blocked ||
                  Boolean(
                    assetId &&
                      (!consent || !canExtract || run?.status === "complete"),
                  )
                }
              >
                {consent && canExtract
                  ? zh
                    ? "上传并提取候选"
                    : "Upload & extract candidates"
                  : zh
                    ? "仅上传"
                    : "Upload only"}
              </button>
            </div>
          )}
          {message ? (
            <p role="alert">{message}</p>
          ) : run?.status === "failed" ? (
            <p role="alert">{aiError(run.errorCode, zh)}</p>
          ) : run?.status === "complete" ? (
            <p role="status">
              {zh
                ? `已提取 ${run.resultIds?.length ?? 0} 条待确认资料，未自动写入页面。`
                : `${run.resultIds?.length ?? 0} candidate facts ready; the page was not changed.`}{" "}
              <Link to="/facts?status=candidate">{zh ? "查看" : "Review"}</Link>
            </p>
          ) : blocked ? (
            <p role="status">{zh ? "正在处理资料…" : "Processing the file…"}</p>
          ) : assetId ? (
            <p role="status">
              {zh ? "已保存到资料库。" : "Saved to the asset library."}
            </p>
          ) : null}
        </div>
      )}
      <div className="decision-capsule-bar">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <Sparkles size={16} aria-hidden="true" />
          {zh ? "画布助手" : "Canvas assistant"}
          <ChevronDown size={14} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label={zh ? "上传 PDF 或图片" : "Upload PDF or image"}
          disabled={blocked}
          onClick={() => picker.current?.click()}
        >
          <FileUp size={16} aria-hidden="true" />
        </button>
        <input
          type="file"
          hidden
          ref={picker}
          accept={types.join(",")}
          onChange={(e) => {
            accept(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
    </aside>
  );
}
