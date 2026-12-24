import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BookOpenCheck,
  Box,
  Check,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  Film,
  Globe2,
  History,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Plus,
  Radar,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  categoryNames,
  groupMedia,
  loadMedia,
  mediaCaption,
  pendingRawAssets,
  type MediaAsset,
  type MediaCategory,
  type MediaFilter,
} from "./media-library";
import { api, ApiError } from "../api";
import { catalogMessages, catalogText } from "../catalog-i18n";
import type { Locale } from "../i18n";
import { useSpatialShell, type SpatialDrawerKind } from "./SpatialShellContext";
import { SpatialHarvestPanel } from "./SpatialHarvestPanel";
import { SpatialVideoFramesModal } from "./SpatialVideoFramesModal";

type Role = "admin" | "editor" | "viewer";
type Row = Record<string, any>;

function fmtSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fmtDate(iso?: string | null, zh = true): string {
  if (!iso) return "—";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "—";
  return new Date(ts).toLocaleDateString(zh ? "zh-CN" : "en-US");
}

function fmtMimeBadge(mime?: string): string {
  if (!mime) return "FILE";
  if (mime.includes("webp")) return "WEBP";
  if (mime.includes("png")) return "PNG";
  if (mime.includes("jpeg") || mime.includes("jpg")) return "JPG";
  if (mime.includes("pdf")) return "PDF";
  return mime.split("/")[1]?.slice(0, 4).toUpperCase() || "FILE";
}

function fmtFactVal(value?: string | null, unit?: string | null): string {
  const v = String(value ?? "").trim();
  const u = String(unit ?? "").trim();
  if (!u) return v;
  if (!v) return u;
  if (v.toLowerCase().endsWith(u.toLowerCase())) return v;
  return `${v} ${u}`;
}

export function SpatialKbDrawers({
  kind,
  locale,
  role,
  onCountsChange,
}: {
  kind: Exclude<SpatialDrawerKind, "runs">;
  locale: Locale;
  role: Role;
  onCountsChange?: (patch: Partial<{ products: number; assets: number; facts: number }>) => void;
}) {
  if (kind === "products") {
    return (
      <ProductsDrawer
        locale={locale}
        role={role}
        onCount={(n) => onCountsChange?.({ products: n })}
      />
    );
  }
  if (kind === "assets") {
    return (
      <AssetsDrawer
        locale={locale}
        role={role}
        onCount={(n) => onCountsChange?.({ assets: n })}
      />
    );
  }
  if (kind === "facts") {
    return (
      <FactsDrawer
        locale={locale}
        role={role}
        onCount={(n) => onCountsChange?.({ facts: n })}
      />
    );
  }
  return <ScraperDrawer locale={locale} role={role} />;
}

/* ==========================================================================
   05 — Product Library Drawer (产品库)
   ========================================================================== */
