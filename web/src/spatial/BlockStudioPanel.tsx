import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Eye,
  GripVertical,
  History,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api, ApiError } from "../api";
import type { Locale } from "../i18n";
import { diffPageDraft, type PageDiffItem } from "../page-diff";
import { siteMessages } from "../sites-i18n";
import { BespokeStudioPanel } from "./BespokeStudioPanel";

type Role = "admin" | "editor" | "viewer";
type Row = Record<string, any>;

type PageRevisionRow = {
  revision: number;
  title: string;
  blockCount: number;
  summary: string;
  createdAt: string;
  snapshot: {
    title: string;
    metaDescription: string;
    presentation?: Record<string, unknown>;
    refs?: unknown[];
    blocks: Array<Record<string, any>>;
  };
};

const ADDABLE_BLOCKS: Array<{
  type: string;
  zh: string;
  en: string;
  defaultHeading: [string, string];
  defaultBody: [string, string];
}> = [
  {
    type: "features",
    zh: "核心优势",
    en: "Key Features",
    defaultHeading: ["核心制造与工程优势", "Core Manufacturing Advantages"],
    defaultBody: [
      "概括产品或产线的核心差异化优势，建议补充已确认的事实依据。",
      "Summarize key engineering advantages backed by verified company facts.",
    ],
  },
  {
    type: "spec-matrix",
    zh: "参数选型矩阵",
    en: "Spec Matrix",
    defaultHeading: ["型号关键规格对比", "Model Specification Matrix"],
    defaultBody: [
      "面向技术采购的紧凑规格对照表，便于快速选型与询价。",
      "Compact side-by-side technical parameters for rapid buyer qualification.",
    ],
  },
  {
    type: "trust-dossier",
    zh: "资质与认证档案",
    en: "Trust Dossier",
    defaultHeading: ["质量体系与合规认证档案", "Compliance & Certification Dossier"],
    defaultBody: [
      "集中呈现质量管理认证、检测流程与出口合规资质。",
      "Verified quality certifications, inspection workflows, and export compliance.",
    ],
  },
  {
    type: "bento-grid",
    zh: "能力亮点拼格",
    en: "Bento Highlights",
    defaultHeading: ["为什么选择我们合作", "Built for Global OEM Supply"],
    defaultBody: [
      "用模块化卡片展示产能、交付保障与工程服务能力。",
      "Modular overview of production capacity, QA, and delivery assurance.",
    ],
  },
  {
    type: "application-scenarios",
    zh: "行业应用场景",
    en: "Application Scenarios",
    defaultHeading: ["典型行业应用场景", "Target Industry Applications"],
    defaultBody: [
      "说明产品在不同终端行业中的实际工况与落地案例。",
      "Real-world operating environments and deployment scenarios across industries.",
    ],
  },
  {
    type: "process",
    zh: "定制与交付流程",
    en: "OEM Process",
    defaultHeading: ["从打样到量产的标准流程", "From Sample Approval to Mass Delivery"],
    defaultBody: [
      "清晰列出图纸确认、打样测试、质检与出货关键节点。",
      "Clear milestone breakdown covering drawing review, sampling, QA, and shipment.",
    ],
  },
  {
    type: "faq",
    zh: "采购常见问题",
    en: "Buyer FAQ",
    defaultHeading: ["常见采购与交付问题", "Purchasing & Delivery Questions"],
    defaultBody: [
      "预先解答起订量、样品周期、包装运输与售后支持。",
      "Direct answers on MOQ, sample lead time, packaging, and warranty.",
    ],
  },
  {
    type: "cta",
    zh: "询价行动横幅",
    en: "Inquiry CTA Banner",
    defaultHeading: ["获取产品规格书与项目报价", "Request Specifications & Project Quote"],
    defaultBody: [
      "提交您的工况参数或采购清单，工程团队将在 1 个工作日内回复。",
      "Share your requirements or BOM for a prompt engineering response.",
    ],
  },
];

