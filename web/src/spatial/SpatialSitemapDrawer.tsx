import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Check,
  FileText,
  Home,
  Loader2,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import { api, ApiError } from "../api";
import { errors, messages, type Locale } from "../i18n";
import { moveNode, orderedNodes } from "../site-plan";
import { useSpatialShell } from "./SpatialShellContext";

type Role = "admin" | "editor" | "viewer";
type Row = Record<string, any>;

const PAGE_TYPES: Array<{ value: string; zh: string; en: string }> = [
  { value: "home", zh: "首页", en: "Home" },
  { value: "category", zh: "产品系列", en: "Category" },
  { value: "product", zh: "产品详情", en: "Product" },
  { value: "about", zh: "关于我们", en: "About" },
  { value: "factory", zh: "工厂与产能", en: "Factory" },
  { value: "certifications", zh: "资质与认证", en: "Certifications" },
  { value: "customization", zh: "OEM/ODM 定制", en: "OEM / ODM" },
  { value: "solution", zh: "行业方案", en: "Solution" },
  { value: "resources", zh: "资料与下载", en: "Resources" },
  { value: "faq", zh: "常见问题", en: "FAQ" },
  { value: "contact", zh: "联系与询盘", en: "Contact" },
];

function errText(err: unknown, locale: Locale): string {
  const code = err instanceof ApiError ? err.code : "";
  return errors[code]?.[locale === "zh" ? 0 : 1] ?? messages[locale].failed;
}