function ProductsDrawer({
  locale,
  role,
  onCount,
}: {
  locale: Locale;
  role: Role;
  onCount: (n: number) => void;
}) {
  const zh = locale === "zh";
  const t = catalogText(locale);
  const { openDrawer, closeDrawer, currentSite } = useSpatialShell();

  const [items, setItems] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [showDetail, setShowDetail] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newSku, setNewSku] = useState("");
  const [newCat, setNewCat] = useState("");
  const [newMoq, setNewMoq] = useState("");
  const [newLead, setNewLead] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const onCountRef = useRef(onCount);
  onCountRef.current = onCount;

  const load = useCallback(() => {
    let alive = true;
    setLoading(true);
    setLoadFailed(false);
    void api<{ items?: Row[] }>("/products?limit=100")
      .then((res) => {
        if (!alive) return;
        const list = res.items ?? [];
        setItems(list);
        onCountRef.current(list.length);
        setSelectedId((prev) =>
          prev && list.some((p) => p.id === prev) ? prev : (list[0]?.id ?? ""),
        );
      })
      .catch(() => { if (alive) setLoadFailed(true); })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => load(), [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((p) =>
      `${p.name ?? ""} ${p.sku ?? ""} ${p.category ?? ""} ${p.material ?? ""}`
        .toLowerCase()
        .includes(q),
    );
  }, [items, search]);

  const active =
    filtered.find((p) => p.id === selectedId) ?? filtered[0] ?? null;

  const [datasheetBusy, setDatasheetBusy] = useState(false);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});
  const [datasheetResult, setDatasheetResult] = useState<{
    productId: string;
    fileName: string;
    bytes: number;
    downloadUrl: string;
  } | null>(null);

  async function handleGenerateDatasheet() {
    if (!active || role === "viewer" || datasheetBusy) return;
    setDatasheetBusy(true);
    setNotice("");
    try {
      const res = await api<{
        assetId: string;
        productId: string;
        fileName: string;
        bytes: number;
        downloadUrl: string;
      }>(`/products/${active.id}/datasheet`, "POST", {});
      setDatasheetResult({
        productId: res.productId,
        fileName: res.fileName,
        bytes: res.bytes,
        downloadUrl: res.downloadUrl,
      });
      setNotice(
        zh
          ? `已生成 PDF 规格书 (${res.fileName}) 并自动绑定至该产品`
          : `PDF Datasheet (${res.fileName}) generated and attached`,
      );
      load();
    } catch {
      setNotice(
        zh ? "生成 PDF 规格书失败，请重试。" : "Failed to generate PDF datasheet.",
      );
    } finally {
      setDatasheetBusy(false);
    }
  }

  async function handleQuickCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim() || busy || role === "viewer") return;
    setBusy(true);
    setNotice("");
    try {
      const created = await api<Row>("/products", "POST", {
        name: newName.trim(),
        ...(newSku.trim() ? { sku: newSku.trim() } : {}),
        category: newCat.trim(),
        moq: newMoq.trim(),
        leadTime: newLead.trim(),
        status: "active",
        specs: [],
        certifications: [],
        assetIds: [],
      });
      setCreating(false);
      setNewName("");
      setNewSku("");
      setNewCat("");
      setNewMoq("");
      setNewLead("");
      setSelectedId(created.id);
      load();
    } catch {
      setNotice(zh ? "创建产品失败，请检查输入。" : "Could not create product.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="sn-drawer-subbar">
        {!loading && !loadFailed && <span className="sn-field-meta">{zh ? "共 " + items.length + " 款产品，可在站点设置中选用" : items.length + " products · Select in site settings"}</span>}
        <div className="sn-input-icon-wrap sn-filter-search">
          <Search size={13} aria-hidden="true" />
          <input
            type="search"
            className="sn-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={zh ? "搜索产品、规格或型号…" : "Search products or SKU…"}
          />
        </div>
        <div className="sn-drawer-toolbar-right">
          {role !== "viewer" && (
            <>
              <Link
                to="/products/imports"
                className="sn-btn is-sm"
                onClick={closeDrawer}
              >
                <FileSpreadsheet size={13} aria-hidden="true" />
                <span>{zh ? "Excel 导入" : "Import Excel"}</span>
              </Link>
              <button
                type="button"
                className="sn-btn is-sm is-primary"
                onClick={() => setCreating((v) => !v)}
              >
                <Plus size={13} aria-hidden="true" />
                <span>{zh ? "新建产品" : "Add Product"}</span>
              </button>
            </>
          )}
        </div>
      </div>

      <div className="sn-drawer-split" data-detail={showDetail && !!active}>
        {/* Left Product List */}
        <div className="sn-drawer-col">
          {creating && (
            <form className="sn-deploy-box" onSubmit={(e) => void handleQuickCreate(e)}>
              <strong className="sn-settings-group-title">
                {zh ? "快速新建产品" : "Quick Add Product"}
              </strong>
              <div className="sn-grid-2">
                <label className="sn-field">
                  <span className="sn-label">{zh ? "产品名称 *" : "Name *"}</span>
                  <input
                    className="sn-input"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder={zh ? "如：Arc-3 商用咖啡机" : "e.g. Arc-3 Espresso Machine"}
                  />
                </label>
                <label className="sn-field">
                  <span className="sn-label">{zh ? "型号 / SKU" : "SKU"}</span>
                  <input
                    className="sn-input"
                    value={newSku}
                    onChange={(e) => setNewSku(e.target.value)}
                    placeholder="ARC-3"
                  />
                </label>
                <label className="sn-field">
                  <span className="sn-label">{zh ? "分类" : "Category"}</span>
                  <input
                    className="sn-input"
                    value={newCat}
                    onChange={(e) => setNewCat(e.target.value)}
                    placeholder={zh ? "商用咖啡设备" : "Espresso Machines"}
                  />
                </label>
                <label className="sn-field">
                  <span className="sn-label">{zh ? "起订量 / 交期" : "MOQ"}</span>
                  <input
                    className="sn-input"
                    value={newMoq}
                    onChange={(e) => setNewMoq(e.target.value)}
                    placeholder="10 units"
                  />
                </label>
              </div>
              {notice && <div className="sn-notice is-err">{notice}</div>}
              <div className="sn-page-head-actions">
                <button
                  type="submit"
                  className="sn-btn is-sm is-primary"
                  disabled={busy}
                >
                  {busy ? (zh ? "保存中…" : "Saving…") : zh ? "保存产品" : "Save"}
                </button>
                <button
                  type="button"
                  className="sn-btn is-sm"
                  onClick={() => setCreating(false)}
                >
                  {zh ? "取消" : "Cancel"}
                </button>
              </div>
            </form>
          )}

          {loading ? (
            <div className="sn-empty-state" role="status">
              <Loader2 size={18} className="sp-spin" />
              <p>{zh ? "正在加载产品库…" : "Loading products…"}</p>
            </div>
          ) : loadFailed ? (
            <div className="sn-empty-state" role="alert">
              <p>{zh ? "产品库暂时无法加载，请稍后重试。" : "Unable to load products. Please try again shortly."}</p>
              <button className="sn-btn" type="button" onClick={() => load()}>{zh ? "重试" : "Retry"}</button>
            </div>
          ) : !filtered.length ? (
            <div className="sn-empty-state">
              <span className="sn-empty-icon">
                <Box size={20} />
              </span>
              <h3>{zh ? "暂无产品" : "No products"}</h3>
              <p>
                {zh
                  ? "新建产品或导入 Excel 报价表，自动生成产品详情与规格表。"
                  : "Add products or import an Excel catalog to build product pages."}
              </p>
            </div>
          ) : (
            filtered.map((p) => {
              const imgId = p.primaryImageId || p.assetIds?.[0];
              const showImg = Boolean(imgId && !brokenThumbs[String(imgId)]);
              const isSelected = active?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  className={"sn-list-card" + (isSelected ? " is-active" : "")}
                  onClick={() => { setSelectedId(p.id); setShowDetail(true); }}
                >
                  <div className="sn-list-card-lead">
                    <span className="sn-thumb-sq">
                      {showImg ? (
                        <img
                          src={`/api/v1/assets/${imgId}?variant=thumb`}
                          alt=""
                          loading="lazy"
                          onError={() =>
                            setBrokenThumbs((old) => ({
                              ...old,
                              [String(imgId)]: true,
                            }))
                          }
                        />
                      ) : (
                        <Box size={18} />
                      )}
                    </span>
                    <div className="sn-list-card-copy">
                      <strong>{p.name}</strong>
                      <small>
                        {[p.category, p.sku].filter(Boolean).join(" · ") || "—"}
                      </small>
                    </div>
                  </div>
                  <div className="sn-list-card-meta">
                    <span
                      className={
                        "sn-badge " +
                        (p.status === "active"
                          ? "is-teal"
                          : p.status === "draft"
                            ? "is-amber"
                            : "")
                      }
                    >
                      <span className="sn-dot" />
                      {t(p.status || "draft")}
                    </span>
                    <time>{fmtDate(p.updatedAt, zh)}</time>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Product Inspector */}
        <div className="sn-drawer-col is-right">
          <button type="button" className="sn-btn sn-list-back" onClick={() => setShowDetail(false)}>
            {zh ? "返回列表" : "Back to list"}
          </button>
        {active ? (
            <>
              <div className="sn-inspector-hero">
                <span className="sn-thumb-sq is-lg">
                  {active.assetIds?.[0] ? (
                    <img
                      src={`/api/v1/assets/${active.assetIds[0]}?variant=thumb`}
                      alt={active.name}
                    />
                  ) : (
                    <Box size={24} />
                  )}
                </span>
                <div>
                  <h3>{active.name}</h3>
                  <div className="sn-site-pills">
                    {active.sku && <span className="sn-badge">SKU: {active.sku}</span>}
                    <span
                      className={
                        "sn-badge " +
                        (active.status === "active" ? "is-teal" : "is-amber")
                      }
                    >
                      <span className="sn-dot" />
                      {t(active.status || "draft")}
                    </span>
                  </div>
                </div>
              </div>

              {currentSite && (
                <div className="sn-binding-banner">
                  <span>
                    <Check size={13} aria-hidden="true" />{" "}
                    {zh
                      ? `已接入站点「${currentSite.name}」产品目录与详情节点`
                      : `Available for "${currentSite.name}" catalog & product nodes`}
                  </span>
                </div>
              )}

              <div>
                <p className="sn-section-label">{zh ? "基本信息" : "Basic Info"}</p>
                <dl className="sn-spec-grid">
                  <div className="sn-spec-cell">
                    <dt>{zh ? "分类" : "Category"}</dt>
                    <dd>{active.category || "—"}</dd>
                  </div>
                  <div className="sn-spec-cell">
                    <dt>{zh ? "来源" : "Source"}</dt>
                    <dd>{t(active.source || "manual")}</dd>
                  </div>
                  <div className="sn-spec-cell">
                    <dt>{zh ? "起订量 (MOQ)" : "MOQ"}</dt>
                    <dd>{active.moq || "—"}</dd>
                  </div>
                  <div className="sn-spec-cell">
                    <dt>{zh ? "交期" : "Lead Time"}</dt>
                    <dd>{active.leadTime || "—"}</dd>
                  </div>
                  {active.material && (
                    <div className="sn-spec-cell is-wide">
                      <dt>{zh ? "材质" : "Material"}</dt>
                      <dd>{active.material}</dd>
                    </div>
                  )}
                  <div className="sn-spec-cell">
                    <dt>{zh ? "更新时间" : "Updated"}</dt>
                    <dd>{fmtDate(active.updatedAt, zh)}</dd>
                  </div>
                </dl>
              </div>

              {active.specs?.length > 0 && (
                <div>
                  <p className="sn-section-label">
                    {zh ? "技术规格" : "Technical Specs"}
                  </p>
                  <dl className="sn-spec-grid">
                    {active.specs.slice(0, 8).map((sp: Row) => (
                      <div key={sp.code || sp.name} className="sn-spec-cell">
                        <dt>{sp.name}</dt>
                        <dd>{fmtFactVal(sp.value, sp.unit)}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              {role !== "viewer" && (
                <div className="sn-deploy-box sn-datasheet-card">
                  <div className="sn-field-head">
                    <strong>
                      {zh ? "PDF 产品规格书 (留资下载)" : "PDF Product Datasheet"}
                    </strong>
                    <button
                      type="button"
                      className="sn-btn is-sm is-primary"
                      disabled={datasheetBusy}
                      onClick={() => void handleGenerateDatasheet()}
                    >
                      {datasheetBusy ? (
                        <Loader2 size={12} className="sp-spin" aria-hidden="true" />
                      ) : (
                        <FileText size={12} aria-hidden="true" />
                      )}
                      <span>
                        {datasheetBusy
                          ? zh
                            ? "生成中…"
                            : "Generating…"
                          : zh
                            ? "一键生成 PDF"
                            : "Generate PDF"}
                      </span>
                    </button>
                  </div>
                  <span className="sn-field-meta">
                    {zh
                      ? "自动整合产品参数与已确认认证事实，生成标准 B2B 规格书并自动展示在产品详情页。"
                      : "Compiles verified specs and certifications into a downloadable B2B datasheet on product pages."}
                  </span>
                  {datasheetResult && datasheetResult.productId === active.id && (
                    <a
                      className="sn-btn is-sm"
                      href={datasheetResult.downloadUrl}
                    >
                      <Download size={12} aria-hidden="true" />
                      <span>
                        {datasheetResult.fileName} ({fmtSize(datasheetResult.bytes)})
                      </span>
                    </a>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="sn-empty-state">
              <p>{zh ? "选择左侧产品查看规格详情" : "Select a product to inspect"}</p>
            </div>
          )}
        </div>
      </div>

      <footer className="sn-drawer-foot" data-detail={showDetail && !!active}>
        <div className="sn-page-head-actions">
          {active && (
            <>
              <Link
                to={`/products/${active.id}`}
                className="sn-btn is-sm"
                onClick={closeDrawer}
              >
                <Edit3 size={13} aria-hidden="true" />
                <span>{role === "viewer" ? (zh ? "查看详情" : "View") : zh ? "编辑产品" : "Edit"}</span>
              </Link>
              <button
                type="button"
                className="sn-btn is-sm"
                onClick={() => openDrawer("facts")}
              >
                <BookOpenCheck size={13} aria-hidden="true" />
                <span>{zh ? "核对关联事实" : "Review Facts"}</span>
              </button>
            </>
          )}
        </div>
      </footer>
    </>
  );
}

/* ==========================================================================
   06 — Media & Assets DAM Drawer (素材与图片)
   ========================================================================== */
function AssetsDrawer({
  locale,
  role,
  onCount,
}: {
  locale: Locale;
  role: Role;
  onCount: (n: number) => void;
}) {
  const zh = locale === "zh";
  const fileRef = useRef<HTMLInputElement>(null);

  const [items, setItems] = useState<MediaAsset[]>([]);
  const [filter, setFilter] = useState<MediaFilter>("all");
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const gridRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [showDetail, setShowDetail] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [extractConsent, setExtractConsent] = useState(false);
  const [extractBusy, setExtractBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [harvestOpen, setHarvestOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  // S67-B: 4-in-1 Industry-Agnostic Zero-Brush OEM Purification & Studio Restage
  const [products, setProducts] = useState<Array<{ id: string; name: string }>>(
    [],
  );
  const [purifyMode, setPurifyMode] = useState<
    "auto_blank_oem" | "auto_your_brand" | "documentary_hd" | "studio_restyle"
  >("auto_blank_oem");
  const [purifyLogoText, setPurifyLogoText] = useState("YOUR LOGO");
  const [purifyReplaceOnProduct, setPurifyReplaceOnProduct] = useState(true);
  const [batchPurifyConsent, setBatchPurifyConsent] = useState(false);
  const [batchPurifyBusy, setBatchPurifyBusy] = useState(false);
  const [restagePreset, setRestagePreset] = useState<
    | "cleanroom-lab"
    | "industrial-showroom"
    | "minimal-stone"
    | "architectural-daylight"
    | "dark-flagship"
    | "custom"
  >("minimal-stone");
  const [restageCustom, setRestageCustom] = useState("");
  const [restageProductId, setRestageProductId] = useState("");
  const [restageConsent, setRestageConsent] = useState(false);
  const [restageBusy, setRestageBusy] = useState(false);
  const [restageResult, setRestageResult] = useState<{
    id: string;
    sourceAssetId: string;
    scenePreset: string;
  } | null>(null);

  const onCountRef = useRef(onCount);
  onCountRef.current = onCount;

  const reload = () => setRevision((n) => n + 1);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setFailed(false);
    void loadMedia(api, () => !alive)
      .then((list) => {
        if (!alive || !list) return;
        setItems(list);
        onCountRef.current(list.length);
        setFilter((value) =>
          list.some((a) => a.mediaCategory === value) ? value : "all",
        );
      })
      .catch(() => {
        if (alive) setFailed(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [revision]);

  useEffect(() => {
    if (role === "viewer") return;
    let alive = true;
    void api<{ items?: Array<{ id: string; name: string }> }>(
      "/products?limit=50",
    )
      .then((res) => {
        if (alive) setProducts(res.items ?? []);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [role]);

  const { pendingIds: rawHarvestIds, purifiedSourceIds } = useMemo(
    () => pendingRawAssets(items),
    [items],
  );

  async function handleOemPurify() {
    if (!active || !restageConsent || restageBusy || role === "viewer") return;
    if (
      purifyMode === "studio_restyle" &&
      restagePreset === "custom" &&
      restageCustom.trim().length < 5
    ) {
      setNotice(
        zh
          ? "请填写至少 5 个字的棚拍场景描述。"
          : "Enter at least 5 characters for a custom scene.",
      );
      return;
    }
    setRestageBusy(true);
    setNotice("");
    try {
      const res = await api<{
        id: string;
        sourceAssetId: string;
        mode: string;
        purifyStatus: "purified";
        attachedProductId: string | null;
        replacedOnProduct: boolean;
      }>(
        `/assets/${active.id}/oem-purify`,
        "POST",
        {
          mode: purifyMode,
          ...(purifyMode === "auto_your_brand" && purifyLogoText.trim()
            ? { customLogoText: purifyLogoText.trim().slice(0, 24) }
            : {}),
          ...(purifyMode === "studio_restyle"
            ? {
                scenePreset: restagePreset,
                ...(restagePreset === "custom"
                  ? { customScene: restageCustom.trim() }
                  : {}),
              }
            : {}),
          ...(restageProductId
            ? {
                productId: restageProductId,
                replaceOnProduct: purifyReplaceOnProduct,
              }
            : {}),
          consent: true,
        },
        { "Idempotency-Key": crypto.randomUUID() },
      );
      setRestageResult({
        id: res.id,
        sourceAssetId: res.sourceAssetId,
        scenePreset: res.mode,
      });
      setRestageConsent(false);
      setNotice(
        zh
          ? res.replacedOnProduct
            ? "OEM 净化完成，并已自动替换对应产品上的原待去标图。"
            : res.attachedProductId
              ? "OEM 净化完成，并已绑定至所选产品。"
              : "OEM 净化完成，已存入素材库（标记为已净化）。"
          : res.replacedOnProduct
            ? "OEM purification complete and replaced the raw photo on the selected product."
            : res.attachedProductId
              ? "OEM purification complete and attached to the selected product."
              : "OEM purification complete and saved to your media library.",
      );
      reload();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "";
      const catalogMap = catalogMessages as Record<
        string,
        readonly [string, string]
      >;
      setNotice(
        catalogMap[code]?.[zh ? 0 : 1] ??
          (zh
            ? "OEM 净化暂未成功，请稍后重试或检查图像额度。"
            : "OEM purification failed. Please try again."),
      );
    } finally {
      setRestageBusy(false);
    }
  }

  async function handleBatchPurifyRaw() {
    if (!rawHarvestIds.length || !batchPurifyConsent || batchPurifyBusy || role === "viewer")
      return;
    setBatchPurifyBusy(true);
    setNotice("");
    try {
      const batch = rawHarvestIds.slice(0, 8);
      const res = await api<{
        total: number;
        succeeded: number;
        failed: number;
      }>(
        "/assets/batch-purify",
        "POST",
        {
          assetIds: batch,
          mode: "auto_blank_oem",
          consent: true,
        },
        { "Idempotency-Key": crypto.randomUUID() },
      );
      setBatchPurifyConsent(false);
      setNotice(
        zh
          ? `批量 OEM 去标完成：成功净化 ${res.succeeded}/${res.total} 张${res.failed ? `（失败 ${res.failed} 张）` : ""}。`
          : `Batch OEM purify complete: ${res.succeeded}/${res.total} succeeded${res.failed ? ` (${res.failed} failed)` : ""}.`,
      );
      reload();
    } catch {
      setNotice(
        zh
          ? "批量 OEM 去标失败，请检查图像服务或套餐额度。"
          : "Batch OEM purification failed.",
      );
    } finally {
      setBatchPurifyBusy(false);
    }
  }

  const { filters, selected, sections, count } = useMemo(
    () => groupMedia(items, search, filter),
    [items, search, filter],
  );
  const categoryName = (key: MediaCategory) => categoryNames[key][zh ? 0 : 1];
  const active =
    failed || loading
      ? null
      : (sections
          .flatMap((section) => section.rows)
          .find((a) => a.id === selectedId) ??
        sections[0]?.rows[0] ??
        null);

  useEffect(() => {
    setExtractConsent(false);
    setRestageConsent(false);
    setRestageProductId("");
    setRestageCustom("");
    setLightboxUrl(null);
    detailRef.current?.scrollTo(0, 0);
  }, [active?.id]);

  function chooseFilter(key: MediaFilter) {
    setFilter(key);
    setSelectedId("");
    setShowDetail(false);
    setNotice("");
    gridRef.current?.scrollTo(0, 0);
  }

  function changeSearch(value: string) {
    setSearch(value);
    chooseFilter(selected);
  }

  async function handleUpload(files: FileList | null) {
    if (!files?.length || uploading || role === "viewer") return;
    let uploaded: { id: string; category: MediaCategory } | undefined;
    setUploading(true);
    setNotice("");
    try {
      for (const f of Array.from(files)) {
        const body = new FormData();
        const category = f.type === "application/pdf" ? "document" : "image";
        body.set("kind", category);
        body.set("file", f);
        const { id } = await api<{ id: string }>("/assets", "POST", body);
        uploaded = { id, category };
      }
      setNotice(
        zh
          ? `已上传 ${files.length} 个文件`
          : `Uploaded ${files.length} file(s)`,
      );
    } catch {
      setNotice(zh ? "上传失败，请检查文件格式与大小。" : "Upload failed.");
    } finally {
      if (uploaded) {
        setSearch("");
        setFilter(uploaded.category);
        setSelectedId(uploaded.id);
        setShowDetail(false);
        reload();
      }
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function handleExtract() {
    if (!active || !extractConsent || extractBusy || role === "viewer") return;
    setExtractBusy(true);
    setNotice("");
    try {
      await api("/facts/extractions", "POST", {
        kind: "asset",
        id: active.id,
        consent: true,
      });
      setExtractConsent(false);
      setNotice(
        zh
          ? "已提交 AI 资料提取，完成后结果将进入「公司事实」待核对列表。"
          : "Extraction queued; results will appear in Company Facts.",
      );
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "";
      const catalogMap = catalogMessages as Record<
        string,
        readonly [string, string]
      >;
      setNotice(
        catalogMap[code]?.[zh ? 0 : 1] ??
          (zh ? "提取提交失败，请检查 AI 配置。" : "Extraction failed."),
      );
    } finally {
      setExtractBusy(false);
    }
  }

  async function handleDelete() {
    if (!active || role === "viewer") return;
    if (
      !window.confirm(
        zh ? `确定删除「${active.fileName}」？` : `Delete ${active.fileName}?`,
      )
    ) {
      return;
    }
    try {
      await api(`/assets/${active.id}`, "DELETE");
      chooseFilter(selected);
      reload();
    } catch {
      setNotice(
        zh
          ? "该素材正在被页面或产品引用，无法删除。"
          : "Asset is referenced and cannot be deleted.",
      );
    }
  }

  return (
    <>
      <div className="sn-drawer-subbar sn-media-toolbar">
        <div className="sn-input-icon-wrap sn-filter-search">
          <Search size={13} aria-hidden="true" />
          <input
            type="search"
            className="sn-input"
            value={search}
            aria-label={zh ? "搜索素材" : "Search media"}
            onChange={(e) => changeSearch(e.target.value)}
            placeholder={
              zh ? "搜索文件名、类型或格式…" : "Search name, type or format…"
            }
          />
        </div>
        <div className="sn-drawer-toolbar-right">
          {role !== "viewer" && (
            <>
              <input
                ref={fileRef}
                type="file"
                multiple
                hidden
                accept="image/png,image/jpeg,image/webp,application/pdf"
                onChange={(e) => void handleUpload(e.target.files)}
              />
              <button
                type="button"
                className={"sn-btn is-sm" + (harvestOpen ? " is-active" : "")}
                onClick={() => {
                  setHarvestOpen((v) => !v);
                  setVideoOpen(false);
                }}
              >
                <Radar size={13} aria-hidden="true" />
                <span>{zh ? "声呐采图" : "Sonar Harvest"}</span>
              </button>
              <button
                type="button"
                className={"sn-btn is-sm" + (videoOpen ? " is-active" : "")}
                onClick={() => {
                  setVideoOpen((v) => !v);
                  setHarvestOpen(false);
                }}
              >
                <Film size={13} aria-hidden="true" />
                <span>{zh ? "视频抽帧" : "Video Frames"}</span>
              </button>
              <button
                type="button"
                className="sn-btn is-sm is-primary"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
              >
                <UploadCloud size={13} aria-hidden="true" />
                <span>
                  {uploading
                    ? zh
                      ? "上传中…"
                      : "Uploading…"
                    : zh
                      ? "上传文件"
                      : "Upload"}
                </span>
              </button>
            </>
          )}
        </div>
        {filters.length > 0 && !failed && (
          <div
            className="sn-media-filters"
            role="group"
            aria-label={zh ? "素材分类" : "Media categories"}
          >
            <button
              type="button"
              aria-pressed={selected === "all"}
              onClick={() => chooseFilter("all")}
            >
              {zh ? "全部" : "All"} <span>{count}</span>
            </button>
            {filters.map(({ key, matches }) => (
              <button
                key={key}
                type="button"
                data-category={key}
                aria-pressed={selected === key}
                onClick={() => chooseFilter(key)}
              >
                {categoryName(key)} <span>{matches.length}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {notice && (
        <div className="sn-drawer-top">
          <div className="sn-notice is-info">{notice}</div>
        </div>
      )}

      {harvestOpen && role !== "viewer" && (
        <div className="sn-drawer-top">
          <SpatialHarvestPanel
            locale={locale}
            products={products}
            onClose={() => setHarvestOpen(false)}
            onHarvestComplete={() => {
              setNotice(
                zh
                  ? "声呐采图已完成并存入素材库（已标记 RAW 待去标）。"
                  : "Sonar harvest completed and saved to your media library (tagged RAW).",
              );
              reload();
            }}
          />
        </div>
      )}

      {videoOpen && role !== "viewer" && (
        <div className="sn-drawer-top">
          <SpatialVideoFramesModal
            locale={locale}
            onClose={() => setVideoOpen(false)}
            onSaved={(savedCount) => {
              setNotice(
                zh
                  ? `已从视频抽取 ${savedCount} 帧存入素材库，可在右侧一键单反级超清无标复刻。`
                  : `Saved ${savedCount} video frame(s) to media library. Ready for Documentary HD restore.`,
              );
              reload();
            }}
          />
        </div>
      )}

      {role !== "viewer" && rawHarvestIds.length > 0 && (
        <div className="sn-drawer-top">
          <div className="sn-purify-batch-bar">
            <div className="sn-purify-batch-info">
              <strong>
                {zh
                  ? `发现 ${rawHarvestIds.length} 张待去标原始图（RAW）`
                  : `${rawHarvestIds.length} raw harvested image(s) pending OEM purification`}
              </strong>
              <span className="sn-field-meta">
                {zh
                  ? "一键擦除第三方品牌标志与水印，生成纯净无标 OEM 实拍（单次最多 8 张）"
                  : "Erase competitor marks & watermarks into clean blank OEM samples (up to 8 per batch)"}
              </span>
            </div>
            <div className="sn-purify-batch-controls">
              <label className="sn-purify-consent-inline">
                <input
                  type="checkbox"
                  checked={batchPurifyConsent}
                  onChange={(e) => setBatchPurifyConsent(e.target.checked)}
                />
                <span>{zh ? "同意批量 AI 净化" : "Consent to batch AI purify"}</span>
              </label>
              <button
                type="button"
                className="sn-btn is-sm is-primary"
                disabled={!batchPurifyConsent || batchPurifyBusy}
                onClick={() => void handleBatchPurifyRaw()}
              >
                {batchPurifyBusy ? (
                  <Loader2 size={13} className="sp-spin" aria-hidden="true" />
                ) : (
                  <Sparkles size={13} aria-hidden="true" />
                )}
                <span>
                  {batchPurifyBusy
                    ? zh
                      ? "批量去标中…"
                      : "Purifying…"
                    : zh
                      ? `一键批量去标 (${Math.min(8, rawHarvestIds.length)})`
                      : `Batch OEM Purify (${Math.min(8, rawHarvestIds.length)})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      <div
        className="sn-drawer-split is-media"
        data-detail={showDetail && !!active}
      >
        <div className="sn-drawer-col sn-media-library" ref={gridRef}>
          {loading ? (
            <div className="sn-empty-state" role="status">
              <Loader2 size={18} className="sp-spin" />
              <p>{zh ? "正在加载素材库…" : "Loading media…"}</p>
            </div>
          ) : failed ? (
            <div className="sn-empty-state" role="alert">
              <p>
                {zh
                  ? "素材加载失败，请稍后重试。"
                  : "Could not load media. Try again later."}
              </p>
              <button type="button" className="sn-btn is-sm" onClick={reload}>
                {zh ? "重试" : "Retry"}
              </button>
            </div>
          ) : items.length && !sections.length ? (
            <div className="sn-empty-state" role="status">
              <Search size={20} aria-hidden="true" />
              <h3>{zh ? "没有匹配的素材" : "No matching media"}</h3>
              <button
                type="button"
                className="sn-btn is-sm"
                onClick={() => {
                  setSearch("");
                  chooseFilter("all");
                }}
              >
                {zh ? "清除筛选" : "Clear filters"}
              </button>
            </div>
          ) : !items.length ? (
            <div className="sn-empty-state">
              <span className="sn-empty-icon">
                <ImageIcon size={20} />
              </span>
              <h3>{zh ? "暂无素材文件" : "No media files"}</h3>
              <p>
                {zh
                  ? "上传产品实拍图、场景图或规格 PDF，直接用于网站排版与事实提取。"
                  : "Upload product photos or PDF datasheets to get started."}
              </p>
            </div>
          ) : (
            sections.map(({ key, rows, total }) => (
              <section
                key={key}
                className="sn-media-section"
                aria-label={categoryName(key)}
              >
                {sections.length > 1 && (
                  <div className="sn-media-heading">
                    <h3>
                      {categoryName(key)} <span>{total}</span>
                    </h3>
                    {total > rows.length && (
                      <button
                        type="button"
                        aria-label={
                          zh
                            ? `查看全部${categoryName(key)}`
                            : `View all ${categoryName(key)}`
                        }
                        onClick={() => chooseFilter(key)}
                      >
                        {zh ? "查看全部" : "View all"}{" "}
                        <ArrowRight size={13} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
                <div className="sn-media-grid">
                  {rows.map((a) => {
                    const isImg = a.mime.startsWith("image/");
                    const isSelected = active?.id === a.id;
                    return (
                      <button
                        key={a.id}
                        aria-pressed={isSelected}
                        title={a.fileName}
                        type="button"
                        className={
                          "sn-media-tile" +
                          (isImg ? "" : " is-file") +
                          (isSelected ? " is-active" : "")
                        }
                        onClick={() => {
                          setSelectedId(a.id);
                          setShowDetail(true);
                        }}
                      >
                        {isImg ? (
                          <div className="sn-media-thumb">
                            <img
                              src={`/api/v1/assets/${a.id}?variant=thumb`}
                              alt=""
                              loading="lazy"
                            />
                            <span className="sn-media-fmt">
                              {fmtMimeBadge(a.mime)}
                            </span>
                            {a.purifyStatus === "raw" && !purifiedSourceIds.has(a.id) && (
                              <span className="sn-media-purify-badge is-raw">
                                {zh ? "待去标" : "RAW"}
                              </span>
                            )}
                            {a.purifyStatus === "raw" && purifiedSourceIds.has(a.id) && (
                              <span className="sn-media-purify-badge is-archived">
                                {zh ? "原图留档" : "RAW Arch"}
                              </span>
                            )}
                            {a.purifyStatus === "purified" && (
                              <span className="sn-media-purify-badge is-clean">
                                {zh ? "已净化" : "OEM"}
                              </span>
                            )}
                            {isSelected && (
                              <span
                                className="sn-media-check"
                                aria-hidden="true"
                              >
                                <Check size={11} />
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="sn-media-file-icon">
                            {key === "certificate" ? (
                              <ShieldCheck size={19} />
                            ) : (
                              <FileText size={19} />
                            )}
                          </span>
                        )}
                        <div className="sn-media-caption">
                          <strong>{mediaCaption(a, zh)}</strong>
                          <small>
                            {!isImg && `${fmtMimeBadge(a.mime)} · `}
                            {a.width && a.height ? (
                              <>
                                <span>{fmtSize(a.bytes)} · </span>
                                {a.width}×{a.height}
                              </>
                            ) : fmtSize(a.bytes)}
                          </small>
                        </div>
                        {!isImg && isSelected && (
                          <Check size={16} aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>

        {/* Right Media Inspector */}
        <div className="sn-drawer-col is-right" ref={detailRef}>
          <button
            type="button"
            className="sn-btn sn-list-back"
            onClick={() => setShowDetail(false)}
          >
            {zh ? "返回列表" : "Back to list"}
          </button>
          {active ? (
            <>
              {active.mime.startsWith("image/") && (
                <div className="sn-media-preview-lg">
                  <img
                    src={`/api/v1/assets/${active.id}?variant=thumb`}
                    alt={active.fileName}
                  />
                  <button
                    type="button"
                    className="sn-btn is-sm sn-media-expand"
                    onClick={() =>
                      setLightboxUrl(`/api/v1/assets/${active.id}`)
                    }
                  >
                    <Maximize2 size={11} aria-hidden="true" />
                    <span>{zh ? "查看大图" : "Expand"}</span>
                  </button>
                </div>
              )}

              <div className="sn-media-file-info">
                {!active.mime.startsWith("image/") && (
                  <span className="sn-media-file-icon">
                    {active.mediaCategory === "certificate" ? (
                      <ShieldCheck size={22} />
                    ) : (
                      <FileText size={22} />
                    )}
                  </span>
                )}
                <div>
                  <h3 className="sn-settings-group-title">{active.fileName}</h3>
                  <p className="sn-field-meta">
                    {mediaCaption(active, zh) !== active.fileName && `${mediaCaption(active, zh)} · `}
                    {fmtMimeBadge(active.mime)} · {fmtSize(active.bytes)}
                  </p>
                </div>
              </div>

              <div className="sn-page-head-actions">
                <a
                  className="sn-btn is-sm"
                  href={`/api/v1/assets/${active.id}/download`}
                >
                  <Download size={12} aria-hidden="true" />
                  <span>{zh ? "下载原件" : "Download"}</span>
                </a>
                {role !== "viewer" && (
                  <button
                    type="button"
                    className="sn-btn is-sm is-danger"
                    onClick={() => void handleDelete()}
                  >
                    <Trash2 size={12} aria-hidden="true" />
                    <span>{zh ? "删除" : "Delete"}</span>
                  </button>
                )}
              </div>

              <dl className="sn-kv-list">
                <div className="sn-kv-row">
                  <dt>{zh ? "文件类型" : "Type"}</dt>
                  <dd>{active.mime || "—"}</dd>
                </div>
                {active.width && active.height && (
                  <div className="sn-kv-row">
                    <dt>{zh ? "分辨率" : "Dimensions"}</dt>
                    <dd>
                      {active.width} × {active.height}
                    </dd>
                  </div>
                )}
                <div className="sn-kv-row">
                  <dt>{zh ? "文件大小" : "Size"}</dt>
                  <dd>{fmtSize(active.bytes)}</dd>
                </div>
                <div className="sn-kv-row">
                  <dt>{zh ? "归类" : "Category"}</dt>
                  <dd>{categoryName(active.mediaCategory)}</dd>
                </div>
                {active.sourceDomain && (
                  <div className="sn-kv-row">
                    <dt>{zh ? "采集来源" : "Source"}</dt>
                    <dd>{active.sourceDomain}</dd>
                  </div>
                )}
                {active.purifyStatus && active.purifyStatus !== "none" && (
                  <div className="sn-kv-row">
                    <dt>{zh ? "品牌净化状态" : "OEM Purify"}</dt>
                    <dd>
                      {active.purifyStatus === "purified"
                        ? zh
                          ? "已完成 OEM 去标净化"
                          : "Purified (OEM Clean)"
                        : zh
                          ? "原始采图（待去标净化）"
                          : "Raw Harvest (Needs OEM Purify)"}
                    </dd>
                  </div>
                )}
              </dl>

              {role !== "viewer" && String(active.mime ?? "").startsWith("image/") && (
                <div className="sn-deploy-box sn-restage-card">
                  <div className="sn-restage-head">
                    <strong>
                      {zh ? "零涂抹 OEM 实拍净化工坊" : "Zero-Brush OEM Photo Purification Studio"}
                    </strong>
                    <span className="sn-field-meta">
                      {zh
                        ? "1:1 保真产品主体与真实工业纹理，零 AI 塑料感，一键擦除竞品标志或超清复刻"
                        : "1:1 real-photo fidelity, anti-AI-plastic texture, automatic brand removal & HD restoration"}
                    </span>
                  </div>
                  <div
                    className="sn-restage-presets"
                    role="group"
                    aria-label={zh ? "OEM 净化模式" : "OEM purify mode"}
                  >
                    {(
                      [
                        ["auto_blank_oem", zh ? "纯净无标 OEM" : "Blank OEM"],
                        ["auto_your_brand", zh ? "印制定制位" : "YOUR LOGO"],
                        ["documentary_hd", zh ? "单反超清无标复刻" : "Documentary HD"],
                        ["studio_restyle", zh ? "无标棚拍换景" : "OEM Studio Restage"],
                      ] as const
                    ).map(([modeKey, labelText]) => (
                      <button
                        key={modeKey}
                        type="button"
                        className={
                          "sn-restage-pill" +
                          (purifyMode === modeKey ? " is-active" : "")
                        }
                        onClick={() => setPurifyMode(modeKey)}
                      >
                        {labelText}
                      </button>
                    ))}
                  </div>
                  {purifyMode === "auto_your_brand" && (
                    <input
                      type="text"
                      className="sn-input"
                      maxLength={24}
                      value={purifyLogoText}
                      onChange={(e) => setPurifyLogoText(e.target.value)}
                      placeholder="YOUR LOGO"
                    />
                  )}
                  {purifyMode === "studio_restyle" && (
                    <>
                      <div
                        className="sn-restage-presets"
                        role="group"
                        aria-label={zh ? "棚拍场景" : "Studio scene"}
                      >
                        {(
                          [
                            ["minimal-stone", zh ? "暖白石膏" : "Minimal Stone"],
                            ["cleanroom-lab", zh ? "洁净实验室" : "Cleanroom Lab"],
                            ["industrial-showroom", zh ? "工业展厅" : "Industrial"],
                            ["architectural-daylight", zh ? "建筑自然光" : "Daylight"],
                            ["dark-flagship", zh ? "暗黑旗舰" : "Dark Flagship"],
                            ["custom", zh ? "自定义" : "Custom"],
                          ] as const
                        ).map(([key, labelText]) => (
                          <button
                            key={key}
                            type="button"
                            className={
                              "sn-restage-pill" +
                              (restagePreset === key ? " is-active" : "")
                            }
                            onClick={() => setRestagePreset(key)}
                          >
                            {labelText}
                          </button>
                        ))}
                      </div>
                      {restagePreset === "custom" && (
                        <input
                          type="text"
                          className="sn-input"
                          maxLength={320}
                          value={restageCustom}
                          onChange={(e) => setRestageCustom(e.target.value)}
                          placeholder={
                            zh
                              ? "如：拉丝不锈钢工作台、柔和北向自然光与玻璃幕墙景深"
                              : "e.g., brushed steel bench with soft north daylight and glass depth"
                          }
                        />
                      )}
                    </>
                  )}
                  {products.length > 0 && (
                    <>
                      <select
                        className="sn-input"
                        aria-label={
                          zh ? "自动关联到产品（可选）" : "Attach to product (optional)"
                        }
                        value={restageProductId}
                        onChange={(e) => setRestageProductId(e.target.value)}
                      >
                        <option value="">
                          {zh ? "仅保存到素材库（不绑定产品）" : "Save to library only"}
                        </option>
                        {products.map((pr) => (
                          <option key={pr.id} value={pr.id}>
                            {zh ? `净化后绑定：${pr.name}` : `Attach to: ${pr.name}`}
                          </option>
                        ))}
                      </select>
                      {restageProductId && (
                        <label className="sn-purify-consent-inline">
                          <input
                            type="checkbox"
                            checked={purifyReplaceOnProduct}
                            onChange={(e) => setPurifyReplaceOnProduct(e.target.checked)}
                          />
                          <span>
                            {zh
                              ? "自动替换该产品上当前的待去标原图"
                              : "Replace raw source image on selected product"}
                          </span>
                        </label>
                      )}
                    </>
                  )}
                  <label className="sn-switch-row">
                    <span className="sn-switch">
                      <input
                        type="checkbox"
                        checked={restageConsent}
                        onChange={(e) => setRestageConsent(e.target.checked)}
                      />
                      <span className="sn-switch-track" />
                    </span>
                    <span className="sn-switch-copy">
                      <strong>
                        {zh
                          ? "同意对此实拍图执行 AI 去标/超清净化"
                          : "Consent to run AI OEM purification on this photo"}
                      </strong>
                    </span>
                  </label>
                  <button
                    type="button"
                    className="sn-btn is-sm is-primary is-full"
                    disabled={!restageConsent || restageBusy}
                    onClick={() => void handleOemPurify()}
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    <span>
                      {restageBusy
                        ? zh
                          ? "OEM 净化处理中…"
                          : "Purifying…"
                        : zh
                          ? "执行一键 OEM 净化"
                          : "Run OEM Purification"}
                    </span>
                  </button>
                  {restageResult && restageResult.sourceAssetId === active.id && (
                    <div className="sn-restage-compare">
                      <figure>
                        <img
                          src={`/api/v1/assets/${restageResult.sourceAssetId}?variant=thumb`}
                          alt={zh ? "原图" : "Original"}
                        />
                        <figcaption>{zh ? "原图" : "Before"}</figcaption>
                      </figure>
                      <figure>
                        <button
                          type="button"
                          className="sn-restage-result-btn"
                          onClick={() =>
                            setLightboxUrl(`/api/v1/assets/${restageResult.id}`)
                          }
                        >
                          <img
                            src={`/api/v1/assets/${restageResult.id}?variant=thumb`}
                            alt={zh ? "棚拍成片" : "Restaged"}
                          />
                        </button>
                        <figcaption>
                          {zh ? "棚拍成片（点击放大）" : "After (expand)"}
                        </figcaption>
                      </figure>
                    </div>
                  )}
                </div>
              )}

              {role !== "viewer" && (
                <div className="sn-deploy-box">
                  <label className="sn-switch-row">
                    <span className="sn-switch">
                      <input
                        type="checkbox"
                        checked={extractConsent}
                        onChange={(e) => setExtractConsent(e.target.checked)}
                      />
                      <span className="sn-switch-track" />
                    </span>
                    <span className="sn-switch-copy">
                      <strong>{zh ? "同意使用 AI 提取文件中的参数" : "Consent to AI extraction"}</strong>
                    </span>
                  </label>
                  <button
                    type="button"
                    className="sn-btn is-sm is-primary is-full"
                    disabled={!extractConsent || extractBusy}
                    onClick={() => void handleExtract()}
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    <span>
                      {extractBusy
                        ? zh
                          ? "提交中…"
                          : "Running…"
                        : zh
                          ? "AI 提取资料"
                          : "Extract Facts"}
                    </span>
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="sn-empty-state">
              <p>{zh ? "暂无可预览的素材" : "No media to preview"}</p>
            </div>
          )}
        </div>
      </div>

      {lightboxUrl && (
        <div
          className="sp-overlay-backdrop is-modal"
          role="dialog"
          aria-modal="true"
          onMouseDown={() => setLightboxUrl(null)}
        >
          <div
            className="sn-glass-panel"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="sn-drawer-top">
              <strong>{active?.fileName}</strong>
              <button
                type="button"
                className="sp-overlay-icon-btn"
                onClick={() => setLightboxUrl(null)}
              >
                <X size={15} />
              </button>
            </div>
            <img src={lightboxUrl} alt={active?.fileName ?? ""} />
          </div>
        </div>
      )}
    </>
  );
}

/* ==========================================================================
   07 — Company Facts Inspector Drawer (公司事实库)
   ========================================================================== */
function FactsDrawer({
  locale,
  role,
  onCount,
}: {
  locale: Locale;
  role: Role;
  onCount: (n: number) => void;
}) {
  const zh = locale === "zh";
  const t = catalogText(locale);
  const { refreshSites } = useSpatialShell();

  const [items, setItems] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [cat, setCat] = useState<"all" | "org" | "product" | "cert">("all");
  const [selectedId, setSelectedId] = useState("");
  const [showDetail, setShowDetail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [revisions, setRevisions] = useState<Row[] | null>(null);

  const [formType, setFormType] = useState("company.certifications");
  const [formVal, setFormVal] = useState("");
  const [formUnit, setFormUnit] = useState("");
  const [formSource, setFormSource] = useState("");

  const onCountRef = useRef(onCount);
  onCountRef.current = onCount;

  const load = useCallback(() => {
    let alive = true;
    setLoading(true);
    void api<{ items?: Row[] }>("/facts?limit=100")
      .then((res) => {
        if (!alive) return;
        const list = res.items ?? [];
        setItems(list);
        onCountRef.current(list.length);
        setSelectedId((prev) =>
          prev && list.some((f) => f.id === prev) ? prev : (list[0]?.id ?? ""),
        );
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => load(), [load]);

  const certRe = /cert|iso|ce|rohs|ul|sgs|认证|标准|资质/i;
  const counts = useMemo(() => {
    let org = 0;
    let product = 0;
    let cert = 0;
    for (const f of items) {
      if (f.subjectType === "organization") org += 1;
      if (f.subjectType === "product") product += 1;
      if (certRe.test(`${f.type ?? ""} ${f.value ?? ""}`)) cert += 1;
    }
    return { all: items.length, org, product, cert };
  }, [items]);

  const filtered = useMemo(() => {
    return items.filter((f) => {
      if (cat === "org") return f.subjectType === "organization";
      if (cat === "product") return f.subjectType === "product";
      if (cat === "cert") return certRe.test(`${f.type ?? ""} ${f.value ?? ""}`);
      return true;
    });
  }, [items, cat]);

  const active =
    filtered.find((f) => f.id === selectedId) ?? filtered[0] ?? null;

  useEffect(() => {
    setEditing(false);
    setRevisions(null);
  }, [active?.id]);

  async function confirmFact(fact: Row) {
    if (role !== "admin" || busy || fact.demoOnly) return;
    setBusy(true);
    setNotice(null);
    try {
      await api(`/facts/${fact.id}/confirm`, "POST", { revision: fact.revision });
      setNotice({ kind: "ok", text: zh ? "事实已确认并锁定" : "Fact confirmed" });
      refreshSites();
      load();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "";
      const catalogMap = catalogMessages as Record<string, readonly [string, string]>;
      setNotice({
        kind: "err",
        text:
          catalogMap[code]?.[zh ? 0 : 1] ??
          (zh ? "确认失败，请重试" : "Confirmation failed"),
      });
    } finally {
      setBusy(false);
    }
  }

  async function rejectFact(fact: Row) {
    if (role !== "admin" || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      await api(`/facts/${fact.id}/reject`, "POST", { revision: fact.revision });
      setNotice({ kind: "ok", text: zh ? "已驳回该候选事实" : "Fact rejected" });
      refreshSites();
      load();
    } catch {
      setNotice({ kind: "err", text: zh ? "操作失败" : "Action failed" });
    } finally {
      setBusy(false);
    }
  }

  async function saveNewFact(e: React.FormEvent) {
    e.preventDefault();
    if (!formVal.trim() || busy || role === "viewer") return;
    setBusy(true);
    setNotice(null);
    try {
      const created = await api<Row>("/facts", "POST", {
        subjectType: "organization",
        type: formType,
        value: formVal.trim(),
        unit: formUnit.trim() || null,
        source: {
          kind: "manual",
          quote: formVal.trim(),
          label: formSource.trim() || (zh ? "企业自填" : "Owner entered"),
        },
      });
      setAdding(false);
      setFormVal("");
      setFormUnit("");
      setFormSource("");
      setSelectedId(created.id);
      refreshSites();
      load();
    } catch {
      setNotice({ kind: "err", text: zh ? "添加失败，请重试" : "Failed to add fact" });
    } finally {
      setBusy(false);
    }
  }

  async function saveEditedFact(e: React.FormEvent) {
    e.preventDefault();
    if (!active || !formVal.trim() || busy || role === "viewer") return;
    setBusy(true);
    setNotice(null);
    try {
      await api(`/facts/${active.id}`, "PATCH", {
        revision: active.revision,
        data: {
          subjectType: active.subjectType,
          ...(active.subjectId ? { subjectId: active.subjectId } : {}),
          type: active.type,
          value: formVal.trim(),
          unit: formUnit.trim() || null,
          source: {
            kind: active.source?.kind || "manual",
            quote: active.source?.quote || formVal.trim(),
            label: formSource.trim() || active.source?.label || (zh ? "企业自填" : "Owner"),
          },
        },
      });
      setEditing(false);
      setNotice({ kind: "ok", text: zh ? "事实已修改（需重新确认）" : "Fact updated" });
      refreshSites();
      load();
    } catch {
      setNotice({ kind: "err", text: zh ? "保存失败" : "Update failed" });
    } finally {
      setBusy(false);
    }
  }

  async function loadRevisions(factId: string) {
    try {
      const res = await api<{ items?: Row[] }>(`/facts/${factId}/revisions`);
      setRevisions(res.items ?? []);
    } catch {
      setRevisions([]);
    }
  }

  return (
    <>
      <div className="sn-drawer-subbar">
        <div className="sn-seg" role="tablist">
          {(
            [
              ["all", zh ? `全部 (${counts.all})` : `All (${counts.all})`],
              ["org", zh ? `企业信息 (${counts.org})` : `Company (${counts.org})`],
              ["product", zh ? `产品规格 (${counts.product})` : `Product (${counts.product})`],
              ["cert", zh ? `资质认证 (${counts.cert})` : `Certs (${counts.cert})`],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={cat === k}
              className={cat === k ? "is-active" : ""}
              onClick={() => setCat(k)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="sn-drawer-toolbar-right">
          {role !== "viewer" && (
            <button
              type="button"
              className="sn-btn is-sm is-primary"
              onClick={() => {
                setAdding((v) => !v);
                setFormVal("");
                setFormUnit("");
                setFormSource("");
              }}
            >
              <Plus size={13} aria-hidden="true" />
              <span>{zh ? "添加事实" : "Add Fact"}</span>
            </button>
          )}
        </div>
      </div>

      <div className="sn-drawer-split is-facts" data-detail={showDetail && !!active}>
        {/* Left Fact List */}
        <div className="sn-drawer-col">
          {adding && (
            <form className="sn-deploy-box" onSubmit={(e) => void saveNewFact(e)}>
              <strong className="sn-settings-group-title">
                {zh ? "添加企业事实" : "Add Company Fact"}
              </strong>
              <div className="sn-grid-2">
                <label className="sn-field">
                  <span className="sn-label">{zh ? "类别" : "Type"}</span>
                  <select
                    className="sn-select"
                    value={formType}
                    onChange={(e) => setFormType(e.target.value)}
                  >
                    {[
                      "company.certifications",
                      "company.founded",
                      "company.capacity",
                      "company.exportCountries",
                      "company.oem",
                      "company.qc.testing",
                      "company.address",
                    ].map((ft) => (
                      <option key={ft} value={ft}>
                        {t(ft)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="sn-field">
                  <span className="sn-label">{zh ? "来源说明" : "Source"}</span>
                  <input
                    className="sn-input"
                    value={formSource}
                    onChange={(e) => setFormSource(e.target.value)}
                    placeholder={zh ? "如：营业执照 / ISO 证书" : "e.g. ISO certificate"}
                  />
                </label>
              </div>
              <label className="sn-field">
                <span className="sn-label">{zh ? "事实内容 *" : "Value *"}</span>
                <input
                  className="sn-input"
                  required
                  value={formVal}
                  onChange={(e) => setFormVal(e.target.value)}
                  placeholder={zh ? "输入准确数值或事实声明" : "Enter verified statement"}
                />
              </label>
              <div className="sn-page-head-actions">
                <button type="submit" className="sn-btn is-sm is-primary" disabled={busy}>
                  {zh ? "保存" : "Save"}
                </button>
                <button
                  type="button"
                  className="sn-btn is-sm"
                  onClick={() => setAdding(false)}
                >
                  {zh ? "取消" : "Cancel"}
                </button>
              </div>
            </form>
          )}

          {loading ? (
            <div className="sn-empty-state" role="status">
              <Loader2 size={18} className="sp-spin" />
              <p>{zh ? "正在加载公司事实…" : "Loading facts…"}</p>
            </div>
          ) : !filtered.length ? (
            <div className="sn-empty-state">
              <span className="sn-empty-icon">
                <BookOpenCheck size={20} />
              </span>
              <h3>{zh ? "暂无事实记录" : "No facts yet"}</h3>
            </div>
          ) : (
            filtered.map((f) => {
              const isSelected = active?.id === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  className={"sn-list-card" + (isSelected ? " is-active" : "")}
                  onClick={() => { setSelectedId(f.id); setShowDetail(true); }}
                >
                  <div className="sn-list-card-copy">
                    <strong>{fmtFactVal(f.value, f.unit)}</strong>
                    <small>
                      {t(f.type)} · {f.type}
                    </small>
                  </div>
                  <span
                    className={
                      "sn-badge " +
                      (f.status === "confirmed"
                        ? "is-teal"
                        : f.status === "candidate"
                          ? "is-amber"
                          : "")
                    }
                  >
                    <span className="sn-dot" />
                    {t(f.status)}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Right Fact Inspector (matching 07) */}
        <div className="sn-drawer-col is-right">
          <button type="button" className="sn-btn sn-list-back" onClick={() => setShowDetail(false)}>
            {zh ? "返回列表" : "Back to list"}
          </button>
        {active ? (
            <>
              <div className="sn-settings-title">
                <h3>{zh ? "事实详情与核对" : "Fact Inspector"}</h3>
                <p>
                  {t(active.type)} · {active.type} · v{active.revision}
                </p>
              </div>

              {notice && (
                <div
                  className={"sn-notice " + (notice.kind === "ok" ? "is-ok" : "is-err")}
                  role="status"
                >
                  {notice.text}
                </div>
              )}

              {editing ? (
                <form className="sn-deploy-box" onSubmit={(e) => void saveEditedFact(e)}>
                  <label className="sn-field">
                    <span className="sn-label">{zh ? "修改事实值" : "Value"}</span>
                    <textarea
                      className="sn-textarea"
                      required
                      rows={3}
                      value={formVal}
                      onChange={(e) => setFormVal(e.target.value)}
                    />
                  </label>
                  <label className="sn-field">
                    <span className="sn-label">{zh ? "来源说明" : "Source label"}</span>
                    <input
                      className="sn-input"
                      value={formSource}
                      onChange={(e) => setFormSource(e.target.value)}
                    />
                  </label>
                  <div className="sn-page-head-actions">
                    <button type="submit" className="sn-btn is-sm is-primary" disabled={busy}>
                      {zh ? "保存修改" : "Save"}
                    </button>
                    <button
                      type="button"
                      className="sn-btn is-sm"
                      onClick={() => setEditing(false)}
                    >
                      {zh ? "取消" : "Cancel"}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="sn-fact-value-box">
                  {fmtFactVal(active.value, active.unit)}
                </div>
              )}

              <div className="sn-page-head-actions">
                {role === "admin" && active.status === "candidate" && !active.demoOnly && (
                  <button
                    type="button"
                    className="sn-btn is-sm is-primary"
                    disabled={busy}
                    onClick={() => void confirmFact(active)}
                  >
                    <Check size={13} aria-hidden="true" />
                    <span>{zh ? "确认此事实" : "Confirm"}</span>
                  </button>
                )}
                {role !== "viewer" && !active.demoOnly && (
                  <button
                    type="button"
                    className="sn-btn is-sm"
                    onClick={() => {
                      setFormVal(active.value ?? "");
                      setFormUnit(active.unit ?? "");
                      setFormSource(active.source?.label ?? "");
                      setEditing(true);
                    }}
                  >
                    <Edit3 size={12} aria-hidden="true" />
                    <span>{zh ? "修改事实" : "Edit"}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="sn-btn is-sm"
                  onClick={() => void loadRevisions(active.id)}
                >
                  <History size={12} aria-hidden="true" />
                  <span>{zh ? "历史记录" : "History"}</span>
                </button>
                {role === "admin" && active.status !== "rejected" && !active.demoOnly && (
                  <button
                    type="button"
                    className="sn-btn is-sm is-danger"
                    disabled={busy}
                    onClick={() => void rejectFact(active)}
                  >
                    {zh ? "驳回" : "Reject"}
                  </button>
                )}
              </div>

              {active.demoOnly && (
                <div className="sn-notice is-warn">
                  <AlertTriangle size={14} aria-hidden="true" />
                  <span>
                    {zh
                      ? "此条为演示站模拟资料，仅供预览，不可确认或用于正式发布。"
                      : "Synthetic demo fact — preview only, cannot be confirmed or published."}
                  </span>
                </div>
              )}

              <dl className="sn-kv-list">
                <div className="sn-kv-row">
                  <dt>{zh ? "状态" : "Status"}</dt>
                  <dd>{t(active.status)}</dd>
                </div>
                <div className="sn-kv-row">
                  <dt>{zh ? "来源" : "Source"}</dt>
                  <dd>{active.source?.label || active.source?.kind || "—"}</dd>
                </div>
                {active.source?.quote && (
                  <div className="sn-kv-row">
                    <dt>{zh ? "原文依据" : "Quote"}</dt>
                    <dd>{active.source.quote}</dd>
                  </div>
                )}
                <div className="sn-kv-row">
                  <dt>{zh ? "更新时间" : "Updated"}</dt>
                  <dd>{fmtDate(active.updatedAt, zh)}</dd>
                </div>
              </dl>

              {revisions && (
                <div className="sn-deploy-box">
                  <strong className="sn-settings-group-title">
                    {zh ? `修订历史 (${revisions.length})` : `Revisions (${revisions.length})`}
                  </strong>
                  {revisions.length === 0 ? (
                    <span className="sn-field-meta">{zh ? "暂无历史修订" : "No prior revisions"}</span>
                  ) : (
                    revisions.slice(0, 5).map((rev, idx) => (
                      <div key={rev.id ?? idx} className="sn-kv-row">
                        <dt>v{rev.revision ?? idx + 1}</dt>
                        <dd>{rev.value || rev.action || "—"}</dd>
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="sn-empty-state">
              <p>{zh ? "选择左侧事实进行核对与确认" : "Select a fact to inspect"}</p>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

/* ==========================================================================
   08 — Legacy Website Scraper Drawer (旧站抓取与迁移)
   ========================================================================== */
function ScraperDrawer({ locale, role }: { locale: Locale; role: Role }) {
  const zh = locale === "zh";
  const { openDrawer } = useSpatialShell();

  const [url, setUrl] = useState("");
  const [maxPages, setMaxPages] = useState(5);
  const [optSpecs, setOptSpecs] = useState(true);
  const [optImages, setOptImages] = useState(true);
  const [optCerts, setOptCerts] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<Row[]>([]);
  const [activeId, setActiveId] = useState("");
  const [detail, setDetail] = useState<Row | null>(null);

  const loadHistory = useCallback(() => {
    void api<{ items?: Row[] }>("/website-reads?limit=20")
      .then((res) => {
        const list = res.items ?? [];
        setHistory(list);
        setActiveId((prev) => prev || list[0]?.id || "");
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    if (!activeId) {
      setDetail(null);
      return;
    }
    let alive = true;
    void api<Row>(`/website-reads/${activeId}`)
      .then((res) => {
        if (alive) setDetail(res);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [activeId, history]);

  const hasActive = history.some((r) => ["queued", "running"].includes(r.status));
  useEffect(() => {
    if (!hasActive) return;
    const timer = window.setInterval(() => loadHistory(), 2500);
    return () => window.clearInterval(timer);
  }, [hasActive, loadHistory]);

  async function handleStart(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim() || busy || role === "viewer") return;
    setBusy(true);
    setError("");
    try {
      const created = await api<Row>("/website-reads", "POST", {
        url: url.trim(),
        maxPages,
      });
      setActiveId(created.id);
      setUrl("");
      loadHistory();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      const catalogMap = catalogMessages as Record<string, readonly [string, string]>;
      setError(
        catalogMap[code]?.[zh ? 0 : 1] ??
          (zh
            ? "无法启动抓取，请填写可公开访问的 HTTPS 官网地址。"
            : "Could not start scrape. Check that the URL is a valid public HTTPS address."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sn-drawer-split is-scraper">
      {/* Left New Scraper Task Card (matching 08) */}
      <div className="sn-drawer-col">
        <form className="sn-settings-group" onSubmit={(e) => void handleStart(e)}>
          <h3 className="sn-settings-group-title">
            {zh ? "新建旧官网抓取任务" : "New Scraper Task"}
          </h3>

          <div className="sn-notice is-info">
            <ShieldCheck size={15} aria-hidden="true" />
            <span>
              {zh
                ? "仅读取公开展示页面，不访问登录态或私密附件，遵守 robots.txt。"
                : "Reads public pages only, respects robots.txt, and never accesses private sessions."}
            </span>
          </div>

          <label className="sn-field">
            <span className="sn-label">
              {zh ? "旧官网网址 (Target URL)" : "Target URL"}
            </span>
            <input
              type="url"
              required
              className="sn-input"
              value={url}
              disabled={role === "viewer" || busy}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com"
            />
          </label>

          <label className="sn-field">
            <div className="sn-field-head">
              <span className="sn-label">
                {zh ? `最多读取页数：${maxPages}` : `Max pages: ${maxPages}`}
              </span>
              <span className="sn-field-meta">{zh ? "范围 1 – 8 页" : "1 – 8 pages"}</span>
            </div>
            <input
              type="range"
              className="sn-range"
              min={1}
              max={8}
              value={maxPages}
              disabled={role === "viewer" || busy}
              onChange={(e) => setMaxPages(Number(e.target.value))}
            />
          </label>

          <label className="sn-switch-row is-between">
            <span className="sn-switch-copy">
              <strong>{zh ? "自动提取产品规格与参数" : "Extract product specs"}</strong>
              <small>{zh ? "识别型号、材质与核心参数并生成草稿" : "Parse model specs into product drafts"}</small>
            </span>
            <span className="sn-switch is-teal">
              <input
                type="checkbox"
                checked={optSpecs}
                onChange={(e) => setOptSpecs(e.target.checked)}
              />
              <span className="sn-switch-track" />
            </span>
          </label>

          <label className="sn-switch-row is-between">
            <span className="sn-switch-copy">
              <strong>{zh ? "归类公开产品图片" : "Catalog public images"}</strong>
              <small>{zh ? "过滤无关图标，整理高清产品图片" : "Keep product photos organized"}</small>
            </span>
            <span className="sn-switch is-teal">
              <input
                type="checkbox"
                checked={optImages}
                onChange={(e) => setOptImages(e.target.checked)}
              />
              <span className="sn-switch-track" />
            </span>
          </label>

          <label className="sn-switch-row is-between">
            <span className="sn-switch-copy">
              <strong>{zh ? "提炼企业资质与发展历程" : "Extract company credentials"}</strong>
              <small>{zh ? "提取认证、年份与产能进待核对事实库" : "Send certifications & history to fact candidates"}</small>
            </span>
            <span className="sn-switch is-teal">
              <input
                type="checkbox"
                checked={optCerts}
                onChange={(e) => setOptCerts(e.target.checked)}
              />
              <span className="sn-switch-track" />
            </span>
          </label>

          {error && <div className="sn-notice is-err">{error}</div>}

          <button
            type="submit"
            className="sn-btn is-primary is-full"
            disabled={role === "viewer" || busy || !url.trim()}
          >
            <Sparkles size={14} aria-hidden="true" />
            <span>
              {busy
                ? zh
                  ? "正在提交抓取…"
                  : "Starting…"
                : zh
                  ? "开始 AI 提取与迁移"
                  : "Start Extraction"}
            </span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </form>
      </div>

      {/* Right History & Migration Logs (matching 08) */}
      <div className="sn-drawer-col is-right">
        <h3 className="sn-settings-group-title">
          {zh ? "历史抓取记录与迁移清单" : "History & Migration Logs"}
        </h3>

        {!history.length ? (
          <div className="sn-scraper-empty-wrap">
            <div className="sn-empty-state is-glow">
              <span className="sn-empty-icon is-hero">
                <Globe2 size={24} />
              </span>
              <h3>{zh ? "暂无历史抓取任务" : "No scrapes yet"}</h3>
              <p>
                {zh
                  ? "输入旧官网地址后，抓取进度、提取的产品草稿与候选事实将实时显示在这里。"
                  : "Start a scrape to see progress, product drafts, and extracted facts here."}
              </p>
            </div>
            <div className="sn-scraper-ready-bar">
              <strong>{zh ? "抓取引擎就绪 · 待运行" : "Scraper Ready"}</strong>
              <div className="sn-scraper-ready-stats">
                <span>{zh ? `0/${maxPages} 页已读取` : `0/${maxPages} pages`}</span>
                <span>{zh ? "0 个产品提取" : "0 products"}</span>
                <span>{zh ? "0 项事实入库" : "0 facts"}</span>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="sn-settings-group">
              {history.slice(0, 6).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={"sn-list-card" + (r.id === activeId ? " is-active" : "")}
                  onClick={() => setActiveId(r.id)}
                >
                  <div className="sn-list-card-copy">
                    <strong>{r.url}</strong>
                    <small>{fmtDate(r.createdAt, zh)}</small>
                  </div>
                  <span
                    className={
                      "sn-badge " +
                      (r.status === "complete"
                        ? "is-teal"
                        : r.status === "failed"
                          ? "is-danger"
                          : "is-amber")
                    }
                  >
                    {r.status}
                  </span>
                </button>
              ))}
            </div>

            {detail && (
              <div className="sn-deploy-box">
                <div className="sn-grid-3">
                  <div className="sn-stat-tile">
                    <span>{zh ? "已读取页面" : "Pages"}</span>
                    <strong>{detail.pages?.length ?? 0}</strong>
                  </div>
                  <div className="sn-stat-tile">
                    <span>{zh ? "产品草稿" : "Drafts"}</span>
                    <strong>{detail.resultIds?.length ?? 0}</strong>
                  </div>
                  <div className="sn-stat-tile">
                    <span>{zh ? "候选事实" : "Facts"}</span>
                    <strong>{detail.factIds?.length ?? 0}</strong>
                  </div>
                </div>
                <div className="sn-page-head-actions">
                  <a
                    className="sn-btn is-sm"
                    href={`/api/v1/website-reads/${detail.id}/migration.csv`}
                  >
                    <Download size={12} aria-hidden="true" />
                    <span>{zh ? "导出迁移清单" : "Migration CSV"}</span>
                  </a>
                  <button
                    type="button"
                    className="sn-btn is-sm"
                    onClick={() => openDrawer("facts")}
                  >
                    <span>{zh ? "核对事实" : "Review Facts"}</span>
                    <ArrowUpRight size={12} aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
