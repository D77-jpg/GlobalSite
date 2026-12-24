import { useEffect, useRef, useState } from "react";
import { Check, Film, Loader2, UploadCloud, X } from "lucide-react";
import { api } from "../api";
import type { Locale } from "../i18n";

type ExtractedFrame = {
  index: number;
  timeSec: number;
  dataUrl: string;
  width: number;
  height: number;
  selected: boolean;
};

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export function SpatialVideoFramesModal({
  locale,
  onClose,
  onSaved,
}: {
  locale: Locale;
  onClose: () => void;
  onSaved: (count: number) => void;
}) {
  const zh = locale === "zh";
  const fileRef = useRef<HTMLInputElement>(null);
  const [videoName, setVideoName] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [frames, setFrames] = useState<ExtractedFrame[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function handleSelectVideo(file: File | null) {
    if (!file) return;
    setError("");
    setFrames([]);
    setVideoName(file.name);
    setExtracting(true);
    const objectUrl = URL.createObjectURL(file);
    try {
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      video.src = objectUrl;

      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error("VIDEO_DECODE_FAILED"));
      });

      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
      const vw = video.videoWidth || 1280;
      const vh = video.videoHeight || 720;
      const maxEdge = 1440;
      const scale = Math.min(1, maxEdge / Math.max(vw, vh));
      const cw = Math.max(320, Math.round(vw * scale));
      const ch = Math.max(240, Math.round(vh * scale));

      const canvas = document.createElement("canvas");
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("CANVAS_UNAVAILABLE");

      const frameCount = 12;
      const out: ExtractedFrame[] = [];
      for (let i = 0; i < frameCount; i++) {
        const target = Math.min(
          Math.max(0.05, duration - 0.05),
          (duration * (i + 0.5)) / frameCount,
        );
        await new Promise<void>((resolve) => {
          const done = () => {
            video.removeEventListener("seeked", done);
            resolve();
          };
          video.addEventListener("seeked", done, { once: true });
          video.currentTime = target;
        });
        ctx.drawImage(video, 0, 0, cw, ch);
        out.push({
          index: i,
          timeSec: target,
          dataUrl: canvas.toDataURL("image/jpeg", 0.92),
          width: cw,
          height: ch,
          selected: i === 2 || i === 6,
        });
      }
      setFrames(out);
    } catch {
      setError(
        zh
          ? "视频读取失败，请使用常见 MP4 / MOV / WebM 实拍视频。"
          : "Could not decode video. Use MP4, MOV, or WebM.",
      );
    } finally {
      URL.revokeObjectURL(objectUrl);
      setExtracting(false);
    }
  }

  function toggleFrame(index: number) {
    setFrames((prev) =>
      prev.map((f) => (f.index === index ? { ...f, selected: !f.selected } : f)),
    );
  }

  async function handleCommitFrames() {
    const picked = frames.filter((f) => f.selected);
    if (!picked.length || saving) return;
    setSaving(true);
    setError("");
    let saved = 0;
    try {
      const stem = (videoName.replace(/\.[^.]+$/, "") || "factory_clip")
        .replace(/[^a-zA-Z0-9_-]+/g, "_")
        .slice(0, 28);
      for (const f of picked) {
        const blob = await fetch(f.dataUrl).then((r) => r.blob());
        const fd = new FormData();
        fd.set("kind", "image");
        fd.set("sourceKind", "video_frame");
        fd.set(
          "file",
          new File([blob], `${stem}_frame_${String(f.index + 1).padStart(2, "0")}.jpg`, {
            type: "image/jpeg",
          }),
        );
        await api("/assets", "POST", fd);
        saved++;
      }
      onSaved(saved);
      onClose();
    } catch {
      setError(
        zh
          ? "抽帧保存失败，请检查文件大小或网络状态。"
          : "Failed to save selected video frames.",
      );
    } finally {
      setSaving(false);
    }
  }

  const pickedCount = frames.filter((f) => f.selected).length;

  return (
    <section
      className="sn-filmstrip-panel"
      aria-label={zh ? "工厂实拍视频抽帧器" : "Factory Video Frame Extractor"}
    >
      <div className="sn-harvest-head">
        <div className="sn-harvest-title">
          <Film size={15} aria-hidden="true" />
          <strong>
            {zh
              ? "工厂视频 12 帧胶片抽帧 · 挑最清晰帧入库并一键单反超清复刻"
              : "Video Filmstrip Extractor · Pick sharp frames for OEM / Documentary HD"}
          </strong>
        </div>
        <button
          type="button"
          className="sn-btn is-sm is-ghost"
          onClick={onClose}
        >
          <X size={13} aria-hidden="true" />
          <span>{zh ? "收起" : "Close"}</span>
        </button>
      </div>

      <div className="sn-filmstrip-bar">
        <input
          ref={fileRef}
          type="file"
          hidden
          accept="video/mp4,video/quicktime,video/webm"
          onChange={(e) => void handleSelectVideo(e.target.files?.[0] ?? null)}
        />
        <button
          type="button"
          className="sn-btn is-sm"
          disabled={extracting || saving}
          onClick={() => fileRef.current?.click()}
        >
          {extracting ? (
            <Loader2 size={13} className="sp-spin" aria-hidden="true" />
          ) : (
            <UploadCloud size={13} aria-hidden="true" />
          )}
          <span>
            {extracting
              ? zh
                ? "正在抽取 12 帧高清胶片…"
                : "Extracting 12 frames…"
              : videoName
                ? zh
                  ? `重新选择视频（当前：${videoName}）`
                  : `Change video (${videoName})`
                : zh
                  ? "选择本地车间/展厅实拍视频 (MP4/MOV/WebM)"
                  : "Pick local factory video (MP4/MOV/WebM)"}
          </span>
        </button>
        {frames.length > 0 && (
          <button
            type="button"
            className="sn-btn is-sm is-primary"
            disabled={!pickedCount || saving}
            onClick={() => void handleCommitFrames()}
          >
            {saving ? (
              <Loader2 size={13} className="sp-spin" aria-hidden="true" />
            ) : (
              <Check size={13} aria-hidden="true" />
            )}
            <span>
              {saving
                ? zh
                  ? "入库中…"
                  : "Saving…"
                : zh
                  ? `保存选中 ${pickedCount} 帧到素材库`
                  : `Save ${pickedCount} frame(s) to library`}
            </span>
          </button>
        )}
      </div>

      {error && (
        <div className="sn-harvest-error" role="alert">
          <span>{error}</span>
        </div>
      )}

      {frames.length > 0 && (
        <div className="sn-filmstrip-grid">
          {frames.map((frame) => (
            <button
              key={frame.index}
              type="button"
              aria-pressed={frame.selected}
              className={
                "sn-filmstrip-item" + (frame.selected ? " is-selected" : "")
              }
              onClick={() => toggleFrame(frame.index)}
            >
              <img
                src={frame.dataUrl}
                alt={`Frame ${frame.index + 1}`}
              />
              <span className="sn-filmstrip-time">{fmtTime(frame.timeSec)}</span>
              {frame.selected && (
                <span className="sn-media-check" aria-hidden="true">
                  <Check size={11} />
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