function blockTypeLabel(type: string, zh: boolean): string {
  const map: Record<string, [string, string]> = {
    hero: ["首屏", "Hero"],
    features: ["核心优势", "Features"],
    specs: ["技术参数", "Specs"],
    "spec-matrix": ["规格矩阵", "Spec Matrix"],
    "trust-dossier": ["认证档案", "Trust Dossier"],
    "bento-grid": ["能力拼格", "Bento Grid"],
    "compliance-strip": ["合规背书带", "Compliance"],
    "application-scenarios": ["应用场景", "Scenarios"],
    "material-swatches": ["材质样板", "Materials"],
    certifications: ["质量认证", "Certifications"],
    capabilities: ["制造能力", "Capabilities"],
    process: ["交付流程", "Process"],
    evidence: ["工厂实证", "Evidence"],
    "case-study": ["工程案例", "Case Study"],
    customization: ["OEM 定制", "OEM / ODM"],
    faq: ["常见问题", "FAQ"],
    testimonials: ["客户评价", "Testimonials"],
    downloads: ["资料下载", "Downloads"],
    cta: ["询盘号召", "CTA"],
    products: ["产品列表", "Products"],
    gallery: ["图片展示", "Gallery"],
    richText: ["图文说明", "Editorial"],
  };
  return map[type]?.[zh ? 0 : 1] ?? type;
}

function revisionSummaryLabel(summary: string, zh: boolean): string {
  if (summary.startsWith("rollback:v")) {
    const v = summary.slice("rollback:v".length);
    return zh ? `回滚至 v${v}` : `Rolled back to v${v}`;
  }
  if (summary.startsWith("block.rewritten:")) {
    return zh ? "单区块 AI 微调" : "Block AI rewrite";
  }
  if (summary.startsWith("slot.edited:")) {
    return zh ? "原创画布无损微调" : "Bespoke slot edit";
  }
  if (summary.startsWith("section.rewritten:")) {
    return zh ? "单区块 AI 重写" : "Section AI rewrite";
  }
  const map: Record<string, [string, string]> = {
    "page.created": ["初始创建", "Initial version"],
    "page.edited": ["手动编辑保存", "Manual edit"],
    "agent.generated": ["AI 自动生成", "AI generated"],
    "snapshot.pre_edit": ["编辑前存档", "Pre-edit snapshot"],
  };
  return map[summary]?.[zh ? 0 : 1] ?? (zh ? "版本保存" : "Saved");
}

function diffItemText(item: PageDiffItem, zh: boolean): string {
  const detail = item.detail ? ` ${item.detail}` : "";
  switch (item.kind) {
    case "block-added":
      return zh ? `+ 新增区块${detail}` : `+ Added${detail}`;
    case "block-removed":
      return zh ? `- 移除区块${detail}` : `- Removed${detail}`;
    case "block-moved":
      return zh ? `↕ 顺序调整${detail}` : `↕ Reordered${detail}`;
    case "block-edited":
      return zh ? `✎ 文案更新${detail}` : `✎ Edited${detail}`;
    case "presentation":
      return zh ? "✎ 版式调整" : "✎ Layout updated";
    default:
      return zh ? `✎ 页面元数据 (${item.target})` : `✎ Meta (${item.target})`;
  }
}

function sanitizePageForPatch(p: Row) {
  return {
    title: String(p.title ?? ""),
    metaDescription: String(p.metaDescription ?? ""),
    ...(p.presentation ? { presentation: p.presentation } : {}),
    refs: Array.isArray(p.refs) ? p.refs : [],
    blocks: (Array.isArray(p.blocks) ? p.blocks : []).map((b: any) => ({
      key: String(b.key),
      type: String(b.type),
      heading: String(b.heading ?? ""),
      body: String(b.body ?? ""),
      table: b.table ?? null,
      faq: Array.isArray(b.faq)
        ? b.faq.map((q: any) => ({
            question: String(q.question ?? ""),
            answer: String(q.answer ?? ""),
            detail: String(q.detail ?? ""),
          }))
        : [],
      assetId: b.assetId ? String(b.assetId) : null,
      alt: String(b.alt ?? ""),
      ...(b.layout ? { layout: b.layout } : {}),
      ...(b.tone ? { tone: b.tone } : {}),
      ...(b.design ? { design: b.design } : {}),
      ...(Array.isArray(b.items) && b.items.length
        ? {
            items: b.items.map((it: any) => ({
              title: String(it.title ?? ""),
              body: String(it.body ?? ""),
              assetId: it.assetId ? String(it.assetId) : null,
              alt: String(it.alt ?? ""),
              href: it.href ?? null,
              refs: Array.isArray(it.refs) ? it.refs : [],
            })),
          }
        : {}),
      refs: Array.isArray(b.refs) ? b.refs : [],
    })),
  };
}

