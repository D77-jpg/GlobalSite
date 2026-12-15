import { useEffect, useMemo, useState } from "react";
import { Image as ImageIcon, Loader2, Save, Sparkles } from "lucide-react";
import { api, ApiError } from "../api";
import type { Locale } from "../i18n";
import { siteMessages } from "../sites-i18n";

type Role = "admin" | "editor" | "viewer";
type Row = Record<string, any>;

type EditableSlot = {
  key: string;
  kind: "text" | "asset";
  text: string;
  assetId: string;
  alt: string;
};

function parseEditableSlots(html: string): EditableSlot[] {
  if (!html || typeof DOMParser === "undefined") return [];
  const doc = new DOMParser().parseFromString(html, "text/html");
  const nodes = Array.from(doc.querySelectorAll("[data-editable]"));
  const seen = new Set<string>();
  const out: EditableSlot[] = [];
  for (const el of nodes) {
    const key = (el.getAttribute("data-editable") ?? "").trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if (el.tagName.toLowerCase() === "img") {
      const src = el.getAttribute("src") ?? "";
      const m = /^asset:\/\/([a-f0-9]{24})$/.exec(src);
      out.push({
        key,
        kind: "asset",
        text: "",
        assetId: m?.[1] ?? "",
        alt: el.getAttribute("alt") ?? "",
      });
    } else {
      out.push({
        key,
        kind: "text",
        text: (el.textContent ?? "").trim(),
        assetId: "",
        alt: "",
      });
    }
  }
  return out;
}

