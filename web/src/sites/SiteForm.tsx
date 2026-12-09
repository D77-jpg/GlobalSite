import { useState } from "react";
import { useForm } from "react-hook-form";
import { api } from "../api";
import type { Locale } from "../i18n";
import {
  Notice,
  languageLabels,
  split,
  useAction,
  useLoad,
  type Row,
  type T,
} from "./shared";

function FormCard({
  title,
  hint,
  children,
  aside,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <section className="mac-form-card">
      <header className="mac-form-card-head">
        <div>
          <h2>{title}</h2>
          {hint && <p>{hint}</p>}
        </div>
        {aside}
      </header>
      <div className="mac-form-card-body">{children}</div>
    </section>
  );
}

export function SiteForm({
  site,
  locale,
  t,
  done,
}: {
  site?: Row;
  locale: Locale;
  t: T;
  done: (r: any) => void;
}) {
  const zh = locale === "zh",
    text = (a: string, b: string) => (zh ? a : b),
    a = useAction(),
    products = useLoad("/products?limit=100"),
    assets = useLoad("/assets?limit=100"),
    [ids, setIds] = useState<string[]>(site?.productIds ?? []),
    [filter, setFilter] = useState(""),
    { register, handleSubmit, watch, formState } = useForm<any>({
      defaultValues: site
        ? {
            ...site,
            targetMarkets: site.targetMarkets.join(", "),
            language: site.language ?? "en",
            channelWhatsapp: site.brandChannels?.whatsapp ?? "",
            channelPhone: site.brandChannels?.phone ?? "",
            channelEmail: site.brandChannels?.email ?? "",
            channelWechat: site.brandChannels?.wechat ?? "",
            channelLinkedin: site.brandChannels?.linkedin ?? "",
            channelYoutube: site.brandChannels?.youtube ?? "",
          }
        : {
            name: "",
            templateId: "machinery",
            targetMarkets: "United States",
            language: "en",
            brandColor: "#126a54",
            logoId: "",
            status: "draft",
            channelWhatsapp: "",
            channelPhone: "",
            channelEmail: "",
            channelWechat: "",
            channelLinkedin: "",
            channelYoutube: "",
          },
    });
  const brief = String(watch("businessBrief") ?? "");
  const selectedLang = String(watch("language") ?? site?.language ?? "en");
  const initialIdsKey = [...(site?.productIds ?? [])].sort().join(",");
  const currentIdsKey = [...ids].sort().join(",");
  const hasUnsavedChanges = formState.isDirty || initialIdsKey !== currentIdsKey;
  const available = (products.data?.items ?? []).filter(
    (p: Row) => p.status !== "archived",
  );
  const needle = filter.trim().toLowerCase();
  const shown = needle
    ? available.filter((p: Row) =>
        `${p.name} ${p.sku ?? ""}`.toLowerCase().includes(needle),
      )
    : available;
  const channels = [
    [
      "channelWhatsapp",
      "WhatsApp",
      20,
      text("国际区号，如 +8613800138000", "e.g. +8613800138000"),
    ],
    [
      "channelPhone",
      t("directPhone"),
      32,
      text("例如 +86 512 6600 1234", "e.g. +86 512 6600 1234"),
    ],
    [
      "channelEmail",
      t("directEmail"),
      160,
      text("sales@yourcompany.com", "sales@yourcompany.com"),
    ],
    [
      "channelWechat",
      t("wechat"),
      60,
      text("填写微信号或企业微信", "WeChat ID"),
    ],
    [
      "channelLinkedin",
      t("linkedin"),
      240,
      "https://linkedin.com/company/...",
    ],
    [
      "channelYoutube",
      t("youtube"),
      240,
      "https://youtube.com/@...",
    ],
  ] as const;
  return (
    <form
      className="mac-settings-form"
      onSubmit={handleSubmit((v) =>
        a.run(async () => {
          const picked = Object.fromEntries(
            Object.entries({
              whatsapp: (v.channelWhatsapp ?? "").trim(),
              phone: (v.channelPhone ?? "").trim(),
              email: (v.channelEmail ?? "").trim(),
              wechat: (v.channelWechat ?? "").trim(),
              linkedin: (v.channelLinkedin ?? "").trim(),
              youtube: (v.channelYoutube ?? "").trim(),
            }).filter(([, val]) => val.length > 0),
          );
          const data = {
            name: v.name,
            businessBrief: v.businessBrief ?? site?.businessBrief ?? "",
            templateId: v.templateId,
            targetMarkets: split(v.targetMarkets),
            language: v.language || site?.language || "en",
            brandColor: site?.brandColor ?? "#126a54",
            ...(site?.buyerProfile ? { buyerProfile: site.buyerProfile } : {}),
            ...(Object.keys(picked).length
              ? { brandChannels: picked }
              : {}),
            logoId: v.logoId || null,
            productIds: ids,
            status: v.status,
          };
          done(
            await api(
              site ? "/sites/" + site.id : "/sites",
              site ? "PATCH" : "POST",
              site ? { revision: site.revision, data } : data,
            ),
          );
        }),
      )}
    >
      <fieldset className="mac-form-fieldset" disabled={a.busy}>
        <FormCard
          title={text("站点身份", "Site identity")}
          hint={text(
            "客户在浏览器标签、搜索结果和页面页眉里看到的名字。",
            "The name customers see in the browser tab, search results and page header.",
          )}
        >
          <div className="mac-form-grid">
            <label className="is-wide">
              {t("name")}
              <input
                aria-label={t("name")}
                required
                maxLength={120}
                {...register("name")}
              />
              <small>
                {selectedLang === "en"
                  ? t("nameHint")
                  : text(
                      "填写对外展示的品牌或企业名称。",
                      "Enter the brand or company name shown to visitors.",
                    )}
              </small>
            </label>
            <label>
              {t("language")}
              <select aria-label={t("language")} {...register("language")}>
                {Object.entries(languageLabels).map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("logo")}
              <select aria-label={t("logo")} {...register("logoId")}>
                <option value="">{t("none")}</option>
                {assets.data?.items
                  .filter((a: Row) => a.mime.startsWith("image/"))
                  .map((a: Row) => (
                    <option key={a.id} value={a.id}>
                      {a.fileName}
                    </option>
                  ))}
              </select>
            </label>
            {site && (
              <label>
                {text("站点状态", "Site status")}
                <select
                  aria-label={text("站点状态", "Site status")}
                  {...register("status")}
                >
                  <option value="draft">{t("draft")}</option>
                  <option value="archived">{t("archived")}</option>
                </select>
              </label>
            )}
          </div>
        </FormCard>

        <FormCard
          title={text("市场与业务", "Markets and business")}
          hint={text(
            "这两项决定 AI 写什么、按哪个市场的采购习惯排页面。改动后需要重新确认页面结构。",
            "These steer what the agent writes and how pages are ordered for your buyers. Changing them asks you to confirm the page plan again.",
          )}
        >
          <div className="mac-form-grid">
            <label className="is-wide">
              {t("markets")}
              <input
                required
                aria-label={t("markets")}
                placeholder={text(
                  "Germany, Switzerland, United States",
                  "Germany, Switzerland, United States",
                )}
                {...register("targetMarkets")}
              />
            </label>
            <label className="is-wide">
              {t("businessBrief")}
              <textarea
                rows={6}
                maxLength={2000}
                aria-label={t("businessBrief")}
                placeholder={text(
                  "你做什么产品、给谁用、怎么交付、和同行有什么不同。",
                  "What you make, who buys it, how you deliver, and what sets you apart.",
                )}
                {...register("businessBrief")}
              />
              <small className="mac-form-counter">
                {brief.length}/2000 ·{" "}
                {text(
                  "只用于生成内容和规划，不会原样发布。",
                  "Used for planning and drafting only; never published verbatim.",
                )}
              </small>
            </label>
          </div>
        </FormCard>

        <FormCard
          title={text("选用产品", "Products on this site")}
          hint={text(
            "选中的产品才会生成详情页、规格表和询价入口。此处选择不等于资料已确认。",
            "Only selected products get detail pages, spec tables and inquiry entry points. Selecting is not the same as confirming facts.",
          )}
          aside={
            <span className="mac-form-count">
              <strong>{ids.length}</strong>/50
            </span>
          }
        >
          <div className="mac-product-picker">
            <input
              className="mac-product-filter"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label={text("筛选产品", "Filter products")}
              placeholder={text("筛选产品名称或型号", "Filter by name or SKU")}
            />
            <div className="mac-product-grid" role="group" aria-label={t("products")}>
              {!products.data ? (
                <p className="mac-form-empty" role="status">
                  {t("loading")}
                </p>
              ) : !available.length ? (
                <p className="mac-form-empty">
                  {text(
                    "资料库里还没有产品。先导入产品或跳过，稍后再选。",
                    "No products yet. Import them or skip and choose later.",
                  )}
                </p>
              ) : !shown.length ? (
                <p className="mac-form-empty">{t("empty")}</p>
              ) : (
                shown.map((p: Row) => {
                  const isPicked = ids.includes(p.id);
                  const atLimit = !isPicked && ids.length >= 50;
                  return (
                    <label
                      key={p.id}
                      className={
                        "mac-product-option" +
                        (isPicked ? " is-picked" : "") +
                        (atLimit ? " is-disabled" : "")
                      }
                    >
                      <input
                        type="checkbox"
                        checked={isPicked}
                        disabled={atLimit}
                        onChange={(e) =>
                          setIds((old) =>
                            e.target.checked
                              ? old.length >= 50
                                ? old
                                : [...old, p.id]
                              : old.filter((x) => x !== p.id),
                          )
                        }
                      />
                      <span className="mac-product-name">{p.name}</span>
                      <span className="mac-product-sku">{p.sku}</span>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        </FormCard>

        <FormCard
          title={text("直链渠道", "Direct channels")}
          hint={t("brandChannelsHint")}
        >
          <div className="mac-form-grid mac-channels-grid">
            {channels.map(([field, label, max, placeholder]) => (
              <label key={field}>
                {label}
                <input
                  maxLength={max}
                  placeholder={placeholder}
                  type={
                    field === "channelEmail"
                      ? "email"
                      : field === "channelLinkedin" ||
                          field === "channelYoutube"
                        ? "url"
                        : "text"
                  }
                  aria-label={label}
                  {...register(field)}
                />
              </label>
            ))}
          </div>
        </FormCard>

        <div className="mac-form-actions">
          <span className="mac-form-state">
            {hasUnsavedChanges
              ? text("有未保存的修改", "Unsaved changes")
              : text("已与服务器同步", "Saved")}
          </span>
          <button className="gs-btn gs-btn-primary" disabled={a.busy}>
            {a.busy ? t("working") : t("save")}
          </button>
        </div>
      </fieldset>
      <Notice t={t} error={a.error} saved={a.saved} />
    </form>
  );
}
