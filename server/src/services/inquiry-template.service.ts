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

export function renderPrivacy(s: Snapshot) {
  const copy = getStorefrontCopy(s.site.language);
  const c = s.inquiry ?? {},
    facts = c.policyFacts ?? [],
    value = (key: string) => {
      const val = facts.find((f) => f.type === key)?.value;
      return val != null ? String(val) : undefined;
    };
  const name = value("company.name") ?? "the website operator",
    address = value("company.address"),
    email = value("company.privacyEmail") ?? value("company.email"),
    path = privacyPath(s),
    canonical = new URL(path + "/", s.settings.canonicalBaseUrl).href;
  return (
    '<!DOCTYPE html><html lang="' +
    e(copy.lang) +
    '" dir="' +
    e(copy.dir) +
    '"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' +
    e(copy.privacyPolicy + " — " + s.site.name) +
    '</title><meta name="description" content="How we handle inquiry information and privacy choices on this website."><link rel="canonical" href="' +
    e(canonical) +
    '"><link rel="stylesheet" href="/assets/site.css"><script src="/assets/inquiry.js" defer></script></head><body><header><a class="brand" href="/">' +
    e(s.site.name) +
    '</a></header><main id="main"><h1>' +
    e(copy.privacyPolicy) +
    "</h1><p>This website is operated by " +
    e(name) +
    "." +
    (address ? " Address: " + e(address) + "." : "") +
    (email
      ? " Privacy contact: " + e(email) + "."
      : " Contact the operator using the published contact information on this website.") +
    '</p><section class="section"><h2>Inquiries and contact information</h2><p>We collect the name, company, email, country, phone or WhatsApp number, selected products, quantity, message and attachments that you choose to submit. We also record the submitting page, referral and campaign information, device category and a first-visit time supplied by your browser. We use this information to respond to your request and manage procurement communications.</p><p>GlobalSite stores and processes inquiries as a service provider for the website operator (the data controller). Our hosting and email service providers help deliver this service. Where AI spam assessment is enabled by the operator, GlobalSite transmits only a limited, automatically redacted version of the message text (excluding contact fields, URLs, phone numbers and attachments) to its platform-managed AI sub-processor solely to assess suspected spam; messages are retained even when marked as suspected spam. If the website operator connects GlobalCRM, submitted inquiries and attachments are transferred to that CRM for follow-up. The operator controls these optional features.</p></section><section class="section"><h2>Security, retention and your choices</h2><p>We use access controls, encryption and anti-abuse checks to protect submitted information. Processing locations depend on the operator and its chosen providers; contact the operator for details. We retain information as needed to handle your request and meet applicable requirements. Contact us to request access, correction or deletion, withdraw consent or ask about retention and transfers. The operator must review the applicable legal basis and local requirements before enabling inquiries.</p><p>When configured, Cloudflare Turnstile checks whether a submission is legitimate. The operator must disclose relevant service providers and processing regions for its deployment.</p></section><section class="section"><h2>Cookies and local storage</h2><p>Necessary functions and your privacy preference are available without optional tracking. We do not load optional analytics or advertising. If you allow optional storage, we may save a first-visit timestamp in your browser. Rejecting optional storage does not prevent submitting an inquiry. Your choice can be changed using Privacy choices below.</p><button type="button" data-cookie-settings>' +
    e(copy.privacyChoices) +
    "</button></section><p>Policy version: " +
    e(c.privacyVersion ?? "s6-v1") +
    '</p></main><footer><a href="/">' +
    e(copy.backToHome) +
    "</a></footer>" +
    renderConsent(s) +
    "</body></html>"
  );
}