export function BespokeStudioPanel({
  pageId,
  page,
  locale,
  role,
  onSaved,
}: {
  pageId: string;
  page: Row;
  locale: Locale;
  role: Role;
  onSaved: (updated: Row) => void;
}) {
  const zh = locale === "zh";
  const canEdit = role !== "viewer";
  const siteMap = siteMessages as Record<string, readonly [string, string]>;
  const html = String(page.bespokeSource?.html ?? "");
  const sections: Array<{ id: string; label?: string; role?: string }> =
    Array.isArray(page.bespokeSource?.sections) ? page.bespokeSource.sections : [];

  const parsedSlots = useMemo(() => parseEditableSlots(html), [html]);
  const [slotValues, setSlotValues] = useState<
    Record<string, { text: string; assetId: string; alt: string }>
  >({});
  const [assets, setAssets] = useState<Array<{ id: string; fileName: string }>>([]);
  const [savingSlot, setSavingSlot] = useState<string | null>(null);
  const [selectedSectionId, setSelectedSectionId] = useState<string>(
    sections[0]?.id ?? "",
  );
  const [sectionInstruction, setSectionInstruction] = useState("");
  const [sectionConsent, setSectionConsent] = useState(false);
  const [rewritingSection, setRewritingSection] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null,
  );

  useEffect(() => {
    const next: Record<string, { text: string; assetId: string; alt: string }> = {};
    for (const s of parsedSlots) {
      next[s.key] = { text: s.text, assetId: s.assetId, alt: s.alt };
    }
    setSlotValues(next);
  }, [parsedSlots]);

  useEffect(() => {
    if (!selectedSectionId && sections[0]?.id) {
      setSelectedSectionId(sections[0].id);
    }
  }, [sections, selectedSectionId]);

  useEffect(() => {
    let alive = true;
    void api<{ items?: Array<{ id: string; fileName: string; mime?: string }> }>(
      "/assets?limit=100",
    )
      .then((res) => {
        if (!alive) return;
        setAssets(
          (res.items ?? [])
            .filter((a) => !a.mime || a.mime.startsWith("image/"))
            .map((a) => ({ id: a.id, fileName: a.fileName })),
        );
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  function errText(e: unknown): string {
    const code = e instanceof ApiError ? e.code : "";
    return (
      siteMap[code]?.[zh ? 0 : 1] ??
      (zh ? "操作未完成，请检查内容后重试。" : "Update failed. Please retry.")
    );
  }

  async function saveSlot(slot: EditableSlot) {
    if (!canEdit || savingSlot) return;
    const val = slotValues[slot.key];
    if (!val) return;
    setSavingSlot(slot.key);
    setNotice(null);
    try {
      const payload =
        slot.kind === "asset"
          ? {
              revision: page.revision,
              slotKey: slot.key,
              ...(val.assetId ? { assetId: val.assetId } : {}),
              alt: val.alt,
            }
          : {
              revision: page.revision,
              slotKey: slot.key,
              text: val.text,
            };
      const res = await api<{ page: Row }>(
        `/pages/${pageId}/bespoke-slot`,
        "PATCH",
        payload,
      );
      setNotice({
        kind: "ok",
        text: zh
          ? `已无损更新「${slot.key}」（版式与样式保持原样）`
          : `Updated "${slot.key}" losslessly.`,
      });
      onSaved(res.page);
    } catch (e) {
      setNotice({ kind: "err", text: errText(e) });
    } finally {
      setSavingSlot(null);
    }
  }

  async function runSectionRewrite() {
    if (
      !canEdit ||
      !selectedSectionId ||
      !sectionConsent ||
      sectionInstruction.trim().length < 3 ||
      rewritingSection
    ) {
      return;
    }
    setRewritingSection(true);
    setNotice(null);
    try {
      const res = await api<{ page: Row }>(
        `/pages/${pageId}/sections/${encodeURIComponent(selectedSectionId)}/rewrite`,
        "POST",
        {
          revision: page.revision,
          instruction: sectionInstruction.trim(),
          consent: true,
        },
        { "Idempotency-Key": crypto.randomUUID() },
      );
      setSectionInstruction("");
      setSectionConsent(false);
      setNotice({
        kind: "ok",
        text: zh
          ? `区块「${selectedSectionId}」AI 重写完成，其余区块未受影响。`
          : `Section "${selectedSectionId}" rewritten without affecting other sections.`,
      });
      onSaved(res.page);
    } catch (e) {
      setNotice({ kind: "err", text: errText(e) });
    } finally {
      setRewritingSection(false);
    }
  }

  return (
    <div className="sn-block-studio">
      {notice && (
        <div
          className={"sn-notice " + (notice.kind === "ok" ? "is-ok" : "is-err")}
          role="status"
        >
          {notice.text}
        </div>
      )}

      <div className="sn-block-head">
        <span className="sn-block-count">
          <span>
            {zh
              ? `原创画布 · ${parsedSlots.length} 个无损微调槽位`
              : `Bespoke canvas · ${parsedSlots.length} editable slots`}
          </span>
        </span>
      </div>

      <div className="sn-block-scroll">
        {sections.length > 0 && canEdit && (
          <div className="sn-rev-card">
            <div className="sn-rev-top">
              <strong>
                <Sparkles size={13} aria-hidden="true" />{" "}
                {zh ? "单区块 AI 定向微调" : "Section AI Rewrite"}
              </strong>
            </div>
            <label className="sn-field">
              <span>{zh ? "选择页面区块" : "Target section"}</span>
              <select
                value={selectedSectionId}
                onChange={(e) => setSelectedSectionId(e.target.value)}
              >
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label ? `${s.label} (${s.id})` : s.id}
                  </option>
                ))}
              </select>
            </label>
            <label className="sn-field">
              <span>{zh ? "修改要求" : "Instruction"}</span>
              <textarea
                rows={2}
                maxLength={500}
                value={sectionInstruction}
                onChange={(e) => setSectionInstruction(e.target.value)}
                placeholder={
                  zh
                    ? "例如：将主视觉排版调紧凑些，突出核心交期与规格"
                    : "e.g. Tighten hero rhythm and highlight lead time"
                }
              />
            </label>
            <label className="sp-consent-inline">
              <input
                type="checkbox"
                checked={sectionConsent}
                onChange={(e) => setSectionConsent(e.target.checked)}
              />
              <span>
                {zh
                  ? "同意将此区块发送给组织 AI 服务并计入额度"
                  : "Confirm sending this section to organization AI"}
              </span>
            </label>
            <button
              type="button"
              className="sn-btn is-primary is-sm"
              disabled={
                rewritingSection ||
                !sectionConsent ||
                sectionInstruction.trim().length < 3 ||
                !selectedSectionId
              }
              onClick={() => void runSectionRewrite()}
            >
              {rewritingSection ? (
                <Loader2 size={13} className="sp-spin" aria-hidden="true" />
              ) : (
                <Sparkles size={13} aria-hidden="true" />
              )}
              <span>
                {rewritingSection
                  ? zh
                    ? "重写中…"
                    : "Rewriting…"
                  : zh
                    ? "仅重写此区块"
                    : "Rewrite section"}
              </span>
            </button>
          </div>
        )}

        {parsedSlots.length === 0 ? (
          <div className="sn-block-empty">
            <span>
              {zh
                ? "本页未标记可直接微调的文字/图片槽位，可使用上方单区块 AI 重写。"
                : "No direct slots tagged on this page; use Section AI Rewrite above."}
            </span>
          </div>
        ) : (
          parsedSlots.map((slot) => {
            const cur = slotValues[slot.key] ?? {
              text: slot.text,
              assetId: slot.assetId,
              alt: slot.alt,
            };
            const busy = savingSlot === slot.key;
            return (
              <div key={slot.key} className="sn-rev-card">
                <div className="sn-rev-top">
                  <strong>
                    {slot.kind === "asset" && (
                      <ImageIcon size={12} aria-hidden="true" />
                    )}{" "}
                    {slot.key}
                  </strong>
                  {canEdit && (
                    <button
                      type="button"
                      className="sn-btn is-sm"
                      disabled={busy}
                      onClick={() => void saveSlot(slot)}
                    >
                      {busy ? (
                        <Loader2 size={12} className="sp-spin" aria-hidden="true" />
                      ) : (
                        <Save size={12} aria-hidden="true" />
                      )}
                      <span>{zh ? "保存" : "Save"}</span>
                    </button>
                  )}
                </div>
                {slot.kind === "asset" ? (
                  <>
                    <label className="sn-field">
                      <span>{zh ? "替换图片素材" : "Replace image asset"}</span>
                      <select
                        disabled={!canEdit || busy}
                        value={cur.assetId}
                        onChange={(e) =>
                          setSlotValues((prev) => ({
                            ...prev,
                            [slot.key]: { ...cur, assetId: e.target.value },
                          }))
                        }
                      >
                        <option value="">
                          {zh ? "保持当前素材" : "Keep current asset"}
                        </option>
                        {assets.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.fileName}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="sn-field">
                      <span>{zh ? "图片描述 (Alt)" : "Alt text"}</span>
                      <input
                        type="text"
                        maxLength={200}
                        disabled={!canEdit || busy}
                        value={cur.alt}
                        onChange={(e) =>
                          setSlotValues((prev) => ({
                            ...prev,
                            [slot.key]: { ...cur, alt: e.target.value },
                          }))
                        }
                      />
                    </label>
                  </>
                ) : (
                  <label className="sn-field">
                    <textarea
                      rows={2}
                      maxLength={4000}
                      disabled={!canEdit || busy}
                      value={cur.text}
                      onChange={(e) =>
                        setSlotValues((prev) => ({
                          ...prev,
                          [slot.key]: { ...cur, text: e.target.value },
                        }))
                      }
                    />
                  </label>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