export function SpatialSitemapDrawer({
  siteId,
  locale,
  role,
}: {
  siteId: string;
  locale: Locale;
  role: Role;
}) {
  const zh = locale === "zh";
  const canEdit = role !== "viewer";
  const isAdmin = role === "admin";
  const navigate = useNavigate();
  const { closeDrawer, refreshSites } = useSpatialShell();

  const [site, setSite] = useState<Row | null>(null);
  const [pages, setPages] = useState<Row[]>([]);
  const [products, setProducts] = useState<Row[]>([]);
  const [nodes, setNodes] = useState<Row[]>([]);
  const [strategy, setStrategy] = useState<Row | undefined>(undefined);
  const [showDetail, setShowDetail] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string>("");
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null,
  );

  const loadAll = useCallback(() => {
    if (!siteId) {
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    void Promise.all([
      api<Row>(`/sites/${siteId}`),
      api<{ items?: Row[] }>(`/sites/${siteId}/pages`).catch(() => ({ items: [] })),
      api<{ items?: Row[] }>("/products?limit=100").catch(() => ({ items: [] })),
    ])
      .then(([s, p, prod]) => {
        if (!alive) return;
        setSite(s);
        setPages(p.items ?? []);
        setProducts((prod.items ?? []).filter((x) => x.status !== "archived"));
        const initialNodes: Row[] = s?.plan?.nodes?.length
          ? s.plan.nodes
          : [
              {
                key: "home",
                path: "/",
                title: s?.name || "Home",
                type: "home",
                parentKey: null,
                productId: null,
                keywords: [],
                intent: "source",
              },
            ];
        setNodes(initialNodes);
        setStrategy(s?.plan?.strategy);
        setSelectedKey((prev) =>
          initialNodes.some((n) => n.key === prev)
            ? prev
            : (initialNodes[0]?.key ?? ""),
        );
        setDirty(false);
      })
      .catch((err) => {
        if (alive) setNotice({ kind: "err", text: errText(err, locale) });
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [siteId, locale]);

  useEffect(() => loadAll(), [loadAll]);

  const ordered = useMemo(() => orderedNodes(nodes), [nodes]);
  const activeNode =
    ordered.find((n) => n.key === selectedKey) ?? ordered[0] ?? null;

  const pageByKey = useMemo(() => {
    const map = new Map<string, Row>();
    for (const p of pages) {
      if (p.key) map.set(String(p.key), p);
      if (p.path) map.set(String(p.path), p);
    }
    return map;
  }, [pages]);

  const activePage = activeNode
    ? (pageByKey.get(String(activeNode.key)) ??
      pageByKey.get(String(activeNode.path)) ??
      null)
    : null;

  const updateNode = (key: string, patch: Row) => {
    setDirty(true);
    setNotice(null);
    setNodes((old) => old.map((n) => (n.key === key ? { ...n, ...patch } : n)));
  };

  const moveSibling = (node: Row, delta: -1 | 1) => {
    const siblings = ordered.filter((x) => x.parentKey === node.parentKey);
    const idx = siblings.findIndex((x) => x.key === node.key);
    const target = siblings[idx + delta];
    if (!target) return;
    setDirty(true);
    setNodes((old) =>
      delta < 0 ? moveNode(old, node.key, target.key) : moveNode(old, target.key, node.key),
    );
  };

  const addNode = () => {
    if (!canEdit || nodes.length >= 50) return;
    const key = "page-" + crypto.randomUUID().slice(0, 8);
    const homeKey = nodes.find((n) => n.type === "home")?.key ?? null;
    setNodes((old) => [
      ...old,
      {
        key,
        path: "/" + key,
        title: zh ? "新页面" : "New Page",
        type: "about",
        parentKey: homeKey,
        productId: null,
        keywords: [],
        intent: "learn",
      },
    ]);
    setSelectedKey(key);
    setShowDetail(true);
    setDirty(true);
    setNotice(null);
  };

  const removeNode = (node: Row) => {
    if (!canEdit || node.type === "home") return;
    setNodes((old) =>
      old
        .filter((x) => x.key !== node.key)
        .map((x) =>
          x.parentKey === node.key ? { ...x, parentKey: node.parentKey } : x,
        ),
    );
    setDirty(true);
    setNotice(null);
  };

  async function savePlan() {
    if (!site || !canEdit || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const updated = await api<Row>(`/sites/${site.id}/plan`, "PUT", {
        revision: site.planRevision,
        nodes: nodes.map(({ depth: _depth, ...n }) => n),
        ...(strategy
          ? {
              strategy: {
                ...strategy,
                navigation: (strategy.navigation ?? [])
                  .map((g: Row) => ({
                    ...g,
                    nodeKeys: (g.nodeKeys ?? []).filter((k: string) =>
                      nodes.some((n) => n.key === k),
                    ),
                  }))
                  .filter((g: Row) => g.nodeKeys.length),
              },
            }
          : {}),
        keywords: site.plan?.keywords ?? [],
        clusters: site.plan?.clusters ?? [],
      });
      setSite(updated);
      setDirty(false);
      refreshSites();
      setNotice({ kind: "ok", text: zh ? "栏目结构已保存" : "Sitemap saved" });
    } catch (err) {
      setNotice({ kind: "err", text: errText(err, locale) });
    } finally {
      setBusy(false);
    }
  }

  async function confirmPlan() {
    if (!site || !isAdmin || busy || dirty) return;
    setBusy(true);
    setNotice(null);
    try {
      const updated = await api<Row>(`/sites/${site.id}/plan/confirm`, "POST", {
        revision: site.planRevision,
      });
      setSite(updated);
      refreshSites();
      setNotice({ kind: "ok", text: zh ? "栏目结构已确认" : "Sitemap confirmed" });
    } catch (err) {
      setNotice({ kind: "err", text: errText(err, locale) });
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="sn-empty-state" role="status">
        <Loader2 size={18} className="sp-spin" />
        <p>{zh ? "正在加载栏目结构…" : "Loading sitemap…"}</p>
      </div>
    );
  }

  if (!site) {
    return (
      <div className="sn-empty-state">
        <p>{zh ? "请先选择一个站点" : "Select a site first"}</p>
      </div>
    );
  }

  return (
    <div className="sn-drawer-split sn-sitemap-split" data-detail={showDetail && !!activeNode}>
      {/* Left: Hierarchical Sitemap Tree */}
      <div className="sn-drawer-col sn-sitemap-tree-col">
        <div className="sn-drawer-col-head">
          <div>
            <strong>{zh ? `全部栏目 (${ordered.length})` : `Pages (${ordered.length})`}</strong>
            <span
              className={"sn-badge " + (site.planConfirmed ? "is-teal" : "is-amber")}
            >
              {site.planConfirmed
                ? zh
                  ? "结构已确认"
                  : "Confirmed"
                : zh
                  ? "待确认"
                  : "Draft"}
            </span>
          </div>
          {canEdit && (
            <button
              type="button"
              className="sn-btn is-sm"
              disabled={busy || nodes.length >= 50}
              onClick={addNode}
            >
              <Plus size={13} aria-hidden="true" />
              <span>{zh ? "新增页面" : "Add page"}</span>
            </button>
          )}
        </div>

        <div className="sn-sitemap-list" role="listbox" aria-label={zh ? "网站栏目树" : "Sitemap tree"}>
          {ordered.map((n) => {
            const matched =
              pageByKey.get(String(n.key)) ?? pageByKey.get(String(n.path));
            const isActive = activeNode?.key === n.key;
            const depth = Math.min(2, Number(n.depth ?? 0));
            return (
              <div
                key={n.key}
                className={
                  "sn-sitemap-row" +
                  (isActive ? " is-active" : "") +
                  (depth === 1 ? " is-depth-1" : depth >= 2 ? " is-depth-2" : "")
                }
              >
                <button
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  className="sn-sitemap-select"
                  onClick={() => { setSelectedKey(n.key); setShowDetail(true); }}
                >
                  {n.type === "home" ? (
                    <Home size={13} aria-hidden="true" />
                  ) : (
                    <FileText size={13} aria-hidden="true" />
                  )}
                  <span className="sn-sitemap-copy">
                    <strong>{n.title || n.key}</strong>
                    <small>{n.path}</small>
                  </span>
                  {matched && (
                    <span
                      className={
                        "s45-s4-dot " +
                        (matched.status === "approved" ? "is-ok" : "is-warn")
                      }
                      title={
                        matched.status === "approved"
                          ? zh
                            ? "已批准"
                            : "Approved"
                          : zh
                            ? "待审核"
                            : "Draft"
                      }
                    />
                  )}
                </button>
                {canEdit && (
                  <div className="sn-sitemap-row-acts">
                    <button
                      type="button"
                      className="sn-icon-btn"
                      aria-label={zh ? "上移" : "Move up"}
                      disabled={busy}
                      onClick={() => moveSibling(n, -1)}
                    >
                      <ArrowUp size={12} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="sn-icon-btn"
                      aria-label={zh ? "下移" : "Move down"}
                      disabled={busy}
                      onClick={() => moveSibling(n, 1)}
                    >
                      <ArrowDown size={12} aria-hidden="true" />
                    </button>
                    {n.type !== "home" && (
                      <button
                        type="button"
                        className="sn-icon-btn is-danger"
                        aria-label={zh ? "删除页面" : "Remove page"}
                        disabled={busy}
                        onClick={() => removeNode(n)}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Right: Selected Node Inspector + Save/Confirm Footer */}
      <div className="sn-drawer-col sn-sitemap-detail-col">
        <button type="button" className="sn-btn sn-list-back" onClick={() => setShowDetail(false)}>
          {zh ? "返回全部栏目" : "Back to all pages"}
        </button>
        {notice && (
          <div
            className={"sn-notice " + (notice.kind === "ok" ? "is-ok" : "is-err")}
            role="status"
          >
            {notice.text}
          </div>
        )}

        {activeNode ? (
          <div className="sn-sitemap-detail-scroll">
            <div className="sn-sitemap-detail-head">
              <div>
                <h3>{activeNode.title || activeNode.key}</h3>
                <small>{activeNode.path}</small>
              </div>
              {activePage && (
                <button
                  type="button"
                  className="sn-btn is-sm is-primary"
                  onClick={() => {
                    closeDrawer();
                    navigate(`/sites/${site.id}/cockpit?page=${activePage.id}`);
                  }}
                >
                  <span>{zh ? "进入精修" : "Refine"}</span>
                  <ArrowUpRight size={13} aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="sn-settings-group">
              <div className="sn-grid-2">
                <label className="sn-field">
                  <span className="sn-label">{zh ? "页面标题" : "Page Title"}</span>
                  <input
                    className="sn-input"
                    maxLength={120}
                    disabled={!canEdit || busy}
                    value={activeNode.title ?? ""}
                    onChange={(e) =>
                      updateNode(activeNode.key, { title: e.target.value })
                    }
                  />
                </label>
                <label className="sn-field">
                  <span className="sn-label">{zh ? "访问路径" : "URL Path"}</span>
                  <input
                    className="sn-input"
                    maxLength={160}
                    disabled={!canEdit || busy || activeNode.type === "home"}
                    value={activeNode.path ?? ""}
                    onChange={(e) =>
                      updateNode(activeNode.key, { path: e.target.value })
                    }
                  />
                </label>
              </div>

              <div className="sn-grid-2">
                <label className="sn-field">
                  <span className="sn-label">{zh ? "页面类型" : "Page Type"}</span>
                  <select
                    className="sn-select"
                    disabled={!canEdit || busy || activeNode.type === "home"}
                    value={activeNode.type ?? "about"}
                    onChange={(e) =>
                      updateNode(activeNode.key, {
                        type: e.target.value,
                        productId: null,
                      })
                    }
                  >
                    {PAGE_TYPES.map((pt) => (
                      <option key={pt.value} value={pt.value}>
                        {zh ? pt.zh : pt.en}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="sn-field">
                  <span className="sn-label">{zh ? "上级栏目" : "Parent"}</span>
                  <select
                    className="sn-select"
                    disabled={!canEdit || busy || activeNode.type === "home"}
                    value={activeNode.parentKey ?? ""}
                    onChange={(e) =>
                      updateNode(activeNode.key, {
                        parentKey: e.target.value || null,
                      })
                    }
                  >
                    <option value="">{zh ? "顶层页面" : "Top level"}</option>
                    {ordered
                      .filter((n) => n.key !== activeNode.key)
                      .map((n) => (
                        <option key={n.key} value={n.key}>
                          {n.title || n.key} ({n.path})
                        </option>
                      ))}
                  </select>
                </label>
              </div>

              {activeNode.type === "product" && (
                <label className="sn-field">
                  <span className="sn-label">{zh ? "关联产品" : "Linked Product"}</span>
                  <select
                    className="sn-select"
                    disabled={!canEdit || busy}
                    value={activeNode.productId ?? ""}
                    onChange={(e) =>
                      updateNode(activeNode.key, {
                        productId: e.target.value || null,
                      })
                    }
                  >
                    <option value="">{zh ? "未关联" : "None"}</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="sn-field">
                <span className="sn-label">
                  {zh ? "SEO 核心词（逗号分隔）" : "SEO Keywords"}
                </span>
                <input
                  className="sn-input"
                  disabled={!canEdit || busy}
                  value={
                    Array.isArray(activeNode.keywords)
                      ? activeNode.keywords.join(", ")
                      : ""
                  }
                  onChange={(e) =>
                    updateNode(activeNode.key, {
                      keywords: e.target.value
                        .split(/[,，\n]+/)
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                  placeholder="industrial valve, OEM supplier"
                />
              </label>
            </div>

            {Array.isArray(strategy?.navigation) &&
              strategy.navigation.length > 0 && (
                <div className="sn-settings-group">
                  <h4 className="sn-settings-group-title">
                    {zh ? "顶部导航分组名称" : "Top Navigation Labels"}
                  </h4>
                  <div className="sn-grid-2">
                    {strategy.navigation.map((g: Row, idx: number) => (
                      <label key={idx} className="sn-field">
                        <span className="sn-label">
                          {(g.nodeKeys ?? [])
                            .map(
                              (k: string) =>
                                nodes.find((n) => n.key === k)?.title,
                            )
                            .filter(Boolean)
                            .slice(0, 2)
                            .join(" / ") || `Group ${idx + 1}`}
                        </span>
                        <input
                          className="sn-input"
                          maxLength={24}
                          disabled={!canEdit || busy}
                          value={g.label ?? ""}
                          onChange={(e) => {
                            setDirty(true);
                            setStrategy({
                              ...strategy,
                              navigation: strategy.navigation.map(
                                (item: Row, j: number) =>
                                  j === idx
                                    ? { ...item, label: e.target.value }
                                    : item,
                              ),
                            });
                          }}
                        />
                      </label>
                    ))}
                  </div>
                </div>
              )}
          </div>
        ) : null}

        {canEdit && (
          <footer className="sn-sitemap-foot">
            <span className="sn-field-meta">
              {dirty
                ? zh
                  ? "有未保存的结构改动"
                  : "Unsaved changes"
                : site.planConfirmed
                  ? zh
                    ? "当前栏目结构已生效"
                    : "Structure confirmed"
                  : zh
                    ? "保存后可确认结构"
                    : "Save before confirming"}
            </span>
            <div className="sn-sitemap-foot-acts">
              <button
                type="button"
                className="sn-btn is-sm is-primary"
                disabled={busy}
                onClick={() => void savePlan()}
              >
                <Save size={13} aria-hidden="true" />
                <span>{zh ? "保存栏目结构" : "Save Sitemap"}</span>
              </button>
              {isAdmin && !site.planConfirmed && (
                <button
                  type="button"
                  className="sn-btn is-sm"
                  disabled={busy || dirty}
                  onClick={() => void confirmPlan()}
                >
                  <Check size={13} aria-hidden="true" />
                  <span>{zh ? "确认结构" : "Confirm"}</span>
                </button>
              )}
            </div>
          </footer>
        )}
      </div>
    </div>
  );
}
