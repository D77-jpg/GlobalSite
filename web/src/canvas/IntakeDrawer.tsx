import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { X } from "lucide-react";
import { api, ApiError } from "../api";
import { errors } from "../i18n";

// S39a intake drawer: one entry for every existing intake channel. No new
// collection endpoints — uploads, imports, extractions and legacy reads all
// reuse their existing constrained routes and consent semantics.
type Capabilities = { pdf: boolean; image: boolean };
type Channel = "images" | "sheet" | "pdf" | "legacy";
type ChannelStatus = { state: "idle" | "busy" | "done" | "error"; note?: string };

const channels: ReadonlyArray<{ key: Channel; zh: string; en: string }> = [
  { key: "images", zh: "产品图片", en: "Product photos" },
  { key: "sheet", zh: "Excel 报价单", en: "Price sheet (Excel)" },
  { key: "pdf", zh: "产品资料 PDF", en: "Product PDF" },
  { key: "legacy", zh: "旧网站网址", en: "Legacy website URL" },
];

function errorMessage(error: unknown, zh: boolean) {
  const code = error instanceof ApiError ? error.code : "";
  return (
    errors[code]?.[zh ? 0 : 1] ??
    (zh ? "未完成，请重试。" : "This didn't finish. Try again.")
  );
}

