import { AssetTile } from "./asset-library";
import { useCatalogueQuery as useLoad } from "./catalog-query";
import { useEffect, useRef, useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { useForm, useFieldArray } from "react-hook-form";
import { api, ApiError } from "./api";
import {
  ArrowUpRight,
  Box,
  FileCheck2,
  FileText,
  Globe2,
  Image as ImageIcon,
  Plus,
  UploadCloud,
  LayoutGrid,
  List,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { catalogText, catalogMessages } from "./catalog-i18n";
import type { Locale } from "./i18n";
type Props = { locale: Locale; role: "admin" | "editor" | "viewer" };
type Item = Record<string, any>;
const FACT_TYPES = [
  "company.name",
  "company.email",
  "company.address",
  "company.founded",
  "company.foundingYear",
  "company.capacity",
  "company.certification",
  "company.certifications",
  "company.exportCountries",
  "company.samples",
  "company.oem",
  "company.qc.testing",
  "company.qc.inspection",
  "company.qc.packaging",
  "company.customers",
  "company.caseStudy",
  "product.material",
  "product.application",
  "product.specifications",
  "product.moq",
  "product.leadTime",
  "product.packaging",
  "product.samples",
  "product.warranty",
  "product.certifications",
  "product.customization",
  "product.images",
];
function useAction() {
  const [error, setError] = useState<unknown>(),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false);
  return {
    error,
    busy,
    saved,
    clear: () => {
      setError(undefined);
      setSaved(false);
    },
    run: async (fn: () => Promise<unknown>) => {
      setBusy(true);
      setError(undefined);
      setSaved(false);
      try {
        await fn();
        setSaved(true);
      } catch (e) {
        setError(e);
      } finally {
        setBusy(false);
      }
    },
  };
}
function Notice({
  error,
  saved,
  t,
}: {
  error?: unknown;
  saved?: boolean;
  t: ReturnType<typeof catalogText>;
}) {
  return error ? (
    <p className="notice error" role="alert">
      {t(
        error instanceof ApiError && error.code in catalogMessages
          ? error.code
          : "failed",
      )}
    </p>
  ) : saved ? (
    <p className="notice success" role="status">
      {t("saved")}
    </p>
  ) : null;
}
function Frame({
  title,
  sub,
  t,
  error,
  children,
  actions,
}: {
  title: string;
  sub?: string;
  t: ReturnType<typeof catalogText>;
  error?: unknown;
  children: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="catalog ops-workspace">
      <header className="catalog-heading ops-header">
        <div>
          <h1>{title}</h1>
          {sub && <p className="muted">{sub}</p>}
        </div>
        <div className="catalog-actions">{actions}</div>
      </header>
      <Notice error={error} t={t} />
      {children}
    </div>
  );
}
function Rows({
  items,
  t,
  error,
  children,
}: {
  items?: Item[];
  error?: unknown;
  t: ReturnType<typeof catalogText>;
  children: (r: Item) => React.ReactNode;
}) {
  if (error && !items) return null;
  return !items ? (
    <p className="ops-loading" role="status">
      {t("loading")}
    </p>
  ) : !items.length ? (
    <p className="catalog-empty">{t("empty")}</p>
  ) : (
    <>{items.map(children)}</>
  );
}
function useCursor() {
  const [trail, setTrail] = useState([""]);
  return {
    cursor: trail[trail.length - 1],
    page: trail.length,
    reset: () => setTrail([""]),
    next: (cursor: string) =>
      setTrail((previous) =>
        previous[previous.length - 1] === cursor
          ? previous
          : [...previous, cursor],
      ),
    previous: () =>
      setTrail((previous) =>
        previous.length > 1 ? previous.slice(0, -1) : previous,
      ),
  };
}
function Pager({
  list,
  pages,
  t,
}: {
  list?: Item;
  pages: ReturnType<typeof useCursor>;
  t: ReturnType<typeof catalogText>;
}) {
  if (!pages.cursor && !list?.hasMore) return null;
  return (
    <nav className="ops-pagination" aria-label={t("pagination")}>
      {pages.page > 1 && (
        <button className="secondary" onClick={pages.previous}>
          {t("prevPage")}
        </button>
      )}
      <span>
        {t("pageIndex")} {pages.page}
      </span>
      {list?.hasMore && (
        <button
          className="secondary"
          onClick={() => pages.next(list.nextCursor)}
        >
          {t("nextPage")}
        </button>
      )}
    </nav>
  );
}
const fieldNames = [
  "name",
  "sku",
  "category",
  "description",
  "material",
  "application",
  "certifications",
  "moq",
  "leadTime",
  "specs",
  "specTable",
] as const;
function Badge({
  value,
  t,
}: {
  value: string;
  t: ReturnType<typeof catalogText>;
}) {
  return <span className={"catalog-badge " + value}>{t(value)}</span>;
}
function ProductThumb({ assetId }: { assetId?: string }) {
  const [variant, setVariant] = useState<"thumb" | "original" | "missing">(
    "thumb",
  );
  return (
    <span className="ops-product-thumb">
      {assetId && variant !== "missing" ? (
        <img
          loading="lazy"
          alt=""
          src={
            "/api/v1/assets/" +
            assetId +
            (variant === "thumb" ? "?variant=thumb" : "")
          }
          onError={() =>
            setVariant(variant === "thumb" ? "original" : "missing")
          }
        />
      ) : (
        <Box size={20} aria-hidden="true" />
      )}
    </span>
  );
}
export function ProductsPage({ locale, role }: Props) {
  const zh = locale === "zh",
    t = catalogText(locale),
    [q, setQ] = useState(""),
    [query, setQuery] = useState(""),
    [status, setStatus] = useState(""),
    [selectedId, setSelectedId] = useState<string>(""),
    pages = useCursor(),
    { cursor } = pages;
  const { data, error } = useLoad(
    "/products?" +
      new URLSearchParams({
        q: query,
        ...(status ? { status } : {}),
        ...(cursor ? { cursor } : {}),
      }),
  );
  const rows: Item[] = data?.items ?? [];
  const inspected =
    rows.find((row) => row.id === selectedId) ?? rows[0] ?? null;

  return (
    <div className="catalog mac-split-view">
      <section className="mac-main-sheet" aria-label={t("products")}>
        <header className="mac-toolbar">
          <div className="mac-toolbar-left">
            <h1 className="mac-toolbar-title">{t("products")}</h1>
            {data && (
              <span className="mac-toolbar-count">
                {rows.length} {zh ? "项" : "items"}
              </span>
            )}
            <div className="mac-segmented" role="group" aria-label={t("status")}>
              {(["", "active", "draft", "archived"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={status === s}
                  onClick={() => {
                    pages.reset();
                    setStatus(s);
                  }}
                >
                  {t(s || "all")}
                </button>
              ))}
            </div>
          </div>
          <div className="mac-toolbar-right">
            <form
              className="mac-search-form"
              onSubmit={(e) => {
                e.preventDefault();
                pages.reset();
                setQuery(q);
              }}
            >
              <input
                type="search"
                className="mac-search-input"
                aria-label={t("search")}
                placeholder={zh ? "搜索产品名或编号…" : "Search name or SKU…"}
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </form>
            {role !== "viewer" && (
              <>
                <Link className="gs-btn gs-btn-sm" to="/products/imports">
                  {t("importExcel")}
                </Link>
                <Link
                  className="gs-btn gs-btn-sm gs-btn-primary"
                  to="/products/new"
                >
                  <Plus size={13} aria-hidden="true" />
                  {t("addProduct")}
                </Link>
              </>
            )}
          </div>
        </header>

        <Notice error={error} t={t} />

        <div className="mac-sheet-body">
          {!error && (
            <Rows items={data?.items} error={error} t={t}>
              {(product) => (
                <div
                  key={product.id}
                  role="button"
                  tabIndex={0}
                  className={
                    "mac-list-row" +
                    (inspected?.id === product.id ? " is-selected" : "")
                  }
                  onClick={() => setSelectedId(product.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedId(product.id);
                    }
                  }}
                >
                  <div className="mac-row-lead">
                    <ProductThumb
                      key={product.assetIds?.[0]}
                      assetId={product.assetIds?.[0]}
                    />
                    <div className="mac-row-copy">
                      <strong>{product.name}</strong>
                      <small>
                        {product.sku || "—"}
                        {product.category ? ` · ${product.category}` : ""}
                      </small>
                    </div>
                  </div>
                  <div className="mac-row-meta">
                    <span className={"mac-status-dot is-" + (product.status || "draft")}>
                      {t(product.status || "draft")}
                    </span>
                    <time dateTime={product.updatedAt}>
                      {new Date(product.updatedAt).toLocaleDateString(locale)}
                    </time>
                  </div>
                </div>
              )}
            </Rows>
          )}
          <Pager list={data} pages={pages} t={t} />
        </div>
      </section>

      <aside className="mac-inspector-sheet" aria-label={t("productList")}>
        {inspected ? (
          <div className="mac-inspector-inner">
            <div className="mac-inspector-preview">
              <ProductThumb
                key={inspected.assetIds?.[0] ?? inspected.id}
                assetId={inspected.assetIds?.[0]}
              />
            </div>
            <div className="mac-inspector-head">
              <strong className="gs-inspector-title">{inspected.name}</strong>
              <span className="mac-inspector-sub">
                {inspected.sku || "—"} · {t(inspected.status || "draft")}
              </span>
            </div>
            {inspected.description && (
              <p className="mac-inspector-desc">{inspected.description}</p>
            )}
            <div className="mac-inspector-actions">
              <div className="mac-inspector-action-group">
                <Link
                  className="gs-btn gs-btn-sm gs-btn-primary"
                  to={"/products/" + inspected.id}
                >
                  {zh ? "编辑产品" : "Edit product"}
                </Link>
                <Link
                  className="gs-btn gs-btn-sm"
                  to="/facts?status=candidate"
                >
                  {zh ? "核对资料" : "Check facts"}
                </Link>
              </div>
            </div>

            <div className="mac-inspector-section-label">
              {zh ? "基本信息" : "Information"}
            </div>
            <dl className="gs-inspector-meta">
              <div>
                <dt>{t("category")}</dt>
                <dd>{inspected.category || "—"}</dd>
              </div>
              <div>
                <dt>{t("source")}</dt>
                <dd>{t(inspected.source || "manual")}</dd>
              </div>
              {inspected.moq && (
                <div>
                  <dt>MOQ</dt>
                  <dd>{inspected.moq}</dd>
                </div>
              )}
              {inspected.leadTime && (
                <div>
                  <dt>{zh ? "交期" : "Lead time"}</dt>
                  <dd>{inspected.leadTime}</dd>
                </div>
              )}
              {inspected.material && (
                <div>
                  <dt>{zh ? "材质" : "Material"}</dt>
                  <dd>{inspected.material}</dd>
                </div>
              )}
              <div>
                <dt>{t("updated")}</dt>
                <dd>
                  {new Date(inspected.updatedAt).toLocaleDateString(locale)}
                </dd>
              </div>
            </dl>

            {inspected.specs?.length > 0 && (
              <>
                <div className="mac-inspector-section-label">
                  {zh ? "技术规格" : "Specifications"}
                </div>
                <dl className="gs-inspector-meta">
                  {inspected.specs.slice(0, 6).map((sp: Item) => (
                    <div key={sp.code}>
                      <dt>{sp.name}</dt>
                      <dd>
                        {sp.value}
                        {sp.unit ? " " + sp.unit : ""}
                      </dd>
                    </div>
                  ))}
                </dl>
              </>
            )}

            {inspected.certifications?.length > 0 && (
              <div className="mac-tag-row">
                {inspected.certifications.map((cert: string) => (
                  <span key={cert} className="mac-tag">
                    {cert}
                  </span>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="gs-inspector-empty">
            <Box size={24} aria-hidden="true" />
            <h3>{t("products")}</h3>
            <p>
              {zh
                ? "选择左侧产品以查看规格、材质与关联资料。"
                : "Select a product to inspect its specifications and details."}
            </p>
          </div>
        )}
      </aside>
    </div>
  );
}
function Extraction({
  kind,
  id,
  t,
}: {
  kind: "product" | "asset";
  id: string;
  t: ReturnType<typeof catalogText>;
}) {
  const [consent, setConsent] = useState(false),
    [job, setJob] = useState<string>(),
    a = useAction();
  return (
    <section className="catalog-subpanel">
      <h3>{t("extract")}</h3>
      <p className="muted">{t("extractHint")}</p>
      <label className="catalog-check">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
        />
        {t("consent")}
      </label>
      <button
        type="button"
        className="secondary"
        disabled={!consent || a.busy}
        onClick={() =>
          void a.run(async () => {
            const r = await api("/facts/extractions", "POST", {
              kind,
              id,
              consent: true,
            });
            setJob(r.id);
          })
        }
      >
        {a.busy ? t("saving") : t("extract")}
      </button>
      <Notice error={a.error} t={t} />
      {job && <RunStatus id={job} t={t} />}
    </section>
  );
}
function RunStatus({
  id,
  t,
}: {
  id: string;
  t: ReturnType<typeof catalogText>;
}) {
  const { data, error } = useLoad("/facts/extractions/" + id, 2000);
  return (
    <div className="catalog-job" role="status">
      <strong>{t("run")}</strong> {data && <Badge value={data.status} t={t} />}
      <Notice
        error={
          error ??
          (data?.errorCode ? new ApiError(data.errorCode, 400) : undefined)
        }
        t={t}
      />
      {data?.status === "complete" && (
        <Link to="/facts?status=candidate">
          {t("viewFacts")} ({data.resultIds.length})
        </Link>
      )}
    </div>
  );
}
export function ProductEditor(props: Props) {
  const { id } = useParams(),
    t = catalogText(props.locale),
    load = useLoad(id ? "/products/" + id : null);
  if (!id && props.role === "viewer")
    return (
      <Frame
        title={t("products")}
        t={t}
        actions={
          <Link className="button secondary" to="/products">
            {t("back")}
          </Link>
        }
      >
        <p className="notice">{t("viewOnly")}</p>
      </Frame>
    );
  if (id && !load.data)
    return (
      <Frame
        title={t(id ? "editProduct" : "addProduct")}
        t={t}
        error={load.error}
      >
        {!load.error && (
          <p className="ops-loading" role="status">
            {t("loading")}
          </p>
        )}
      </Frame>
    );
  return (
    <ProductForm
      key={id ?? "new"}
      {...props}
      product={id ? load.data : undefined}
      onSaved={load.replace}
    />
  );
}
function ProductForm({
  locale,
  role,
  product,
  onSaved,
}: Props & { product?: Item; onSaved: (value: any) => void }) {
  const t = catalogText(locale),
    navigate = useNavigate(),
    a = useAction(),
    readOnly = role === "viewer";
  const defaults = product
    ? { ...product, certifications: product.certifications.join("\n") }
    : {
        name: "",
        sku: "",
        category: "",
        description: "",
        material: "",
        application: "",
        certifications: "",
        moq: "",
        leadTime: "",
        status: "draft",
        assetIds: [],
        specs: [],
      };
  const { register, control, handleSubmit, reset } = useForm<any>({
    defaultValues: defaults,
  });
  const specs = useFieldArray({ control, name: "specs" }),
    assets = useLoad("/assets?kind=image&limit=100"),
    [selected, setSelected] = useState<string[]>(product?.assetIds ?? []);
  const [columns, setColumns] = useState<string[]>(
      product?.specTable?.columns ?? [],
    ),
    [rows, setRows] = useState<string[][]>(product?.specTable?.rows ?? []),
    [headings, setHeadings] = useState(
      (product?.specTable?.columns ?? []).join(", "),
    );
  return (
    <Frame
      title={t(product ? "editProduct" : "addProduct")}
      t={t}
      error={assets.error}
      actions={
        <div className="mac-editor-top-actions">
          <Link className="gs-btn gs-btn-sm" to="/products">
            {t("back")}
          </Link>
          {!readOnly && (
            <button
              type="submit"
              form="product-editor-form"
              className="gs-btn gs-btn-sm gs-btn-primary"
              disabled={a.busy}
            >
              {a.busy ? t("saving") : t("save")}
            </button>
          )}
        </div>
      }
    >
      <div className="record-editor-layout">
        {" "}
        <nav className="ops-section-nav" aria-label={t("productSections")}>
          <a href="#product-basics">{t("productBasics")}</a>
          <a href="#product-specs">{t("specs")}</a>
          <a href="#product-images">{t("images")}</a>
        </nav>
        <div className="record-editor-body">
          {readOnly && <p className="notice">{t("viewOnly")}</p>}
          <form
            id="product-editor-form"
            className="catalog-panel"
            onSubmit={handleSubmit((values) =>
              a.run(async () => {
                const data = Object.fromEntries(
                  fieldNames
                    .filter((k) => !["certifications", "specTable"].includes(k))
                    .map((k) => [k, values[k]]),
                );
                Object.assign(data, {
                  sku: values.sku?.trim() || undefined,
                  status: values.status,
                  certifications: String(values.certifications ?? "")
                    .split(/\r?\n/)
                    .map((s) => s.trim())
                    .filter(Boolean),
                  assetIds: selected,
                  specTable: columns.length ? { columns, rows } : null,
                });
                const p = await api(
                  product ? "/products/" + product.id : "/products",
                  product ? "PATCH" : "POST",
                  product ? { revision: product.revision, data } : data,
                );
                navigate("/products/" + p.id, { replace: true });
                onSaved(p);
                reset({ ...p, certifications: p.certifications.join("\n") });
              }),
            )}
          >
            <fieldset disabled={readOnly || a.busy}>
              <h2 id="product-basics">{t("productBasics")}</h2>
              <div className="catalog-grid">
                {(
                  [
                    "name",
                    "sku",
                    "category",
                    "moq",
                    "leadTime",
                    "material",
                    "application",
                  ] as const
                ).map((key) => (
                  <label key={key}>
                    {t(key)}
                    <input
                      {...register(key, {
                        required: key === "name",
                        maxLength:
                          key === "name"
                            ? 200
                            : key === "sku"
                              ? 80
                              : key === "category" ||
                                  key === "moq" ||
                                  key === "leadTime"
                                ? 120
                                : 2000,
                      })}
                    />
                  </label>
                ))}
                <label>
                  {t("status")}
                  <select aria-label={t("status")} {...register("status")}>
                    {["draft", "active", "archived"].map((s) => (
                      <option key={s} value={s}>
                        {t(s)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                {t("description")}
                <textarea
                  rows={4}
                  maxLength={4000}
                  {...register("description")}
                />
              </label>
              <label>
                {t("certifications")}
                <textarea rows={3} {...register("certifications")} />
              </label>
              <h2 id="product-specs">{t("specs")}</h2>
              <div className="catalog-specs">
                {specs.fields.map((f, i) => (
                  <div className="catalog-spec-row" key={f.id}>
                    {(["code", "name", "value", "unit"] as const).map((k) => (
                      <label key={k}>
                        {t(k === "name" ? "specName" : k)}
                        <input
                          {...register("specs." + i + "." + k, {
                            required: k !== "unit",
                          })}
                        />
                      </label>
                    ))}
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => specs.remove(i)}
                    >
                      {t("remove")}
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                className="secondary"
                disabled={specs.fields.length >= 100}
                onClick={() =>
                  specs.append({
                    code: "SPEC_" + (specs.fields.length + 1),
                    name: "",
                    value: "",
                    unit: "",
                  })
                }
              >
                {t("addSpec")}
              </button>
              <section className="catalog-subpanel">
                <h2>{t("specTable")}</h2>
                <label>
                  {t("columns")}
                  <input
                    value={headings}
                    onChange={(e) => {
                      setHeadings(e.target.value);
                      const next = e.target.value
                        .split(/[,，]/)
                        .map((s) => s.trim())
                        .filter(Boolean)
                        .slice(0, 10);
                      setColumns(next);
                      setRows((old) =>
                        old.map((r) => next.map((_, i) => r[i] ?? "")),
                      );
                    }}
                  />
                </label>
                {columns.length > 0 && (
                  <>
                    <div className="catalog-table-wrap">
                      <table>
                        <thead>
                          <tr>
                            {columns.map((c, i) => (
                              <th key={i}>{c}</th>
                            ))}
                            <th>{t("remove")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((r, i) => (
                            <tr key={i}>
                              {columns.map((c, j) => (
                                <td key={j}>
                                  <input
                                    aria-label={c + " " + (i + 1)}
                                    maxLength={200}
                                    value={r[j] ?? ""}
                                    onChange={(e) =>
                                      setRows((prev) =>
                                        prev.map((row, k) =>
                                          k === i
                                            ? row.map((v, l) =>
                                                l === j ? e.target.value : v,
                                              )
                                            : row,
                                        ),
                                      )
                                    }
                                  />
                                </td>
                              ))}
                              <td>
                                <button
                                  className="secondary"
                                  type="button"
                                  onClick={() =>
                                    setRows((prev) =>
                                      prev.filter((_, k) => k !== i),
                                    )
                                  }
                                >
                                  {t("remove")}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <button
                      type="button"
                      className="secondary"
                      disabled={rows.length >= 50}
                      onClick={() =>
                        setRows((r) => [...r, columns.map(() => "")])
                      }
                    >
                      {t("addRow")}
                    </button>
                  </>
                )}
              </section>
              <h2 id="product-images">{t("images")}</h2>
              <p className="muted">
                {t("imageHint")} <Link to="/assets">{t("assets")}</Link>
              </p>
              <div className="catalog-picker">
                {assets.data?.items.map((file: Item) => (
                  <label className="catalog-pick" key={file.id}>
                    <input
                      type="checkbox"
                      checked={selected.includes(file.id)}
                      onChange={(e) =>
                        setSelected((old) =>
                          e.target.checked
                            ? [...old, file.id]
                            : old.filter((x) => x !== file.id),
                        )
                      }
                    />
                    <img src={file.thumbnailUrl ?? file.url} alt="" />
                    <span>{file.fileName}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <Notice error={a.error} saved={a.saved} t={t} />
          </form>
          {product && !readOnly && (
            <Extraction kind="product" id={product.id} t={t} />
          )}
        </div>
      </div>
    </Frame>
  );
}
export function ImportPage({ locale, role }: Props) {
  const t = catalogText(locale),
    [batch, setBatch] = useState<Item>(),
    [mapping, setMapping] = useState<Record<string, string>>({}),
    [file, setFile] = useState<File>(),
    a = useAction(),
    pages = useCursor(),
    { cursor } = pages,
    history = useLoad(
      "/products/imports" + (cursor ? "?cursor=" + cursor : ""),
    ),
    [pollError, setPollError] = useState<unknown>(),
    [pollVersion, setPollVersion] = useState(0);
  useEffect(() => {
    if (!batch || !["queued", "running"].includes(batch.status)) return;
    let live = true;
    const timer = setTimeout(
      () =>
        void api("/products/imports/" + batch.id)
          .then((r) => {
            if (!live) return;
            setPollError(undefined);
            setBatch(r);
            setPollVersion((v) => v + 1);
          })
          .catch((err) => {
            if (live) {
              setPollError(err);
              setPollVersion((v) => v + 1);
            }
          }),
      1500,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [batch, pollVersion]);
  const pick = (r: Item) => {
    setPollError(undefined);
    setBatch(r);
    setMapping(r.mapping);
  };
  return (
    <Frame
      title={t("importExcel")}
      sub={t("importSub")}
      t={t}
      error={history.error ?? pollError}
      actions={
        <Link to="/products" className="button secondary">
          {t("back")}
        </Link>
      }
    >
      <ol className="ops-steps" aria-label={t("importSteps")}>
        {[t("upload"), t("mapping"), t("importValid"), t("complete")].map(
          (step, index) => {
            const current = !batch
              ? 0
              : batch.status === "preview"
                ? 1
                : batch.status === "complete"
                  ? 3
                  : 2;
            return (
              <li
                key={step}
                aria-current={index === current ? "step" : undefined}
              >
                <span>{index + 1}</span>
                {step}
              </li>
            );
          },
        )}
      </ol>
      <section className="catalog-panel">
        <p>{t("importHint")}</p>
        <details>
          <summary>
            {t("specs")} / {t("specTable")}
          </summary>
          <pre>
            {
              '{"Voltage":"220 V"}\n{"columns":["Model","Weight"],"rows":[["A","10 kg"]]}'
            }
          </pre>
        </details>
        {role !== "viewer" && (
          <form
            className="catalog-toolbar"
            onSubmit={(e) => {
              e.preventDefault();
              void a.run(async () => {
                if (!file) return;
                const form = new FormData();
                form.set("file", file);
                pick(await api("/products/imports", "POST", form));
                pages.reset();
                history.reload();
              });
            }}
          >
            <label>
              {t("file")}
              <input
                required
                type="file"
                accept=".xlsx,.csv"
                onChange={(e) => setFile(e.target.files?.[0])}
              />
            </label>
            <button disabled={a.busy || !file}>{t("upload")}</button>
          </form>
        )}
        <Notice error={a.error} t={t} />
      </section>
      {batch && (
        <section className="catalog-panel">
          <div className="catalog-heading">
            <h2>{batch.fileName}</h2>
            <Badge value={batch.status} t={t} />
            <Notice
              error={
                batch.errorCode ? new ApiError(batch.errorCode, 400) : undefined
              }
              t={t}
            />
          </div>
          {batch.status === "preview" && role !== "viewer" && (
            <>
              <h3>{t("mapping")}</h3>
              <div className="catalog-grid">
                {fieldNames.map((f) => (
                  <label key={f}>
                    {t(f)}
                    <select
                      value={mapping[f] ?? ""}
                      onChange={(e) =>
                        setMapping((old) => {
                          const next = { ...old };
                          if (e.target.value) next[f] = e.target.value;
                          else delete next[f];
                          return next;
                        })
                      }
                    >
                      <option value="">{t("unmapped")}</option>
                      {batch.headers.map((h: string) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <button
                className="secondary"
                disabled={a.busy}
                onClick={() =>
                  void a.run(async () =>
                    pick(
                      await api("/products/imports/" + batch.id, "PATCH", {
                        revision: batch.revision,
                        mapping,
                      }),
                    ),
                  )
                }
              >
                {t("applyMapping")}
              </button>
            </>
          )}
          <p>
            {t("total")}: {batch.report.total} · {t("validRows")}:{" "}
            {batch.report.valid} · {t("errorRows")}: {batch.report.errorRows}
          </p>
          <div className="catalog-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t("row")}</th>
                  <th>{t("name")}</th>
                  <th>{t("status")}</th>
                  <th>{t("errors")}</th>
                </tr>
              </thead>
              <tbody>
                {batch.report.items.map((r: Item) => (
                  <tr key={r.row}>
                    <td>{r.row}</td>
                    <td>{r.data?.name ?? "—"}</td>
                    <td>{t(r.errors.length ? "invalid" : "valid")}</td>
                    <td>
                      {r.errors.map((e: Item, i: number) => (
                        <div key={i}>
                          {t(e.field.split(".")[0])}: {t(e.code)}
                        </div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="catalog-actions">
            <a
              className="button secondary"
              href={"/api/v1/products/imports/" + batch.id + "/report.csv"}
            >
              {t("errorReport")}
            </a>
            {role !== "viewer" && batch.status === "preview" && (
              <button
                disabled={a.busy || !batch.report.valid}
                onClick={() =>
                  void a.run(async () =>
                    setBatch(
                      await api(
                        "/products/imports/" + batch.id + "/confirm",
                        "POST",
                        { revision: batch.revision },
                      ),
                    ),
                  )
                }
              >
                {t("importValid")} ({batch.report.valid})
              </button>
            )}
          </div>
          {!!batch.results?.length && (
            <p>
              {t("imported")}:{" "}
              {
                batch.results.filter((r: Item) => r.status === "imported")
                  .length
              }{" "}
              / {batch.results.length}
            </p>
          )}
        </section>
      )}
      <section className="catalog-panel">
        <h2>{t("importHistory")}</h2>
        <Rows items={history.data?.items} error={history.error} t={t}>
          {(r) => (
            <div className="catalog-row" key={r.id}>
              <button className="secondary" onClick={() => pick(r)}>
                {r.fileName}
              </button>
              <Badge value={r.status} t={t} />
            </div>
          )}
        </Rows>
        <Pager list={history.data} pages={pages} t={t} />
      </section>
    </Frame>
  );
}
const IMAGE_PRESETS = [
  {
    id: "openai",
    label: "OpenAI Images",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-image-1",
    mode: "images",
  },
  {
    id: "gemini",
    label: "Gemini Image",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.5-flash-image",
    mode: "chat",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "google/gemini-2.5-flash-image",
    mode: "chat",
  },
] as const;
function ImageStudio({
  locale,
  role,
  onGenerated,
}: Props & { onGenerated: () => void }) {
  const t = catalogText(locale),
    status = useLoad("/assets/image-provider"),
    action = useAction();
  const [selectedBaseUrl, setSelectedBaseUrl] = useState(""),
    [selectedModel, setSelectedModel] = useState(""),
    [selectedMode, setSelectedMode] = useState(""),
    baseUrl =
      selectedBaseUrl || status.data?.baseUrl || "https://api.openai.com/v1",
    model = selectedModel || status.data?.model || "gpt-image-1",
    mode = selectedMode || status.data?.mode || "auto",
    [key, setKey] = useState(""),
    [subject, setSubject] = useState(""),
    [composition, setComposition] = useState("campaign"),
    [asset, setAsset] = useState("");
  return (
    <section className="catalog-panel">
      {status.data?.managed && (
        // S36: platform-provided image service; no model, URL or key fields.
        <p className="muted">
          {t(
            status.data.configured ? "imageManaged" : "imageManagedUnavailable",
          )}
        </p>
      )}
      {role === "admin" && !status.data?.managed && (
        <details open={status.data && !status.data.configured}>
          <summary>{t("imageConnection")}</summary>
          {status.data?.configured && (
            <p className="muted">
              {status.data.baseUrl} · {status.data.model}
            </p>
          )}
          <div className="catalog-actions">
            {IMAGE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="secondary"
                onClick={() => {
                  setSelectedBaseUrl(preset.baseUrl);
                  setSelectedModel(preset.model);
                  setSelectedMode(preset.mode);
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <label>
            {t("imageBaseUrl")}
            <input
              type="url"
              value={baseUrl}
              onChange={(e) => setSelectedBaseUrl(e.target.value)}
              placeholder="https://api.openai.com/v1"
            />
          </label>
          <label>
            {t("imageModel")}
            <input
              type="text"
              value={model}
              onChange={(e) => setSelectedModel(e.target.value)}
              placeholder="gpt-image-1"
            />
          </label>
          <label>
            {t("imageMode")}
            <select
              value={mode}
              onChange={(e) => setSelectedMode(e.target.value)}
            >
              <option value="auto">{t("imageModeAuto")}</option>
              <option value="images">{t("imageModeImages")}</option>
              <option value="chat">{t("imageModeChat")}</option>
            </select>
          </label>
          <label>
            {t("imageKey")}
            <input
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder={
                status.data?.configured ? t("imageKeepKey") : undefined
              }
            />
          </label>
          <button
            disabled={
              (!key.trim() && !status.data?.configured) ||
              !model.trim() ||
              !baseUrl.trim() ||
              action.busy
            }
            onClick={() =>
              void action.run(async () => {
                status.replace(
                  await api("/assets/image-provider", "PUT", {
                    ...(key.trim() ? { apiKey: key.trim() } : {}),
                    baseUrl: baseUrl.trim(),
                    model: model.trim(),
                    mode,
                  }),
                );
                setKey("");
                setSelectedBaseUrl("");
                setSelectedModel("");
                setSelectedMode("");
              })
            }
          >
            {t("save")}
          </button>
          {status.data?.configured && (
            <button
              className="secondary"
              disabled={action.busy}
              onClick={() =>
                void action.run(async () => {
                  status.replace(
                    await api("/assets/image-provider", "PUT", { apiKey: "" }),
                  );
                  setKey("");
                })
              }
            >
              {t("disconnectImages")}
            </button>
          )}
        </details>
      )}
      {status.data?.configured ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(async () => {
              const result = await api(
                "/assets/generate-image",
                "POST",
                { subject, composition },
                { "Idempotency-Key": crypto.randomUUID() },
              );
              setAsset(result.id);
              onGenerated();
            });
          }}
        >
          <label>
            {t("imageSubject")}
            <textarea
              required
              minLength={3}
              maxLength={600}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </label>
          <label>
            {t("imageComposition")}
            <select
              value={composition}
              onChange={(e) => setComposition(e.target.value)}
            >
              {["campaign", "still-life", "detail"].map((k) => (
                <option key={k} value={k}>
                  {t("shot-" + k)}
                </option>
              ))}
            </select>
          </label>
          <p>{t("imageConsent")}</p>
          <button disabled={action.busy || subject.trim().length < 3}>
            {t(action.busy ? "imageWorking" : "generateImage")}
          </button>
        </form>
      ) : (
        status.data &&
        !status.data.managed && <p>{t("IMAGE_PROVIDER_MISSING")}</p>
      )}
      {asset && (
        <img
          src={"/api/v1/assets/" + asset + "?variant=thumb"}
          alt={t("imageResult")}
          width="240"
        />
      )}
      <Notice error={action.error ?? status.error} t={t} saved={action.saved} />
    </section>
  );
}
export function AssetsPage({ locale, role }: Props) {
  const t = catalogText(locale),
    [kind, setKind] = useState(""),
    pages = useCursor(),
    [file, setFile] = useState<File>(),
    [uploadKind, setUploadKind] = useState("image"),
    [uploadOpen, setUploadOpen] = useState(false),
    [studioOpen, setStudioOpen] = useState(false),
    [view, setView] = useState<"grid" | "list">("grid"),
    [selected, setSelected] = useState<Item>(),
    [dragging, setDragging] = useState(false),
    [fileError, setFileError] = useState(false),
    input = useRef<HTMLInputElement>(null),
    extractionPanel = useRef<HTMLElement>(null),
    a = useAction(),
    [extractId, setExtractId] = useState<string>();
  const load = useLoad(
    "/assets?" +
      new URLSearchParams({
        ...(kind ? { kind } : {}),
        ...(pages.cursor ? { cursor: pages.cursor } : {}),
      }),
  );
  useEffect(() => {
    if (extractId && extractionPanel.current) {
      extractionPanel.current.scrollIntoView({
        block: "start",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
      extractionPanel.current.focus({ preventScroll: true });
    }
  }, [extractId]);
  async function remove(asset: Item) {
    if (!window.confirm(t("deleteAsk"))) return;
    await a.run(async () => {
      await api("/assets/" + asset.id, "DELETE");
      setSelected(undefined);
      if (extractId === asset.id) setExtractId(undefined);
      load.reload();
    });
  }
  function pick(files: FileList | null) {
    if (a.busy) return;
    setFileError(!!files && files.length > 1);
    if (files?.length === 1) {
      setFile(files[0]);
      if (uploadKind !== "certificate")
        setUploadKind(
          files[0].type === "application/pdf" ? "document" : "image",
        );
    } else if (files && files.length > 1) {
      setFile(undefined);
      if (input.current) input.current.value = "";
    }
  }
  const zh = locale === "zh";
  const [search, setSearch] = useState("");
  const allAssets: Item[] = load.data?.items ?? [];
  const filteredAssets = search.trim()
    ? allAssets.filter((x) =>
        `${x.fileName ?? ""} ${x.kind ?? ""} ${x.mime ?? ""}`
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
      )
    : allAssets;
  const inspected =
    (selected && filteredAssets.find((x) => x.id === selected.id)) ??
    (selected && allAssets.find((x) => x.id === selected.id)) ??
    filteredAssets[0] ??
    allAssets[0];

  return (
    <div className="catalog gs-stack">
      <div className="gs-dam-layout">
        {/* Center: Integrated macOS Toolbar + Inline Upload + Visual Grid */}
        <section className="gs-card gs-dam-center">
          <div className="asset-toolbar mac-toolbar">
            <div className="mac-toolbar-left">
              <h1 className="mac-toolbar-title">{t("assets")}</h1>
              {load.data && (
                <span className="mac-toolbar-count">
                  {filteredAssets.length} {zh ? "项" : "items"}
                </span>
              )}
              <div className="asset-filters" role="group" aria-label={t("kind")}>
                {["", "image", "document", "certificate"].map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={kind === k}
                    onClick={() => {
                      pages.reset();
                      setKind(k);
                    }}
                  >
                    {t(k || "all")}
                  </button>
                ))}
              </div>
            </div>
            <div className="asset-view-options mac-toolbar-right">
              <input
                type="search"
                className="asset-search-input mac-search-input"
                value={search}
                placeholder={zh ? "搜索文件…" : "Search…"}
                aria-label={zh ? "搜索文件" : "Search files"}
                onChange={(e) => setSearch(e.target.value)}
              />
              <div role="group" aria-label={t("assetView")}>
                <button
                  type="button"
                  aria-label={t("gridView")}
                  aria-pressed={view === "grid"}
                  onClick={() => setView("grid")}
                >
                  <LayoutGrid size={14} />
                </button>
                <button
                  type="button"
                  aria-label={t("listView")}
                  aria-pressed={view === "list"}
                  onClick={() => setView("list")}
                >
                  <List size={14} />
                </button>
              </div>
              {role !== "viewer" && (
                <>
                  <button
                    type="button"
                    className="gs-btn gs-btn-sm"
                    title={t("imageStudio")}
                    aria-label={t("imageStudio")}
                    aria-expanded={studioOpen}
                    onClick={() => setStudioOpen(!studioOpen)}
                  >
                    {t("imageStudio")}
                  </button>
                  <button
                    type="button"
                    className="gs-btn gs-btn-sm gs-btn-primary"
                    aria-expanded={uploadOpen}
                    onClick={() => setUploadOpen(!uploadOpen)}
                  >
                    <UploadCloud size={13} aria-hidden="true" />
                    {zh ? "上传" : "Upload"}
                  </button>
                </>
              )}
            </div>
          </div>
          <Notice error={load.error ?? a.error} saved={a.saved} t={t} />
          {role !== "viewer" && studioOpen && (
            <ImageStudio
              locale={locale}
              role={role}
              onGenerated={() => {
                setKind("");
                pages.reset();
                load.reload();
              }}
            />
          )}
          {role !== "viewer" && uploadOpen && (
            <form
              className="asset-upload-panel"
              onSubmit={(e) => {
                e.preventDefault();
                void a.run(async () => {
                  if (!file) return;
                  const body = new FormData();
                  body.set("kind", uploadKind);
                  body.set("file", file);
                  await api("/assets", "POST", body);
                  setFile(undefined);
                  if (input.current) input.current.value = "";
                  pages.reset();
                  load.reload();
                });
              }}
            >
              <div
                className={"asset-dropzone" + (dragging ? " is-dragging" : "")}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  pick(e.dataTransfer.files);
                }}
              >
                <UploadCloud size={24} />
                <div>
                  <strong>{file ? file.name : t("assetDropTitle")}</strong>
                  <p>{t("fileHint")}</p>
                </div>
                <label className="button secondary asset-file-label">
                  {file ? t("replaceFile") : t("chooseFile")}
                  <input
                    ref={input}
                    aria-label={t("file")}
                    type="file"
                    disabled={a.busy}
                    accept="image/png,image/jpeg,image/webp,application/pdf"
                    onChange={(e) => pick(e.target.files)}
                  />
                </label>
              </div>
              <div className="asset-upload-footer">
                <label>
                  {t("kind")}
                  <select
                    value={uploadKind}
                    disabled={a.busy}
                    onChange={(e) => setUploadKind(e.target.value)}
                  >
                    {["image", "document", "certificate"].map((k) => (
                      <option key={k} value={k}>
                        {t(k)}
                      </option>
                    ))}
                  </select>
                </label>
                <div>
                  <button
                    type="button"
                    className="secondary"
                    disabled={a.busy}
                    onClick={() => setUploadOpen(false)}
                  >
                    {t("close")}
                  </button>
                  <button className="primary" disabled={!file || a.busy}>
                    {a.busy ? t("saving") : t("upload")}
                  </button>
                </div>
              </div>
              {fileError && (
                <p role="alert" className="notice error">
                  {t("assetOneFile")}
                </p>
              )}
            </form>
          )}
          {!load.data && !load.error && (
            <div className="asset-loading" role="status">
              {t("loading")}
            </div>
          )}
          {load.data?.items.length === 0 && (
            <div className="asset-empty">
              <UploadCloud size={32} />
              <h2>{t("noAssets")}</h2>
              <p>{t(role === "viewer" ? "noAssetsViewer" : "noAssetsHint")}</p>
              {role !== "viewer" && (
                <button
                  className="gs-btn gs-btn-primary"
                  onClick={() => setUploadOpen(true)}
                >
                  {t("uploadAssets")}
                </button>
              )}
            </div>
          )}
          <div
            className={"asset-grid" + (view === "list" ? " asset-list" : "")}
          >
            {filteredAssets.map((r: Item) => (
              <AssetTile
                key={r.id}
                asset={r}
                t={t}
                canEdit={role !== "viewer"}
                busy={a.busy}
                selected={inspected?.id === r.id}
                onPreview={() => {
                  a.clear();
                  setSelected(r);
                }}
                onExtract={() => {
                  setSelected(r);
                  setExtractId(r.id);
                }}
                onDelete={() => void remove(r)}
              />
            ))}
          </div>
          {allAssets.length > 0 && filteredAssets.length === 0 && (
            <p className="asset-empty" role="status">
              {zh
                ? "当前页没有找到匹配的文件，请换个关键词。"
                : "No matching files on this page. Try another search."}
            </p>
          )}
          <Pager list={load.data} pages={pages} t={t} />
          {extractId && (
            <section
              className="asset-extraction"
              ref={extractionPanel}
              tabIndex={-1}
            >
              <div className="asset-extraction-heading">
                <h2>{t("extract")}</h2>
                <button
                  className="secondary"
                  aria-label={t("close")}
                  onClick={() => setExtractId(undefined)}
                >
                  <X size={18} />
                </button>
              </div>
              <Extraction key={extractId} kind="asset" id={extractId} t={t} />
            </section>
          )}
        </section>

        {/* Right: Persistent Live macOS Asset Inspector */}
        <aside
          className="gs-card gs-dam-inspector"
          aria-label={t("assetDetails")}
        >
          {inspected ? (
            <div className="gs-stack-sm">
              <div className="gs-inspector-frame">
                {inspected.mime?.startsWith("image/") ? (
                  <img
                    src={inspected.thumbnailUrl ?? inspected.url}
                    alt={inspected.fileName}
                  />
                ) : (
                  <div className="gs-inspector-doc">
                    <FileText size={36} aria-hidden="true" />
                    <span>{inspected.mime || "PDF"}</span>
                  </div>
                )}
              </div>
              <div className="mac-inspector-head">
                <strong
                  className="gs-inspector-title"
                  title={inspected.fileName}
                >
                  {inspected.fileName}
                </strong>
                <span className="mac-inspector-sub">
                  {t(inspected.kind)} ·{" "}
                  {inspected.bytes
                    ? `${Math.max(1, Math.round(inspected.bytes / 1024))} KB`
                    : "—"}
                </span>
              </div>
              <div className="mac-inspector-actions">
                <div className="mac-inspector-action-group">
                  {role !== "viewer" && (
                    <button
                      type="button"
                      className="mac-square-btn"
                      title={t("extract")}
                      aria-label={t("extract")}
                      onClick={() => setExtractId(inspected.id)}
                    >
                      <Sparkles size={14} aria-hidden="true" />
                    </button>
                  )}
                  <a
                    className="mac-square-btn"
                    href={"/api/v1/assets/" + inspected.id + "/download"}
                    title={zh ? "下载原件" : "Download"}
                    aria-label={zh ? "下载原件" : "Download"}
                  >
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                </div>
                {role !== "viewer" && (
                  <button
                    type="button"
                    className="gs-btn gs-btn-sm gs-btn-ghost mac-inspector-delete"
                    disabled={a.busy}
                    onClick={() => void remove(inspected)}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                    {zh ? "移到废纸篓" : t("delete")}
                  </button>
                )}
              </div>
              <div className="mac-inspector-section-label">
                {zh ? "信息" : "Details"}
              </div>
              <dl className="gs-inspector-meta">
                <div>
                  <dt>{zh ? "文件类型" : "Type"}</dt>
                  <dd>{inspected.mime ?? "—"}</dd>
                </div>
                {inspected.width ? (
                  <div>
                    <dt>{zh ? "分辨率" : "Dimensions"}</dt>
                    <dd>
                      {inspected.width} × {inspected.height}
                    </dd>
                  </div>
                ) : null}
                <div>
                  <dt>{zh ? "文件大小" : "Size"}</dt>
                  <dd>
                    {inspected.bytes
                      ? `${Math.max(1, Math.round(inspected.bytes / 1024))} KB`
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt>{zh ? "归类" : "Category"}</dt>
                  <dd>{t(inspected.kind)}</dd>
                </div>
                <div>
                  <dt>{zh ? "状态" : "Status"}</dt>
                  <dd>{t(inspected.status ?? "ready")}</dd>
                </div>
              </dl>
              {allAssets.length > 1 && (
                <div
                  className="gs-dam-filmstrip"
                  aria-label={zh ? "切换文件" : "Choose a file"}
                >
                  {allAssets.slice(0, 5).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={
                        "gs-dam-strip-thumb" +
                        (item.id === inspected.id ? " is-active" : "")
                      }
                      title={item.fileName}
                      onClick={() => setSelected(item)}
                    >
                      {item.mime?.startsWith("image/") ? (
                        <img
                          src={item.thumbnailUrl ?? item.url}
                          alt={item.fileName}
                        />
                      ) : (
                        <FileText size={14} aria-hidden="true" />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="gs-inspector-empty">
              <ImageIcon size={28} aria-hidden="true" />
              <h3>{t("assetDetails")}</h3>
              <p>
                {zh
                  ? "选择左侧图片或 PDF，在这里查看文件信息、整理资料或下载原件。"
                  : "Choose an image or PDF to view its details, extract information, or download the original."}
              </p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
export function FactsPage({ locale, role }: Props) {
  const zh = locale === "zh",
    t = catalogText(locale),
    [params] = useSearchParams(),
    [status, setStatus] = useState(params.get("status") ?? ""),
    // S35: "AI suggestions" filter (source.kind = ai-suggested).
    [aiOnly, setAiOnly] = useState(params.get("source") === "ai-suggested"),
    pages = useCursor(),
    { cursor } = pages,
    [editing, setEditing] = useState<Item | null | undefined>(),
    [historyId, setHistoryId] = useState<string>(),
    [selectedIds, setSelectedIds] = useState<string[]>([]),
    a = useAction();
  const load = useLoad(
    "/facts?" +
      new URLSearchParams({
        ...(status ? { status } : {}),
        ...(aiOnly ? { source: "ai-suggested" } : {}),
        ...(cursor ? { cursor } : {}),
      }),
  );
  const [categoryTab, setCategoryTab] = useState<
    "all" | "org" | "product" | "cert"
  >("all");
  const allLoaded: Item[] = load.data?.items ?? [];
  const certRegex =
    /cert|iso|ce|en\s?13501|rohs|fsc|reach|ul|astm|sgs|认证|标准|资质/i;
  const visibleFacts = allLoaded.filter((f) => {
    if (categoryTab === "org") return f.subjectType === "organization";
    if (categoryTab === "product") return f.subjectType === "product";
    if (categoryTab === "cert")
      return certRegex.test(`${f.type ?? ""} ${f.value ?? ""}`);
    return true;
  });
  const candidates: Item[] = allLoaded.filter((f) => f.status === "candidate");
  const confirmable = candidates.filter((f) => !f.demoOnly);
  const activeSelected = confirmable.filter((f) => selectedIds.includes(f.id));
  const certFacts = allLoaded.filter((f) =>
    certRegex.test(`${f.type ?? ""} ${f.value ?? ""}`),
  );
  const orgFactsCount = allLoaded.filter(
    (f) => f.subjectType === "organization",
  ).length;
  const prodFactsCount = allLoaded.filter(
    (f) => f.subjectType === "product",
  ).length;

  const [selectedFactId, setSelectedFactId] = useState<string>("");
  const inspectedFact =
    visibleFacts.find((f) => f.id === selectedFactId) ?? visibleFacts[0] ?? null;

  return (
    <div className="catalog mac-split-view">
      <section className="mac-main-sheet" aria-label={t("facts")}>
        <header className="mac-toolbar">
          <div className="mac-toolbar-left">
            <h1 className="mac-toolbar-title">{t("facts")}</h1>
            <span className="mac-toolbar-count">
              {visibleFacts.length} {zh ? "条" : "items"}
            </span>
            <div
              className="mac-segmented"
              role="tablist"
              aria-label={zh ? "资料分类" : "Information categories"}
            >
              {(
                [
                  ["all", zh ? "全部" : "All", allLoaded.length],
                  ["org", zh ? "企业" : "Company", orgFactsCount],
                  ["product", zh ? "产品" : "Products", prodFactsCount],
                  ["cert", zh ? "认证" : "Certs", certFacts.length],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={categoryTab === key}
                  onClick={() => setCategoryTab(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="mac-toolbar-right">
            <select
              className="mac-inline-select"
              aria-label={t("status")}
              value={aiOnly ? "__ai__" : status}
              onChange={(e) => {
                pages.reset();
                setSelectedIds([]);
                if (e.target.value === "__ai__") {
                  setStatus("");
                  setAiOnly(true);
                } else {
                  setAiOnly(false);
                  setStatus(e.target.value);
                }
              }}
            >
              <option value="">{t("all")}</option>
              <option value="candidate">{t("candidate")}</option>
              <option value="confirmed">{t("confirmed")}</option>
              <option value="rejected">{t("rejected")}</option>
              <option value="__ai__">{t("aiSuggestedFilter")}</option>
            </select>
            <Link
              className="mac-square-btn"
              to="/website-reads"
              title={zh ? "从旧网站整理资料" : "Extract from website"}
              aria-label={zh ? "从旧网站整理资料" : "Extract from website"}
            >
              <Globe2 size={14} aria-hidden="true" />
            </Link>
            <Link
              className="mac-square-btn"
              to="/assets"
              title={zh ? "从 PDF 或证书整理资料" : "Extract from files"}
              aria-label={zh ? "从 PDF 或证书整理资料" : "Extract from files"}
            >
              <FileCheck2 size={14} aria-hidden="true" />
            </Link>
            {role !== "viewer" && (
              <button
                type="button"
                className="gs-btn gs-btn-sm gs-btn-primary"
                onClick={() => setEditing(null)}
              >
                <Plus size={13} aria-hidden="true" />
                {t("addFact")}
              </button>
            )}
          </div>
        </header>

        <div className="mac-sheet-body">
          <Notice error={load.error ?? a.error} saved={a.saved} t={t} />
          {aiOnly && <p className="muted">{t("aiSuggestedHint")}</p>}

          {editing !== undefined && (
            <FactForm
              key={editing?.id ?? "new"}
              fact={editing}
              t={t}
              done={() => {
                setEditing(undefined);
                load.reload();
              }}
              close={() => setEditing(undefined)}
            />
          )}

          {role === "admin" && confirmable.length > 0 && (
            <div className="studio-batch-bar">
              <div className="catalog-actions">
                <button
                  type="button"
                  className="gs-btn gs-btn-sm"
                  disabled={a.busy}
                  onClick={() => setSelectedIds(confirmable.map((f) => f.id))}
                >
                  {t("selectAllCandidates")} ({confirmable.length})
                </button>
                {activeSelected.length > 0 && (
                  <button
                    type="button"
                    className="gs-btn gs-btn-sm"
                    disabled={a.busy}
                    onClick={() => setSelectedIds([])}
                  >
                    {t("clearSelection")}
                  </button>
                )}
              </div>
              <button
                type="button"
                className="gs-btn gs-btn-sm gs-btn-primary"
                disabled={a.busy || !activeSelected.length}
                onClick={() =>
                  void a.run(async () => {
                    await api("/facts/batch-confirm", "POST", {
                      items: activeSelected.map((f) => ({
                        id: f.id,
                        revision: f.revision,
                      })),
                    });
                    setSelectedIds([]);
                    load.reload();
                  })
                }
              >
                {t("batchConfirm")} ({activeSelected.length})
              </button>
            </div>
          )}

          {visibleFacts.length > 0 ? (
            <div className="mac-fact-list">
              {visibleFacts.map((f) => (
                <div
                  key={f.id}
                  role="button"
                  tabIndex={0}
                  className={
                    "mac-list-row" +
                    (inspectedFact?.id === f.id ? " is-selected" : "")
                  }
                  onClick={() => setSelectedFactId(f.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedFactId(f.id);
                    }
                  }}
                >
                  <div className="mac-row-lead">
                    {role === "admin" && f.status === "candidate" && !f.demoOnly && (
                      <input
                        type="checkbox"
                        aria-label={t("select") + " " + t(f.type)}
                        checked={selectedIds.includes(f.id)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          setSelectedIds((old) =>
                            e.target.checked
                              ? [...new Set([...old, f.id])]
                              : old.filter((x) => x !== f.id),
                          )
                        }
                      />
                    )}
                    <div className="mac-row-copy">
                      <strong>
                        {f.value}
                        {f.unit ? " " + f.unit : ""}
                      </strong>
                      <small>
                        {t(f.type)} · {t(f.subjectType)} · v{f.revision}
                      </small>
                    </div>
                  </div>
                  <div className="mac-row-meta">
                    <span className={"mac-status-dot is-" + f.status}>
                      {t(f.status)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Rows items={load.data?.items} error={load.error} t={t}>
              {() => null}
            </Rows>
          )}
          <Pager list={load.data} pages={pages} t={t} />
        </div>
      </section>

      <aside className="mac-inspector-sheet" aria-label={zh ? "资料详情" : "Fact details"}>
        {inspectedFact ? (
          <div className="mac-inspector-inner">
            <div className="mac-inspector-head">
              <strong className="gs-inspector-title">
                {t(inspectedFact.type)}
              </strong>
              <span className="mac-inspector-sub">
                {t(inspectedFact.subjectType)} · v{inspectedFact.revision} ·{" "}
                {t(inspectedFact.status)}
              </span>
            </div>

            <p className="mac-inspector-fact-val">
              {inspectedFact.value}
              {inspectedFact.unit ? " " + inspectedFact.unit : ""}
            </p>

            <div className="mac-inspector-actions">
              <div className="mac-inspector-action-group">
                {role === "admin" &&
                  !inspectedFact.demoOnly &&
                  inspectedFact.status !== "confirmed" && (
                    <button
                      type="button"
                      className="gs-btn gs-btn-sm gs-btn-primary"
                      disabled={a.busy}
                      onClick={() =>
                        void a.run(async () => {
                          await api(
                            "/facts/" + inspectedFact.id + "/confirm",
                            "POST",
                            { revision: inspectedFact.revision },
                          );
                          load.reload();
                        })
                      }
                    >
                      {t("confirm")}
                    </button>
                  )}
                {role !== "viewer" && !inspectedFact.demoOnly && (
                  <button
                    type="button"
                    className="gs-btn gs-btn-sm"
                    onClick={() => setEditing(inspectedFact)}
                  >
                    {t("edit")}
                  </button>
                )}
                <button
                  type="button"
                  className="gs-btn gs-btn-sm"
                  onClick={() =>
                    setHistoryId(
                      historyId === inspectedFact.id
                        ? undefined
                        : inspectedFact.id,
                    )
                  }
                >
                  {t("history")}
                </button>
              </div>
              {role === "admin" && inspectedFact.status !== "rejected" && (
                <button
                  type="button"
                  className="gs-btn gs-btn-sm gs-btn-ghost mac-inspector-delete"
                  disabled={a.busy}
                  onClick={() =>
                    void a.run(async () => {
                      await api(
                        "/facts/" + inspectedFact.id + "/reject",
                        "POST",
                        { revision: inspectedFact.revision },
                      );
                      load.reload();
                    })
                  }
                >
                  {t("reject")}
                </button>
              )}
            </div>

            <div className="mac-inspector-section-label">
              {zh ? "来源与核验依据" : "Source & verification"}
            </div>
            <div className="mac-source-box">
              <Source fact={inspectedFact} t={t} />
            </div>

            {historyId === inspectedFact.id && (
              <>
                <div className="mac-inspector-section-label">
                  {t("history")}
                </div>
                <FactHistory id={inspectedFact.id} t={t} />
              </>
            )}
          </div>
        ) : (
          <div className="gs-inspector-empty">
            <FileCheck2 size={24} aria-hidden="true" />
            <h3>{t("facts")}</h3>
            <p>
              {zh
                ? "选择左侧条目以查看完整证据来源、审核状态或修订记录。"
                : "Select a record to inspect its source evidence and history."}
            </p>
          </div>
        )}
      </aside>
    </div>
  );
}
function Source({
  fact: f,
  t,
}: {
  fact: Item;
  t: ReturnType<typeof catalogText>;
}) {
  const s = f.source;
  return (
    <div className="catalog-evidence">
      <p>
        <strong>
          {t("source")}: {t(s.kind)}
        </strong>
        {s.label ? " · " + s.label : ""}
      </p>
      <blockquote>{s.quote}</blockquote>
      {s.kind === "asset" && (
        <a href={"/api/v1/assets/" + s.refId + "/download"}>
          {t("openSource")}
        </a>
      )}
      {s.kind === "product" && (
        <Link to={"/products/" + s.refId}>{t("openSource")}</Link>
      )}
      {s.url && /^https?:\/\//i.test(s.url) && (
        <a href={s.url} target="_blank" rel="noreferrer">
          {t("openSource")}
        </a>
      )}
      {s.textVerified === false && <p className="muted">{t("machineRead")}</p>}
    </div>
  );
}
function FactHistory({
  id,
  t,
}: {
  id: string;
  t: ReturnType<typeof catalogText>;
}) {
  const { data, error } = useLoad("/facts/" + id + "/history");
  return (
    <div className="catalog-subpanel">
      <Notice error={error} t={t} />
      <Rows items={data?.items} error={error} t={t}>
        {(r) => (
          <div className="catalog-row" key={r.id}>
            <div>
              <strong>
                {t("revision")} {r.revision} · {t(r.after.status)}
              </strong>
              <p>{r.after.value}</p>
              <Source fact={r.after} t={t} />
              {r.before && (
                <details>
                  <summary>{t("history")}</summary>
                  <p>
                    {r.before.value} · {t(r.before.status)}
                  </p>
                </details>
              )}
            </div>
            <time>{new Date(r.createdAt).toLocaleString()}</time>
          </div>
        )}
      </Rows>
    </div>
  );
}
function FactForm({
  fact,
  t,
  done,
  close,
}: {
  fact: Item | null;
  t: ReturnType<typeof catalogText>;
  done: () => void;
  close: () => void;
}) {
  const [customType, setCustomType] = useState(
    !!fact?.type && !FACT_TYPES.includes(fact.type),
  );
  const a = useAction(),
    products = useLoad("/products?limit=100"),
    { register, handleSubmit, watch, setValue } = useForm<any>({
      defaultValues: fact ?? {
        subjectType: "organization",
        subjectId: "",
        type: "",
        value: "",
        unit: "",
        source: { kind: "manual", quote: "", label: "" },
      },
    });
  return (
    <form
      className="catalog-panel"
      onSubmit={handleSubmit((values) =>
        a.run(async () => {
          const data = {
            subjectType: values.subjectType,
            ...(values.subjectType === "product"
              ? { subjectId: values.subjectId }
              : {}),
            type: values.type,
            value: values.value,
            unit: values.unit || null,
            source: { ...values.source, revision: undefined },
          };
          await api(
            fact ? "/facts/" + fact.id : "/facts",
            fact ? "PATCH" : "POST",
            fact ? { revision: fact.revision, data } : data,
          );
          done();
        }),
      )}
    >
      <h2>{t(fact ? "editFact" : "addFact")}</h2>
      <fieldset disabled={a.busy}>
        <div className="catalog-grid">
          <label>
            {t("subject")}
            <select aria-label={t("subject")} {...register("subjectType")}>
              <option value="organization">{t("organization")}</option>
              <option value="product">{t("product")}</option>
            </select>
          </label>
          {watch("subjectType") === "product" && (
            <label>
              {t("product")}
              <select
                aria-label={t("product")}
                required
                {...register("subjectId")}
              >
                <option value="">{t("select")}</option>
                {products.data?.items.map((p: Item) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {t("type")}
            <select
              aria-label={t("type")}
              required
              value={customType ? "custom" : watch("type")}
              onChange={(e) => {
                setCustomType(e.target.value === "custom");
                setValue(
                  "type",
                  e.target.value === "custom" ? "" : e.target.value,
                );
              }}
            >
              <option value="">{t("select")}</option>
              {FACT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(type)}
                </option>
              ))}
              <option value="custom">{t("customType")}</option>
            </select>
          </label>
          {customType ? (
            <label>
              {t("customTypeName")}
              <input required maxLength={80} {...register("type")} />
            </label>
          ) : (
            <input type="hidden" {...register("type")} />
          )}
          <label>
            {t("value")}
            <input required maxLength={1200} {...register("value")} />
          </label>
          <label>
            {t("unit")}
            <input maxLength={40} {...register("unit")} />
          </label>
        </div>
        <label>
          {t("quote")}
          <textarea
            required
            rows={3}
            maxLength={1200}
            {...register("source.quote")}
          />
        </label>
        <label>
          {t("sourceLabel")}
          <input maxLength={200} {...register("source.label")} />
        </label>
        <p className="muted">{t("reviewHint")}</p>
        <div className="catalog-actions">
          <button>{t("save")}</button>
          <button type="button" className="secondary" onClick={close}>
            {t("close")}
          </button>
        </div>
      </fieldset>
      <Notice error={a.error} t={t} />
    </form>
  );
}
export function WebsitePage({ locale, role }: Props) {
  const t = catalogText(locale),
    { register, handleSubmit } = useForm({
      defaultValues: { url: "", maxPages: 5 },
    }),
    a = useAction(),
    [runId, setRunId] = useState(""),
    pages = useCursor(),
    { cursor } = pages,
    history = useLoad(
      "/website-reads" + (cursor ? "?cursor=" + cursor : ""),
      2000,
    ),
    detail = useLoad(runId ? "/website-reads/" + runId : null, 2000),
    run = runId ? detail.data : undefined;
  return (
    <Frame
      title={t("website")}
      sub={t("websiteSub")}
      t={t}
      error={history.error ?? detail.error}
    >
      {role !== "viewer" && (
        <form
          className="catalog-panel website-input"
          onSubmit={handleSubmit((values) =>
            a.run(async () => {
              const r = await api("/website-reads", "POST", values);
              setRunId(r.id);
              pages.reset();
              history.reload();
            }),
          )}
        >
          <p>{t("readHint")}</p>
          <fieldset disabled={a.busy}>
            <div className="catalog-grid">
              <label>
                {t("url")}
                <input
                  required
                  type="url"
                  placeholder="https://example.com"
                  {...register("url", { required: true })}
                />
              </label>
              <label>
                {t("maxPages")}
                <input
                  required
                  type="number"
                  min={1}
                  max={8}
                  {...register("maxPages", {
                    valueAsNumber: true,
                    min: 1,
                    max: 8,
                  })}
                />
              </label>
            </div>
            <button>{a.busy ? t("saving") : t("read")}</button>
          </fieldset>
          <Notice error={a.error} t={t} />
        </form>
      )}
      <div className="website-reader-workspace">
        <section className="catalog-panel website-history">
          <h2>{t("history")}</h2>
          <Rows items={history.data?.items} error={history.error} t={t}>
            {(r) => (
              <div key={r.id} className="catalog-row">
                <button
                  className="secondary catalog-url"
                  onClick={() => setRunId(r.id)}
                >
                  {r.url}
                </button>
                <Badge value={r.status} t={t} />
              </div>
            )}
          </Rows>
          <Pager list={history.data} pages={pages} t={t} />
        </section>
        <div className="website-reader-output">
          {" "}
          {run && (
            <section className="catalog-panel">
              <div className="catalog-heading">
                <h2 className="catalog-url">{run.url}</h2>
                <Badge value={run.status} t={t} />
              </div>
              <Notice
                error={
                  run.errorCode
                    ? new ApiError(run.errorCode, 400)
                    : detail.error
                }
                t={t}
              />
              <dl className="ops-output-counts">
                <div>
                  <dt>{t("pages")}</dt>
                  <dd>{run.pages.length}</dd>
                </div>
                <div>
                  <dt>{t("newDrafts")}</dt>
                  <dd>{run.resultIds.length}</dd>
                </div>
                <div>
                  <dt>{t("newFacts")}</dt>
                  <dd>{run.factIds.length}</dd>
                </div>
              </dl>
              {run.truncated && <p>{t("truncated")}</p>}
              <div className="catalog-actions">
                <a
                  className="button secondary"
                  href={"/api/v1/website-reads/" + run.id + "/migration.csv"}
                >
                  {t("migration")}
                </a>
                <Link className="button secondary" to="/facts?status=candidate">
                  {t("viewFacts")}
                </Link>
                <Link className="button secondary" to="/products">
                  {t("products")}
                </Link>
              </div>
              <h3>{t("pages")}</h3>
              {run.pages.map((p: Item) => (
                <article key={p.url} className="catalog-subpanel">
                  <strong>{p.title || "—"}</strong>
                  <p className="catalog-url">{p.url}</p>
                  <Badge
                    value={p.status === "read" ? "readStatus" : p.status}
                    t={t}
                  />
                  {p.headings?.length > 0 && (
                    <ul>
                      {p.headings.map((h: any, i: number) => (
                        <li key={i}>{typeof h === "string" ? h : h.text}</li>
                      ))}
                    </ul>
                  )}
                </article>
              ))}
            </section>
          )}
          {!run && (
            <p className="website-reader-empty">{t("websiteResultEmpty")}</p>
          )}
        </div>
      </div>
    </Frame>
  );
}
