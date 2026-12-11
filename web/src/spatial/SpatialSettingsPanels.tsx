import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Check,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  Monitor,
  Plus,
  Search,
  Send,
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

// Official full-color brand SVG paths sourced from @lobehub/icons-static-svg (MIT).
const PROVIDER_ICON_PATHS: Record<
  string,
  { d: string; fill: string; clipRule?: "evenodd" }
> = {
  openai: {
    d: "M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z",
    fill: "#10A37F",
  },
  deepseek: {
    d: "M23.748 4.482c-.254-.124-.364.113-.512.234-.051.039-.094.09-.137.136-.372.397-.806.657-1.373.626-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.352-.156-.708-.311-.955-.65-.172-.241-.219-.51-.305-.774-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.093.172.187.129.323-.082.28-.18.552-.266.833-.055.179-.137.217-.329.14a5.526 5.526 0 01-1.736-1.18c-.857-.828-1.631-1.742-2.597-2.458a11.365 11.365 0 00-.689-.471c-.985-.957.13-1.743.388-1.836.27-.098.093-.432-.779-.428-.872.004-1.67.295-2.687.684a3.055 3.055 0 01-.465.137 9.597 9.597 0 00-2.883-.102c-1.885.21-3.39 1.102-4.497 2.623C.082 8.606-.231 10.684.152 12.85c.403 2.284 1.569 4.175 3.36 5.653 1.858 1.533 3.997 2.284 6.438 2.14 1.482-.085 3.133-.284 4.994-1.86.47.234.962.327 1.78.397.63.059 1.236-.03 1.705-.128.735-.156.684-.837.419-.961-2.155-1.004-1.682-.595-2.113-.926 1.096-1.296 2.746-2.642 3.392-7.003.05-.347.007-.565 0-.845-.004-.17.035-.237.23-.256a4.173 4.173 0 001.545-.475c1.396-.763 1.96-2.015 2.093-3.517.02-.23-.004-.467-.247-.588zM11.581 18c-2.089-1.642-3.102-2.183-3.52-2.16-.392.024-.321.471-.235.763.09.288.207.486.371.739.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.167-1.361-.802-2.5-1.86-3.301-3.307-.774-1.393-1.224-2.887-1.298-4.482-.02-.386.093-.522.477-.592a4.696 4.696 0 011.529-.039c2.132.312 3.946 1.265 5.468 2.774.868.86 1.525 1.887 2.202 2.891.72 1.066 1.494 2.082 2.48 2.914.348.292.625.514.891.677-.802.09-2.14.11-3.054-.614zm1-6.44a.306.306 0 01.415-.287.302.302 0 01.2.288.306.306 0 01-.31.307.303.303 0 01-.304-.308zm3.11 1.596c-.2.081-.399.151-.59.16a1.245 1.245 0 01-.798-.254c-.274-.23-.47-.358-.552-.758a1.73 1.73 0 01.016-.588c.07-.327-.008-.537-.239-.727-.187-.156-.426-.199-.688-.199a.559.559 0 01-.254-.078c-.11-.054-.2-.19-.114-.358.028-.054.16-.186.192-.21.356-.202.767-.136 1.146.016.352.144.618.408 1.001.782.391.451.462.576.685.914.176.265.336.537.445.848.067.195-.019.354-.25.452z",
    fill: "#4D6BFE",
  },
  openrouter: {
    d: "M18.654 3.87a5.087 5.087 0 110 10.174L23.7 19.09c.64.641.187 1.737-.72 1.737H8.48a8.479 8.479 0 010-16.958h10.175zM8.479 7.26a5.087 5.087 0 100 10.176 5.087 5.087 0 000-10.175z",
    fill: "#6467F2",
  },
  gemini: {
    d: "M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z",
    fill: "#3186FF",
  },
  dashscope: {
    d: "M19.713 2.825h-5.907c0-.251-.066-.503-.196-.728L12.819.728A1.46 1.46 0 0 0 11.559 0h-1.58c-.52 0-1 .275-1.26.728l-2.42 4.19a1.45 1.45 0 0 0 0 1.453l.791 1.37c.26.448.74.727 1.26.727h11.36c.52 0 1-.275 1.26-.728l.79-1.37a1.45 1.45 0 0 0 0-1.451l-.79-1.37a1.46 1.46 0 0 0-1.26-.728zM.195 9.905l2.951 5.115a1.46 1.46 0 0 0-.531.531l-.791 1.37a1.45 1.45 0 0 0 0 1.452l.79 1.37c.26.448.74.727 1.26.727h4.84c.52 0 1-.275 1.26-.728l.79-1.37a1.45 1.45 0 0 0 0-1.451L5.086 7.083a1.46 1.46 0 0 0-1.26-.728h-1.58c-.52 0-1 .276-1.26.728l-.79 1.37a1.45 1.45 0 0 0 0 1.452m15.888 13.367 2.951-5.115c.217.125.469.196.728.196h1.582c.52 0 1-.275 1.26-.728l.79-1.37a1.45 1.45 0 0 0 0-1.451l-2.42-4.191a1.46 1.46 0 0 0-1.259-.728h-1.582c-.52 0-1 .276-1.259.728l-5.678 9.838a1.45 1.45 0 0 0 0 1.452l.79 1.37c.26.448.74.727 1.26.727h1.582c.52 0 1-.275 1.26-.728z",
    fill: "#615CED",
  },
  siliconflow: {
    d: "M22.956 6.521H12.522c-.577 0-1.044.468-1.044 1.044v3.13c0 .577-.466 1.044-1.043 1.044H1.044c-.577 0-1.044.467-1.044 1.044v4.174C0 17.533.467 18 1.044 18h10.434c.577 0 1.044-.467 1.044-1.043v-3.13c0-.578.466-1.044 1.043-1.044h9.391c.577 0 1.044-.467 1.044-1.044V7.565c0-.576-.467-1.044-1.044-1.044z",
    fill: "#8B5CF6",
    clipRule: "evenodd",
  },
};

