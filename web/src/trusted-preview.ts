import base from "../../server/builder/site.css?url";
import composition from "../../server/builder/composition.css?url";
import precision from "../../server/builder/pack-precision.css?url";
import atelier from "../../server/builder/pack-atelier.css?url";
import monolith from "../../server/builder/pack-monolith.css?url";
import flagship from "../../server/builder/pack-flagship.css?url";
import editorial from "../../server/builder/editorial-v2.css?url";
import packMobile from "../../server/builder/pack-mobile.css?url";
import storefrontPresets from "../../server/builder/storefront-presets.css?url";
// S35: scoped "Illustrative" image labels and the private demo-content banner.
import notes from "../../server/builder/concept.css?url";
import previewMobile from "./ui/preview-mobile.css?url";
// Only developer-owned bundled styles; no model CSS/JS or relaxed parent CSP.
// S35/S37/S39c: pack-*.css files are fully scoped to .composed-site.pack-<name>, so
// loading them for every preview leaves pages without composition.pack unchanged.
export function trustedPreview(
  html: string,
  options?: { hideScrollbar?: boolean; creativeCssUrl?: string | null },
) {
  const clean = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi, "");
  const safeCreativeUrl =
    options?.creativeCssUrl &&
    /^\/api\/v1\/(?:(?:pages|sites)\/[a-f0-9]{24}\/creative\.css|skills\/[a-z0-9-]+\/demo\.css)(?:\?v=[a-f0-9]+)?$/.test(
      options.creativeCssUrl,
    )
      ? options.creativeCssUrl
      : null;
  return clean.replace(
    "</head>",
    '<link rel="stylesheet" href="' +
      base +
      '"><link rel="stylesheet" href="' +
      composition +
      '"><link rel="stylesheet" href="' +
      precision +
      '"><link rel="stylesheet" href="' +
      atelier +
      '"><link rel="stylesheet" href="' +
      monolith +
      '"><link rel="stylesheet" href="' +
      flagship +
      '"><link rel="stylesheet" href="' +
      notes +
      '"><link rel="stylesheet" href="' +
      storefrontPresets +
      (safeCreativeUrl
        ? '"><link rel="stylesheet" href="' + safeCreativeUrl
        : "") +
      (/<body\b[^>]*\bclass="[^"]*\bpack-(?:precision|atelier|monolith|flagship)\b/.test(clean)
        ? '"><link rel="stylesheet" href="' + packMobile
        : "") +
      (/<body\b[^>]*\bclass="[^"]*\bsf-site\b/.test(clean)
        ? '"><link rel="stylesheet" href="' + editorial
        : "") +
      (options?.hideScrollbar
        ? '"><link rel="stylesheet" href="' + previewMobile
        : "") +
      '"></head>',
  );
}
