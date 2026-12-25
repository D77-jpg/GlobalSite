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
  options?: {
    hideScrollbar?: boolean;
    creativeCssUrl?: string | null;
    interactiveScriptUrl?: string | null;
  },
) {
  let clean = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi, "");
  const safeCreativeUrl =
    options?.creativeCssUrl &&
    /^\/api\/v1\/(?:(?:pages|sites)\/[a-f0-9]{24}\/creative\.css(?:\?v=[a-f0-9]+)?|sites\/[a-f0-9]{24}\/design-proposals\/[a-f0-9]{24}\/(?:primary|alternate)\/creative\.css(?:\?(?:page=(?:home|detail)(?:&v=[a-f0-9]+)?|v=[a-f0-9]+))?|skills\/[a-z0-9-]+\/demo\.css(?:\?v=[a-f0-9]+)?)$/.test(
      options.creativeCssUrl,
    )
      ? options.creativeCssUrl
      : null;
  const safeInteractUrl =
    options?.interactiveScriptUrl &&
    /^\/api\/v1\/(?:pages|sites)\/[a-f0-9]{24}\/interact\.js$/.test(
      options.interactiveScriptUrl,
    )
      ? options.interactiveScriptUrl
      : null;
  const isBespoke = /<body\b[^>]*\bclass="[^"]*\bbespoke-site\b/.test(clean);
  if (safeInteractUrl) {
    clean = clean.replace(
      /<body\b([^>]*)>/i,
      '<body$1 data-gs-preview-play="1">',
    );
  }
  const styles = isBespoke
    ? [
        notes,
        ...(safeCreativeUrl ? [safeCreativeUrl] : []),
        ...(options?.hideScrollbar ? [previewMobile] : []),
      ]
    : [
        base,
        composition,
        precision,
        atelier,
        monolith,
        flagship,
        notes,
        storefrontPresets,
        ...(safeCreativeUrl ? [safeCreativeUrl] : []),
        ...(/<body\b[^>]*\bclass="[^"]*\bpack-(?:precision|atelier|monolith|flagship)\b/.test(clean)
          ? [packMobile]
          : []),
        ...(/<body\b[^>]*\bclass="[^"]*\bsf-site\b/.test(clean)
          ? [editorial]
          : []),
        ...(options?.hideScrollbar ? [previewMobile] : []),
      ];
  const linksHtml = styles
    .map((href) => '<link rel="stylesheet" href="' + href + '">')
    .join("");
  const scriptHtml = safeInteractUrl
    ? '<script defer src="' + safeInteractUrl + '"></script>'
    : "";
  return clean.replace("</head>", linksHtml + scriptHtml + "</head>");
}
