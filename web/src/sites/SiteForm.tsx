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
        <FormCard title={text("站点身份", "Site identity")}>
          <div className="mac-form-grid">
            <label className="is-wide">
              {t("name")}
              <input
                aria-label={t("name")}
                required
                maxLength={120}
                placeholder={
                  selectedLang === "en"
                    ? "e.g. Verona Brewtech"
                    : text("对外展示的品牌或公司名称", "Brand or company name")
                }
                {...register("name")}
              />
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
          aside={
            <span className="mac-form-count">
              {brief.length}/2000
            </span>
          }
        >
          <div className="mac-form-grid">
            <label className="is-wide">
              {t("markets")}
              <input
                required
                aria-label={t("markets")}
                placeholder="Germany, Switzerland, United States"
                {...register("targetMarkets")}
              />
            </label>
            <label className="is-wide">
              {t("businessBrief")}
              <textarea
                rows={4}
                maxLength={2000}
                aria-label={t("businessBrief")}
                placeholder={text(
                  "主营产品、目标采购商与交付优势（仅用于规划与生成，改动后需重确认页面结构）",
                  "Core products, target buyers, and delivery edge (used for drafting only)",
                )}
                {...register("businessBrief")}
              />
            </label>
          </div>
        </FormCard>

        <FormCard
          title={text("选用产品", "Products on this site")}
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

        <FormCard title={text("直链渠道", "Direct channels")}>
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
