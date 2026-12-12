import type { Snapshot, SnapshotPage } from "./static-template.service";
import { getStorefrontCopy } from "./storefront-i18n.service";

const e = (v: unknown) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

/** S36: heading the inquiry section renders for this page (page, home, default). */
export function inquiryHeadingText(s: Snapshot, p?: SnapshotPage | null): string {
  const home = s.pages.find((v) => v.type === "home");
  return (
    p?.presentation?.inquiryHeading ??
    home?.presentation?.inquiryHeading ??
    getStorefrontCopy(s.site.language).inquiryHeading
  );
}
export function renderInquiry(s: Snapshot, p: SnapshotPage, { compact = false }: { compact?: boolean } = {}) {
  const copy = getStorefrontCopy(s.site.language);
  const c = s.inquiry ?? {},
    products = s.pages.filter((v) => v.type === "product" && v.productId),
    endpoint = c.publicId ? c.gatewayUrl + "/sites/" + c.publicId : "";
  // S33: business-specific inquiry copy from the page, else the homepage, else defaults.
  const home = s.pages.find((v) => v.type === "home");
  const pick = (k: "inquiryHeading" | "inquiryLead") =>
    p?.presentation?.[k] ?? home?.presentation?.[k];
  const lead = pick("inquiryLead");
  return (
    '<section class="section" id="inquiry"><div class="inquiry"><h2>' +
    e(inquiryHeadingText(s, p)) +
    "</h2><p>" +
    e(
      lead ?? (c.enabled ? copy.inquiryEnabledLead : copy.inquiryPreviewLead),
    ) +
    "</p>" +
    (!c.enabled && lead ? "<p>" + e(copy.inquiryPreviewLead) + "</p>" : "") +
    (!c.enabled
      ? '<details class="inquiry-preview"><summary>' +
        e(copy.previewContactForm) +
        "</summary>"
      : "") +
    '<form data-gs-inquiry data-endpoint="' +
    e(endpoint) +
    '" data-policy-version="' +
    e(c.privacyVersion ?? "") +
    '" enctype="multipart/form-data"><div data-form-status role="status" aria-live="polite"></div><div data-form-error role="alert" tabindex="-1" hidden></div><fieldset data-inquiry-fields disabled><legend>' +
    e(copy.yourInquiry) +
    '</legend>' +
    (compact ? '<div class="fields inquiry-core"><label>' + e(copy.fieldName) +
      ' <span aria-hidden="true">*</span><input type="text" name="name" autocomplete="name" maxlength="100" required></label><label>' +
      e(copy.fieldEmail) + ' <span aria-hidden="true">*</span><input type="email" name="email" autocomplete="email" maxlength="200" required></label></div><label>' +
      e(copy.fieldMessage) + ' <span aria-hidden="true">*</span><textarea name="message" maxlength="8000" required></textarea></label>' +
      '<details class="inquiry-options"><summary>' + e(s.site.language === "zh" ? "补充采购资料（可选）" : "Add purchasing details (optional)") + '</summary>' : '') +
    '<div class="fields">' +
    (compact ? '' : '<label>' + e(copy.fieldName) +
    ' <span aria-hidden="true">*</span><input type="text" name="name" autocomplete="name" maxlength="100" required></label>') +
    '<label>' + e(copy.fieldCompany) +
    '<input type="text" name="company" autocomplete="organization" maxlength="160"></label>' +
    (compact ? '' : '<label>' + e(copy.fieldEmail) +
    ' <span aria-hidden="true">*</span><input type="email" name="email" autocomplete="email" maxlength="200" required></label>') +
    '<label>' + e(copy.fieldCountry) +
    '<input type="text" name="country" autocomplete="country-name" maxlength="80"></label><label>' +
    e(copy.fieldPhone) +
    '<input type="tel" name="phone" autocomplete="tel" maxlength="80"></label><label>' +
    e(copy.fieldQuantity) +
    '<input type="number" name="quantity" min="1" max="1000000000" step="1"></label></div><div data-quote-list aria-live="polite"></div>' +
    (products.length
      ? '<fieldset class="product-choices"><legend>' +
        e(copy.fieldProducts) +
        "</legend>" +
        products
          .map(
            (v) =>
              '<label><input type="checkbox" name="productIds" value="' +
              e(v.productId) +
              '" ' +
              (p.productId === v.productId ? "checked" : "") +
              ">" +
              e(v.title.split("|")[0].trim()) +
              "</label>",
          )
          .join("") +
        "</fieldset>"
      : "") +
    (compact ? '' : '<label>' + e(copy.fieldMessage) +
      ' <span aria-hidden="true">*</span><textarea name="message" maxlength="8000" required></textarea></label>') +
    '<label>' + e(copy.fieldAttachments) +
    '<input type="file" name="attachments" accept="image/jpeg,image/png,image/webp,application/pdf" multiple></label><p class="form-hint">' +
    e(copy.attachmentsHint) +
    '</p>' + (compact ? '</details>' : '') + '<label class="gs-honeypot" aria-hidden="true">Website<input type="text" name="website" tabindex="-1" autocomplete="off"></label><label class="consent-line"><input type="checkbox" name="privacyConsent" required>' +
    e(copy.privacyConsentPrefix) +
    '<a href="' +
    e(c.privacyPath ?? "/privacy-policy") +
    '">' +
    e(copy.privacyPolicy) +
    "</a>" +
    e(copy.privacyConsentSuffix) +
    '</label><div data-turnstile></div><p><button type="submit">' +
    e(copy.sendInquiry) +
    "</button></p></fieldset><p data-unavailable " +
    (c.enabled ? "hidden" : "") +
    ">" +
    e(copy.inquiriesDisabledNote) +
    "</p><noscript><p>" +
    e(copy.noScriptNote) +
    "</p></noscript></form>" +
    (!c.enabled ? "</details>" : "") +
    "</div></section>"
  );
}

