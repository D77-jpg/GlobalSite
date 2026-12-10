import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Upload, X } from "lucide-react";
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
  const [pickedFile, setPickedFile] = useState<Partial<Record<Channel, string>>>({});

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

  async function submitImages(files: FileList | null) {
    if (!files?.length) return;
    const list = Array.from(files);
    setPickedFile((prev) => ({
      ...prev,
      images:
        list.length === 1
          ? list[0].name
          : zh
            ? `已选择 ${list.length} 张图片`
            : `${list.length} images selected`,
    }));
    setChannelStatus("images", { state: "busy" });
    let uploaded = 0;
    try {
      for (const file of list) {
        await upload(file, "image");
        uploaded += 1;
        setChannelStatus("images", {
          state: "busy",
          note: zh
            ? `正在上传 ${uploaded} / ${list.length}…`
            : `Uploading ${uploaded} / ${list.length}…`,
        });
      }
      setChannelStatus("images", {
        state: "done",
        note: zh
          ? `已上传 ${uploaded} 张图片到资料库，可继续添加或关闭窗口。`
          : `Saved ${uploaded} image(s) to your library.`,
      });
      onDone();
    } catch (error) {
      setChannelStatus("images", {
        state: "error",
        note:
          uploaded > 0
            ? zh
              ? `已成功上传 ${uploaded} 张，其余失败：${errorMessage(error, zh)}`
              : `Uploaded ${uploaded}, remaining failed: ${errorMessage(error, zh)}`
            : errorMessage(error, zh),
      });
      if (uploaded > 0) onDone();
    }
  }

  async function submitSheet(file: File | undefined) {
    if (!file) return;
    setPickedFile((prev) => ({ ...prev, sheet: file.name }));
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
    setPickedFile((prev) => ({ ...prev, pdf: file.name }));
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
      className="decision-drawer decision-intake mac-intake-sheet"
      aria-label={zh ? "上传与导入资料" : "Upload & import materials"}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="decision-drawer-content mac-intake-content">
        <header className="mac-intake-header">
          <div>
            <strong>{zh ? "上传与导入资料" : "Upload & import materials"}</strong>
            <p className="mac-intake-sub">
              {zh
                ? "导入产品图、报价表、画册 PDF 或旧站网址；所有资料均需确认后才会用于正式网站。"
                : "Import photos, spreadsheets, PDFs, or an existing site. All materials stay private until confirmed."}
            </p>
          </div>
          <button
            className="decision-icon mac-sheet-close"
            type="button"
            aria-label={zh ? "关闭上传窗口" : "Close import dialog"}
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>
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
          <section className="mac-intake-pane">
            <p className="mac-intake-hint">
              {zh
                ? "支持 PNG、JPG、WebP 格式的产品实拍图或场景图，后续可在画布中随时替换。"
                : "PNG, JPG or WebP product and studio photos; swap them anytime in Canvas."}
            </p>
            <label className="mac-upload-zone">
              <Upload size={18} aria-hidden="true" />
              <span className="mac-upload-title">
                {pickedFile.images
                  ? pickedFile.images
                  : zh
                    ? "点击选择图片文件"
                    : "Choose an image file"}
              </span>
              <span className="mac-upload-meta">PNG / JPG / WebP · ≤ 10 MB</span>
              <input
                className="mac-upload-input"
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => void submitImages(e.target.files)}
              />
            </label>
          </section>
        )}
        {channel === "sheet" && (
          <section className="mac-intake-pane">
            <p className="mac-intake-hint">
              {zh
                ? "上传 Excel 报价表后会先生成列映射预览，由你核对确认后才会写入产品库。"
                : "Uploading creates a column-mapping preview; nothing is imported until you confirm."}
            </p>
            <label className="mac-upload-zone">
              <Upload size={18} aria-hidden="true" />
              <span className="mac-upload-title">
                {pickedFile.sheet
                  ? pickedFile.sheet
                  : zh
                    ? "点击选择 Excel 表格（.xlsx）"
                    : "Choose an Excel spreadsheet (.xlsx)"}
              </span>
              <span className="mac-upload-meta">
                {zh ? "XLSX · 最多 500 行" : "XLSX · up to 500 rows"}
              </span>
              <input
                className="mac-upload-input"
                type="file"
                accept=".xlsx"
                onChange={(e) => void submitSheet(e.target.files?.[0])}
              />
            </label>
          </section>
        )}
        {channel === "pdf" && (
          <section className="mac-intake-pane">
            <p className="mac-intake-hint">
              {zh
                ? "PDF 会先安全存入资料库，仅在你勾选同意后才进行文字整理。"
                : "Stored privately first; text extraction only runs after your explicit consent."}
            </p>
            <label className="mac-upload-zone">
              <Upload size={18} aria-hidden="true" />
              <span className="mac-upload-title">
                {pickedFile.pdf
                  ? pickedFile.pdf
                  : zh
                    ? "点击选择产品画册或认证 PDF"
                    : "Choose a catalogue or certificate PDF"}
              </span>
              <span className="mac-upload-meta">PDF · ≤ 10 MB</span>
              <input
                className="mac-upload-input"
                type="file"
                accept="application/pdf"
                onChange={(e) => void submitPdf(e.target.files?.[0])}
              />
            </label>
            {pdfAsset && capabilities?.pdf && (
              <label className="decision-intake-consent">
                <input
                  type="checkbox"
                  checked={pdfConsent}
                  onChange={(e) => setPdfConsent(e.target.checked)}
                />
                <span>
                  {zh
                    ? "同意用 AI 提取这份 PDF 的文字（计入本月额度）"
                    : "Consent to AI text extraction for this PDF (uses monthly allowance)"}
                </span>
              </label>
            )}
            {pdfAsset && capabilities?.pdf && (
              <div className="mac-intake-actions">
                <button
                  type="button"
                  className="gs-btn gs-btn-primary"
                  disabled={!pdfConsent || statusOf("pdf").state === "busy"}
                  onClick={() => void extractPdf()}
                >
                  {zh ? "开始整理文字" : "Extract text"}
                </button>
              </div>
            )}
          </section>
        )}
        {channel === "legacy" && (
          <section className="mac-intake-pane">
            <p className="mac-intake-hint">
              {zh
                ? "仅读取旧站公开页面作参考；遵守 robots.txt，不执行外部脚本，提取结果需人工确认。"
                : "Reads public pages only, respects robots.txt, runs no scripts; results require review."}
            </p>
            <div className="mac-intake-legacy-row">
              <label className="mac-intake-field">
                <span>{zh ? "旧网站地址" : "Website URL"}</span>
                <input
                  type="url"
                  value={legacyUrl}
                  placeholder="https://example.com"
                  onChange={(e) => setLegacyUrl(e.target.value)}
                />
              </label>
              <label className="mac-intake-field is-pages">
                <span>{zh ? "最多读取页数" : "Max pages"}</span>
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
            </div>
            <div className="mac-intake-actions">
              <button
                type="button"
                className="gs-btn gs-btn-primary"
                disabled={!legacyUrl.trim() || statusOf("legacy").state === "busy"}
                onClick={() => void submitLegacy()}
              >
                {zh ? "开始读取" : "Start reading"}
              </button>
            </div>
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
