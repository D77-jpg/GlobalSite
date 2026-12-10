import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  Globe,
  Image as ImageIcon,
  Loader2,
  Monitor,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { api, ApiError } from "../api";
import { errors, messages, type Key, type Locale } from "../i18n";
import {
  formatResetDate,
  isPlatformManaged,
  nearPlanLimit,
  safeUpgradeUrl,
} from "../ai-service-status";
import { languageLabels } from "../sites/shared";
import { useSpatialShell, type SpatialSettingsTab } from "./SpatialShellContext";

type Role = "admin" | "editor" | "viewer";
type Row = Record<string, any>;

const AI_PRESETS = [
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4.1",
    vision: "gpt-4.1",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    vision: "",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "anthropic/claude-sonnet-4",
    vision: "anthropic/claude-sonnet-4",
  },
  {
    id: "gemini",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.5-pro",
    vision: "gemini-2.5-flash",
  },
  {
    id: "dashscope",
    label: "DashScope (通义)",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-max",
    vision: "qwen-vl-max",
  },
  {
    id: "siliconflow",
    label: "SiliconFlow",
    baseUrl: "https://api.siliconflow.cn/v1",
    model: "deepseek-ai/DeepSeek-V3",
    vision: "Qwen/Qwen2.5-VL-72B-Instruct",
  },
] as const;

function PresetBrandIcon({ id }: { id: string }) {
  if (id === "openai") {
    return (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3a4.5 4.5 0 0 1 4.1 2.7A4.5 4.5 0 0 1 20 10a4.5 4.5 0 0 1-1.3 3.2A4.5 4.5 0 0 1 16 20.5a4.5 4.5 0 0 1-4-.8 4.5 4.5 0 0 1-4 .8A4.5 4.5 0 0 1 5.3 13.2 4.5 4.5 0 0 1 4 10a4.5 4.5 0 0 1 3.9-4.3A4.5 4.5 0 0 1 12 3Z" />
        <circle cx="12" cy="12" r="2.6" />
      </svg>
    );
  }
  if (id === "deepseek") {
    return (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 13c2-5 6.5-7 11-6 2.6.6 5 2.5 7 5-2 3-4.6 5-8 5-3.6 0-6.2-1.8-7.5-4" />
        <path d="M14 11.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" fill="currentColor" />
      </svg>
    );
  }
  if (id === "openrouter") {
    return (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="5" cy="12" r="2.2" />
        <circle cx="19" cy="6" r="2.2" />
        <circle cx="19" cy="18" r="2.2" />
        <path d="M7.2 11.2 16.8 6.8" />
        <path d="M7.2 12.8 16.8 17.2" />
      </svg>
    );
  }
  if (id === "gemini") {
    return (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 2.5c.8 5.2 4.3 8.7 9.5 9.5-5.2.8-8.7 4.3-9.5 9.5-.8-5.2-4.3-8.7-9.5-9.5 5.2-.8 8.7-4.3 9.5-9.5Z" />
      </svg>
    );
  }
  if (id === "dashscope") {
    return (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polygon points="12 3 20 8 20 16 12 21 4 16 4 8 12 3" />
        <path d="M12 8v8M8 10.5l4 2.5 4-2.5" />
      </svg>
    );
  }
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
      <path d="M8.5 15.5 11 8.5h4.5M9.5 12.5h4" />
    </svg>
  );
}

function errMsg(e: unknown, locale: Locale): string {
  const code = e instanceof ApiError ? e.code : "";
  return errors[code]?.[locale === "zh" ? 0 : 1] ?? messages[locale].failed;
}

function fmtUa(ua?: string | null): string {
  if (!ua) return "";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Chrome\//.test(ua)
      ? "Chrome"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Safari\//.test(ua)
          ? "Safari"
          : "";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Mac OS X|Macintosh/.test(ua)
      ? "macOS"
      : /iPhone|iPad/.test(ua)
        ? "iOS"
        : /Android/.test(ua)
          ? "Android"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  if (browser && os) return `${browser} · ${os}`;
  return browser || os || ua.slice(0, 42);
}

export function SpatialSettingsPanels({
  tab,
  siteId,
  locale,
  role,
}: {
  tab: SpatialSettingsTab;
  siteId: string | null;
  locale: Locale;
  role: Role;
}) {
  if (tab === "site") {
    return <SiteSettingsPanel siteId={siteId ?? ""} locale={locale} role={role} />;
  }
  if (tab === "inquiry") {
    return <InquirySettingsPanel siteId={siteId ?? ""} locale={locale} role={role} />;
  }
  if (tab === "ai") {
    return <AiProviderPanel locale={locale} role={role} />;
  }
  if (tab === "organization") {
    return <OrgSettingsPanel locale={locale} role={role} />;
  }
  if (tab === "members") {
    return <MembersPanel locale={locale} role={role} />;
  }
  if (tab === "usage") {
    return <UsagePanel locale={locale} />;
  }
  return <SecurityPanel locale={locale} />;
}

/* ==========================================================================
   11 — Site Settings Panel (站点设置)
   ========================================================================== */