export function IntakeDrawer({
  zh,
  open,
  onClose,
  onDone,
}: {
  zh: boolean;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [channel, setChannel] = useState<Channel>("images");
  const [capabilities, setCapabilities] = useState<Capabilities>();
  const [status, setStatus] = useState<Partial<Record<Channel, ChannelStatus>>>(
    {},
  );
  const [legacyUrl, setLegacyUrl] = useState("");
  const [legacyPages, setLegacyPages] = useState(5);
  const [pdfConsent, setPdfConsent] = useState(false);
  const [pdfAsset, setPdfAsset] = useState<{ id: string; name: string }>();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    void api<Capabilities>("/facts/extraction-capabilities")
      .then((value) => {
        if (live) setCapabilities(value);
      })
      .catch(() => {
        if (live) setCapabilities({ pdf: false, image: false });
      });
    return () => {
      live = false;
    };
  }, [open]);

  const setChannelStatus = (key: Channel, next: ChannelStatus) =>
    setStatus((prior) => ({ ...prior, [key]: next }));

  async function upload(file: File, kind: string) {
    const body = new FormData();
    body.append("file", file);
    body.append("kind", kind);
    return api<{ id: string }>("/assets", "POST", body);
  }

  async function submitImages(file: File | undefined) {
    if (!file) return;
    setChannelStatus("images", { state: "busy" });
    try {
      await upload(file, "image");
      setChannelStatus("images", {
        state: "done",
        note: zh ? "已存入资料库。" : "Saved to the library.",
      });
      onDone();
    } catch (error) {
      setChannelStatus("images", { state: "error", note: errorMessage(error, zh) });
    }
  }

  async function submitSheet(file: File | undefined) {
    if (!file) return;
    setChannelStatus("sheet", { state: "busy" });
    try {
      const body = new FormData();
      body.append("file", file);
      await api<{ id: string }>("/products/imports", "POST", body);
      setChannelStatus("sheet", {
        state: "done",
        note: zh
          ? "已创建导入预览，去确认映射后入库。"
          : "Import preview created; confirm the mapping to finish.",
      });
      onDone();
    } catch (error) {
      setChannelStatus("sheet", { state: "error", note: errorMessage(error, zh) });
    }
  }

  async function submitPdf(file: File | undefined) {
    if (!file) return;
    setChannelStatus("pdf", { state: "busy" });
    try {
      const asset = await upload(file, "document");
      setPdfAsset({ id: asset.id, name: file.name });
      if (!capabilities?.pdf) {
        setChannelStatus("pdf", {
          state: "done",
          note: zh
            ? "当前环境未开启 PDF 识别，文件已存入资料库。"
            : "PDF reading is off here; the file is in your library.",
        });
        onDone();
        return;
      }
      setChannelStatus("pdf", { state: "idle" });
    } catch (error) {
      setChannelStatus("pdf", { state: "error", note: errorMessage(error, zh) });
    }
  }

  async function extractPdf() {
    if (!pdfAsset) return;
    setChannelStatus("pdf", { state: "busy" });
    try {
      await api("/facts/extractions", "POST", {
        kind: "asset",
        id: pdfAsset.id,
        consent: true,
      });
      setChannelStatus("pdf", {
        state: "done",
        note: zh ? "已排队提取，稍后在资料库查看。" : "Extraction queued; check the library later.",
      });
      onDone();
    } catch (error) {
      setChannelStatus("pdf", { state: "error", note: errorMessage(error, zh) });
    }
  }

  async function submitLegacy() {
    if (!legacyUrl.trim()) return;
    setChannelStatus("legacy", { state: "busy" });
    try {
      await api("/website-reads", "POST", {
        url: legacyUrl.trim(),
        maxPages: legacyPages,
      });
      setChannelStatus("legacy", {
        state: "done",
        note: zh
          ? "已排队读取，稍后在资料库查看结果。"
          : "Read queued; check the library later.",
      });
      onDone();
    } catch (error) {
      setChannelStatus("legacy", { state: "error", note: errorMessage(error, zh) });
    }
  }

  const statusOf = (key: Channel) => status[key] ?? { state: "idle" as const };

  return (
    <dialog
      ref={dialogRef}
      className="decision-drawer decision-intake"
      aria-label={zh ? "倒料抽屉" : "Intake drawer"}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="decision-drawer-content">
        <header>
          <strong>{zh ? "倒料" : "Intake"}</strong>
          <button
            className="decision-icon"
            type="button"
            aria-label={zh ? "关闭倒料" : "Close intake"}
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <p>
          {zh
            ? "把手里的资料交进来；每一类都走原有确认流程。"
            : "Drop what you have; every type keeps its existing review flow."}
        </p>
        <div className="decision-intake-tabs" role="tablist">
          {channels.map((c) => (
            <button
              key={c.key}
              type="button"
              role="tab"
              aria-selected={channel === c.key}
              onClick={() => setChannel(c.key)}
            >
              {zh ? c.zh : c.en}
            </button>
          ))}
        </div>
        {channel === "images" && (
          <section>
            <p>
              {zh
                ? "产品图、实拍、示意图都可以；之后在画布里替换。"
                : "Product, studio or reference photos; swap them on the canvas later."}
            </p>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => void submitImages(e.target.files?.[0])}
            />
          </section>
        )}
        {channel === "sheet" && (
          <section>
            <p>
              {zh
                ? "上传后先预览映射，确认后才会入库。"
                : "Upload creates a preview; nothing is imported until you confirm the mapping."}
            </p>
            <input
              type="file"
              accept=".xlsx"
              onChange={(e) => void submitSheet(e.target.files?.[0])}
            />
          </section>
        )}
        {channel === "pdf" && (
          <section>
            <p>
              {zh
                ? "先入库，再按你的同意提取文字。"
                : "Stored first; text is extracted only with your consent."}
            </p>
            <input
              type="file"
              accept="application/pdf"
              onChange={(e) => void submitPdf(e.target.files?.[0])}
            />
            {pdfAsset && capabilities?.pdf && (
              <label className="decision-intake-consent">
                <input
                  type="checkbox"
                  checked={pdfConsent}
                  onChange={(e) => setPdfConsent(e.target.checked)}
                />
                {zh
                  ? "同意用 AI 提取这份 PDF 的文字（消耗额度）"
                  : "Consent to AI text extraction for this PDF (uses allowance)"}
              </label>
            )}
            {pdfAsset && capabilities?.pdf && (
              <button
                type="button"
                disabled={!pdfConsent || statusOf("pdf").state === "busy"}
                onClick={() => void extractPdf()}
              >
                {zh ? "发起提取" : "Extract text"}
              </button>
            )}
          </section>
        )}
        {channel === "legacy" && (
          <section>
            <p>
              {zh
                ? "读取旧站公开页面作参考；固定 IPv4、遵守 robots，不执行脚本。"
                : "Reads public pages of the old site as reference; pinned IPv4, robots respected, no scripts."}
            </p>
            <input
              type="url"
              value={legacyUrl}
              placeholder={zh ? "https://旧站地址" : "https://legacy-site"}
              onChange={(e) => setLegacyUrl(e.target.value)}
            />
            <label>
              {zh ? "最多读取页数" : "Max pages"}
              <select
                value={legacyPages}
                onChange={(e) => setLegacyPages(Number(e.target.value))}
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={statusOf("legacy").state === "busy"}
              onClick={() => void submitLegacy()}
            >
              {zh ? "开始读取" : "Start reading"}
            </button>
          </section>
        )}
        {(["images", "sheet", "pdf", "legacy"] as Channel[]).map((key) => {
          const s = statusOf(key);
          if (s.state === "idle") return null;
          return (
            <p
              key={key}
              role={s.state === "error" ? "alert" : "status"}
              className={`decision-intake-status decision-intake-${s.state}`}
            >
              {s.state === "busy"
                ? zh
                  ? "处理中…"
                  : "Working…"
                : s.note}
              {key === "sheet" && s.state === "done" && (
                <>
                  {" "}
                  <Link to="/products/imports" onClick={onClose}>
                    {zh ? "去确认导入" : "Review the import"}
                  </Link>
                </>
              )}
            </p>
          );
        })}
      </div>
    </dialog>
  );
}
