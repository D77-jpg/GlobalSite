import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  Loader2,
  X,
} from "lucide-react";
import { api, ApiError } from "../api";
import type { Locale } from "../i18n";
import { st } from "../sites-i18n";
import { useSpatialShell } from "./SpatialShellContext";
import {
  canConfirmGap,
  confirmGapFact,
  groupBuyerGaps,
  saveGapFact,
  type BuyerReadiness,
  type GapFact,
  type GapProduct,
  type GapRole,
} from "./publish-gaps";

type Props = {
  siteId: string;
  organizationName?: string;
  locale: Locale;
  role: GapRole;
  demoOnly: boolean;
  readiness: BuyerReadiness;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  refresh: () => Promise<void>;
};

const post = (path: string, body: unknown) => api<GapFact>(path, "POST", body);

export function PublishBuyerGaps({
  siteId,
  organizationName,
  locale,
  role,
  demoOnly,
  readiness,
  busy,
  setBusy,
  refresh,
}: Props) {
  const zh = locale === "zh";
  const t = st(locale);
  const { openModal } = useSpatialShell();
  const access = { role, demoOnly };
  const editable = !demoOnly && (role === "admin" || role === "editor");
  const [type, setType] = useState("");
  const [chosenId, setChosenId] = useState("");
  const [products, setProducts] = useState<GapProduct[]>();
  const [value, setValue] = useState("");
  const [quote, setQuote] = useState("");
  const [pending, setPending] = useState<Record<string, GapFact>>({});
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [stale, setStale] = useState(false);
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const panel = useRef<HTMLDivElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const groups = groupBuyerGaps(readiness.gaps);
  const active = groups.find((g) => g.type === type);
  const productGap = !!active?.items[0]?.subjectId;
  const options = productGap
    ? (products ?? []).filter((p) =>
        active?.items.some((g) => g.subjectId === p.id),
      )
    : [];
  const product = options.find((p) => p.id === chosenId) ?? options[0];
  const gap = active?.items.find((g) => g.subjectId === (product?.id ?? null));
  const key = type + ":" + (product?.id ?? "company");
  const saved = pending[key];
  const required = readiness.gaps.filter(
    (g) => g.severity === "required",
  ).length;
  const missing = readiness.gaps.length;
  const noProducts = type === "products";
  const images = type === "product.images";
  const disableSubmit = busy || stale || !value.trim() || !quote.trim() || !gap;

  // Another tab may have completed the selected product during a recheck.
  // Never carry its draft over to the next remaining product.
  useEffect(() => {
    setValue("");
    setQuote("");
  }, [product?.id]);

  // /sources has the exact products linked to this site, including those
  // beyond the first page of the organization's catalog.
  useEffect(() => {
    if (!productGap || products || !editable) return;
    let current = true;
    void api<{ products: GapProduct[] }>("/sites/" + siteId + "/sources")
      .then((data) => {
        if (current) setProducts(data.products);
      })
      .catch(() => {
        if (current) setProducts([]);
      });
    return () => {
      current = false;
    };
  }, [siteId, productGap, products, editable]);

  useEffect(() => {
    const node = panel.current;
    if (!node) return;
    const control = node.querySelector<HTMLElement>(
      "select, input, a, [data-gap-action]",
    );
    (control ?? node).focus({ preventScroll: true });
    const card = node.closest(".sn-gap-card");
    const body = node.closest(".sn-publish-body");
    if (card && body && card.clientHeight + 24 <= body.clientHeight)
      card.scrollIntoView({ block: "start" });
    else node.scrollIntoView({ block: "nearest" });
  }, [type, !!product, !!saved]);

  function resetDraft() {
    setValue("");
    setQuote("");
    setError("");
  }

  function selectGap(next: string, button?: HTMLButtonElement) {
    if (busy) return;
    resetDraft();
    setChosenId("");
    setFeedback("");
    setType(next);
    if (button) trigger.current = button;
    else requestAnimationFrame(() => trigger.current?.focus());
  }

  async function reload() {
    try {
      await refresh();
      setStale(false);
    } catch {
      setStale(true);
    }
  }

  async function save(confirm: boolean) {
    if (
      busy ||
      lock.current ||
      !editable ||
      !gap ||
      images ||
      noProducts ||
      stale
    )
      return;
    lock.current = true;
    setBusy(true);
    setSaving(true);
    setError("");
    setFeedback("");
    try {
      const result = saved
        ? {
            fact: await confirmGapFact(post, access, saved),
            confirmationFailed: false,
          }
        : await saveGapFact(post, access, gap, value, quote, confirm);
      const confirmed = result.fact.status === "confirmed";
      if (!confirmed) setPending((prev) => ({ ...prev, [key]: result.fact }));
      resetDraft();
      if (result.confirmationFailed) {
        setError(
          zh
            ? "候选已保存，确认未完成。请核对后重试确认。"
            : "Candidate saved. Check the details and retry confirmation.",
        );
      } else {
        setFeedback(
          confirmed
            ? zh
              ? t(type) + "已确认"
              : t(type) + " confirmed"
            : zh
              ? "已保存为候选，需管理员确认。"
              : "Candidate saved. An administrator must confirm it.",
        );
        setType("");
      }
      await reload();
      if (!result.confirmationFailed) {
        requestAnimationFrame(() => summary.current?.focus());
      }
    } catch (err) {
      setError(
        saved
          ? zh
            ? "未能确认。请在知识库核对当前版本。"
            : "Could not confirm. Check the current version in the knowledge base."
          : err instanceof ApiError && err.code === "FORBIDDEN"
            ? zh
              ? "当前账号没有编辑权限。"
              : "Your account cannot edit facts."
            : zh
              ? "保存未完成，请核对内容和来源后重试。"
              : "Could not save. Check the value and source and retry.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
      setSaving(false);
    }
  }

  const readOnly = demoOnly
    ? zh
      ? "演示站点只读，无法补充或确认资料。"
      : "This demo site is read-only."
    : zh
      ? "当前账号只可查看，请联系编辑或管理员补充。"
      : "Ask an editor or administrator to add these details.";
  const company = organizationName || (zh ? "当前公司" : "Current company");
  return (
    <section
      className="sn-gap-card"
      aria-label={zh ? "采购资料完整度" : "Buyer readiness"}
      onKeyDown={(e) => {
        if (active && e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.stopPropagation();
          selectGap("");
        }
      }}
    >
      <div className="sn-gap-head" tabIndex={-1} ref={summary}>
        <strong>{zh ? "采购资料完整度" : "Buyer readiness"}</strong>
        <span>
          {!missing
            ? zh
              ? "已齐全"
              : "Complete"
            : zh
              ? "必需 " + required + " · 建议 " + (missing - required)
              : required + " required · " + (missing - required) + " suggested"}
        </span>
        <b>{readiness.coverage}%</b>
      </div>
      <progress
        aria-label={zh ? "采购资料完整度" : "Buyer readiness"}
        value={readiness.coverage}
        max={100}
      />
      {feedback && (
        <p className="sn-gap-success" role="status">
          <CheckCircle2 size={16} aria-hidden="true" />
          {feedback}
        </p>
      )}
      {stale && (
        <div className="sn-gap-retry" role="alert">
          {zh
            ? "检查结果未更新，请重新加载。"
            : "Checks are out of date. Reload to update."}
          <button
            type="button"
            className="sn-btn is-sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await reload();
              } finally {
                setBusy(false);
              }
            }}
          >
            {zh ? "重新加载" : "Reload"}
          </button>
        </div>
      )}
      {missing > 0 && (
        <div className="sn-gap-chips">
          {groups.map((group) => (
            <button
              key={group.type}
              type="button"
              className={"sn-gap-chip" + (group.required ? " is-req" : "")}
              aria-expanded={active?.type === group.type}
              aria-controls={
                active?.type === group.type ? "publish-gap-editor" : undefined
              }
              disabled={busy || stale}
              onClick={(e) =>
                group.type === type
                  ? selectGap("")
                  : selectGap(group.type, e.currentTarget)
              }
            >
              <span>
                {group.required ? (zh ? "必需" : "Req") : zh ? "建议" : "Tip"}
              </span>
              <strong>{t(group.type)}</strong>
              {group.items.length > 1 && <em>×{group.items.length}</em>}
            </button>
          ))}
        </div>
      )}
      {active && (
        <div
          className="sn-gap-editor"
          id="publish-gap-editor"
          ref={panel}
          role="group"
          tabIndex={-1}
          aria-labelledby="publish-gap-label"
        >
          <div className="sn-gap-title">
            <strong id="publish-gap-label">{t(type)}</strong>
            {!productGap && !noProducts && <span>{company}</span>}
            <button
              className="sn-gap-close"
              type="button"
              aria-label={
                zh
                  ? "收起快速填写，返回全部缺项"
                  : "Close quick fill and show all gaps"
              }
              disabled={busy}
              onClick={() => selectGap("")}
            >
              <span>{zh ? "全部缺项" : "All gaps"}</span>
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          {!editable ? (
            <p>{readOnly}</p>
          ) : noProducts ? (
            <>
              <p>
                {zh
                  ? "请先在站点设置中选择要展示的产品。"
                  : "Choose products for this site in Site Settings."}
              </p>
              <button
                type="button"
                className="sn-btn"
                data-gap-action
                onClick={() => openModal("settings", "site")}
              >
                {zh ? "选择站点产品" : "Choose site products"}
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            </>
          ) : productGap && !product ? (
            !products ? (
              <p role="status">{zh ? "正在读取产品…" : "Loading products…"}</p>
            ) : (
              <div className="sn-gap-retry" role="alert">
                {zh ? "未能获取关联产品。" : "Could not load linked products."}
                <button
                  className="sn-btn"
                  type="button"
                  data-gap-action
                  onClick={() => setProducts(undefined)}
                >
                  {zh ? "重试" : "Retry"}
                </button>
              </div>
            )
          ) : (
            <>
              {product && (
                <label className="sn-gap-field">
                  {zh ? "对应产品" : "Product"}
                  <select
                    className="sn-select"
                    value={product.id}
                    disabled={busy}
                    onChange={(e) => {
                      resetDraft();
                      setChosenId(e.target.value);
                    }}
                  >
                    {options.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.sku ? " · " + p.sku : ""}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {images && product ? (
                <>
                  <p>
                    {zh
                      ? "在产品页添加图片并保存，再回到这里重新检查。"
                      : "Save images on the product page, then return here and recheck."}
                  </p>
                  <a
                    className="sn-btn"
                    href={"/products/" + product.id + "#product-images"}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {zh ? "添加产品图" : "Add product images"}
                    <ExternalLink size={14} aria-hidden="true" />
                  </a>
                </>
              ) : saved ? (
                <>
                  {saved.value && <p>{saved.value}</p>}
                  {saved.source?.quote && (
                    <p>
                      {zh ? "来源摘录" : "Source excerpt"} ·{" "}
                      {saved.source.quote}
                    </p>
                  )}
                  {!error && (
                    <p>
                      {zh
                        ? "已保存为候选，需管理员确认。"
                        : "Candidate saved. An administrator must confirm it."}
                    </p>
                  )}
                  {canConfirmGap(access, saved) && (
                    <button
                      type="button"
                      className="sn-btn is-primary"
                      data-gap-action
                      disabled={busy || stale}
                      onClick={() => void save(true)}
                    >
                      {zh ? "确认已保存的候选" : "Confirm saved candidate"}
                    </button>
                  )}
                </>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const submitter = (e.nativeEvent as SubmitEvent).submitter;
                    void save(submitter?.getAttribute("value") === "confirm");
                  }}
                >
                  <label className="sn-gap-field">
                    {zh ? "事实内容" : "Fact value"}
                    <input
                      className="sn-input"
                      required
                      maxLength={1200}
                      type={type === "company.email" ? "email" : "text"}
                      autoComplete="off"
                      disabled={busy}
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                    />
                  </label>
                  <label className="sn-gap-field">
                    {zh ? "来源摘录" : "Source excerpt"}
                    <textarea
                      className="sn-textarea"
                      rows={2}
                      required
                      maxLength={1200}
                      disabled={busy}
                      value={quote}
                      placeholder={
                        zh
                          ? "摘录支持这条资料的原文"
                          : "Quote the source that supports this fact"
                      }
                      onChange={(e) => setQuote(e.target.value)}
                    />
                  </label>
                  {role === "editor" && (
                    <p>
                      {zh
                        ? "候选资料需管理员确认后才能用于正式发布。"
                        : "An administrator must confirm this fact before publication."}
                    </p>
                  )}
                  <div className="sn-gap-actions">
                    <button
                      type="submit"
                      className={
                        "sn-btn" + (role === "editor" ? " is-primary" : "")
                      }
                      disabled={disableSubmit}
                    >
                      {zh ? "保存为候选" : "Save candidate"}
                    </button>
                    {role === "admin" && (
                      <button
                        type="submit"
                        value="confirm"
                        className="sn-btn is-primary"
                        disabled={disableSubmit}
                      >
                        {zh ? "保存并直接确认" : "Save and confirm"}
                      </button>
                    )}
                  </div>
                </form>
              )}
              {saving && (
                <p role="status">
                  <Loader2 size={14} className="sp-spin" aria-hidden="true" />
                  {zh ? "正在保存…" : "Saving…"}
                </p>
              )}
              {error && (
                <p className="sn-gap-error" role="alert">
                  {error}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