export function BlockStudioPanel({
  pageId,
  mode,
  locale,
  role,
  onPreviewHtml,
  onPageSaved,
}: {
  pageId: string;
  mode: "blocks" | "history";
  locale: Locale;
  role: Role;
  onPreviewHtml: (html: string) => void;
  onPageSaved: () => void;
}) {
  const zh = locale === "zh";
  const canEdit = role !== "viewer";
  const siteMap = siteMessages as Record<string, readonly [string, string]>;

  const [loading, setLoading] = useState(true);
  const [original, setOriginal] = useState<Row | null>(null);
  const [draft, setDraft] = useState<Row | null>(null);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);

  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Single-block AI rewrite state
  const [aiBlockKey, setAiBlockKey] = useState<string | null>(null);
  const [aiInstruction, setAiInstruction] = useState("");
  const [aiConsent, setAiConsent] = useState(false);
  const [aiRewriting, setAiRewriting] = useState(false);

  // Revision history state
  const [revisions, setRevisions] = useState<PageRevisionRow[]>([]);
  const [revLoading, setRevLoading] = useState(false);
  const [rollingBackRev, setRollingBackRev] = useState<number | null>(null);

  const errText = useCallback(
    (e: unknown) => {
      const code = e instanceof ApiError ? e.code : "";
      return (
        siteMap[code]?.[zh ? 0 : 1] ??
        (zh ? "操作未完成，请检查后重试。" : "Action failed. Please retry.")
      );
    },
    [siteMap, zh],
  );

  const loadPage = useCallback(() => {
    if (!pageId) return;
    let alive = true;
    setLoading(true);
    void api<Row>(`/pages/${pageId}`)
      .then((p) => {
        if (!alive) return;
        setOriginal(p);
        setDraft(JSON.parse(JSON.stringify(p)));
        setExpandedKey((prev) =>
          prev && p.blocks?.some((b: any) => b.key === prev)
            ? prev
            : (p.blocks?.[0]?.key ?? null),
        );
      })
      .catch((e) => {
        if (alive) setNotice({ kind: "err", text: errText(e) });
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [pageId, errText]);

  const loadRevisions = useCallback(() => {
    if (!pageId) return;
    let alive = true;
    setRevLoading(true);
    void api<{ items: PageRevisionRow[] }>(`/pages/${pageId}/revisions`)
      .then((res) => {
        if (alive) setRevisions(Array.isArray(res.items) ? res.items : []);
      })
      .catch(() => {
        if (alive) setRevisions([]);
      })
      .finally(() => {
        if (alive) setRevLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [pageId]);

  useEffect(() => loadPage(), [loadPage]);
  useEffect(() => {
    if (mode === "history") return loadRevisions();
  }, [mode, loadRevisions]);

  const diffs = useMemo(() => {
    if (!original || !draft) return [];
    return diffPageDraft(
      sanitizePageForPatch(original),
      sanitizePageForPatch(draft),
    );
  }, [original, draft]);

  const blocks: Row[] = useMemo(
    () => (Array.isArray(draft?.blocks) ? draft.blocks : []),
    [draft],
  );

  function updateBlocks(next: Row[]) {
    setDraft((prev) => (prev ? { ...prev, blocks: next } : prev));
    setNotice(null);
  }

  function moveBlock(from: number, to: number) {
    if (!canEdit || from === to || to < 0 || to >= blocks.length) return;
    const copy = [...blocks];
    const [moved] = copy.splice(from, 1);
    copy.splice(to, 0, moved);
    updateBlocks(copy);
  }

  function removeBlock(index: number) {
    if (!canEdit || blocks.length <= 1) return;
    const target = blocks[index];
    const copy = blocks.filter((_, idx) => idx !== index);
    updateBlocks(copy);
    if (expandedKey === target?.key) setExpandedKey(copy[0]?.key ?? null);
  }

  function addBlock(tpl: (typeof ADDABLE_BLOCKS)[number]) {
    if (!canEdit) return;
    const suffix = Math.random().toString(36).slice(2, 6);
    const key = `${tpl.type}-${suffix}`;
    const langIdx = zh ? 0 : 1;
    const newBlock: Row = {
      key,
      type: tpl.type,
      heading: tpl.defaultHeading[langIdx],
      body: tpl.defaultBody[langIdx],
      table: null,
      faq: [],
      assetId: null,
      alt: "",
      refs: [],
    };
    updateBlocks([...blocks, newBlock]);
    setExpandedKey(key);
    setAddMenuOpen(false);
  }

  function patchBlockField(index: number, field: string, value: string) {
    if (!canEdit) return;
    const copy = blocks.map((b, idx) =>
      idx === index ? { ...b, [field]: value } : b,
    );
    updateBlocks(copy);
  }

  function patchBlockItem(
    blockIndex: number,
    itemIndex: number,
    field: string,
    value: string,
  ) {
    if (!canEdit) return;
    const copy = blocks.map((b, idx) => {
      if (idx !== blockIndex || !Array.isArray(b.items)) return b;
      const items = b.items.map((it: any, iIdx: number) =>
        iIdx === itemIndex ? { ...it, [field]: value } : it,
      );
      return { ...b, items };
    });
    updateBlocks(copy);
  }

  async function handlePreviewDraft() {
    if (!draft || !canEdit || previewing) return;
    setPreviewing(true);
    setNotice(null);
    try {
      const res = await api<{ html: string }>(
        `/pages/${pageId}/preview-draft`,
        "POST",
        sanitizePageForPatch(draft),
      );
      if (res?.html) onPreviewHtml(res.html);
      setNotice({
        kind: "ok",
        text: zh
          ? "已刷新右侧双端草稿预览（尚未保存）"
          : "Draft preview updated (unsaved)",
      });
    } catch (e) {
      setNotice({ kind: "err", text: errText(e) });
    } finally {
      setPreviewing(false);
    }
  }

  async function handleSave() {
    if (!original || !draft || !canEdit || saving || diffs.length === 0) return;
    setSaving(true);
    setNotice(null);
    try {
      const saved = await api<Row>(`/pages/${pageId}`, "PATCH", {
        revision: original.revision,
        data: sanitizePageForPatch(draft),
      });
      setOriginal(saved);
      setDraft(JSON.parse(JSON.stringify(saved)));
      setNotice({
        kind: "ok",
        text: zh
          ? `已保存为 v${saved.revision}，旧版本已自动归档`
          : `Saved as v${saved.revision}; previous snapshot archived`,
      });
      onPageSaved();
      void loadRevisions();
    } catch (e) {
      setNotice({ kind: "err", text: errText(e) });
    } finally {
      setSaving(false);
    }
  }

  async function handleSingleBlockAiRewrite(blockKey: string) {
    if (!original || !canEdit || aiRewriting || !aiConsent) return;
    const text = aiInstruction.trim();
    if (text.length < 3) return;
    setAiRewriting(true);
    setNotice(null);
    try {
      const res = await api<{
        page: Row;
        blockKey: string;
        changedFields: string[];
      }>(
        `/pages/${pageId}/blocks/${encodeURIComponent(blockKey)}/rewrite`,
        "POST",
        {
          revision: original.revision,
          instruction: text,
          consent: true,
        },
        { "Idempotency-Key": crypto.randomUUID() },
      );
      setOriginal(res.page);
      setDraft(JSON.parse(JSON.stringify(res.page)));
      setAiInstruction("");
      setAiConsent(false);
      setAiBlockKey(null);
      setNotice({
        kind: "ok",
        text: zh
          ? `已完成单区块 AI 微调并保存为 v${res.page.revision}`
          : `Block rewritten and saved as v${res.page.revision}`,
      });
      onPageSaved();
      void loadRevisions();
    } catch (e) {
      setNotice({ kind: "err", text: errText(e) });
    } finally {
      setAiRewriting(false);
    }
  }

  async function handleRollback(targetRevision: number) {
    if (!original || !canEdit || rollingBackRev !== null) return;
    setRollingBackRev(targetRevision);
    setNotice(null);
    try {
      const restored = await api<Row>(
        `/pages/${pageId}/revisions/${targetRevision}/rollback`,
        "POST",
        { revision: original.revision },
      );
      setOriginal(restored);
      setDraft(JSON.parse(JSON.stringify(restored)));
      setNotice({
        kind: "ok",
        text: zh
          ? `已回滚至 v${targetRevision}（当前新版本 v${restored.revision}）`
          : `Restored v${targetRevision} as v${restored.revision}`,
      });
      onPageSaved();
      void loadRevisions();
    } catch (e) {
      setNotice({ kind: "err", text: errText(e) });
    } finally {
      setRollingBackRev(null);
    }
  }

  if (loading) {
    return (
      <div className="sn-block-empty" role="status">
        <Loader2 size={16} className="sp-spin" aria-hidden="true" />
        <span>{zh ? "正在载入区块结构…" : "Loading blocks…"}</span>
      </div>
    );
  }

  if (!draft || !original) {
    return (
      <div className="sn-block-empty">
        <span>{zh ? "请先选择一个页面" : "Select a page first"}</span>
      </div>
    );
  }

  if (mode === "blocks" && original.bespokeSource) {
    return (
      <BespokeStudioPanel
        pageId={pageId}
        page={original}
        locale={locale}
        role={role}
        onSaved={(updated) => {
          setOriginal(updated);
          setDraft(JSON.parse(JSON.stringify(updated)));
          onPageSaved();
        }}
      />
    );
  }

  if (mode === "history") {
    const currentShape = sanitizePageForPatch(original);
    return (
      <div className="sn-block-studio">
        {notice && (
          <div
            className={
              "sn-notice " + (notice.kind === "ok" ? "is-ok" : "is-err")
            }
            role="status"
          >
            {notice.text}
          </div>
        )}
        <div className="sn-block-head">
          <span className="sn-block-count">
            <History size={13} aria-hidden="true" />
            <span>
              {zh
                ? `当前 v${original.revision} · 共 ${revisions.length} 条快照`
                : `Current v${original.revision} · ${revisions.length} snapshots`}
            </span>
          </span>
          <button
            type="button"
            className="sn-btn is-sm"
            disabled={revLoading}
            onClick={() => void loadRevisions()}
          >
            {zh ? "刷新" : "Refresh"}
          </button>
        </div>

        <div className="sn-block-scroll">
          {revLoading ? (
            <div className="sn-block-empty">
              <Loader2 size={15} className="sp-spin" aria-hidden="true" />
              <span>{zh ? "加载版本历史…" : "Loading history…"}</span>
            </div>
          ) : revisions.length === 0 ? (
            <div className="sn-block-empty">
              <span>
                {zh
                  ? "保存一次编辑或微调后，历史版本与差异对比会显示在这里。"
                  : "Revision snapshots and diffs appear here after your first edit."}
              </span>
            </div>
          ) : (
            revisions.map((rev) => {
              const isCurrent = rev.revision === original.revision;
              const revDiffs = isCurrent
                ? []
                : diffPageDraft(rev.snapshot, currentShape);
              return (
                <div
                  key={rev.revision}
                  className={"sn-rev-card" + (isCurrent ? " is-current" : "")}
                >
                  <div className="sn-rev-top">
                    <div className="sn-rev-meta">
                      <span
                        className={
                          "sn-badge " + (isCurrent ? "is-teal" : "")
                        }
                      >
                        v{rev.revision}
                      </span>
                      <strong>{revisionSummaryLabel(rev.summary, zh)}</strong>
                    </div>
                    {!isCurrent && canEdit && (
                      <button
                        type="button"
                        className="sn-btn is-sm"
                        disabled={rollingBackRev !== null}
                        onClick={() => void handleRollback(rev.revision)}
                      >
                        {rollingBackRev === rev.revision ? (
                          <Loader2
                            size={11}
                            className="sp-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <RotateCcw size={11} aria-hidden="true" />
                        )}
                        <span>{zh ? "恢复此版" : "Restore"}</span>
                      </button>
                    )}
                  </div>
                  <div className="sn-rev-sub">
                    <span>
                      {zh ? `${rev.blockCount} 个区块` : `${rev.blockCount} blocks`}
                    </span>
                    <span>
                      {new Date(rev.createdAt).toLocaleString(
                        zh ? "zh-CN" : "en-US",
                        {
                          month: "2-digit",
                          day: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                        },
                      )}
                    </span>
                  </div>
                  {!isCurrent && revDiffs.length > 0 && (
                    <div className="sn-rev-diffs">
                      {revDiffs.slice(0, 5).map((d, i) => (
                        <span
                          key={`${d.kind}-${d.target}-${i}`}
                          className={"sn-diff-chip is-" + d.kind}
                        >
                          {diffItemText(d, zh)}
                        </span>
                      ))}
                      {revDiffs.length > 5 && (
                        <span className="sn-diff-chip">
                          +{revDiffs.length - 5}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="sn-block-studio">
      {notice && (
        <div
          className={
            "sn-notice " + (notice.kind === "ok" ? "is-ok" : "is-err")
          }
          role="status"
        >
          {notice.text}
        </div>
      )}

      <div className="sn-block-head">
        <span className="sn-block-count">
          {zh
            ? `共 ${blocks.length} 个区块 · 拖拽或点箭头调序`
            : `${blocks.length} blocks · Drag or reorder`}
        </span>
        {canEdit && (
          <div className="sn-block-add-wrap">
            <button
              type="button"
              className="sn-btn is-sm is-primary"
              onClick={() => setAddMenuOpen((v) => !v)}
            >
              <Plus size={12} aria-hidden="true" />
              <span>{zh ? "添加区块" : "Add Block"}</span>
            </button>
            {addMenuOpen && (
              <div className="sp-glass sn-block-add-menu" role="menu">
                {ADDABLE_BLOCKS.map((tpl) => (
                  <button
                    key={tpl.type}
                    type="button"
                    role="menuitem"
                    className="sp-popover-item"
                    onClick={() => addBlock(tpl)}
                  >
                    <span>{zh ? tpl.zh : tpl.en}</span>
                    <small>{tpl.type}</small>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="sn-block-scroll">
        {blocks.map((block, index) => {
          const key = String(block.key);
          const expanded = expandedKey === key;
          const aiOpen = aiBlockKey === key;
          return (
            <div
              key={key}
              draggable={canEdit}
              onDragStart={() => setDragIndex(index)}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverIndex(index);
              }}
              onDragLeave={() =>
                setDragOverIndex((prev) => (prev === index ? null : prev))
              }
              onDrop={(e) => {
                e.preventDefault();
                if (dragIndex !== null) moveBlock(dragIndex, index);
                setDragIndex(null);
                setDragOverIndex(null);
              }}
              onDragEnd={() => {
                setDragIndex(null);
                setDragOverIndex(null);
              }}
              className={
                "sn-block-card" +
                (expanded ? " is-open" : "") +
                (dragOverIndex === index && dragIndex !== index
                  ? " is-drop-target"
                  : "")
              }
            >
              <div className="sn-block-card-bar">
                {canEdit && (
                  <span
                    className="sn-block-grip"
                    title={zh ? "拖拽排序" : "Drag to reorder"}
                    aria-hidden="true"
                  >
                    <GripVertical size={13} />
                  </span>
                )}
                <button
                  type="button"
                  className="sn-block-toggle"
                  onClick={() => setExpandedKey(expanded ? null : key)}
                  aria-expanded={expanded}
                >
                  {expanded ? (
                    <ChevronDown size={13} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={13} aria-hidden="true" />
                  )}
                  <span className="sn-micro-pill">
                    {blockTypeLabel(String(block.type), zh)}
                  </span>
                  <strong className="sn-block-title">
                    {String(block.heading || block.key)}
                  </strong>
                </button>
                {canEdit && (
                  <div className="sn-block-mini-actions">
                    <button
                      type="button"
                      className="sn-block-icon-btn"
                      disabled={index === 0}
                      title={zh ? "上移" : "Move up"}
                      aria-label={zh ? "上移区块" : "Move block up"}
                      onClick={() => moveBlock(index, index - 1)}
                    >
                      <ArrowUp size={12} />
                    </button>
                    <button
                      type="button"
                      className="sn-block-icon-btn"
                      disabled={index === blocks.length - 1}
                      title={zh ? "下移" : "Move down"}
                      aria-label={zh ? "下移区块" : "Move block down"}
                      onClick={() => moveBlock(index, index + 1)}
                    >
                      <ArrowDown size={12} />
                    </button>
                    <button
                      type="button"
                      className="sn-block-icon-btn is-danger"
                      disabled={blocks.length <= 1}
                      title={zh ? "删除区块" : "Delete block"}
                      aria-label={zh ? "删除区块" : "Delete block"}
                      onClick={() => removeBlock(index)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                )}
              </div>

              {expanded && (
                <div className="sn-block-editor-body">
                  <label className="sn-field">
                    <span className="sn-label">{zh ? "区块标题" : "Heading"}</span>
                    <input
                      className="sn-input"
                      disabled={!canEdit}
                      value={String(block.heading ?? "")}
                      onChange={(e) =>
                        patchBlockField(index, "heading", e.target.value)
                      }
                    />
                  </label>
                  <label className="sn-field">
                    <span className="sn-label">{zh ? "正文内容" : "Body"}</span>
                    <textarea
                      className="sn-textarea"
                      rows={3}
                      disabled={!canEdit}
                      value={String(block.body ?? "")}
                      onChange={(e) =>
                        patchBlockField(index, "body", e.target.value)
                      }
                    />
                  </label>
                  <div className="sn-grid-2">
                    <label className="sn-field">
                      <span className="sn-label">{zh ? "区块布局" : "Layout"}</span>
                      <select
                        className="sn-select"
                        disabled={!canEdit}
                        value={String(block.layout ?? "")}
                        onChange={(e) => {
                          const val = e.target.value;
                          const copy = blocks.map((b, idx) => {
                            if (idx !== index) return b;
                            const next = { ...b };
                            if (val) next.layout = val;
                            else delete next.layout;
                            return next;
                          });
                          updateBlocks(copy);
                        }}
                      >
                        <option value="">{zh ? "默认布局" : "Default"}</option>
                        <option value="cards">{zh ? "卡片网格" : "Cards"}</option>
                        <option value="split">{zh ? "左右分栏" : "Split"}</option>
                        <option value="reverse">{zh ? "反向分栏" : "Reverse"}</option>
                        <option value="band">{zh ? "通栏色带" : "Band"}</option>
                        <option value="compact">{zh ? "紧凑排列" : "Compact"}</option>
                      </select>
                    </label>
                    <label className="sn-field">
                      <span className="sn-label">{zh ? "区块明暗" : "Surface Tone"}</span>
                      <select
                        className="sn-select"
                        disabled={!canEdit}
                        value={String(block.tone ?? "")}
                        onChange={(e) => {
                          const val = e.target.value;
                          const copy = blocks.map((b, idx) => {
                            if (idx !== index) return b;
                            const next = { ...b };
                            if (val) next.tone = val;
                            else delete next.tone;
                            return next;
                          });
                          updateBlocks(copy);
                        }}
                      >
                        <option value="">{zh ? "跟随主题" : "Theme default"}</option>
                        <option value="light">{zh ? "浅色通透" : "Light"}</option>
                        <option value="sage">{zh ? "暖灰石膏" : "Warm Sage"}</option>
                        <option value="dark">{zh ? "深色旗舰" : "Dark"}</option>
                      </select>
                    </label>
                  </div>

                  {Array.isArray(block.items) && block.items.length > 0 && (
                    <div className="sn-block-items-list">
                      <span className="sn-label">
                        {zh
                          ? `子项内容 (${block.items.length})`
                          : `Block Items (${block.items.length})`}
                      </span>
                      {block.items.slice(0, 6).map((it: any, iIdx: number) => (
                        <div key={iIdx} className="sn-block-subitem">
                          <input
                            className="sn-input"
                            disabled={!canEdit}
                            value={String(it.title ?? "")}
                            onChange={(e) =>
                              patchBlockItem(index, iIdx, "title", e.target.value)
                            }
                          />
                          <input
                            className="sn-input"
                            disabled={!canEdit}
                            value={String(it.body ?? "")}
                            onChange={(e) =>
                              patchBlockItem(index, iIdx, "body", e.target.value)
                            }
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {canEdit && (
                    <div className="sn-block-ai-box">
                      <button
                        type="button"
                        className="sn-block-ai-trigger"
                        onClick={() => {
                          setAiBlockKey(aiOpen ? null : key);
                          setAiConsent(false);
                        }}
                      >
                        <Sparkles size={12} aria-hidden="true" />
                        <span>
                          {zh
                            ? "单区块 AI 微调（仅改本区块）"
                            : "AI Rewrite This Block"}
                        </span>
                      </button>
                      {aiOpen && (
                        <div className="sn-block-ai-form">
                          <input
                            className="sn-input"
                            disabled={aiRewriting || diffs.length > 0}
                            value={aiInstruction}
                            onChange={(e) => setAiInstruction(e.target.value)}
                            placeholder={
                              diffs.length > 0
                                ? zh
                                  ? "请先保存当前手动草稿后再用 AI 微调"
                                  : "Save manual edits first before AI rewrite"
                                : zh
                                  ? "例：精简成 2 句并突出交付周期与质检标准"
                                  : "e.g., Tighten copy and emphasize lead time"
                            }
                          />
                          <label className="sn-switch-row is-inline">
                            <span className="sn-switch">
                              <input
                                type="checkbox"
                                checked={aiConsent}
                                disabled={aiRewriting || diffs.length > 0}
                                onChange={(e) => setAiConsent(e.target.checked)}
                              />
                              <span className="sn-switch-track" />
                            </span>
                            <span className="sn-switch-copy is-inline">
                              <small>
                                {zh
                                  ? "同意仅使用已确认事实改写本区块"
                                  : "Consent to rewrite this block from verified facts"}
                              </small>
                            </span>
                          </label>
                          <button
                            type="button"
                            className="sn-btn is-sm is-primary is-full"
                            disabled={
                              aiRewriting ||
                              diffs.length > 0 ||
                              !aiConsent ||
                              aiInstruction.trim().length < 3
                            }
                            onClick={() => void handleSingleBlockAiRewrite(key)}
                          >
                            {aiRewriting ? (
                              <Loader2
                                size={12}
                                className="sp-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <Sparkles size={12} aria-hidden="true" />
                            )}
                            <span>
                              {aiRewriting
                                ? zh
                                  ? "AI 改写中…"
                                  : "Rewriting…"
                                : zh
                                  ? "执行单区块改写"
                                  : "Rewrite Block"}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {canEdit && (
        <div className="sn-block-footer">
          <button
            type="button"
            className="sn-btn is-sm"
            disabled={previewing || saving}
            onClick={() => void handlePreviewDraft()}
          >
            {previewing ? (
              <Loader2 size={12} className="sp-spin" aria-hidden="true" />
            ) : (
              <Eye size={12} aria-hidden="true" />
            )}
            <span>{zh ? "预览草稿" : "Preview"}</span>
          </button>
          <button
            type="button"
            className="sn-btn is-sm is-primary"
            disabled={saving || diffs.length === 0}
            onClick={() => void handleSave()}
          >
            {saving ? (
              <Loader2 size={12} className="sp-spin" aria-hidden="true" />
            ) : (
              <Save size={12} aria-hidden="true" />
            )}
            <span>
              {diffs.length > 0
                ? zh
                  ? `保存 (${diffs.length})`
                  : `Save (${diffs.length})`
                : zh
                  ? "已同步"
                  : "Saved"}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