export function renderConsent(s?: Snapshot) {
  const copy = getStorefrontCopy(s?.site?.language);
  return (
    '<section class="gs-cookie" data-cookie-panel data-cookie-site="' +
    e(s?.inquiry?.publicId ?? s?.site?.id ?? s?.site?.name ?? "default") +
    '" role="dialog" aria-labelledby="gs-cookie-title" hidden><h2 id="gs-cookie-title">' +
    e(copy.cookieTitle) +
    "</h2><p>" +
    e(copy.cookieBody) +
    '</p><div><button type="button" data-cookie-choice="necessary">' +
    e(copy.rejectOptional) +
    '</button><button type="button" data-cookie-choice="optional">' +
    e(copy.allowOptional) +
    "</button></div></section>"
  );
}

export function privacyPath(s: Snapshot) {
  return s.inquiry?.privacyPath ?? "/privacy-policy";
}

// The setting can change after a build. Keep the notice conditional and
// present in every policy, including previews with AI currently turned off.
const privacyText = {
  en: {
    description:
      "How we handle inquiry information and privacy choices on this website.",
    operator: "This website is operated by ",
    address: "Address",
    contact: "Privacy contact",
    fallbackContact:
      "Contact the operator using the contact information published on this website.",
    inquiries: "Inquiries and contact information",
    collection:
      "We collect the name, company, email, country, phone or WhatsApp number, selected products, quantity, message and attachments that you choose to submit. We also record the submitting page, referral and campaign information, device category and a first-visit time supplied by your browser. We use this information to respond to your request and manage procurement communications.",
    processing:
      "GlobalSite stores and processes inquiries as a service provider for the website operator (the data controller). Our hosting and email service providers help deliver this service.",
    spam: "If the website operator enables AI spam detection, GlobalSite automatically redacts recognizable email addresses, phone numbers and web links in your message before sending only the redacted message text to the platform AI service (a platform-managed AI sub-processor) to assess suspected spam. Contact fields and attachments are excluded. Personal details you type into the message may remain after redaction. Inquiries flagged as suspected spam are still retained.",
    crm: "If the website operator connects GlobalCRM, submitted inquiries and attachments are transferred to that CRM for follow-up. The operator controls these optional features.",
    security: "Security, retention and your choices",
    retention:
      "We use access controls, encryption and anti-abuse checks to protect submitted information. Processing locations depend on the operator and its chosen providers. Contact the operator for details. We retain information as needed to handle your request and meet applicable requirements. Contact us to request access, correction or deletion, withdraw consent or ask about retention and transfers. The operator must review the applicable legal basis and local requirements before enabling inquiries.",
    turnstile:
      "When configured, Cloudflare Turnstile checks whether a submission is legitimate. The operator must disclose relevant service providers and processing regions for its deployment.",
    cookies: "Cookies and local storage",
    storage:
      "Necessary functions and your privacy preference are available without optional tracking. Optional analytics or advertising require your consent. If you allow optional storage, we may save a first-visit timestamp in your browser. Rejecting optional storage does not prevent submitting an inquiry. You can change your choice below.",
    version: "Policy version",
  },
  zh: {
    description: "了解本网站如何处理询盘信息，以及如何管理您的隐私选择。",
    operator: "本网站的运营方为",
    address: "地址",
    contact: "隐私联系邮箱",
    fallbackContact: "您可以通过本网站公布的联系方式联系运营方。",
    inquiries: "询盘与联系信息",
    collection:
      "我们收集您主动提交的姓名、公司、邮箱、国家或地区、电话或 WhatsApp 号码、所选产品、数量、留言和附件。我们还会记录提交页面、来源与推广活动信息、设备类型，以及浏览器提供的首次访问时间。这些信息用于回复您的询盘和跟进采购沟通。",
    processing:
      "网站运营方是数据控制者。GlobalSite 受运营方委托存储和处理询盘，托管和邮件服务商协助提供服务。",
    spam: "如果网站运营方启用 AI 垃圾识别，GlobalSite 会先自动遮盖留言中可识别的邮箱、电话号码和网页链接，仅将脱敏后的留言文本交由平台 AI 服务处理，用于判断是否为垃圾询盘。我们不会发送单独填写的联系字段或附件。您在正文中自行填写的个人信息仍可能在脱敏后保留。被标记为疑似垃圾的询盘仍会保留。",
    crm: "如果网站运营方连接了 GlobalCRM，提交的询盘与附件将传送至该系统以便跟进。是否启用这些可选功能由运营方决定。",
    security: "安全、保留期限与您的选择",
    retention:
      "我们通过访问控制、加密和防滥用检查保护您提交的信息。数据处理地点取决于运营方和所选服务商，详情可联系运营方。我们会在处理您的请求和满足适用要求所需的期限内保留信息。您可以联系我们申请查阅、更正或删除信息，撤回同意，或咨询数据保留与传输事宜。运营方应在启用询盘前核对适用的法律依据和当地要求。",
    turnstile:
      "启用后，Cloudflare Turnstile 会检查提交是否有效。运营方应说明实际使用的服务商及数据处理地区。",
    cookies: "Cookie 与本地存储",
    storage:
      "必要功能和隐私偏好设置不依赖可选跟踪。可选分析或广告需要您同意后才会加载。若您允许可选存储，我们可能在浏览器中保存首次访问时间。拒绝可选存储不影响提交询盘。您可以在下方更改选择。",
    version: "政策版本",
  },
};