function SiteSettingsPanel({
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
  const { refreshSites } = useSpatialShell();

  const [site, setSite] = useState<Row | null>(null);
  const [products, setProducts] = useState<Row[]>([]);
  const [assets, setAssets] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [name, setName] = useState("");
  const [language, setLanguage] = useState("en");
  const [logoId, setLogoId] = useState("");
  const [status, setStatus] = useState("draft");
  const [markets, setMarkets] = useState("");
  const [brief, setBrief] = useState("");
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [whatsapp, setWhatsapp] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [wechat, setWechat] = useState("");
  const [linkedin, setLinkedin] = useState("");
  const [youtube, setYoutube] = useState("");

  useEffect(() => {
    if (!siteId) {
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    void Promise.all([
      api<Row>(`/sites/${siteId}`),
      api<{ items?: Row[] }>("/products?limit=100").catch(() => ({ items: [] })),
      api<{ items?: Row[] }>("/assets?limit=100").catch(() => ({ items: [] })),
    ])
      .then(([s, p, a]) => {
        if (!alive) return;
        setSite(s);
        setProducts((p.items ?? []).filter((x) => x.status !== "archived"));
        setAssets((a.items ?? []).filter((x) => String(x.mime ?? "").startsWith("image/")));
        setName(s.name ?? "");
        setLanguage(s.language ?? "en");
        setLogoId(s.logoId ?? "");
        setStatus(s.status ?? "draft");
        setMarkets(Array.isArray(s.targetMarkets) ? s.targetMarkets.join(", ") : "");
        setBrief(s.businessBrief ?? "");
        setPickedIds(Array.isArray(s.productIds) ? s.productIds : []);
        setWhatsapp(s.brandChannels?.whatsapp ?? "");
        setPhone(s.brandChannels?.phone ?? "");
        setEmail(s.brandChannels?.email ?? "");
        setWechat(s.brandChannels?.wechat ?? "");
        setLinkedin(s.brandChannels?.linkedin ?? "");
        setYoutube(s.brandChannels?.youtube ?? "");
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [siteId]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!site || !canEdit || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const channels = Object.fromEntries(
        Object.entries({
          whatsapp: whatsapp.trim(),
          phone: phone.trim(),
          email: email.trim(),
          wechat: wechat.trim(),
          linkedin: linkedin.trim(),
          youtube: youtube.trim(),
        }).filter(([, v]) => v.length > 0),
      );
      const updated = await api<Row>(`/sites/${site.id}`, "PATCH", {
        revision: site.revision,
        data: {
          name: name.trim(),
          businessBrief: brief,
          templateId: site.templateId ?? "machinery",
          targetMarkets: markets
            .split(/[,，\n]+/)
            .map((x) => x.trim())
            .filter(Boolean),
          language,
          brandColor: site.brandColor ?? "#126a54",
          ...(site.buyerProfile ? { buyerProfile: site.buyerProfile } : {}),
          ...(Object.keys(channels).length ? { brandChannels: channels } : {}),
          logoId: logoId || null,
          productIds: pickedIds,
          status,
        },
      });
      setSite(updated);
      refreshSites();
      setNotice({ kind: "ok", text: zh ? "站点配置已保存" : "Site settings saved" });
    } catch (err) {
      setNotice({ kind: "err", text: errMsg(err, locale) });
    } finally {
      setBusy(false);
    }
  }

  async function saveOption(patch: Record<string, boolean>) {
    if (!site || role !== "admin" || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const updated = await api<Row>(`/sites/${site.id}/options`, "PATCH", {
        revision: site.revision,
        ...patch,
      });
      setSite(updated);
      refreshSites();
      setNotice({ kind: "ok", text: zh ? "站点选项已更新" : "Options updated" });
    } catch (err) {
      setNotice({ kind: "err", text: errMsg(err, locale) });
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="sn-empty-state" role="status">
        <Loader2 size={18} className="sp-spin" />
        <p>{zh ? "正在加载站点设置…" : "Loading site settings…"}</p>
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
    <form className="sn-settings-pane" onSubmit={(e) => void handleSave(e)}>
      <div className="sn-settings-scroll">
        <div className="sn-settings-title">
          <h3>{zh ? "站点设置" : "Site Settings"}</h3>
          <p>
            {zh
              ? "配置站点基本身份、目标市场与选用产品"
              : "Configure site identity, target markets, and selected products"}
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

        <div className="sn-settings-group">
          <h4 className="sn-settings-group-title">
            {zh ? "站点身份" : "Site Identity"}
          </h4>
          <label className="sn-field">
            <span className="sn-label">{zh ? "站点名称" : "Site Name"}</span>
            <input
              className="sn-input"
              required
              maxLength={120}
              disabled={!canEdit || busy}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <div className="sn-grid-3">
            <label className="sn-field">
              <span className="sn-label">{zh ? "网站语言" : "Language"}</span>
              <span className="sn-select-wrap">
                <Globe size={14} className="sn-select-prefix" aria-hidden="true" />
                <select
                  className="sn-select is-adorned"
                  disabled={!canEdit || busy}
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                >
                  {Object.entries(languageLabels).map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <label className="sn-field">
              <span className="sn-label">{zh ? "企业 Logo" : "Logo"}</span>
              <span className="sn-select-wrap">
                <ImageIcon size={14} className="sn-select-prefix" aria-hidden="true" />
                <select
                  className="sn-select is-adorned"
                  disabled={!canEdit || busy}
                  value={logoId}
                  onChange={(e) => setLogoId(e.target.value)}
                >
                  <option value="">{zh ? "自动矢量字标" : "Auto SVG wordmark"}</option>
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.fileName}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <label className="sn-field">
              <span className="sn-label">{zh ? "站点状态" : "Status"}</span>
              <span className="sn-select-wrap">
                <span
                  className={
                    "sn-select-dot " + (status === "archived" ? "is-muted" : "is-amber")
                  }
                  aria-hidden="true"
                />
                <select
                  className="sn-select is-adorned"
                  disabled={!canEdit || busy}
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="draft">{zh ? "待审核" : "Draft"}</option>
                  <option value="archived">{zh ? "已归档" : "Archived"}</option>
                </select>
              </span>
            </label>
          </div>
        </div>

        <div className="sn-settings-group">
          <h4 className="sn-settings-group-title">
            {zh ? "市场与业务" : "Market & Business"}
          </h4>
          <label className="sn-field">
            <span className="sn-label">{zh ? "目标市场 (逗号分隔)" : "Target Markets"}</span>
            <input
              className="sn-input"
              required
              disabled={!canEdit || busy}
              value={markets}
              onChange={(e) => setMarkets(e.target.value)}
              placeholder="Germany, Switzerland, United States"
            />
          </label>
          <label className="sn-field">
            <div className="sn-field-head">
              <span className="sn-label">{zh ? "业务描述与建站目标" : "Business Description"}</span>
              <span className="sn-field-meta">{brief.length} / 2000</span>
            </div>
            <textarea
              className="sn-textarea"
              rows={3}
              maxLength={2000}
              disabled={!canEdit || busy}
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              placeholder={
                zh
                  ? "主营产品、目标客户与交付优势（仅用于规划与生成）"
                  : "Products, target buyers, and delivery edge"
              }
            />
          </label>
        </div>

        <div className="sn-settings-group">
          <div className="sn-field-head">
            <h4 className="sn-settings-group-title">
              {zh ? "选用产品" : "Selected Products"}
            </h4>
            <span className="sn-field-meta">{pickedIds.length} / 50</span>
          </div>
          <div className="sn-pill-picker">
            {products.map((p) => {
              const picked = pickedIds.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={!canEdit || busy}
                  className={"sn-pill-check" + (picked ? " is-picked" : "")}
                  onClick={() =>
                    setPickedIds((old) =>
                      picked
                        ? old.filter((id) => id !== p.id)
                        : old.length >= 50
                          ? old
                          : [...old, p.id],
                    )
                  }
                >
                  {picked && <Check size={12} aria-hidden="true" />}
                  <span>{p.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        <details className="sn-fold">
          <summary>
            <span>{zh ? "直链渠道 (WhatsApp / 邮箱 / LinkedIn)" : "Direct Channels"}</span>
            <ChevronDown size={14} aria-hidden="true" />
          </summary>
          <div className="sn-fold-body">
            <div className="sn-grid-3">
              <label className="sn-field">
                <span className="sn-label">WhatsApp</span>
                <input
                  className="sn-input"
                  value={whatsapp}
                  disabled={!canEdit || busy}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  placeholder="+8613800138000"
                />
              </label>
              <label className="sn-field">
                <span className="sn-label">{zh ? "商务邮箱" : "Email"}</span>
                <input
                  type="email"
                  className="sn-input"
                  value={email}
                  disabled={!canEdit || busy}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="sales@company.com"
                />
              </label>
              <label className="sn-field">
                <span className="sn-label">{zh ? "联系电话" : "Phone"}</span>
                <input
                  className="sn-input"
                  value={phone}
                  disabled={!canEdit || busy}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+86 512 6600 1234"
                />
              </label>
              <label className="sn-field">
                <span className="sn-label">{zh ? "微信号" : "WeChat"}</span>
                <input
                  className="sn-input"
                  value={wechat}
                  disabled={!canEdit || busy}
                  onChange={(e) => setWechat(e.target.value)}
                />
              </label>
              <label className="sn-field">
                <span className="sn-label">LinkedIn</span>
                <input
                  type="url"
                  className="sn-input"
                  value={linkedin}
                  disabled={!canEdit || busy}
                  onChange={(e) => setLinkedin(e.target.value)}
                  placeholder="https://linkedin.com/company/..."
                />
              </label>
              <label className="sn-field">
                <span className="sn-label">YouTube</span>
                <input
                  type="url"
                  className="sn-input"
                  value={youtube}
                  disabled={!canEdit || busy}
                  onChange={(e) => setYoutube(e.target.value)}
                  placeholder="https://youtube.com/@..."
                />
              </label>
            </div>
          </div>
        </details>

        {role === "admin" && (
          <details className="sn-fold">
            <summary>
              <span>{zh ? "演示模式与 AI 自动配图" : "Demo Mode & AI Illustrations"}</span>
              <ChevronDown size={14} aria-hidden="true" />
            </summary>
            <div className="sn-fold-body">
              <label className="sn-switch-row is-between">
                <span className="sn-switch-copy">
                  <strong>{zh ? "演示模式" : "Demo Mode"}</strong>
                  <small>{zh ? "预览可引用候选事实，但不可发布" : "Allows candidate facts in preview only"}</small>
                </span>
                <span className="sn-switch">
                  <input
                    type="checkbox"
                    checked={Boolean(site.demoMode)}
                    disabled={Boolean(site.demoOnly) || busy}
                    onChange={(e) => void saveOption({ demoMode: e.target.checked })}
                  />
                  <span className="sn-switch-track" />
                </span>
              </label>
              <label className="sn-switch-row is-between">
                <span className="sn-switch-copy">
                  <strong>{zh ? "AI 自动配图" : "AI Illustrations"}</strong>
                  <small>{zh ? "为缺图位置生成示意图，不覆盖实拍图" : "Generates illustrations for empty slots"}</small>
                </span>
                <span className="sn-switch">
                  <input
                    type="checkbox"
                    checked={Boolean(site.autoImages)}
                    disabled={busy}
                    onChange={(e) => void saveOption({ autoImages: e.target.checked })}
                  />
                  <span className="sn-switch-track" />
                </span>
              </label>
            </div>
          </details>
        )}
      </div>

      <footer className="sn-settings-foot">
        <span className="sn-settings-foot-meta">
          {zh
            ? `已关联 ${pickedIds.length} 款产品`
            : `${pickedIds.length} products linked`}
        </span>
        <div className="sn-settings-foot-actions">
          <button
            type="submit"
            className="sn-btn is-primary"
            disabled={!canEdit || busy}
          >
            {busy ? (zh ? "保存中…" : "Saving…") : zh ? "保存站点配置" : "Save Changes"}
          </button>
        </div>
      </footer>
    </form>
  );
}

/* ==========================================================================
   12 — Inquiry Settings Panel (询盘设置)
   ========================================================================== */
function InquirySettingsPanel({
  siteId,
  locale,
  role,
}: {
  siteId: string;
  locale: Locale;
  role: Role;
}) {
  const zh = locale === "zh";
  const admin = role === "admin";

  const [data, setData] = useState<Row | null>(null);
  const [members, setMembers] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [enabled, setEnabled] = useState(false);
  const [privacyReviewed, setPrivacyReviewed] = useState(false);
  const [aiSpam, setAiSpam] = useState(false);
  const [recipientIds, setRecipientIds] = useState<string[]>([]);
  const [tsKey, setTsKey] = useState("");
  const [tsSecret, setTsSecret] = useState("");
  const [disableTs, setDisableTs] = useState(false);
  const [autoReply, setAutoReply] = useState(false);
  const [arSubject, setArSubject] = useState("");
  const [arBody, setArBody] = useState("");

  useEffect(() => {
    if (!siteId) {
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    void Promise.all([
      api<Row>(`/sites/${siteId}/inquiry-settings`),
      admin ? api<{ items?: Row[] }>("/members?limit=100").catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
    ])
      .then(([d, m]) => {
        if (!alive) return;
        setData(d);
        setMembers((m.items ?? []).filter((x) => x.status === "active" && x.userId));
        setEnabled(Boolean(d.enabled));
        setPrivacyReviewed(Boolean(d.privacyReviewed));
        setAiSpam(Boolean(d.aiSpamEnabled));
        setRecipientIds(Array.isArray(d.notificationUserIds) ? d.notificationUserIds : []);
        setTsKey(d.turnstileSiteKey ?? "");
        setAutoReply(Boolean(d.autoReplyEnabled));
        setArSubject(d.autoReplySubject ?? "");
        setArBody(d.autoReplyBody ?? "");
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [siteId, admin]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!admin || !data || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const next = await api<Row>(`/sites/${siteId}/inquiry-settings`, "PUT", {
        revision: data.revision ?? 0,
        enabled,
        privacyReviewed,
        aiSpamEnabled: aiSpam,
        notificationUserIds: recipientIds,
        turnstileSiteKey: disableTs ? null : tsKey.trim() || null,
        ...(disableTs
          ? { turnstileSecret: null }
          : tsSecret.trim()
            ? { turnstileSecret: tsSecret.trim() }
            : {}),
        autoReplyEnabled: autoReply,
        autoReplySubject: arSubject.trim() || null,
        autoReplyBody: arBody.trim() || null,
      });
      setData(next);
      setTsSecret("");
      setDisableTs(false);
      setNotice({ kind: "ok", text: zh ? "询盘设置已保存" : "Inquiry settings saved" });
    } catch (err) {
      setNotice({ kind: "err", text: errMsg(err, locale) });
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="sn-empty-state" role="status">
        <Loader2 size={18} className="sp-spin" />
        <p>{zh ? "正在加载询盘设置…" : "Loading inquiry settings…"}</p>
      </div>
    );
  }

  return (
    <form className="sn-settings-pane" onSubmit={(e) => void handleSave(e)}>
      <div className="sn-settings-scroll">
        <div className="sn-settings-title">
          <h3>{zh ? "询盘设置" : "Inquiry Settings"}</h3>
          <p>
            {zh
              ? "配置在线询盘表单、AI 垃圾评分、通知成员与自动回执"
              : "Configure online inquiry form, anti-spam, recipients, and auto-reply"}
          </p>
        </div>

        {!admin && (
          <div className="sn-notice is-warn">
            {zh ? "仅组织管理员可修改站点询盘配置。" : "Admin role required to edit."}
          </div>
        )}
        {notice && (
          <div
            className={"sn-notice " + (notice.kind === "ok" ? "is-ok" : "is-err")}
            role="status"
          >
            {notice.text}
          </div>
        )}

        <div className="sn-settings-group">
          <h4 className="sn-settings-group-title">
            {zh ? "询盘核心配置" : "Core Inquiry Settings"}
          </h4>
          <label className="sn-switch-row is-inline">
            <span className="sn-switch">
              <input
                type="checkbox"
                checked={enabled}
                disabled={!admin || busy}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              <span className="sn-switch-track" />
            </span>
            <span className="sn-switch-copy is-inline">
              <strong>{zh ? "启用在线询盘" : "Enable online inquiries"}</strong>
              <small>{zh ? "在站点页面显示询盘表单与联系入口" : "Show inquiry forms on published pages"}</small>
            </span>
          </label>
          <label className="sn-switch-row is-inline">
            <span className="sn-switch">
              <input
                type="checkbox"
                checked={privacyReviewed}
                disabled={!admin || busy}
                onChange={(e) => setPrivacyReviewed(e.target.checked)}
              />
              <span className="sn-switch-track" />
            </span>
            <span className="sn-switch-copy is-inline">
              <strong>{zh ? "已审阅隐私政策模板与合规说明" : "Privacy notice reviewed"}</strong>
              <small>{zh ? "在表单底部显示隐私授权条款" : "Display privacy consent notice on form"}</small>
            </span>
          </label>
          <label className="sn-switch-row is-inline">
            <span className="sn-switch">
              <input
                type="checkbox"
                checked={aiSpam}
                disabled={!admin || busy}
                onChange={(e) => setAiSpam(e.target.checked)}
              />
              <span className="sn-switch-track" />
            </span>
            <span className="sn-switch-copy is-inline">
              <strong>{zh ? "启用 AI 垃圾与意图评分" : "Enable AI spam & intent triage"}</strong>
              <small>{zh ? "自动拦截垃圾表单并识别询盘意向" : "Filter spam and triage buyer intent"}</small>
            </span>
          </label>
        </div>

        <div className="sn-grid-2 sn-equal-cards">
          <div className="sn-settings-group">
            <h4 className="sn-settings-group-title">
              {zh ? "通知接收成员" : "Notification Recipients"}
            </h4>
            <div className="sn-deploy-box sn-recipient-list">
              {members.length === 0 ? (
                <span className="sn-field-meta">{zh ? "默认发送给组织管理员" : "Defaults to organization admins"}</span>
              ) : (
                members.map((m) => {
                  const picked = recipientIds.includes(m.userId);
                  return (
                    <label key={m.id} className="sn-recipient-row">
                      <input
                        type="checkbox"
                        className="sn-check-box"
                        checked={picked}
                        disabled={!admin || busy}
                        onChange={(e) =>
                          setRecipientIds((old) =>
                            e.target.checked
                              ? [...new Set([...old, m.userId])]
                              : old.filter((id) => id !== m.userId),
                          )
                        }
                      />
                      <span className="sn-recipient-info">
                        <span className="sn-recipient-head">
                          <strong>{m.name || m.email}</strong>
                          {m.role && (
                            <span className="sn-micro-pill">
                              {messages[locale][m.role as Key] ?? m.role}
                            </span>
                          )}
                        </span>
                        <small title={m.email || ""}>{m.email}</small>
                      </span>
                      <span className="sn-online-tag">
                        <span className="sn-dot" />
                        {zh ? "正常" : "Active"}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          <div className="sn-settings-group">
            <h4 className="sn-settings-group-title">
              {zh ? "Cloudflare Turnstile 防机器人" : "Cloudflare Turnstile"}
            </h4>
            <details className="sn-fold sn-turnstile-card" open={Boolean(data?.turnstileConfigured || tsKey)}>
              <summary>
                <div className="sn-turnstile-summary">
                  <span className={"sn-badge " + (data?.turnstileConfigured ? "is-teal" : "is-amber")}>
                    <span className="sn-dot" />
                    {data?.turnstileConfigured
                      ? zh
                        ? "已就绪"
                        : "Ready"
                      : zh
                        ? "未配置 · 点击配置"
                        : "Not configured"}
                  </span>
                  <small>
                    {zh
                      ? "自动拦截恶意爬虫与垃圾表单提交"
                      : "Blocks automated bots and spam submissions"}
                  </small>
                </div>
                <ChevronDown size={14} aria-hidden="true" />
              </summary>
              <div className="sn-fold-body">
                <label className="sn-field">
                  <span className="sn-label">Site Key</span>
                  <input
                    className="sn-input"
                    disabled={!admin || busy}
                    value={tsKey}
                    onChange={(e) => setTsKey(e.target.value)}
                    placeholder="0x4AAAAAAA..."
                  />
                </label>
                <label className="sn-field">
                  <span className="sn-label">Secret Key</span>
                  <input
                    type="password"
                    className="sn-input"
                    disabled={!admin || busy}
                    value={tsSecret}
                    onChange={(e) => setTsSecret(e.target.value)}
                    placeholder={
                      data?.turnstileConfigured
                        ? zh
                          ? "已保存，留空不变"
                          : "Saved (leave blank)"
                        : "0x4AAAAAAA..."
                    }
                  />
                </label>
              </div>
            </details>
          </div>
        </div>

        <div className="sn-settings-group">
          <h4 className="sn-settings-group-title">
            {zh ? "访客自动确认邮件" : "Visitor Auto-Reply"}
          </h4>
          <label className="sn-switch-row">
            <span className="sn-switch">
              <input
                type="checkbox"
                checked={autoReply}
                disabled={!admin || busy}
                onChange={(e) => setAutoReply(e.target.checked)}
              />
              <span className="sn-switch-track" />
            </span>
            <span className="sn-switch-copy">
              <strong>{zh ? "收到非垃圾询盘后自动发送回执邮件" : "Auto-send receipt email to valid inquiries"}</strong>
            </span>
          </label>
          <label className="sn-field">
            <span className="sn-label">{zh ? "自动回复邮件主题" : "Email Subject"}</span>
            <input
              className="sn-input"
              maxLength={140}
              disabled={!admin || busy}
              value={arSubject}
              onChange={(e) => setArSubject(e.target.value)}
              placeholder={
                zh
                  ? "Thank you for your inquiry (Auto-Receipt)"
                  : "Thank you for your inquiry"
              }
            />
          </label>
          <label className="sn-field">
            <span className="sn-label">{zh ? "自动回复邮件正文" : "Email Body"}</span>
            <textarea
              className="sn-textarea"
              rows={3}
              maxLength={2000}
              disabled={!admin || busy}
              value={arBody}
              onChange={(e) => setArBody(e.target.value)}
              placeholder={zh ? "Dear Customer, we have received your message…" : "Dear Customer…"}
            />
          </label>
        </div>
      </div>

      <footer className="sn-settings-foot">
        <span className="sn-settings-foot-meta">
          {zh ? "保存后需重新构建站点生效" : "Rebuild site to apply form updates"}
        </span>
        <div className="sn-settings-foot-actions">
          <button
            type="submit"
            className="sn-btn is-primary"
            disabled={!admin || busy || !data}
          >
            {busy ? (zh ? "保存中…" : "Saving…") : zh ? "保存更改" : "Save Changes"}
          </button>
        </div>
      </footer>
    </form>
  );
}

/* ==========================================================================
   13 — AI Providers Panel (AI 服务商配置 — S36 Platform-Managed Safe)
   ========================================================================== */
function AiProviderPanel({ locale, role }: { locale: Locale; role: Role }) {
  const zh = locale === "zh";
  const admin = role === "admin";
  const { setSettingsTab } = useSpatialShell();

  const [data, setData] = useState<Row | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [baseUrl, setBaseUrl] = useState("https://api.openai.com/v1");
  const [modelName, setModelName] = useState("");
  const [visionModel, setVisionModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [supportsVision, setSupportsVision] = useState(false);

  const load = useCallback(() => {
    let alive = true;
    setLoading(true);
    void api<Row>("/ai/provider")
      .then((res) => {
        if (!alive) return;
        setData(res);
        setBaseUrl(res.baseUrl ?? "https://api.openai.com/v1");
        setModelName(res.modelName ?? "");
        setVisionModel(res.visionModelName ?? "");
        setEnabled(Boolean(res.enabled));
        setSupportsVision(Boolean(res.supportsVision));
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

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!admin || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      await api("/ai/provider", "PUT", {
        baseUrl: baseUrl.trim(),
        modelName: modelName.trim(),
        visionModelName: visionModel.trim(),
        enabled,
        supportsVision,
        outputMode: data?.outputMode === "json_schema" ? "json_schema" : "json_object",
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      });
      setApiKey("");
      setNotice({ kind: "ok", text: zh ? "AI 服务配置已保存" : "AI settings saved" });
      load();
    } catch (err) {
      setNotice({ kind: "err", text: errMsg(err, locale) });
    } finally {
      setBusy(false);
    }
  }

  async function handleTest() {
    if (!admin || testing) return;
    setTesting(true);
    setNotice(null);
    try {
      await api("/ai/provider/test", "POST", undefined, {
        "Idempotency-Key": crypto.randomUUID(),
      });
      setNotice({ kind: "ok", text: zh ? "连接测试成功" : "Connection verified" });
    } catch (err) {
      setNotice({ kind: "err", text: errMsg(err, locale) });
    } finally {
      setTesting(false);
    }
  }

  if (loading) {
    return (
      <div className="sn-empty-state" role="status">
        <Loader2 size={18} className="sp-spin" />
        <p>{zh ? "正在加载 AI 服务状态…" : "Loading AI settings…"}</p>
      </div>
    );
  }

  if (!admin) {
    return (
      <div className="sn-settings-scroll">
        <div className="sn-notice is-warn">
          {zh ? "仅组织管理员可查看或配置 AI 服务。" : "Admin role required."}
        </div>
      </div>
    );
  }

  // S36: Platform-managed AI — strictly never name models, providers, or keys!
  if (isPlatformManaged(data)) {
    return (
      <div className="sn-settings-pane">
        <div className="sn-settings-scroll">
          <div className="sn-settings-title">
            <h3>{messages[locale].aiManagedTitle}</h3>
            <p>{messages[locale].aiManagedSub}</p>
          </div>
          <div className="sn-deploy-box">
            <div className="sn-settings-group-title">
              <span>
                <Sparkles size={14} aria-hidden="true" />{" "}
                {messages[locale].aiManagedBadge}
              </span>
              <span className={"sn-badge " + (data?.enabled ? "is-teal" : "is-amber")}>
                <span className="sn-dot" />
                {data?.enabled ? messages[locale].enabled : messages[locale].disabled}
              </span>
            </div>
            <p className="sn-field-meta">
              {messages[locale][data?.enabled ? "aiManagedNotice" : "aiManagedUnavailable"]}
            </p>
            <div>
              <button
                type="button"
                className="sn-btn is-sm"
                onClick={() => setSettingsTab("usage")}
              >
                <span>{messages[locale].usage}</span>
                <ArrowUpRight size={13} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const activePresetId =
    AI_PRESETS.find((p) => baseUrl.trim().startsWith(p.baseUrl))?.id ?? "";

  return (
    <form className="sn-settings-pane" onSubmit={(e) => void handleSave(e)}>
      <div className="sn-settings-scroll">
        <div className="sn-settings-title">
          <h3>{zh ? "AI 服务商配置" : "AI Provider Setup"}</h3>
          <p>
            {zh
              ? "支持 OpenAI 及兼容 HTTPS 接口，密钥加密保存在服务端"
              : "Supports OpenAI-compatible HTTPS endpoints; keys are encrypted at rest"}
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

        {/* 3x2 Provider Preset Cards with Brand Icons (matching 13) */}
        <div className="sn-preset-grid">
          {AI_PRESETS.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                className={"sn-preset-card" + (active ? " is-active" : "")}
                onClick={() => {
                  setBaseUrl(preset.baseUrl);
                  setModelName(preset.model);
                  setVisionModel(preset.vision);
                  setSupportsVision(Boolean(preset.vision));
                }}
              >
                <span className="sn-preset-left">
                  <span className="sn-preset-ico">
                    <PresetBrandIcon id={preset.id} />
                  </span>
                  <span>{preset.label}</span>
                </span>
                {active && (
                  <span className="sn-preset-check" aria-hidden="true">
                    <Check size={11} strokeWidth={2.75} />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* 2x2 Input Grid (matching 13) */}
        <div className="sn-grid-2">
          <label className="sn-field">
            <span className="sn-label">{zh ? "服务地址 (API Base URL)" : "API Base URL"}</span>
            <input
              className="sn-input"
              required
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.openai.com/v1"
            />
          </label>
          <label className="sn-field">
            <span className="sn-label">{zh ? "主力模型名称" : "Primary Model"}</span>
            <input
              className="sn-input"
              required
              value={modelName}
              onChange={(e) => setModelName(e.target.value)}
              placeholder="gpt-4.1"
            />
          </label>
          <label className="sn-field">
            <span className="sn-label">{zh ? "视觉模型名称" : "Vision Model"}</span>
            <div className="sn-input-action-wrap">
              <input
                className="sn-input is-with-tag"
                value={visionModel}
                onChange={(e) => setVisionModel(e.target.value)}
                placeholder={zh ? "留空则使用主力模型" : "Defaults to primary model"}
              />
              <span className="sn-input-opt-tag">{zh ? "可选" : "Optional"}</span>
            </div>
          </label>
          <label className="sn-field">
            <span className="sn-label">{zh ? "API 密钥 (API Key)" : "API Key"}</span>
            <div className="sn-input-action-wrap">
              <input
                type={showKey ? "text" : "password"}
                className="sn-input"
                autoComplete="off"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  data?.configured
                    ? zh
                      ? "已保存（留空保持不变）"
                      : "Saved (leave blank to keep)"
                    : "sk-..."
                }
              />
              <button
                type="button"
                className="sn-input-eye"
                aria-label={showKey ? "Hide key" : "Show key"}
                onClick={() => setShowKey((v) => !v)}
              >
                {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </label>
        </div>

        <div className="sn-settings-group">
          <label className="sn-switch-row">
            <span className="sn-switch">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              <span className="sn-switch-track" />
            </span>
            <span className="sn-switch-copy">
              <strong>{zh ? "启用此服务作为默认 AI 引擎" : "Enable as default AI engine"}</strong>
            </span>
          </label>
          <label className="sn-switch-row">
            <span className="sn-switch">
              <input
                type="checkbox"
                checked={supportsVision}
                onChange={(e) => setSupportsVision(e.target.checked)}
              />
              <span className="sn-switch-track" />
            </span>
            <span className="sn-switch-copy">
              <strong>{zh ? "支持视觉图片输入（用于资料图识别与页面截图审查）" : "Supports vision image input"}</strong>
            </span>
          </label>
        </div>
      </div>

      <footer className="sn-settings-foot">
        <span className="sn-settings-foot-meta">
          {data?.configured
            ? zh
              ? "密钥已加密保存"
              : "Key encrypted"
            : zh
              ? "尚未配置"
              : "Not configured"}
        </span>
        <div className="sn-settings-foot-actions">
          <button
            type="button"
            className="sn-btn"
            disabled={!data?.enabled || testing}
            onClick={() => void handleTest()}
          >
            <Zap size={13} aria-hidden="true" />
            <span>{testing ? (zh ? "测试中…" : "Testing…") : zh ? "测试连接" : "Test"}</span>
          </button>
          <button type="submit" className="sn-btn is-primary" disabled={busy}>
            {busy ? (zh ? "保存中…" : "Saving…") : zh ? "保存更改" : "Save Changes"}
          </button>
        </div>
      </footer>
    </form>
  );
}

/* ==========================================================================
   14A — Organization Panel (组织设置)
   ========================================================================== */
function OrgSettingsPanel({ locale, role }: { locale: Locale; role: Role }) {
  const zh = locale === "zh";
  const admin = role === "admin";
  const [org, setOrg] = useState<Row | null>(null);
  const [membersCount, setMembersCount] = useState(1);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    void Promise.all([
      api<Row>("/organization"),
      api<{ items?: Row[] }>("/members").catch(() => ({ items: [] })),
    ]).then(([o, m]) => {
      if (!alive) return;
      setOrg(o);
      setName(o.name ?? "");
      setMembersCount((m.items ?? []).filter((x) => x.status === "active").length || 1);
    });
    return () => {
      alive = false;
    };
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!admin || !name.trim() || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const updated = await api<Row>("/organization", "PATCH", { name: name.trim() });
      setOrg(updated);
      setNotice({ kind: "ok", text: zh ? "组织信息已保存" : "Organization updated" });
    } catch (err) {
      setNotice({ kind: "err", text: errMsg(err, locale) });
    } finally {
      setBusy(false);
    }
  }

  if (!org) {
    return (
      <div className="sn-empty-state" role="status">
        <Loader2 size={18} className="sp-spin" />
      </div>
    );
  }

  const planLabel = messages[locale][org.plan as Key] ?? org.plan;

  return (
    <form className="sn-settings-pane" onSubmit={(e) => void handleSave(e)}>
      <div className="sn-settings-scroll">
        <div className="sn-settings-title">
          <h3>{zh ? "组织设置" : "Organization"}</h3>
          <p>{zh ? "管理当前工作区组织名称、套餐状态与标识" : "Manage workspace organization details"}</p>
        </div>

        <div className="sn-grid-4">
          <div className="sn-stat-tile">
            <span>{zh ? "组织名称" : "Organization"}</span>
            <strong>{org.name}</strong>
          </div>
          <div className="sn-stat-tile">
            <span>{zh ? "当前套餐" : "Plan"}</span>
            <strong>{planLabel}</strong>
          </div>
          <div className="sn-stat-tile">
            <span>{zh ? "活跃席位" : "Active Seats"}</span>
            <strong>{membersCount}</strong>
          </div>
          <div className="sn-stat-tile">
            <span>{zh ? "组织编号" : "Org ID"}</span>
            <strong className="sn-stat-id-row">
              <span className="sn-truncate">{String(org.id).slice(0, 12)}…</span>
              <button
                type="button"
                className="sn-copy-btn"
                aria-label={zh ? "复制组织编号" : "Copy Org ID"}
                onClick={() => {
                  void navigator.clipboard?.writeText(String(org.id));
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? <Check size={12} /> : <Copy size={12} />}
              </button>
            </strong>
          </div>
        </div>

        {notice && (
          <div
            className={"sn-notice " + (notice.kind === "ok" ? "is-ok" : "is-err")}
            role="status"
          >
            {notice.text}
          </div>
        )}

        <label className="sn-field">
          <span className="sn-label">{zh ? "组织名称" : "Organization Name"}</span>
          <input
            className="sn-input"
            required
            disabled={!admin || busy}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      </div>

      <footer className="sn-settings-foot">
        <span className="sn-settings-foot-meta">
          {zh ? `当前角色：${messages[locale][role]}` : `Role: ${messages[locale][role]}`}
        </span>
        <div className="sn-settings-foot-actions">
          <button
            type="submit"
            className="sn-btn is-primary"
            disabled={!admin || busy}
          >
            {busy ? (zh ? "保存中…" : "Saving…") : zh ? "保存更改" : "Save Changes"}
          </button>
        </div>
      </footer>
    </form>
  );
}

/* ==========================================================================
   14B — Members Panel (成员管理)
   ========================================================================== */
function MembersPanel({ locale, role }: { locale: Locale; role: Role }) {
  const zh = locale === "zh";
  const admin = role === "admin";
  const [org, setOrg] = useState<Row | null>(null);
  const [members, setMembers] = useState<Row[]>([]);
  const [filter, setFilter] = useState<"all" | "active" | "invited" | "revoked">("all");
  const [search, setSearch] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"editor" | "viewer" | "admin">("editor");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(() => {
    void Promise.all([
      api<Row>("/organization").catch(() => null),
      api<{ items?: Row[] }>("/members").catch(() => ({ items: [] })),
    ]).then(([o, m]) => {
      setOrg(o);
      setMembers(m.items ?? []);
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    let active = 0;
    let invited = 0;
    let revoked = 0;
    for (const m of members) {
      if (m.status === "active") active += 1;
      else if (m.status === "invited") invited += 1;
      else if (m.status === "revoked") revoked += 1;
    }
    return { all: members.length, active, invited, revoked };
  }, [members]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (filter !== "all" && m.status !== filter) return false;
      if (q && !`${m.name ?? ""} ${m.email ?? ""}`.toLowerCase().includes(q))
        return false;
      return true;
    });
  }, [members, filter, search]);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!admin || !inviteEmail.trim() || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      await api("/invitations", "POST", {
        email: inviteEmail.trim(),
        role: inviteRole,
      });
      setInviteEmail("");
      setNotice({ kind: "ok", text: zh ? "邀请已发送" : "Invitation sent" });
      load();
    } catch (err) {
      setNotice({ kind: "err", text: errMsg(err, locale) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sn-settings-pane">
      <div className="sn-settings-scroll">
        <div className="sn-settings-title">
          <h3>{zh ? "组织与成员管理" : "Organization & Members"}</h3>
          <p>{zh ? "邀请同事协作，分配角色与权限" : "Invite teammates and manage access roles"}</p>
        </div>

        {org && (
          <div className="sn-grid-4">
            <div className="sn-stat-tile">
              <span>{zh ? "组织名称" : "Organization"}</span>
              <strong>{org.name}</strong>
            </div>
            <div className="sn-stat-tile">
              <span>{zh ? "当前套餐" : "Plan"}</span>
              <strong>{messages[locale][org.plan as Key] ?? org.plan}</strong>
            </div>
            <div className="sn-stat-tile">
              <span>{zh ? "活跃成员" : "Active Seats"}</span>
              <strong>{counts.active}</strong>
            </div>
            <div className="sn-stat-tile">
              <span>{zh ? "组织编号" : "Org ID"}</span>
              <strong>{String(org.id).slice(0, 12)}…</strong>
            </div>
          </div>
        )}

        {notice && (
          <div
            className={"sn-notice " + (notice.kind === "ok" ? "is-ok" : "is-err")}
            role="status"
          >
            {notice.text}
          </div>
        )}

        <div className="sn-settings-group">
          <div className="sn-page-head">
            <div className="sn-seg">
              {(
                [
                  ["all", zh ? `全部成员 ${counts.all}` : `All ${counts.all}`],
                  ["active", zh ? `正常 ${counts.active}` : `Active ${counts.active}`],
                  ["invited", zh ? `待接受 ${counts.invited}` : `Invited ${counts.invited}`],
                  ["revoked", zh ? `已撤销 ${counts.revoked}` : `Revoked ${counts.revoked}`],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className={filter === k ? "is-active" : ""}
                  onClick={() => setFilter(k)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="sn-input-icon-wrap sn-filter-search">
              <Search size={13} aria-hidden="true" />
              <input
                type="search"
                className="sn-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={zh ? "搜索成员姓名或邮箱…" : "Search members…"}
              />
            </div>
          </div>

          <div className="sn-table-wrap">
            <table className="sn-table">
              <thead>
                <tr>
                  <th>{zh ? "姓名 / 账号" : "Name"}</th>
                  <th>{zh ? "工作邮箱" : "Email"}</th>
                  <th>{zh ? "角色" : "Role"}</th>
                  <th>{zh ? "状态" : "Status"}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <span className="sn-member-cell">
                        <span className="sn-avatar-sm">
                          {(m.name || m.email || "M").slice(0, 1).toUpperCase()}
                        </span>
                        <strong>{m.name || messages[locale].invited}</strong>
                      </span>
                    </td>
                    <td className="sn-email-td" title={m.email || ""}>
                      {m.email || "—"}
                    </td>
                    <td>
                      <span className="sn-badge is-indigo">
                        {messages[locale][m.role as Key] ?? m.role}
                      </span>
                    </td>
                    <td>
                      <span
                        className={
                          "sn-badge " +
                          (m.status === "active"
                            ? "is-teal"
                            : m.status === "invited"
                              ? "is-amber"
                              : "")
                        }
                      >
                        <span className="sn-dot" />
                        {messages[locale][m.status as Key] ?? m.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {admin && (
          <form className="sn-deploy-box" onSubmit={(e) => void handleInvite(e)}>
            <h4 className="sn-settings-group-title">
              {zh ? "快速邀请成员" : "Quick Invite Member"}
            </h4>
            <div className="sn-invite-row">
              <label className="sn-field is-email">
                <span className="sn-label">{zh ? "受邀邮箱" : "Email Address"}</span>
                <input
                  type="email"
                  required
                  className="sn-input"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="colleague@company.com"
                />
              </label>
              <label className="sn-field is-role">
                <span className="sn-label">{zh ? "分配角色" : "Role"}</span>
                <select
                  className="sn-select"
                  value={inviteRole}
                  onChange={(e) =>
                    setInviteRole(e.target.value as "editor" | "viewer" | "admin")
                  }
                >
                  <option value="editor">{messages[locale].editor}</option>
                  <option value="viewer">{messages[locale].viewer}</option>
                  <option value="admin">{messages[locale].admin}</option>
                </select>
              </label>
              <button
                type="submit"
                className="sn-btn is-primary sn-invite-btn"
                disabled={busy}
              >
                <Plus size={14} aria-hidden="true" />
                <span>{zh ? "发送邀请" : "Send Invite"}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/* ==========================================================================
   15A — Plan & Resource Usage Panel (套餐与用量 — Zero raw model units!)
   ========================================================================== */
function UsagePanel({ locale }: { locale: Locale }) {
  const t = (k: Key) => messages[locale][k];
  const [data, setData] = useState<Row | null>(null);

  useEffect(() => {
    let alive = true;
    void api<Row>("/usage")
      .then((res) => {
        if (alive) setData(res);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  if (!data) {
    return (
      <div className="sn-empty-state" role="status">
        <Loader2 size={18} className="sp-spin" />
      </div>
    );
  }

  const fmtVal = (n: number | null, key: string) =>
    n === null
      ? t("unlimited")
      : key === "storage_bytes"
        ? n < 1024 * 1024 * 1024
          ? `${(n / (1024 * 1024)).toFixed(n === 0 ? 0 : 1)} MB`
          : `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`
        : new Intl.NumberFormat(locale).format(n);

  const metrics = [
    "ai_tokens",
    "images",
    "builds",
    "publishes",
    "inquiries",
    "storage_bytes",
  ] as const;

  const upgradeHref = safeUpgradeUrl(data.upgradeUrl);

  return (
    <div className="sn-settings-pane">
      <div className="sn-settings-scroll">
        <div className="sn-page-head">
          <div className="sn-settings-title">
            <h3>{t("usage")}</h3>
            <p>
              {t("currentPeriod")} · {data.period}
              {formatResetDate(data.resetsAt, locale)
                ? ` · ${t("usageResetsOn").replace("{date}", formatResetDate(data.resetsAt, locale))}`
                : ""}
            </p>
          </div>
          {upgradeHref && (
            <a
              className="sn-btn is-sm is-primary"
              href={upgradeHref}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>{t("upgradePlan")}</span>
              <ArrowUpRight size={13} aria-hidden="true" />
            </a>
          )}
        </div>

        {nearPlanLimit({
          limits: data.limits ?? {},
          items: data.items ?? [],
        }) && (
          <div className="sn-notice is-warn">{t("usageNearLimit")}</div>
        )}

        {/* 3x2 Resource Usage Cards (matching 15, S35-safe percentage for AI allowance) */}
        <div className="sn-grid-3">
          {metrics.map((metric) => {
            const row = (data.items ?? []).find((x: Row) => x.metric === metric) ?? {
              consumed: 0,
              reserved: 0,
            };
            const limit = data.limits?.[metric] ?? null;
            const usedTotal = (row.consumed ?? 0) + (row.reserved ?? 0);
            const pct =
              limit === null || limit <= 0
                ? 0
                : Math.min(100, Math.round((100 * usedTotal) / limit));

            if (metric === "ai_tokens") {
              return (
                <div key={metric} className="sn-usage-card">
                  <span className="sn-usage-card-label">{t(metric)}</span>
                  <strong className="sn-usage-card-val">
                    {limit === null ? t("unlimited") : `${pct}%`}
                  </strong>
                  {limit !== null && (
                    <progress className="sn-progress" value={pct} max={100} />
                  )}
                  <div className="sn-usage-card-foot">
                    <span>
                      {limit === null
                        ? t("unlimited")
                        : t("aiUsedPercent")
                            .replace("{used}", String(pct))
                            .replace("{left}", String(Math.max(0, 100 - pct)))}
                    </span>
                  </div>
                </div>
              );
            }

            return (
              <div key={metric} className="sn-usage-card">
                <span className="sn-usage-card-label">{t(metric)}</span>
                <strong className="sn-usage-card-val">
                  {fmtVal(usedTotal, metric)}
                  {limit !== null ? ` / ${fmtVal(limit, metric)}` : ""}
                </strong>
                {limit !== null && (
                  <progress className="sn-progress" value={pct} max={100} />
                )}
                <div className="sn-usage-card-foot">
                  <span>{limit === null ? t("countOnly") : `${pct}%`}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ==========================================================================
   15B — Personal Security & Active Sessions Panel (个人安全)
   ========================================================================== */
function SecurityPanel({ locale }: { locale: Locale }) {
  const zh = locale === "zh";
  const t = (k: Key) => messages[locale][k];
  const [me, setMe] = useState<Row | null>(null);
  const [sessions, setSessions] = useState<Row[]>([]);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<Row | null>(null);
  const [show2faForm, setShow2faForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(() => {
    void Promise.all([
      api<Row>("/auth/me").catch(() => null),
      api<{ items?: Row[] }>("/auth/sessions").catch(() => ({ items: [] })),
    ]).then(([u, s]) => {
      setMe(u);
      setSessions(s.items ?? []);
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function request2faCode(e: React.FormEvent) {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await api<Row>("/auth/2fa/challenge", "POST", { password });
      setChallenge(res);
      setPassword("");
      setNotice({ kind: "ok", text: zh ? "验证码已发送，请查收邮箱" : "Verification code sent" });
    } catch (err) {
      setNotice({ kind: "err", text: errMsg(err, locale) });
    } finally {
      setBusy(false);
    }
  }

  async function confirm2fa(e: React.FormEvent) {
    e.preventDefault();
    if (!challenge || !code.trim() || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      await api("/auth/2fa", "PUT", {
        challengeId: challenge.challengeId,
        code: code.trim(),
        enabled: !me?.user?.twoFactorEnabled,
      });
      setChallenge(null);
      setCode("");
      setNotice({ kind: "ok", text: zh ? "两步验证状态已更新" : "2FA updated" });
      load();
    } catch (err) {
      setNotice({ kind: "err", text: errMsg(err, locale) });
    } finally {
      setBusy(false);
    }
  }

  async function revokeSession(id: string) {
    if (!window.confirm(zh ? "确定撤销此登录会话？" : "Revoke this session?")) return;
    try {
      await api(`/auth/sessions/${id}`, "DELETE");
      setNotice({ kind: "ok", text: t("sessionRevoked") });
      load();
    } catch (err) {
      setNotice({ kind: "err", text: errMsg(err, locale) });
    }
  }

  const twoFaOn = Boolean(me?.user?.twoFactorEnabled);

  return (
    <div className="sn-settings-pane">
      <div className="sn-settings-scroll">
        <div className="sn-settings-title">
          <h3>{zh ? "个人安全与活跃会话" : "Personal Security & Active Sessions"}</h3>
          <p>{zh ? "管理邮箱两步验证与已登录设备会话" : "Manage two-factor authentication and active devices"}</p>
        </div>

        {notice && (
          <div
            className={"sn-notice " + (notice.kind === "ok" ? "is-ok" : "is-err")}
            role="status"
          >
            {notice.text}
          </div>
        )}

        <div className="sn-security-card">
          <div className="sn-security-row">
            <div className="sn-security-row-main">
              <strong>
                <ShieldCheck size={14} aria-hidden="true" />
                <span>{zh ? "两步验证 (2FA)" : "Two-Factor Authentication (2FA)"}</span>
              </strong>
              <span className={"sn-badge " + (twoFaOn ? "is-teal" : "is-amber")}>
                {twoFaOn ? (zh ? "已启用" : "Enabled") : zh ? "未启用 · 推荐开启" : "Disabled · Recommended"}
              </span>
            </div>
            <button
              type="button"
              className={"sn-btn is-sm" + (show2faForm ? "" : " is-ghost-outline")}
              onClick={() => setShow2faForm((v) => !v)}
            >
              {show2faForm
                ? zh
                  ? "收起"
                  : "Cancel"
                : twoFaOn
                  ? zh
                    ? "停用 2FA"
                    : "Disable 2FA"
                  : zh
                    ? "启用 2FA"
                    : "Enable 2FA"}
            </button>
          </div>

          {(show2faForm || challenge) && (
            <div className="sn-security-expand">
              {challenge ? (
                <form className="sn-inline-form" onSubmit={(e) => void confirm2fa(e)}>
                  <input
                    className="sn-input"
                    required
                    inputMode="numeric"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder={zh ? "输入 6 位邮箱验证码" : "Enter 6-digit code"}
                  />
                  <button type="submit" className="sn-btn is-primary" disabled={busy}>
                    {twoFaOn ? (zh ? "确认停用" : "Confirm Disable") : zh ? "确认启用" : "Confirm Enable"}
                  </button>
                </form>
              ) : (
                <form className="sn-inline-form" onSubmit={(e) => void request2faCode(e)}>
                  <input
                    type="password"
                    className="sn-input"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={zh ? "输入当前登录密码以发送邮箱验证码" : "Current password to send code"}
                  />
                  <button type="submit" className="sn-btn is-primary" disabled={busy}>
                    {zh ? "发送验证码" : "Send Code"}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>

        <div className="sn-settings-group">
          <h4 className="sn-settings-group-title">
            {zh ? "当前登录会话" : "Active Sessions"}
          </h4>
          {sessions.map((s) => (
            <div key={s.id} className="sn-session-row">
              <div className="sn-session-info">
                <strong>
                  <Monitor size={13} aria-hidden="true" />{" "}
                  {fmtUa(s.userAgent) || t("unknownDevice")}
                </strong>
                <small>
                  {t("created")}:{" "}
                  {new Date(s.createdAt).toLocaleString(zh ? "zh-CN" : "en-US")}
                </small>
              </div>
              {s.current ? (
                <span className="sn-badge is-teal">
                  <span className="sn-dot" />
                  {zh ? "当前设备 · 正常" : "Current device"}
                </span>
              ) : (
                <button
                  type="button"
                  className="sn-btn is-sm is-danger"
                  onClick={() => void revokeSession(s.id)}
                >
                  {zh ? "撤销会话" : "Revoke"}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