function PresetBrandIcon({ id }: { id: string }) {
  const icon = PROVIDER_ICON_PATHS[id] ?? PROVIDER_ICON_PATHS.openai;
  if (id === "gemini") {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path d={icon.d} fill="#3186FF" />
        <path d={icon.d} fill="url(#gs-gemini-g0)" />
        <path d={icon.d} fill="url(#gs-gemini-g1)" />
        <path d={icon.d} fill="url(#gs-gemini-g2)" />
        <defs>
          <linearGradient gradientUnits="userSpaceOnUse" id="gs-gemini-g0" x1="7" x2="11" y1="15.5" y2="12">
            <stop stopColor="#08B962" />
            <stop offset="1" stopColor="#08B962" stopOpacity="0" />
          </linearGradient>
          <linearGradient gradientUnits="userSpaceOnUse" id="gs-gemini-g1" x1="8" x2="11.5" y1="5.5" y2="11">
            <stop stopColor="#F94543" />
            <stop offset="1" stopColor="#F94543" stopOpacity="0" />
          </linearGradient>
          <linearGradient gradientUnits="userSpaceOnUse" id="gs-gemini-g2" x1="3.5" x2="17.5" y1="13.5" y2="12">
            <stop stopColor="#FABC12" />
            <stop offset="0.46" stopColor="#FABC12" stopOpacity="0" />
          </linearGradient>
        </defs>
      </svg>
    );
  }
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill={icon.fill}
      fillRule="evenodd"
      aria-hidden="true"
    >
      <path d={icon.d} clipRule={icon.clipRule} />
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
  const navigate = useNavigate();
  const canEdit = role !== "viewer";
  const { refreshSites, closeModal } = useSpatialShell();

  const [site, setSite] = useState<Row | null>(null);
  const [products, setProducts] = useState<Row[]>([]);
  const [assets, setAssets] = useState<Row[]>([]);
  const [skills, setSkills] = useState<Row[]>([]);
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
  const [businessModel, setBusinessModel] = useState("manufacturer");
  const [primaryAction, setPrimaryAction] = useState("quote");
  const [audiencesText, setAudiencesText] = useState("");
  const [buyerNeedsText, setBuyerNeedsText] = useState("");
  const [referenceUrlsText, setReferenceUrlsText] = useState("");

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
      api<{ plan?: string; selfServeUnlockEnabled?: boolean; items?: Row[] }>(
        "/skills",
      ).catch(() => ({ plan: "trial", selfServeUnlockEnabled: false, items: [] })),
    ])
      .then(([s, p, a, sk]) => {
        if (!alive) return;
        setSite(s);
        setProducts((p.items ?? []).filter((x) => x.status !== "archived"));
        setAssets((a.items ?? []).filter((x) => String(x.mime ?? "").startsWith("image/")));
        setSkills(sk.items ?? []);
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
        setBusinessModel(s.buyerProfile?.businessModel ?? "manufacturer");
        setPrimaryAction(s.buyerProfile?.primaryAction ?? "quote");
        setAudiencesText(
          Array.isArray(s.buyerProfile?.audiences)
            ? s.buyerProfile.audiences.join("\n")
            : "",
        );
        setBuyerNeedsText(
          Array.isArray(s.buyerProfile?.buyerNeeds)
            ? s.buyerProfile.buyerNeeds.join("\n")
            : "",
        );
        setReferenceUrlsText(
          Array.isArray(s.buyerProfile?.referenceUrls)
            ? s.buyerProfile.referenceUrls.join("\n")
            : "",
        );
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
      const audiences = audiencesText
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, 5);
      const buyerNeeds = buyerNeedsText
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, 8);
      const referenceUrls = referenceUrlsText
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, 3);
      const buyerProfilePayload =
        audiences.length > 0
          ? {
              businessModel,
              primaryAction,
              audiences,
              buyerNeeds,
              referenceUrls,
            }
          : site.buyerProfile;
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
          ...(buyerProfilePayload ? { buyerProfile: buyerProfilePayload } : {}),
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
          <h4 className="sn-settings-group-title">
            {zh ? "客户与合作定位" : "Buyer Positioning"}
          </h4>
          <div className="sn-grid-2">
            <label className="sn-field">
              <span className="sn-label">{zh ? "供货模式" : "Business Model"}</span>
              <select
                className="sn-select"
                disabled={!canEdit || busy}
                value={businessModel}
                onChange={(e) => setBusinessModel(e.target.value)}
              >
                <option value="manufacturer">{zh ? "生产制造 / 源头工厂" : "Manufacturer"}</option>
                <option value="private_label">{zh ? "OEM / ODM 贴牌定制" : "OEM / Private Label"}</option>
                <option value="wholesale">{zh ? "批发供货" : "Wholesale"}</option>
                <option value="distributor">{zh ? "经销与渠道供应" : "Distributor"}</option>
              </select>
            </label>
            <label className="sn-field">
              <span className="sn-label">{zh ? "网站主转化动作" : "Primary Goal"}</span>
              <select
                className="sn-select"
                disabled={!canEdit || busy}
                value={primaryAction}
                onChange={(e) => setPrimaryAction(e.target.value)}
              >
                <option value="quote">{zh ? "询价 / 索取报价" : "Request a Quote"}</option>
                <option value="sample">{zh ? "申请样品 / 样机评估" : "Request Sample"}</option>
                <option value="catalogue">{zh ? "下载型录与规格书" : "Download Catalogue"}</option>
              </select>
            </label>
          </div>
          <div className="sn-grid-2">
            <label className="sn-field">
              <span className="sn-label">
                {zh ? "目标采购商（每行一项，最多 5 项）" : "Target Buyers (1 per line, max 5)"}
              </span>
              <textarea
                className="sn-textarea"
                rows={3}
                disabled={!canEdit || busy}
                value={audiencesText}
                onChange={(e) => setAudiencesText(e.target.value)}
                placeholder={zh ? "医院检验科代理商\n区域医疗器械进口商" : "Regional distributors\nPrivate-label OEMs"}
              />
            </label>
            <label className="sn-field">
              <span className="sn-label">
                {zh ? "采购商核心顾虑（每行一项）" : "Buyer Key Concerns (1 per line)"}
              </span>
              <textarea
                className="sn-textarea"
                rows={3}
                disabled={!canEdit || busy}
                value={buyerNeedsText}
                onChange={(e) => setBuyerNeedsText(e.target.value)}
                placeholder={zh ? "ISO 13485 与欧盟 MDR 认证\n起订量与交期保障" : "ISO compliance & audit docs\nLow MOQ & fast lead time"}
              />
            </label>
          </div>
          <label className="sn-field">
            <span className="sn-label">
              {zh ? "参考标杆网址（每行一个 HTTPS，最多 3 个，仅研究结构）" : "Benchmark URLs (HTTPS, max 3)"}
            </span>
            <input
              className="sn-input"
              disabled={!canEdit || busy}
              value={referenceUrlsText.replace(/\r?\n+/g, ", ")}
              onChange={(e) =>
                setReferenceUrlsText(
                  e.target.value
                    .split(/[,，\s]+/)
                    .filter(Boolean)
                    .join("\n"),
                )
              }
              placeholder="https://example-benchmark.com"
            />
          </label>
        </div>

        <div className="sn-settings-group">
          <div className="sn-field-head">
            <h4 className="sn-settings-group-title">
              {zh ? "行业建站包" : "Industry Skill Pack"}
            </h4>
          </div>
          {(() => {
            const activeSkillId =
              site?.skillId ??
              (site?.storefrontTheme === "flagship-editorial"
                ? "industrial-flagship"
                : site?.storefrontTheme === "precision-industrial"
                  ? "industrial-precision"
                  : site?.storefrontTheme === "editorial-brand"
                    ? "home-atelier"
                    : site?.designDirection?.composition?.pack === "flagship"
                      ? "industrial-flagship"
                      : site?.designDirection?.composition?.pack === "precision"
                        ? "industrial-precision"
                        : site?.designDirection?.composition?.pack === "atelier"
                          ? "home-atelier"
                          : site?.designDirection?.composition?.pack === "monolith"
                            ? "architectural-monolith"
                            : null);
            const matched = skills.find((sk) => sk.id === activeSkillId) ?? null;
            return (
              <div className="sn-skill-summary-bar">
                <div className="sn-skill-summary-info">
                  <span className="sn-skill-summary-icon" aria-hidden="true">
                    <Layers size={15} />
                  </span>
                  <div>
                    <div className="sn-skill-summary-title">
                      <strong>
                        {matched
                          ? zh
                            ? matched.name?.zh
                            : matched.name?.en
                          : zh
                            ? "尚未绑定行业建站包"
                            : "No Skill Pack bound yet"}
                      </strong>
                      {matched?.version && (
                        <span className="sn-skill-ver">v{matched.version}</span>
                      )}
                    </div>
                    <p className="sn-skill-summary-desc">
                      {matched
                        ? zh
                          ? matched.tagline?.zh
                          : matched.tagline?.en
                        : zh
                          ? "前往建站包展厅体验多页真机效果并一键应用"
                          : "Preview live multi-page demos in the Skill Gallery"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="sn-btn is-sm sn-skill-apply-btn"
                  onClick={() => {
                    closeModal();
                    navigate("/skills");
                  }}
                >
                  <span>{zh ? "前往展厅浏览与更换" : "Open Skill Gallery"}</span>
                  <ArrowUpRight size={13} aria-hidden="true" />
                </button>
              </div>
            );
          })()}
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
  // S52 Multi-Channel Inquiry Alert Webhook
  const [webhookEnabled, setWebhookEnabled] = useState(false);
  const [webhookChannel, setWebhookChannel] = useState<
    "feishu" | "dingtalk" | "wecom" | "slack" | "generic"
  >("feishu");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [clearWebhook, setClearWebhook] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  // S52 Email Deliverability Check (MX / SPF / DMARC / DKIM)
  const [checkDomain, setCheckDomain] = useState("");
  const [dkimSelector, setDkimSelector] = useState("");
  const [checkingDeliv, setCheckingDeliv] = useState(false);
  const [delivReport, setDelivReport] = useState<Row | null>(null);
  const [copiedRec, setCopiedRec] = useState<string | null>(null);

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
        setWebhookEnabled(Boolean(d.alertWebhookEnabled));
        setWebhookChannel(
          (d.alertWebhookChannel as
            | "feishu"
            | "dingtalk"
            | "wecom"
            | "slack"
            | "generic") || "feishu",
        );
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
        alertWebhookEnabled: webhookEnabled,
        alertWebhookChannel: webhookChannel,
        ...(clearWebhook
          ? { alertWebhookUrl: null }
          : webhookUrl.trim()
            ? { alertWebhookUrl: webhookUrl.trim() }
            : {}),
      });
      setData(next);
      setTsSecret("");
      setDisableTs(false);
      setWebhookUrl("");
      setClearWebhook(false);
      setNotice({ kind: "ok", text: zh ? "询盘设置已保存" : "Inquiry settings saved" });
    } catch (err) {
      setNotice({ kind: "err", text: errMsg(err, locale) });
    } finally {
      setBusy(false);
    }
  }

  async function handleTestWebhook() {
    if (!admin || testingWebhook) return;
    setTestingWebhook(true);
    setNotice(null);
    try {
      const res = await api<Row>(
        `/sites/${siteId}/inquiry-settings/test-webhook`,
        "POST",
        {},
      );
      setNotice({
        kind: "ok",
        text: zh
          ? `测试提醒已送达 (${res.channel} · HTTP ${res.statusCode})`
          : `Test alert delivered (${res.channel} · HTTP ${res.statusCode})`,
      });
    } catch (err) {
      setNotice({ kind: "err", text: errMsg(err, locale) });
    } finally {
      setTestingWebhook(false);
    }
  }

  async function handleCheckDeliverability() {
    if (checkingDeliv) return;
    setCheckingDeliv(true);
    setNotice(null);
    try {
      const res = await api<Row>(
        `/sites/${siteId}/deliverability-check`,
        "POST",
        {
          ...(checkDomain.trim() ? { domain: checkDomain.trim() } : {}),
          ...(dkimSelector.trim() ? { dkimSelector: dkimSelector.trim() } : {}),
        },
      );
      setDelivReport(res);
      if (res?.domain && !checkDomain.trim()) setCheckDomain(String(res.domain));
    } catch (err) {
      setNotice({ kind: "err", text: errMsg(err, locale) });
    } finally {
      setCheckingDeliv(false);
    }
  }

  function copyTxt(val: string) {
    void navigator.clipboard?.writeText(val).then(() => {
      setCopiedRec(val);
      window.setTimeout(() => setCopiedRec((c) => (c === val ? null : c)), 1800);
    });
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

        {/* S52 Card 1: Multi-Channel Real-Time Inquiry Alerts */}
        <div className="sn-settings-group">
          <div className="sn-field-head">
            <h4 className="sn-settings-group-title">
              <Bell size={13} aria-hidden="true" />{" "}
              {zh ? "多渠道实时询盘提醒" : "Multi-Channel Real-Time Alerts"}
            </h4>
            {data?.alertWebhookConfigured && (
              <span className="sn-badge is-teal">
                {zh
                  ? `已绑定 · ${data.alertWebhookHost || "HTTPS"}`
                  : `Connected · ${data.alertWebhookHost || "HTTPS"}`}
              </span>
            )}
          </div>
          <div className="sn-deploy-box">
            <label className="sn-switch-row is-between">
              <span className="sn-switch-copy">
                <strong>
                  {zh
                    ? "收到新询盘立即推送到群聊 / Webhook"
                    : "Push instant alert to team chat / webhook"}
                </strong>
                <small>
                  {zh
                    ? "地址全程加密存储，仅推送脱敏摘要与后台跟进链接"
                    : "URL stored encrypted; sends sanitized lead alert with workspace link"}
                </small>
              </span>
              <span className="sn-switch">
                <input
                  type="checkbox"
                  checked={webhookEnabled}
                  disabled={!admin || busy}
                  onChange={(e) => setWebhookEnabled(e.target.checked)}
                />
                <span className="sn-switch-track" />
              </span>
            </label>

            <div className="sn-restage-presets" role="group" aria-label={zh ? "推送渠道" : "Alert channel"}>
              {(
                [
                  ["feishu", zh ? "飞书机器人" : "Feishu"],
                  ["dingtalk", zh ? "钉钉机器人" : "DingTalk"],
                  ["wecom", zh ? "企业微信" : "WeCom"],
                  ["slack", "Slack"],
                  ["generic", zh ? "自定义 Webhook" : "Custom Webhook"],
                ] as const
              ).map(([chKey, chLabel]) => (
                <button
                  key={chKey}
                  type="button"
                  disabled={!admin || busy}
                  className={
                    "sn-restage-pill" +
                    (webhookChannel === chKey ? " is-active" : "")
                  }
                  onClick={() => setWebhookChannel(chKey)}
                >
                  {chLabel}
                </button>
              ))}
            </div>

            <div className="sn-webhook-row">
              <input
                type="url"
                className="sn-input"
                disabled={!admin || busy}
                value={webhookUrl}
                onChange={(e) => {
                  setWebhookUrl(e.target.value);
                  setClearWebhook(false);
                }}
                placeholder={
                  data?.alertWebhookConfigured
                    ? zh
                      ? "已加密保存，留空不变；粘贴新 HTTPS 地址可覆盖"
                      : "Saved encrypted (leave blank to keep)"
                    : "https://open.feishu.cn/open-apis/bot/v2/hook/..."
                }
              />
              {admin && data?.alertWebhookConfigured && (
                <button
                  type="button"
                  className="sn-btn is-sm"
                  disabled={testingWebhook || busy}
                  onClick={() => void handleTestWebhook()}
                >
                  {testingWebhook ? (
                    <Loader2 size={12} className="sp-spin" aria-hidden="true" />
                  ) : (
                    <Send size={12} aria-hidden="true" />
                  )}
                  <span>{zh ? "测试推送" : "Test Ping"}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* S52 Card 2: Email Deliverability Checkup (MX / SPF / DMARC / DKIM) */}
        <div className="sn-settings-group">
          <div className="sn-field-head">
            <h4 className="sn-settings-group-title">
              <ShieldCheck size={13} aria-hidden="true" />{" "}
              {zh
                ? "询盘邮件送达率体检 (MX / SPF / DMARC / DKIM)"
                : "Email Deliverability Checkup (MX / SPF / DMARC / DKIM)"}
            </h4>
            {delivReport && (
              <span
                className={
                  "sn-badge " +
                  (delivReport.score >= 80
                    ? "is-teal"
                    : delivReport.score >= 50
                      ? "is-amber"
                      : "is-danger")
                }
              >
                {delivReport.score} / 100
              </span>
            )}
          </div>
          <div className="sn-deploy-box">
            <div className="sn-deliv-bar">
              <input
                className="sn-input"
                disabled={checkingDeliv}
                value={checkDomain}
                onChange={(e) => setCheckDomain(e.target.value)}
                placeholder={
                  zh
                    ? "输入企业邮箱域名，如 yourcompany.com（留空自动读取站点域名）"
                    : "Enter sender domain, e.g. yourcompany.com"
                }
              />
              <input
                className="sn-input sn-deliv-sel"
                disabled={checkingDeliv}
                value={dkimSelector}
                onChange={(e) => setDkimSelector(e.target.value)}
                placeholder={zh ? "DKIM 选择器（选填）" : "DKIM selector (opt.)"}
              />
              <button
                type="button"
                className="sn-btn is-sm is-primary"
                disabled={checkingDeliv || role === "viewer"}
                onClick={() => void handleCheckDeliverability()}
              >
                {checkingDeliv ? (
                  <Loader2 size={12} className="sp-spin" aria-hidden="true" />
                ) : (
                  <ShieldCheck size={12} aria-hidden="true" />
                )}
                <span>{zh ? "一键体检" : "Run Check"}</span>
              </button>
            </div>

            {delivReport && Array.isArray(delivReport.checks) && (
              <div className="sn-deliv-grid">
                {delivReport.checks.map((c: Row) => (
                  <div key={c.kind} className="sn-deliv-item">
                    <div className="sn-deliv-item-head">
                      <span
                        className={
                          "sn-check-icon " +
                          (c.status === "pass" ? "is-ok" : "is-warn")
                        }
                      >
                        {c.status === "pass" ? (
                          <Check size={11} />
                        ) : (
                          <AlertTriangle size={11} />
                        )}
                      </span>
                      <strong>{String(c.kind).toUpperCase()}</strong>
                      <span
                        className={
                          "sn-badge " +
                          (c.status === "pass"
                            ? "is-teal"
                            : c.status === "warn"
                              ? "is-amber"
                              : "is-danger")
                        }
                      >
                        {c.status === "pass"
                          ? zh
                            ? "正常"
                            : "Pass"
                          : c.status === "warn"
                            ? zh
                              ? "建议加固"
                              : "Warn"
                            : zh
                              ? "缺失"
                              : "Missing"}
                      </span>
                    </div>
                    {Array.isArray(c.found) && c.found.length > 0 && (
                      <code className="sn-dns-code" title={c.found[0]}>
                        {c.found[0]}
                      </code>
                    )}
                    {c.recommendedRecord && (
                      <div className="sn-deliv-fix">
                        <small>
                          {zh ? "建议添加" : "Recommended"}{" "}
                          {c.recommendedRecord.type} ({c.recommendedRecord.host}):
                        </small>
                        <div className="sn-deliv-fix-row">
                          <code
                            className="sn-dns-code is-val"
                            title={c.recommendedRecord.value}
                          >
                            {c.recommendedRecord.value}
                          </code>
                          <button
                            type="button"
                            className="sn-btn is-sm"
                            onClick={() => copyTxt(c.recommendedRecord.value)}
                          >
                            {copiedRec === c.recommendedRecord.value ? (
                              <Check size={11} aria-hidden="true" />
                            ) : (
                              <Copy size={11} aria-hidden="true" />
                            )}
                            <span>
                              {copiedRec === c.recommendedRecord.value
                                ? zh
                                  ? "已复制"
                                  : "Copied"
                                : zh
                                  ? "复制"
                                  : "Copy"}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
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