export function renderPrivacy(s: Snapshot) {
  const copy = getStorefrontCopy(s.site.language);
  const zh = copy.lang === "zh";
  const text = zh ? privacyText.zh : privacyText.en;
  const c = s.inquiry ?? {};
  const value = (key: string) =>
    c.policyFacts?.find((f) => f.type === key)?.value;
  const name = value("company.name");
  const address = value("company.address");
  const email = value("company.privacyEmail") ?? value("company.email");
  const canonical = new URL(privacyPath(s) + "/", s.settings.canonicalBaseUrl)
    .href;
  const label = (title: string, content: unknown) =>
    e(title) + (zh ? "：" : ": ") + e(content);
  const stop = zh ? "。" : ". ";
  const operator = [
    name ? e(text.operator) + e(name) + stop : "",
    address ? label(text.address, address) + stop : "",
    email ? label(text.contact, email) + stop : e(text.fallbackContact),
  ].join("");
  return (
    `<!DOCTYPE html><html lang="${e(copy.lang)}" dir="${e(copy.dir)}">` +
    '<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<title>${e(copy.privacyPolicy)} — ${e(s.site.name)}</title>` +
    `<meta name="description" content="${e(text.description)}"><link rel="canonical" href="${e(canonical)}">` +
    '<link rel="stylesheet" href="/assets/site.css"><script src="/assets/inquiry.js" defer></script></head>' +
    `<body><header><a class="brand" href="/">${e(s.site.name)}</a></header>` +
    `<main id="main"><h1>${e(copy.privacyPolicy)}</h1><p>${operator}</p>` +
    `<section class="section"><h2>${e(text.inquiries)}</h2><p>${e(text.collection)}</p>` +
    `<p>${e(text.processing)}</p><p>${e(text.spam)}</p><p>${e(text.crm)}</p></section>` +
    `<section class="section"><h2>${e(text.security)}</h2><p>${e(text.retention)}</p>` +
    `<p>${e(text.turnstile)}</p></section>` +
    `<section class="section"><h2>${e(text.cookies)}</h2><p>${e(text.storage)}</p>` +
    `<button type="button" data-cookie-settings>${e(copy.privacyChoices)}</button></section>` +
    `<p>${label(text.version, c.privacyVersion ?? "s6-v1")}</p></main>` +
    `<footer><a href="/">${e(copy.backToHome)}</a></footer>` +
    renderConsent(s) +
    "</body></html>"
  );
}
