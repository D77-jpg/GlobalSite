import { parseDocument } from "htmlparser2";
import { ensure } from "../errors";
import type { Files } from "./static-builder.service";
import type { SnapshotPage } from "./static-template.service";

// Rebuild a passive document from the verified artifact. No gateway fields,
// analytics, structured data, absolute links, forms or original asset URLs.
const tags = new Set(
  (
    "body header nav main section article footer aside address div span p h1 h2 h3 h4 h5 h6 " +
    "strong em small b i sup sub br hr mark a ul ol li dl dt dd figure figcaption picture img " +
    "table caption colgroup col thead tbody tfoot tr th td details summary blockquote time " +
    "svg g path line polyline polygon rect circle text tspan"
  ).split(" "),
);
const attributes = new Set(
  (
    "class dir lang alt width height loading scope colspan rowspan role aria-label aria-hidden " +
    "viewbox d x y x1 y1 x2 y2 cx cy r rx points stroke-width text-anchor"
  ).split(" "),
);
const escape = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export const displayText = (s: string) =>
  s
    .replace(/(?:https?:\/\/[^\s/]+)?\/api\/\S*/gi, "")
    .replace(/\b[0-9a-f]{24,}\b/gi, "");
const cleanPath = (url: string) => url.replace(/\/+$/, "") || "/";
type Node = ReturnType<typeof parseDocument>["children"][number];

export function reviewPage(files: Files, pages: SnapshotPage[], index: number) {
  const path = cleanPath(pages[index].path);
  const key = path === "/" ? "index.html" : path.slice(1) + "/index.html";
  const source = files[key],
    style = files["assets/site.css"];
  ensure(source && style && !path.includes(".."), 404, "NOT_FOUND");
  let remaining = 48 * 1024 * 1024;
  function embed(file: string, mime: string) {
    const data = files[file];
    ensure(data && (remaining -= data.length) >= 0, 404, "NOT_FOUND");
    return "data:" + mime + ";base64," + Buffer.from(data).toString("base64");
  }
  // Read only the builder's fixed stylesheet. Never resolve URLs from the HTML.
  const markup = Buffer.from(source).toString();
  const editorial = markup.includes('href="/assets/editorial-v2.css"')
    ? files["assets/editorial-v2.css"]
    : undefined;
  const css = (Buffer.from(style).toString() +
    (editorial ? "\n" + Buffer.from(editorial).toString() : ""))
    .replace(/url\(([^)]*)\)/gi, (_, value: string) => {
      const name = value.trim().replace(/^["']|["']$/g, "");
      if (!/^\/assets\/fonts\/[\w.-]+\.(?:woff2|ttf)$/.test(name))
        return "none";
      return (
        'url("' +
        embed(name.slice(1), name.endsWith("ttf") ? "font/ttf" : "font/woff2") +
        '")'
      );
    });
  ensure(!/@import|\/api\//i.test(css), 404, "NOT_FOUND");
  // The builder emits this one scoped override after site.css. Never forward
  // arbitrary inline styles, even when rendering a verified artifact.
  const brand = /<style>:root\{--brand:(#[0-9a-f]{6})\}<\/style>/i.exec(
    markup,
  )?.[1];
  const doc = parseDocument(markup);
  const root = doc.children.find((n) => n.type === "tag" && n.name === "html");
  ensure(root?.type === "tag", 404, "NOT_FOUND");
  const body = root.children.find((n) => n.type === "tag" && n.name === "body");
  ensure(body, 404, "NOT_FOUND");
  function render(n: Node): string {
    if (n.type === "text") return escape(displayText(n.data));
    if (n.type !== "tag" || !tags.has(n.name)) return "";
    const a = n.attribs;
    if ("hidden" in a || "data-cookie-panel" in a) return "";
    let attrs = "";
    for (const [name, value] of Object.entries(a)) {
      if (name === "open" && n.name === "details") attrs += " open";
      else if (
        attributes.has(name) ||
        (name === "id" && /^[a-z][\w-]*$/i.test(value))
      ) {
        attrs +=
          " " +
          (name === "viewbox" ? "viewBox" : name) +
          '="' +
          escape(displayText(value)) +
          '"';
      } else if (
        (name === "stroke-linecap" || name === "stroke-linejoin") && value === "round"
      ) {
        attrs += " " + name + '="round"';
      } else if (name === "letter-spacing" && /^(-0\.4|0\.6|1\.8)$/.test(value)) {
        attrs += ' letter-spacing="' + value + '"';
      } else if (
        (name === "stroke" || name === "fill") &&
        /^(?:none|currentColor|#[a-f0-9]{3,8}|var\(--brand-accent, currentColor\))$/i.test(value)
      ) {
        attrs += " " + name + '="' + value + '"';
      }
    }
    if (n.name === "img") {
      if (!/^\/assets\/[a-f0-9]{24}\.webp$/.test(a.src)) return "";
      attrs += ' src="' + embed(a.src.slice(1), "image/webp") + '"';
    }
    if (n.name === "a" && a.href) {
      const [target, anchor] = a.href.split("#");
      const destination = target
        ? pages.findIndex((p) => cleanPath(p.path) === cleanPath(target))
        : index;
      if (destination >= 0) {
        attrs += ' href="#" data-page="' + destination + '"';
        if (
          anchor &&
          displayText(anchor) === anchor &&
          /^[a-z][\w-]*$/i.test(anchor)
        )
          attrs += ' data-anchor="' + anchor + '"';
      }
    }
    const start = "<" + n.name + attrs + ">";
    return ["br", "hr", "img", "col"].includes(n.name)
      ? start
      : start + n.children.map(render).join("") + "</" + n.name + ">";
  }
  const dir = root.attribs.dir === "rtl" ? "rtl" : "ltr";
  const lang = /^[a-z-]{2,12}$/i.test(root.attribs.lang)
    ? root.attribs.lang
    : "en";
  const html =
    '<!doctype html><html lang="' +
    lang +
    '" dir="' +
    dir +
    '"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"></head>' +
    render(body) +
    "</html>";
  return { html, css: brand ? css + "\n:root{--brand:" + brand + "}" : css };
}
