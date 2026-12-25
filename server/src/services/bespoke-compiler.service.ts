import { createHash } from "node:crypto";
import { Parser } from "htmlparser2";
import { z } from "zod";
import {
  compileBespokeCss,
  compileLocalFontFacesCss,
  lightingMoodSchema,
  type CompiledBespokeCssResult,
} from "./creative-compiler.service";
import {
  bespokeBrandMarkSpecSchema,
  compileBrandIconSvg,
  compileBrandWordmarkSvg,
  compileVectorEmblemSvg,
  vectorEmblemSpecSchema,
  type BrandMarkSpec,
  type VectorEmblemSpec,
} from "./svg-logo-compiler.service";
import { getStorefrontCopy } from "./storefront-i18n.service";
import { renderConsent, renderInquiry } from "./inquiry-template.service";
import type { StaticRenderOptions } from "./canvas-render";
import type {
  Snapshot,
  SnapshotFact,
  SnapshotPage,
} from "./static-template.service";

/**
 * S66-A: Bespoke Dual-AST Security & Controlled-Slot Compiler.
 *
 * Compiles AI-authored semantic HTML + CSS + multi-section envelopes into
 * strict-CSP, zero-XSS, fact-grounded static pages while preserving
 * `data-section-id`, `data-editable`, `data-fact-ref`, and `data-gs-*` hooks.
 */

const objectId = z.string().regex(/^[a-f0-9]{24}$/);
const safeKey = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/i);

export const bespokeSectionMetaSchema = z.strictObject({
  id: safeKey,
  label: z.string().trim().min(1).max(80),
  editableKeys: z.array(z.string().trim().min(1).max(100)).max(40).default([]),
  factRefs: z
    .array(
      z.strictObject({
        factId: objectId,
        revision: z.number().int().positive(),
      }),
    )
    .max(50)
    .default([]),
});

export const bespokeDesignSystemSchema = z.strictObject({
  version: z.literal("bespoke-v1"),
  designManifesto: z.string().trim().min(8).max(2000),
  brandCss: z.string().max(24000).default(""),
  headerHtml: z.string().max(12000).default(""),
  footerHtml: z.string().max(12000).default(""),
  brandMark: bespokeBrandMarkSpecSchema.optional(),
  vectorEmblem: vectorEmblemSpecSchema.optional(),
  lightingMood: lightingMoodSchema.optional(),
  compiledHash: z.string().max(64).optional(),
});

export const bespokeSourceSchema = z.strictObject({
  version: z.literal("bespoke-v1"),
  html: z.string().trim().min(1).max(64000),
  css: z.string().max(24000).default(""),
  sections: z.array(bespokeSectionMetaSchema).max(24).default([]),
  compiledHash: z.string().max(64).optional(),
});

export type BespokeSectionMeta = z.infer<typeof bespokeSectionMetaSchema>;
export type BespokeDesignSystem = z.infer<typeof bespokeDesignSystemSchema>;
export type BespokeSource = z.infer<typeof bespokeSourceSchema>;

export type BespokeCompileError = {
  code:
    | "DISALLOWED_TAG"
    | "DISALLOWED_ATTR"
    | "INLINE_STYLE_FORBIDDEN"
    | "EXTERNAL_URL_FORBIDDEN"
    | "UNSAFE_HREF"
    | "ASSET_NOT_FOUND"
    | "FACT_NOT_CONFIRMED"
    | "SVG_INVALID"
    | "SVG_LIMIT_EXCEEDED"
    | "CSS_WARNING";
  detail: string;
};

// ── Multi-Section Source Envelope Parser (No JSON HTML/CSS Escaping Hell) ───

export type ParsedBespokeEnvelope = {
  designManifesto?: string;
  brandCss?: string;
  headerHtml?: string;
  footerHtml?: string;
  pageHtml?: string;
  pageCss?: string;
  sectionsJson?: string;
  brandMarkJson?: string;
  lightingMood?: string;
  title?: string;
  metaDescription?: string;
  rawSections: Record<string, string>;
};

const ENVELOPE_TAG_MAP: Record<string, keyof Omit<ParsedBespokeEnvelope, "rawSections">> = {
  DESIGN_MANIFESTO: "designManifesto",
  BRAND_CSS: "brandCss",
  HEADER_HTML: "headerHtml",
  FOOTER_HTML: "footerHtml",
  PAGE_HTML: "pageHtml",
  HTML: "pageHtml",
  PAGE_CSS: "pageCss",
  CSS: "pageCss",
  STYLES: "pageCss",
  SECTIONS_JSON: "sectionsJson",
  BRAND_MARK_JSON: "brandMarkJson",
  LIGHTING_MOOD: "lightingMood",
  TITLE: "title",
  META_DESCRIPTION: "metaDescription",
};

function unwrapCodeFence(value: string): string {
  const trimmed = value.replace(/\r\n?/g, "\n").trim();
  const match = trimmed.match(/^```[a-z0-9_-]*\n([\s\S]*?)\n```$/i);
  if (match) return match[1].trim();
  const leading = trimmed.match(/^```[a-z0-9_-]*\n([\s\S]*)$/i);
  if (leading) return leading[1].replace(/\n```[ \t]*$/, "").trim();
  return trimmed;
}

/**
 * Deterministically parses `<<<SECTION_NAME>>>` multi-section source envelopes.
 * Tolerates CRLF line endings, optional Markdown heading/bold/backtick wrappers
 * around markers, and inline single-line values (e.g. `<<<TITLE>>> My Title`).
 */
export function parseBespokeEnvelope(raw: string): ParsedBespokeEnvelope {
  const result: ParsedBespokeEnvelope = { rawSections: {} };
  const text = String(raw ?? "").replace(/\r\n?/g, "\n");
  const markerRe =
    /(?:^[ \t]*(?:#{1,6}[ \t]+)?[*_`]*|[*_`]*)(<<<([A-Z][A-Z0-9_]{2,32})>>>)[*_`]*[ \t]*/gm;
  const markers: Array<{ name: string; start: number; end: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = markerRe.exec(text)) !== null) {
    markers.push({
      name: match[2].toUpperCase(),
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  for (let i = 0; i < markers.length; i++) {
    const cur = markers[i];
    const nextStart = i + 1 < markers.length ? markers[i + 1].start : text.length;
    const body = unwrapCodeFence(text.slice(cur.end, nextStart));
    result.rawSections[cur.name] = body;
    const prop = ENVELOPE_TAG_MAP[cur.name];
    if (prop) result[prop] = body;
  }
  return result;
}

// ── HTML AST Allowlists & Escaping ──────────────────────────────────────────

const esc = (value: unknown): string =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

const VOID_TAGS = new Set(["img", "br", "hr"]);

const ALLOWED_HTML_TAGS = new Set([
  "section",
  "div",
  "article",
  "header",
  "footer",
  "nav",
  "main",
  "aside",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "figure",
  "figcaption",
  "img",
  "picture",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "colgroup",
  "col",
  "tr",
  "th",
  "td",
  "caption",
  "a",
  "button",
  "details",
  "summary",
  "dialog",
  "span",
  "strong",
  "em",
  "b",
  "i",
  "small",
  "sup",
  "sub",
  "abbr",
  "address",
  "hgroup",
  "br",
  "hr",
  "wbr",
  "time",
  "blockquote",
  "q",
  "cite",
  "code",
  "pre",
  "dfn",
  "data",
  "mark",
  "svg",
]);

const ALLOWED_SVG_CHILDREN = new Set([
  "g",
  "path",
  "circle",
  "rect",
  "line",
  "polyline",
  "polygon",
  "ellipse",
]);

const MAX_INLINE_SVG_PRIMITIVES = 40;

const SAFE_HTML_ATTRS = new Set([
  "id",
  "class",
  "href",
  "src",
  "alt",
  "width",
  "height",
  "loading",
  "decoding",
  "fetchpriority",
  "colspan",
  "rowspan",
  "scope",
  "open",
  "type",
  "role",
  "tabindex",
  "datetime",
  "download",
  "hidden",
  "rel",
  "target",
]);

const SAFE_SVG_ATTRS = new Set([
  "viewbox",
  "width",
  "height",
  "class",
  "role",
  "aria-label",
  "aria-hidden",
  "focusable",
  "fill",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-linecap",
  "stroke-linejoin",
  "opacity",
  "fill-opacity",
  "stroke-opacity",
  "d",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "points",
  "transform",
]);

const SAFE_SVG_COLOR_RE =
  /^(?:none|currentColor|transparent|#[0-9a-fA-F]{3,8}|var\(--[a-z][a-z0-9-]{1,40}\))$/;
const SAFE_SVG_PATH_RE = /^[MLHVCSQTAZmlhvcsqtaz0-9.,\s+-]{2,1200}$/;
const SAFE_SVG_POINTS_RE = /^[0-9.,\s+-]{3,1200}$/;
const SAFE_SVG_VIEWBOX_RE =
  /^-?\d+(?:\.\d+)?(?:\s+-?\d+(?:\.\d+)?){3}$/;
const SAFE_SVG_NUM_RE = /^-?\d+(?:\.\d+)?$/;
const SAFE_SVG_DASH_RE = /^[0-9.,\s]{1,64}$/;
const SAFE_SVG_TRANSFORM_RE =
  /^(?:(?:translate|rotate|scale)\(\s*-?\d+(?:\.\d+)?(?:[\s,]+-?\d+(?:\.\d+)?){0,2}\s*\)\s*){1,4}$/;

const ASSET_URI_RE = /^asset:\/\/([a-f0-9]{24})$/i;
const FACT_SLOT_RE = /\{\{\s*fact:([a-f0-9]{24})\s*\}\}/gi;
const BRAND_MARK_SLOT_RE = /\{\{\s*brand-mark\s*\}\}/gi;
const FACT_REF_ATTR_RE = /^[a-f0-9]{24}:[1-9]\d*(?:,[a-f0-9]{24}:[1-9]\d*)*$/i;

const SAFE_EXTERNAL_LINK_HOSTS = new Set([
  "wa.me",
  "api.whatsapp.com",
  "linkedin.com",
  "www.linkedin.com",
  "youtube.com",
  "www.youtube.com",
  "youtu.be",
]);

function isSafeHref(raw: string): {
  kind: "internal" | "hash" | "asset" | "contact" | "external" | "unsafe";
  value: string;
  assetId?: string;
} {
  const v = raw.trim();
  if (!v || /^(?:javascript|vbscript|data):/i.test(v)) {
    return { kind: "unsafe", value: "" };
  }
  const asset = v.match(ASSET_URI_RE);
  if (asset) {
    return { kind: "asset", value: v, assetId: asset[1].toLowerCase() };
  }
  if (/^#[a-zA-Z0-9_-]{1,80}$/.test(v)) {
    return { kind: "hash", value: v };
  }
  if (/^\/(?!\/)(?!.*\.\.)[a-zA-Z0-9/_#.-]{0,200}$/.test(v)) {
    return { kind: "internal", value: v };
  }
  if (/^mailto:[^\s<>]{3,200}$/i.test(v) || /^tel:[+0-9()\s.-]{6,32}$/i.test(v)) {
    return { kind: "contact", value: v };
  }
  if (/^https:\/\//i.test(v) && v.length <= 300) {
    try {
      const parsed = new URL(v);
      if (
        !parsed.username &&
        !parsed.password &&
        SAFE_EXTERNAL_LINK_HOSTS.has(parsed.hostname.toLowerCase())
      ) {
        return { kind: "external", value: parsed.href };
      }
    } catch {
      return { kind: "unsafe", value: "" };
    }
  }
  return { kind: "unsafe", value: "" };
}

function formatFactValue(fact: SnapshotFact): string {
  const rawVal = fact.value;
  const valStr = Array.isArray(rawVal)
    ? rawVal.map((x) => String(x ?? "").trim()).filter(Boolean).join(", ")
    : rawVal && typeof rawVal === "object"
      ? Object.values(rawVal as Record<string, unknown>)
          .map((x) => String(x ?? "").trim())
          .filter(Boolean)
          .join(" ")
      : String(rawVal ?? "").trim();
  const unit = String(fact.unit ?? "").trim();
  if (!valStr) return "";
  if (!unit || valStr.toLowerCase().includes(unit.toLowerCase())) return valStr;
  return `${valStr} ${unit}`;
}

function parseFactRefAttr(raw: string): Array<{ factId: string; revision: number }> {
  const out: Array<{ factId: string; revision: number }> = [];
  if (!FACT_REF_ATTR_RE.test(raw.trim())) return out;
  for (const part of raw.trim().split(",")) {
    const [id, rev] = part.split(":");
    const n = Number(rev);
    if (id && Number.isInteger(n) && n > 0) {
      out.push({ factId: id.toLowerCase(), revision: n });
    }
  }
  return out;
}

// ── Lightweight Reference & Validation Segment Extractor ────────────────────

export type BespokeReferences = {
  assetIds: string[];
  pdfAssetIds: string[];
  factRefs: Array<{ factId: string; revision: number }>;
  factSlotIds: string[];
  internalPaths: string[];
  sections: BespokeSectionMeta[];
  editableKeys: string[];
};

export function extractBespokeReferences(html: string): BespokeReferences {
  const assetIds = new Set<string>();
  const pdfAssetIds = new Set<string>();
  const factRefs = new Map<string, { factId: string; revision: number }>();
  const factSlotIds = new Set<string>();
  const internalPaths = new Set<string>();
  const editableKeys = new Set<string>();
  const sectionStack: Array<{
    id: string;
    label: string;
    editableKeys: Set<string>;
    factRefs: Map<string, { factId: string; revision: number }>;
  }> = [];
  const sections = new Map<string, BespokeSectionMeta>();

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        const tag = name.toLowerCase();
        const sid = attribs["data-section-id"]?.trim();
        if (sid && /^[a-z][a-z0-9_-]{0,63}$/i.test(sid)) {
          sectionStack.push({
            id: sid,
            label: (attribs["data-section-label"] ?? sid).trim().slice(0, 80) || sid,
            editableKeys: new Set(),
            factRefs: new Map(),
          });
        }
        const editKey = attribs["data-editable"]?.trim();
        if (editKey) {
          editableKeys.add(editKey);
          if (sectionStack.length) {
            sectionStack[sectionStack.length - 1].editableKeys.add(editKey);
          }
        }
        if (attribs["data-fact-ref"]) {
          for (const ref of parseFactRefAttr(attribs["data-fact-ref"])) {
            const k = `${ref.factId}:${ref.revision}`;
            factRefs.set(k, ref);
            if (sectionStack.length) {
              sectionStack[sectionStack.length - 1].factRefs.set(k, ref);
            }
          }
        }
        if (tag === "img" && attribs.src) {
          const m = attribs.src.trim().match(ASSET_URI_RE);
          if (m) assetIds.add(m[1].toLowerCase());
        }
        if (tag === "a" && attribs.href) {
          const checked = isSafeHref(attribs.href);
          if (checked.kind === "asset" && checked.assetId) {
            assetIds.add(checked.assetId);
            pdfAssetIds.add(checked.assetId);
          } else if (checked.kind === "internal") {
            internalPaths.add(checked.value.split("#")[0]);
          }
        }
      },
      ontext(text) {
        for (const m of text.matchAll(FACT_SLOT_RE)) {
          factSlotIds.add(m[1].toLowerCase());
        }
      },
      onclosetag(name) {
        const tag = name.toLowerCase();
        if (
          sectionStack.length &&
          ["section", "div", "article", "aside", "header", "footer"].includes(tag)
        ) {
          // Pop only when section depth returns cleanly (tracked via open marker below)
        }
      },
    },
    { decodeEntities: true },
  );

  // Track exact nesting depth per section
  let depth = 0;
  const depthStack: Array<{
    depth: number;
    entry: {
      id: string;
      label: string;
      editableKeys: Set<string>;
      factRefs: Map<string, { factId: string; revision: number }>;
    };
  }> = [];

  const exactParser = new Parser(
    {
      onopentag(name, attribs) {
        const tag = name.toLowerCase();
        if (!VOID_TAGS.has(tag)) depth++;
        const sid = attribs["data-section-id"]?.trim();
        if (sid && /^[a-z][a-z0-9_-]{0,63}$/i.test(sid) && !VOID_TAGS.has(tag)) {
          depthStack.push({
            depth,
            entry: {
              id: sid,
              label: (attribs["data-section-label"] ?? sid).trim().slice(0, 80) || sid,
              editableKeys: new Set(),
              factRefs: new Map(),
            },
          });
        }
        const current = depthStack.length ? depthStack[depthStack.length - 1].entry : null;
        const editKey = attribs["data-editable"]?.trim();
        if (editKey) {
          editableKeys.add(editKey);
          current?.editableKeys.add(editKey);
        }
        if (attribs["data-fact-ref"]) {
          for (const ref of parseFactRefAttr(attribs["data-fact-ref"])) {
            const k = `${ref.factId}:${ref.revision}`;
            factRefs.set(k, ref);
            current?.factRefs.set(k, ref);
          }
        }
        if (tag === "img" && attribs.src) {
          const m = attribs.src.trim().match(ASSET_URI_RE);
          if (m) assetIds.add(m[1].toLowerCase());
        }
        if (tag === "a" && attribs.href) {
          const checked = isSafeHref(attribs.href);
          if (checked.kind === "asset" && checked.assetId) {
            assetIds.add(checked.assetId);
            pdfAssetIds.add(checked.assetId);
          } else if (checked.kind === "internal") {
            internalPaths.add(checked.value.split("#")[0]);
          }
        }
      },
      ontext(text) {
        for (const m of text.matchAll(FACT_SLOT_RE)) {
          factSlotIds.add(m[1].toLowerCase());
        }
      },
      onclosetag(name) {
        const tag = name.toLowerCase();
        if (VOID_TAGS.has(tag)) return;
        if (depthStack.length && depthStack[depthStack.length - 1].depth === depth) {
          const finished = depthStack.pop()!.entry;
          if (!sections.has(finished.id)) {
            sections.set(finished.id, {
              id: finished.id,
              label: finished.label,
              editableKeys: [...finished.editableKeys],
              factRefs: [...finished.factRefs.values()],
            });
          }
        }
        depth = Math.max(0, depth - 1);
      },
    },
    { decodeEntities: true },
  );
  void parser;
  exactParser.write(String(html ?? ""));
  exactParser.end();

  return {
    assetIds: [...assetIds],
    pdfAssetIds: [...pdfAssetIds],
    factRefs: [...factRefs.values()],
    factSlotIds: [...factSlotIds],
    internalPaths: [...internalPaths],
    sections: [...sections.values()],
    editableKeys: [...editableKeys],
  };
}

export type BespokeValidationSegment = {
  sectionId: string;
  text: string;
  refs: Array<{ factId: string; revision: number }>;
  assetIds: string[];
  internalPaths: string[];
  missingFactSlotIds: string[];
};

const BLOCK_BREAK_TAGS = new Set([
  "section",
  "article",
  "div",
  "header",
  "footer",
  "aside",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "li",
  "dd",
  "tr",
  "figcaption",
  "blockquote",
  "summary",
  "button",
]);

const CLAUSE_BREAK_TAGS = new Set(["td"]);

function pushSentenceBreak(texts: string[]): void {
  if (!texts.length) return;
  const last = texts[texts.length - 1];
  if (last === ".\n" || last === "\n") return;
  if (/[.!?]$/.test(last)) texts.push("\n");
  else texts.push(".\n");
}

/**
 * Extracts visible text segments and bound fact references from bespoke HTML for
 * `page-validation.service.ts`, preserving block-level sentence boundaries (so
 * sibling KPI cards, table rows, and headings never merge into one run-on sentence)
 * while exempting purely typographic step numbers inside elements marked with
 * `data-gs-decorative-index` (e.g. "01", "02", "03").
 */
export function extractBespokeValidationSegments(
  html: string,
  factMap: ReadonlyMap<string, { revision: number; value?: unknown; unit?: unknown }>,
): BespokeValidationSegment[] {
  const map = new Map<
    string,
    {
      texts: string[];
      refs: Map<string, { factId: string; revision: number }>;
      assetIds: Set<string>;
      internalPaths: Set<string>;
      missingFactSlotIds: Set<string>;
    }
  >();
  const ensureSeg = (id: string) => {
    let seg = map.get(id);
    if (!seg) {
      seg = {
        texts: [],
        refs: new Map(),
        assetIds: new Set(),
        internalPaths: new Set(),
        missingFactSlotIds: new Set(),
      };
      map.set(id, seg);
    }
    return seg;
  };

  let depth = 0;
  const sectionStack: Array<{ depth: number; id: string }> = [];
  let decorativeDepth: number | null = null;
  let skipSubtreeDepth: number | null = null;

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        const tag = name.toLowerCase();
        const isVoid = VOID_TAGS.has(tag);
        if (!isVoid) depth++;
        if (skipSubtreeDepth !== null) return;
        if (!ALLOWED_HTML_TAGS.has(tag) && !ALLOWED_SVG_CHILDREN.has(tag)) {
          if (!isVoid) skipSubtreeDepth = depth;
          return;
        }
        if (tag === "svg") {
          if (!isVoid) skipSubtreeDepth = depth;
          return;
        }
        if (
          decorativeDepth === null &&
          (attribs["data-gs-decorative-index"] !== undefined ||
            attribs["data-gs-pin"] !== undefined) &&
          !isVoid
        ) {
          decorativeDepth = depth;
        }
        const sid = attribs["data-section-id"]?.trim();
        if (sid && /^[a-z][a-z0-9_-]{0,63}$/i.test(sid) && !isVoid) {
          sectionStack.push({ depth, id: sid });
        }
        const seg = ensureSeg(
          sectionStack.length ? sectionStack[sectionStack.length - 1].id : "page",
        );
        if (attribs["data-fact-ref"]) {
          for (const ref of parseFactRefAttr(attribs["data-fact-ref"])) {
            seg.refs.set(`${ref.factId}:${ref.revision}`, ref);
          }
        }
        if (tag === "img") {
          if (attribs.alt?.trim()) {
            seg.texts.push(attribs.alt.trim());
            pushSentenceBreak(seg.texts);
          }
          const m = attribs.src?.trim().match(ASSET_URI_RE);
          if (m) seg.assetIds.add(m[1].toLowerCase());
        }
        if (tag === "a" && attribs.href) {
          const checked = isSafeHref(attribs.href);
          if (checked.kind === "asset" && checked.assetId) {
            seg.assetIds.add(checked.assetId);
          } else if (checked.kind === "internal") {
            seg.internalPaths.add(checked.value.split("#")[0]);
          }
        }
      },
      ontext(raw) {
        if (skipSubtreeDepth !== null || decorativeDepth !== null) return;
        const seg = ensureSeg(
          sectionStack.length ? sectionStack[sectionStack.length - 1].id : "page",
        );
        const expanded = raw.replace(FACT_SLOT_RE, (_m, idRaw: string) => {
          const id = idRaw.toLowerCase();
          const f = factMap.get(id);
          if (!f) {
            seg.missingFactSlotIds.add(id);
            return "";
          }
          seg.refs.set(`${id}:${f.revision}`, { factId: id, revision: f.revision });
          return formatFactValue({ type: "", value: f.value, unit: f.unit });
        });
        const clean = expanded.replace(/\s+/g, " ").trim();
        // Pure zero-padded editorial step markers ("01".."09") as standalone text nodes are layout indices, never commercial claims.
        if (clean && !/^0[1-9]$/.test(clean)) seg.texts.push(clean);
      },
      onclosetag(name) {
        const tag = name.toLowerCase();
        if (VOID_TAGS.has(tag)) return;
        if (skipSubtreeDepth === null && decorativeDepth === null) {
          const seg = ensureSeg(
            sectionStack.length ? sectionStack[sectionStack.length - 1].id : "page",
          );
          if (BLOCK_BREAK_TAGS.has(tag)) {
            pushSentenceBreak(seg.texts);
          } else if (CLAUSE_BREAK_TAGS.has(tag)) {
            if (
              seg.texts.length &&
              seg.texts[seg.texts.length - 1] !== "\n" &&
              seg.texts[seg.texts.length - 1] !== ".\n"
            ) {
              seg.texts.push("\n");
            }
          }
        }
        if (skipSubtreeDepth === depth) skipSubtreeDepth = null;
        if (decorativeDepth === depth) decorativeDepth = null;
        if (sectionStack.length && sectionStack[sectionStack.length - 1].depth === depth) {
          sectionStack.pop();
        }
        depth = Math.max(0, depth - 1);
      },
    },
    { decodeEntities: true },
  );
  parser.write(String(html ?? ""));
  parser.end();

  return [...map.entries()].map(([sectionId, s]) => ({
    sectionId,
    text: s.texts
      .join(" ")
      .replace(/\s*\.\n\s*/g, ".\n")
      .replace(/[ \t]*\n[ \t]*/g, "\n")
      .replace(/\n{2,}/g, "\n")
      .trim(),
    refs: [...s.refs.values()],
    assetIds: [...s.assetIds],
    internalPaths: [...s.internalPaths],
    missingFactSlotIds: [...s.missingFactSlotIds],
  }));
}

// ── Strict HTML AST Sanitizer & Controlled-Slot Compiler ────────────────────

type CompileFragmentContext = {
  snapshot: Snapshot;
  page: SnapshotPage;
  brandMark?: BrandMarkSpec | null;
  vectorEmblem?: VectorEmblemSpec | null;
  inquiryHtml?: string;
  conceptCaptionLabel: string;
};

export type CompiledFragmentResult = {
  html: string;
  errors: BespokeCompileError[];
  usedAssetIds: string[];
  usedFactRefs: Array<{ factId: string; revision: number }>;
  hasInquiryMount: boolean;
  hasConceptImage: boolean;
};

function sanitizeSvgAttr(
  attr: string,
  val: string,
  tag: string,
): string | null {
  const k = attr.toLowerCase();
  if (!SAFE_SVG_ATTRS.has(k)) return null;
  const v = val.trim();
  if (!v || /url\s*\(|javascript:|data:|expression\s*\(|<|>/i.test(v)) {
    return null;
  }
  switch (k) {
    case "viewbox":
      return SAFE_SVG_VIEWBOX_RE.test(v) ? `viewBox="${esc(v)}"` : null;
    case "d":
      return tag === "path" && SAFE_SVG_PATH_RE.test(v) ? `d="${esc(v)}"` : null;
    case "points":
      return (tag === "polygon" || tag === "polyline") && SAFE_SVG_POINTS_RE.test(v)
        ? `points="${esc(v)}"`
        : null;
    case "fill":
    case "stroke":
      return SAFE_SVG_COLOR_RE.test(v) ? `${k}="${esc(v)}"` : null;
    case "stroke-dasharray":
      return SAFE_SVG_DASH_RE.test(v) ? `${k}="${esc(v)}"` : null;
    case "stroke-linecap":
      return /^(?:butt|round|square)$/.test(v) ? `${k}="${v}"` : null;
    case "stroke-linejoin":
      return /^(?:miter|round|bevel)$/.test(v) ? `${k}="${v}"` : null;
    case "opacity":
    case "fill-opacity":
    case "stroke-opacity": {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 && n <= 1 ? `${k}="${n}"` : null;
    }
    case "stroke-width": {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 && n <= 24 ? `${k}="${n}"` : null;
    }
    case "transform":
      return SAFE_SVG_TRANSFORM_RE.test(v) ? `transform="${esc(v)}"` : null;
    case "width":
    case "height":
    case "cx":
    case "cy":
    case "r":
    case "rx":
    case "ry":
    case "x":
    case "y":
    case "x1":
    case "y1":
    case "x2":
    case "y2":
      return SAFE_SVG_NUM_RE.test(v) ? `${k}="${esc(v)}"` : null;
    case "aria-hidden":
    case "focusable":
      return v === "true" || v === "false" ? `${k}="${v}"` : null;
    case "role":
      return v === "img" || v === "presentation" ? `role="${v}"` : null;
    case "aria-label":
      return v.length <= 160 ? `aria-label="${esc(v)}"` : null;
    case "class":
      return /^[a-zA-Z0-9_\s-]{1,120}$/.test(v) ? `class="${esc(v)}"` : null;
    default:
      return null;
  }
}

export function compileBespokeHtmlFragment(
  rawHtml: string,
  ctx: CompileFragmentContext,
): CompiledFragmentResult {
  const errors: BespokeCompileError[] = [];
  const usedAssetIds = new Set<string>();
  const usedFactRefs = new Map<string, { factId: string; revision: number }>();
  let hasInquiryMount = false;
  let hasConceptImage = false;

  const factMap = new Map<string, SnapshotFact>();
  for (const f of ctx.snapshot.facts ?? []) {
    const id = String(f.id ?? f._id ?? "").toLowerCase();
    if (id) factMap.set(id, f);
  }

  // S68-A: Detect sibling brand text even when {{brand-mark}} or brand text is
  // wrapped in nested <span>/<strong>/<em> containers inside the brand <a> link.
  const hasSiblingBrandText = (() => {
    const raw = String(rawHtml ?? "");
    const anchorRe = /<a\b[^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = anchorRe.exec(raw)) !== null) {
      if (!/\{\{\s*brand-mark\s*\}\}/i.test(m[1])) continue;
      const stripped = m[1]
        .replace(/\{\{\s*brand-mark\s*\}\}/gi, "")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (stripped.length >= 2) return true;
    }
    return false;
  })();
  const renderBrandMark = (): string => {
    const logoId = ctx.snapshot.site.logoId
      ? String(ctx.snapshot.site.logoId)
      : null;
    const logoAsset = logoId ? ctx.snapshot.assets[logoId] : null;
    if (logoId && logoAsset) {
      usedAssetIds.add(logoId);
      return (
        '<img class="gs-brand-logo" src="' +
        esc(logoAsset.path) +
        '" alt="' +
        esc(ctx.snapshot.site.name) +
        '" width="' +
        esc(logoAsset.width || 160) +
        '" height="' +
        esc(logoAsset.height || 40) +
        '" decoding="async">'
      );
    }
    const vecSvg = ctx.vectorEmblem ? compileVectorEmblemSvg(ctx.vectorEmblem) : null;
    if (vecSvg) {
      if (hasSiblingBrandText) return vecSvg;
      return (
        '<span class="gs-brand-lockup">' +
        vecSvg +
        '<span class="gs-brand-name">' +
        esc(ctx.snapshot.site.name) +
        "</span></span>"
      );
    }
    if (hasSiblingBrandText) {
      return compileBrandIconSvg(ctx.brandMark ?? null, { expanded: true });
    }
    return compileBrandWordmarkSvg(ctx.snapshot.site.name, ctx.brandMark ?? null, { expanded: true });
  };

  const out: string[] = [];
  const emittedIds = new Set<string>();
  let depth = 0;
  let dropSubtreeDepth: number | null = null;
  let inquiryMountDepth: number | null = null;
  let inSvgDepth: number | null = null;
  let svgPrimitiveCount = 0;
  let svgBuffer: string[] = [];
  let svgFailed = false;
  const openTagStack: Array<{ depth: number; tag: string; isSvg: boolean }> = [];

  const emit = (chunk: string) => {
    if (inSvgDepth !== null) svgBuffer.push(chunk);
    else out.push(chunk);
  };

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        const tag = name.toLowerCase();
        const isVoid = VOID_TAGS.has(tag);
        if (!isVoid) depth++;

        if (dropSubtreeDepth !== null || inquiryMountDepth !== null) return;

        // Inside an inline <svg>
        if (inSvgDepth !== null) {
          if (tag === "title" || tag === "desc" || tag === "defs") {
            dropSubtreeDepth = depth;
            return;
          }
          if (!ALLOWED_SVG_CHILDREN.has(tag)) {
            svgFailed = true;
            errors.push({ code: "SVG_INVALID", detail: `Disallowed SVG tag <${tag}>` });
            if (!isVoid) dropSubtreeDepth = depth;
            return;
          }
          if (tag !== "g") {
            svgPrimitiveCount++;
            if (svgPrimitiveCount > MAX_INLINE_SVG_PRIMITIVES) {
              svgFailed = true;
              errors.push({
                code: "SVG_LIMIT_EXCEEDED",
                detail: `Inline SVG exceeded ${MAX_INLINE_SVG_PRIMITIVES} primitives`,
              });
              if (!isVoid) dropSubtreeDepth = depth;
              return;
            }
          }
          const safeAttrs: string[] = [];
          for (const [k, v] of Object.entries(attribs)) {
            if (/^on/i.test(k) || k.toLowerCase() === "style") {
              svgFailed = true;
              errors.push({
                code: k.toLowerCase() === "style" ? "INLINE_STYLE_FORBIDDEN" : "DISALLOWED_ATTR",
                detail: `Disallowed SVG attribute ${k}`,
              });
              continue;
            }
            const clean = sanitizeSvgAttr(k, v, tag);
            if (!clean) {
              svgFailed = true;
              errors.push({ code: "SVG_INVALID", detail: `Invalid SVG attribute ${k} on <${tag}>` });
            } else {
              safeAttrs.push(clean);
            }
          }
          emit(`<${tag}${safeAttrs.length ? " " + safeAttrs.join(" ") : ""}>`);
          openTagStack.push({ depth, tag, isSvg: true });
          return;
        }

        // Standard HTML tag validation
        if (!ALLOWED_HTML_TAGS.has(tag)) {
          errors.push({ code: "DISALLOWED_TAG", detail: `Disallowed tag <${tag}>` });
          if (!isVoid) dropSubtreeDepth = depth;
          return;
        }

        // Entering inline <svg>
        if (tag === "svg") {
          inSvgDepth = depth;
          svgPrimitiveCount = 0;
          svgBuffer = [];
          svgFailed = false;
          const safeAttrs: string[] = ['xmlns="http://www.w3.org/2000/svg"'];
          let hasViewBox = false;
          for (const [k, v] of Object.entries(attribs)) {
            if (k.toLowerCase() === "xmlns") continue;
            if (/^on/i.test(k) || k.toLowerCase() === "style") {
              svgFailed = true;
              errors.push({
                code: k.toLowerCase() === "style" ? "INLINE_STYLE_FORBIDDEN" : "DISALLOWED_ATTR",
                detail: `Disallowed SVG attribute ${k}`,
              });
              continue;
            }
            const clean = sanitizeSvgAttr(k, v, "svg");
            if (!clean) {
              svgFailed = true;
              errors.push({ code: "SVG_INVALID", detail: `Invalid <svg> attribute ${k}` });
            } else {
              if (k.toLowerCase() === "viewbox") hasViewBox = true;
              safeAttrs.push(clean);
            }
          }
          if (!hasViewBox) {
            svgFailed = true;
            errors.push({ code: "SVG_INVALID", detail: "Inline <svg> requires valid viewBox" });
          }
          svgBuffer.push(`<svg ${safeAttrs.join(" ")}>`);
          openTagStack.push({ depth, tag: "svg", isSvg: true });
          return;
        }

        // Controlled Inquiry Mount slot: <div data-gs-inquiry-mount></div>
        if (attribs["data-gs-inquiry-mount"] !== undefined) {
          hasInquiryMount = true;
          const sid = attribs["data-section-id"]?.trim();
          const sectionAttr =
            sid && /^[a-z][a-z0-9_-]{0,63}$/i.test(sid)
              ? ` data-section-id="${esc(sid)}"`
              : "";
          const rawId = attribs.id?.trim();
          const resolvedId =
            rawId && /^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/.test(rawId)
              ? rawId
              : sid && /^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/.test(sid)
                ? sid
                : "inquiry";
          const idAttr = !emittedIds.has(resolvedId)
            ? ` id="${esc(resolvedId)}"`
            : "";
          if (idAttr) emittedIds.add(resolvedId);
          const cls =
            attribs.class && /^[a-zA-Z0-9_\s-]{1,120}$/.test(attribs.class.trim())
              ? ` ${esc(attribs.class.trim())}`
              : "";
          const rawInquiryHtml =
            ctx.inquiryHtml ?? renderInquiry(ctx.snapshot, ctx.page);
          const dedupedInquiryHtml = emittedIds.has("inquiry")
            ? rawInquiryHtml.replace(/\sid="inquiry"/, "")
            : (emittedIds.add("inquiry"), rawInquiryHtml);
          out.push(
            `<div class="gs-inquiry-shell${cls}" data-gs-inquiry-mount${sectionAttr}${idAttr}>` +
              dedupedInquiryHtml +
              "</div>",
          );
          if (!isVoid) inquiryMountDepth = depth;
          return;
        }

        const safeAttrs: string[] = [];
        let imgConcept = false;
        let skipElement = false;

        for (const [rawKey, rawVal] of Object.entries(attribs)) {
          const k = rawKey.toLowerCase();
          const v = String(rawVal ?? "");
          if (k === "style") {
            errors.push({ code: "INLINE_STYLE_FORBIDDEN", detail: `Inline style forbidden on <${tag}>` });
            continue;
          }
          if (/^on/i.test(k) || k === "srcdoc" || k === "xlink:href") {
            errors.push({ code: "DISALLOWED_ATTR", detail: `Disallowed attribute ${rawKey} on <${tag}>` });
            continue;
          }
          if (k.startsWith("aria-")) {
            if (/^aria-[a-z-]{1,32}$/.test(k) && v.length <= 240) {
              safeAttrs.push(`${k}="${esc(v)}"`);
            } else {
              errors.push({ code: "DISALLOWED_ATTR", detail: `Invalid ARIA attribute ${rawKey}` });
            }
            continue;
          }
          if (k.startsWith("data-")) {
            if (
              k === "data-section-id" ||
              k === "data-section-label" ||
              k === "data-editable" ||
              k === "data-fact-ref" ||
              k.startsWith("data-gs-")
            ) {
              if (!/^data-[a-z0-9-]{1,40}$/.test(k) || v.length > 240) {
                errors.push({ code: "DISALLOWED_ATTR", detail: `Invalid data attribute ${rawKey}` });
                continue;
              }
              if (k === "data-fact-ref") {
                for (const ref of parseFactRefAttr(v)) {
                  usedFactRefs.set(`${ref.factId}:${ref.revision}`, ref);
                }
              }
              safeAttrs.push(v === "" ? k : `${k}="${esc(v)}"`);
            } else {
              errors.push({ code: "DISALLOWED_ATTR", detail: `Disallowed data attribute ${rawKey}` });
            }
            continue;
          }
          if (!SAFE_HTML_ATTRS.has(k)) {
            errors.push({ code: "DISALLOWED_ATTR", detail: `Disallowed attribute ${rawKey} on <${tag}>` });
            continue;
          }
          if (k === "src") {
            if (tag !== "img") {
              errors.push({ code: "DISALLOWED_ATTR", detail: `src only allowed on <img>` });
              continue;
            }
            const m = v.trim().match(ASSET_URI_RE);
            if (!m) {
              errors.push({
                code: "EXTERNAL_URL_FORBIDDEN",
                detail: `Image src must use asset://<id>, got ${v.slice(0, 64)}`,
              });
              skipElement = true;
              continue;
            }
            const aid = m[1].toLowerCase();
            const asset = ctx.snapshot.assets[aid];
            if (!asset) {
              errors.push({
                code: "ASSET_NOT_FOUND",
                detail: `Asset ${aid} not found in organization snapshot`,
              });
              skipElement = true;
              continue;
            }
            usedAssetIds.add(aid);
            safeAttrs.push(`src="${esc(asset.path)}"`);
            if (asset.width && !attribs.width) safeAttrs.push(`width="${asset.width}"`);
            if (asset.height && !attribs.height) safeAttrs.push(`height="${asset.height}"`);
            if (asset.concept) {
              imgConcept = true;
              hasConceptImage = true;
              safeAttrs.push(`data-gs-concept-caption="${esc(ctx.conceptCaptionLabel)}"`);
            }
            continue;
          }
          if (k === "href") {
            if (tag !== "a") {
              errors.push({ code: "DISALLOWED_ATTR", detail: `href only allowed on <a>` });
              continue;
            }
            const checked = isSafeHref(v);
            if (checked.kind === "unsafe") {
              errors.push({
                code: "UNSAFE_HREF",
                detail: `Unsafe link href ${v.slice(0, 64)}`,
              });
              continue;
            }
            if (checked.kind === "asset" && checked.assetId) {
              const asset = ctx.snapshot.assets[checked.assetId];
              if (!asset) {
                errors.push({
                  code: "ASSET_NOT_FOUND",
                  detail: `Download asset ${checked.assetId} not found in snapshot`,
                });
                continue;
              }
              usedAssetIds.add(checked.assetId);
              safeAttrs.push(`href="${esc(asset.path)}"`);
              continue;
            }
            safeAttrs.push(`href="${esc(checked.value)}"`);
            if (checked.kind === "external") {
              safeAttrs.push('rel="noopener noreferrer"');
            }
            continue;
          }
          if (k === "type") {
            if (tag === "button" && /^(?:button|submit|reset)$/.test(v)) {
              safeAttrs.push(`type="${v}"`);
            }
            continue;
          }
          if (k === "target") {
            if (tag === "a" && v === "_blank") safeAttrs.push('target="_blank"');
            continue;
          }
          if (k === "rel") {
            if (tag === "a" && /^[a-z\s-]{1,60}$/.test(v)) safeAttrs.push(`rel="${esc(v)}"`);
            continue;
          }
          if (k === "loading" && (v === "lazy" || v === "eager")) {
            safeAttrs.push(`loading="${v}"`);
            continue;
          }
          if (k === "decoding" && (v === "async" || v === "sync" || v === "auto")) {
            safeAttrs.push(`decoding="${v}"`);
            continue;
          }
          if (k === "fetchpriority") {
            if (tag === "img" && (v === "high" || v === "low" || v === "auto")) {
              safeAttrs.push(`fetchpriority="${v}"`);
            }
            continue;
          }
          if (k === "open" || k === "hidden" || k === "download") {
            safeAttrs.push(k);
            continue;
          }
          if (k === "class") {
            if (/^[a-zA-Z0-9_\s-]{1,200}$/.test(v.trim())) {
              safeAttrs.push(`class="${esc(v.trim())}"`);
            }
            continue;
          }
          if (k === "id") {
            const cleanId = v.trim();
            if (/^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/.test(cleanId)) {
              emittedIds.add(cleanId);
              safeAttrs.push(`id="${esc(cleanId)}"`);
            }
            continue;
          }
          if (v.length <= 240) {
            safeAttrs.push(`${k}="${esc(v)}"`);
          }
        }

        if (skipElement) {
          if (!isVoid) dropSubtreeDepth = depth;
          return;
        }
        if (tag === "img" && !attribs.src) {
          errors.push({ code: "ASSET_NOT_FOUND", detail: "<img> missing asset:// src" });
          return;
        }
        if (!attribs.id && attribs["data-section-id"]) {
          const sid = attribs["data-section-id"].trim();
          if (/^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/.test(sid) && !emittedIds.has(sid)) {
            emittedIds.add(sid);
            safeAttrs.push(`id="${esc(sid)}"`);
          }
        }
        if (tag === "button" && !attribs.type) safeAttrs.push('type="button"');
        if (tag === "img" && !attribs.decoding) safeAttrs.push('decoding="async"');

        out.push(`<${tag}${safeAttrs.length ? " " + safeAttrs.join(" ") : ""}>`);
        if (imgConcept) {
          out.push(
            `<span class="gs-concept-caption" aria-label="${esc(ctx.conceptCaptionLabel)}">${esc(ctx.conceptCaptionLabel)}</span>`,
          );
        }
        if (!isVoid) {
          openTagStack.push({ depth, tag, isSvg: false });
        }
      },
      ontext(text) {
        if (dropSubtreeDepth !== null || inquiryMountDepth !== null) return;
        if (inSvgDepth !== null) {
          // Pure geometric SVGs do not accept raw text nodes
          if (text.trim()) {
            svgFailed = true;
            errors.push({ code: "SVG_INVALID", detail: "Text nodes forbidden inside inline SVG" });
          }
          return;
        }
        // Replace controlled slots {{brand-mark}} and {{fact:<id>}} safely
        let cursor = 0;
        const combinedRe = /\{\{\s*(?:brand-mark|fact:([a-f0-9]{24}))\s*\}\}/gi;
        let match: RegExpExecArray | null;
        while ((match = combinedRe.exec(text)) !== null) {
          if (match.index > cursor) {
            out.push(esc(text.slice(cursor, match.index)));
          }
          const factId = match[1]?.toLowerCase();
          if (factId) {
            const fact = factMap.get(factId);
            if (!fact) {
              errors.push({
                code: "FACT_NOT_CONFIRMED",
                detail: `Fact slot {{fact:${factId}}} is missing or unconfirmed`,
              });
            } else {
              const rev = Number(fact.revision ?? 1);
              usedFactRefs.set(`${factId}:${rev}`, { factId, revision: rev });
              const formatted = formatFactValue(fact);
              out.push(
                `<span class="gs-fact-val" data-fact-ref="${esc(factId)}:${rev}">${esc(formatted)}</span>`,
              );
              const unit = String(fact.unit ?? "").trim();
              if (unit && formatted.toLowerCase().endsWith(unit.toLowerCase())) {
                const after = text.slice(match.index + match[0].length);
                const dupRe = new RegExp(
                  `^\\s+${unit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=[\\s.,;:!?)]|$)`,
                  "i",
                );
                const dup = after.match(dupRe);
                if (dup) {
                  cursor = match.index + match[0].length + dup[0].length;
                  continue;
                }
              }
            }
          } else if (BRAND_MARK_SLOT_RE.test(match[0])) {
            BRAND_MARK_SLOT_RE.lastIndex = 0;
            out.push(renderBrandMark());
          }
          cursor = match.index + match[0].length;
        }
        if (cursor < text.length) {
          out.push(esc(text.slice(cursor)));
        }
      },
      onclosetag(name) {
        const tag = name.toLowerCase();
        if (VOID_TAGS.has(tag)) return;

        if (dropSubtreeDepth === depth) {
          dropSubtreeDepth = null;
          depth = Math.max(0, depth - 1);
          return;
        }
        if (dropSubtreeDepth !== null) {
          depth = Math.max(0, depth - 1);
          return;
        }
        if (inquiryMountDepth === depth) {
          inquiryMountDepth = null;
          depth = Math.max(0, depth - 1);
          return;
        }
        if (inquiryMountDepth !== null) {
          depth = Math.max(0, depth - 1);
          return;
        }

        if (openTagStack.length && openTagStack[openTagStack.length - 1].depth === depth) {
          const closed = openTagStack.pop()!;
          if (closed.isSvg && inSvgDepth === depth) {
            svgBuffer.push("</svg>");
            if (!svgFailed && svgPrimitiveCount > 0) {
              out.push(svgBuffer.join(""));
            }
            inSvgDepth = null;
            svgBuffer = [];
            svgPrimitiveCount = 0;
            svgFailed = false;
          } else {
            emit(`</${closed.tag}>`);
          }
        }
        depth = Math.max(0, depth - 1);
      },
    },
    { decodeEntities: true },
  );

  parser.write(String(rawHtml ?? ""));
  parser.end();

  return {
    html: out.join(""),
    errors,
    usedAssetIds: [...usedAssetIds],
    usedFactRefs: [...usedFactRefs.values()],
    hasInquiryMount,
    hasConceptImage,
  };
}

// ── Safe Base Reset & Full Bespoke Document Rendering ───────────────────────

const BESPOKE_BASE_RESET_CSS = [
  "*,*::before,*::after{box-sizing:border-box}",
  "html{max-width:100%;overflow-x:clip;-webkit-text-size-adjust:100%}",
  ":where(body.bespoke-site){margin:0;min-height:100dvh;max-width:100%;overflow-x:clip;hyphens:none;-webkit-hyphens:none;font-family:var(--gs-font-body,'Inter',system-ui,-apple-system,sans-serif);color:var(--gs-ink,#11161c);background:var(--gs-bg,#ffffff);line-height:1.55}",
  ":where(body.bespoke-site) img,:where(body.bespoke-site) svg{max-width:100%;height:auto}",
  ":where(body.bespoke-site) img{display:block}",
  "body.bespoke-site [hidden],body.bespoke-site dialog:not([open]){display:none!important}",
  "body.bespoke-site .gs-brand-logo{max-height:36px;width:auto;max-width:180px;object-fit:contain}",
  "body.bespoke-site .gs-brand-emblem{display:block;width:30px;height:30px;flex:none}",
  "body.bespoke-site .gs-brand-lockup{display:inline-flex;align-items:center;gap:10px;font-weight:700;letter-spacing:0.04em}",
  "body.bespoke-site .brand-wordmark{display:inline-block;height:32px;width:auto;max-width:220px;vertical-align:middle}",
  "body.bespoke-site .brand-wordmark text,body.bespoke-site .brand-wordmark tspan{fill:currentColor;font-family:var(--gs-font-display,'Plus Jakarta Sans',system-ui,sans-serif);font-size:20px;font-weight:600}",
  "body.bespoke-site .gs-concept-caption{display:block;font-size:10.5px;letter-spacing:0.08em;text-transform:uppercase;opacity:0.65;margin-top:6px;padding-inline:12px}",
  "body.bespoke-site section>.gs-concept-caption,body.bespoke-site .hero>.gs-concept-caption{position:absolute;right:14px;bottom:12px;z-index:4;margin:0;padding:3px 9px;border-radius:999px;background:rgba(11,14,17,0.48);color:rgba(255,255,255,0.78);font-size:10px;line-height:1.3;opacity:1;pointer-events:none;backdrop-filter:blur(6px)}",
  "body.bespoke-site .gs-inquiry-shell{width:100%}",
  "body.bespoke-site main>.gs-inquiry-shell{max-width:1120px;margin:0 auto;padding:clamp(32px,5vw,64px) clamp(16px,4vw,40px)}",
  "body.bespoke-site .gs-inquiry-shell .section{padding:0;margin:0;border:0;background:transparent}",
  "body.bespoke-site .gs-inquiry-shell .inquiry>h2{margin:0 0 8px;font-size:clamp(22px,2.1vw,30px);line-height:1.18;color:inherit}",
  "body.bespoke-site .gs-inquiry-shell .inquiry>p{margin:0 0 18px;font-size:14.5px;line-height:1.6;opacity:0.8}",
  "body.bespoke-site .gs-inquiry-shell details.inquiry-preview>summary{cursor:pointer;display:inline-flex;align-items:center;gap:8px;padding:11px 18px;border:1px solid color-mix(in srgb,currentColor 32%,transparent);border-radius:3px;font-size:12px;font-weight:500;letter-spacing:0.12em;text-transform:uppercase}",
  "body.bespoke-site .gs-inquiry-shell details.inquiry-preview[open]>summary{margin-bottom:18px}",
  "body.bespoke-site .gs-inquiry-shell form{display:grid;gap:14px}",
  "body.bespoke-site .gs-inquiry-shell fieldset{border:0;margin:0;padding:0;min-width:0;display:grid;gap:14px}",
  "body.bespoke-site .gs-inquiry-shell legend{padding:0;margin-bottom:6px;font-size:11px;letter-spacing:0.16em;text-transform:uppercase;opacity:0.68}",
  "body.bespoke-site .gs-inquiry-shell .fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:12px}",
  "body.bespoke-site .gs-inquiry-shell label{display:grid;gap:6px;font-size:13.5px}",
  "body.bespoke-site .gs-inquiry-shell :is(input:not([type=checkbox]):not([type=radio]):not([type=file]),textarea,select){width:100%;padding:10px 12px;border:1px solid color-mix(in srgb,currentColor 24%,transparent);border-radius:3px;font:inherit;font-size:14.5px;color:inherit;background:color-mix(in srgb,currentColor 4%,transparent)}",
  "body.bespoke-site .gs-inquiry-shell input[type=file]{font:inherit;font-size:13px;color:inherit}",
  "body.bespoke-site .gs-inquiry-shell .product-choices{display:flex;flex-wrap:wrap;gap:8px 16px;padding-top:4px}",
  "body.bespoke-site .gs-inquiry-shell :is(.product-choices label,label.consent-line){display:inline-flex;align-items:flex-start;gap:8px;font-size:13.5px;line-height:1.45;cursor:pointer}",
  "body.bespoke-site .gs-inquiry-shell input[type=checkbox]{width:16px;height:16px;margin:2px 0 0;flex:none}",
  "body.bespoke-site .gs-inquiry-shell .form-hint{margin:0;font-size:12.5px;opacity:0.68}",
  "body.bespoke-site .gs-inquiry-shell button[type=submit]{padding:12px 24px;border:1px solid color-mix(in srgb,currentColor 28%,transparent);border-radius:3px;font:inherit;font-size:12.5px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;cursor:pointer;background:var(--gs-accent,var(--gs-site-accent,#9a3412));color:var(--gs-accent-ink,var(--gs-site-accent-ink,#ffffff))}",
  "body.bespoke-site .gs-honeypot{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}",
  "body.bespoke-site .gs-cookie{position:fixed;inset:auto 16px 16px;z-index:55;max-width:520px;margin-inline:auto;padding:16px 20px;border-radius:8px;background:#11161c;color:#f8fafc;border:1px solid rgba(255,255,255,0.14);box-shadow:0 16px 40px rgba(0,0,0,0.32);font:400 13px/1.5 system-ui,-apple-system,sans-serif}",
  "body.bespoke-site .gs-cookie :is(h2,h3,strong){margin:0 0 6px;font:600 15px/1.3 system-ui,-apple-system,sans-serif;color:#f8fafc;letter-spacing:0;text-transform:none}",
  "body.bespoke-site .gs-cookie p{margin:0 0 12px;font:400 13px/1.5 system-ui,-apple-system,sans-serif;color:rgba(248,250,252,0.82)}",
  "body.bespoke-site .gs-cookie .actions{display:flex;flex-wrap:wrap;gap:8px}",
  "body.bespoke-site .gs-cookie button{padding:7px 14px;border-radius:6px;border:1px solid rgba(255,255,255,0.28);background:transparent;color:#f8fafc;cursor:pointer;font:500 12px/1.2 system-ui,-apple-system,sans-serif}",
  "body.bespoke-site[data-gs-nav-open='1']{overflow:hidden}",
  ":where(body.bespoke-site [data-gs-nav-toggle]){display:none;align-items:center;justify-content:center;gap:6px;padding:8px 12px;border:1px solid color-mix(in srgb,currentColor 28%,transparent);border-radius:3px;background:transparent;color:inherit;font:inherit;font-size:12px;letter-spacing:0.1em;text-transform:uppercase;cursor:pointer}",
  ":where(body.bespoke-site [data-gs-nav-drawer]){position:fixed;inset:0;width:100%;min-height:100dvh;z-index:65;display:flex;flex-direction:column;gap:20px;padding:24px;overflow-y:auto;background:var(--gs-bg,#11161c);color:var(--gs-ink,#f8fafc)}",
  ":where(body.bespoke-site [data-gs-nav-drawer] nav){display:flex;flex-direction:column;gap:14px}",
  ":where(body.bespoke-site [data-gs-nav-drawer] a){color:inherit;text-decoration:none;font-size:20px;padding:6px 0;border-bottom:1px solid color-mix(in srgb,currentColor 14%,transparent)}",
  ":where(body.bespoke-site [data-gs-nav-close]){align-self:flex-end;padding:8px 12px;border:1px solid color-mix(in srgb,currentColor 28%,transparent);border-radius:3px;background:transparent;color:inherit;font:inherit;cursor:pointer}",
  "@media (max-width:820px){:where(body.bespoke-site [data-gs-nav-toggle]){display:inline-flex}}",
  // S69-A: Zero-specificity (:where) kinetic motion & interactive component baselines.
  // Progressive enhancement: gated on [data-gs-js='1'] where hiding applies so scriptless previews stay 100% visible.
  ":where(body.bespoke-site [data-gs-scroll-progress]){position:fixed;top:0;left:0;right:0;height:2px;z-index:60;pointer-events:none;transform-origin:0 50%;transform:scaleX(var(--gs-scroll,0));background:var(--accent,var(--gs-site-accent,#d97706))}",
  "body.bespoke-site[data-gs-js='1'] :where([data-gs-reveal]:not(.is-visible)){opacity:0;transform:translate3d(0,26px,0);filter:blur(4px)}",
  "body.bespoke-site[data-gs-js='1'] :where([data-gs-reveal].is-visible){opacity:1;transform:none;filter:none;transition:opacity 0.78s cubic-bezier(0.16,1,0.3,1) var(--gs-delay,0ms),transform 0.84s cubic-bezier(0.16,1,0.3,1) var(--gs-delay,0ms),filter 0.72s ease var(--gs-delay,0ms)}",
  "body.bespoke-site[data-gs-js='1'] :where([data-gs-stagger]:not(.is-visible) > *){opacity:0;transform:translate3d(0,22px,0)}",
  "body.bespoke-site[data-gs-js='1'] :where([data-gs-stagger].is-visible > *){opacity:1;transform:none;transition:opacity 0.7s cubic-bezier(0.16,1,0.3,1) calc(var(--gs-i,0) * 85ms),transform 0.76s cubic-bezier(0.16,1,0.3,1) calc(var(--gs-i,0) * 85ms)}",
  ":where(body.bespoke-site [data-gs-parallax]){transform:translate3d(0,calc((var(--gs-p,0.5) - 0.5) * var(--gs-parallax-range,-54px)),0);will-change:transform}",
  ":where(body.bespoke-site [data-gs-scale-scroll]){transform:scale(calc(1 + (var(--gs-p,0) * 0.08)));will-change:transform}",
  ":where(body.bespoke-site [data-gs-spotlight]){position:relative;overflow:hidden}",
  ":where(body.bespoke-site [data-gs-spotlight])::after{content:'';position:absolute;inset:0;pointer-events:none;opacity:var(--gs-spot-on,0);transition:opacity 0.35s ease;background:radial-gradient(460px circle at var(--gs-mx,50%) var(--gs-my,50%),color-mix(in srgb,var(--accent,var(--gs-site-accent,#ffffff)) 18%,transparent),transparent 62%)}",
  ":where(body.bespoke-site [data-gs-tilt]){transform:perspective(960px) rotateX(var(--gs-rx,0deg)) rotateY(var(--gs-ry,0deg));transition:transform 0.32s cubic-bezier(0.2,0.8,0.2,1);will-change:transform}",
  ":where(body.bespoke-site [data-gs-panel].is-active),:where(body.bespoke-site [data-gs-swatch-panel].is-active){animation:gs-fade-up 0.48s cubic-bezier(0.16,1,0.3,1) both}",
  ":where(body.bespoke-site [data-gs-sticky-story] [data-gs-story-stage]),:where(body.bespoke-site [data-gs-swatch-group] [data-gs-swatch-stage]){position:relative;overflow:hidden}",
  ":where(body.bespoke-site [data-gs-story-media]:not(:first-child)),:where(body.bespoke-site [data-gs-swatch-media]:not(:first-child)){position:absolute;inset:0;width:100%;height:100%}",
  "body.bespoke-site[data-gs-js='1'] :where([data-gs-story-media]),body.bespoke-site[data-gs-js='1'] :where([data-gs-swatch-media]){opacity:0;transform:scale(1.035);pointer-events:none;transition:opacity 0.65s cubic-bezier(0.16,1,0.3,1),transform 0.85s cubic-bezier(0.16,1,0.3,1)}",
  "body.bespoke-site[data-gs-js='1'] :where([data-gs-story-media].is-active),body.bespoke-site[data-gs-js='1'] :where([data-gs-swatch-media].is-active){opacity:1;transform:scale(1);pointer-events:auto}",
  ":where(body.bespoke-site [data-gs-hotspots]){position:relative;overflow:hidden}",
  ":where(body.bespoke-site [data-gs-pin]){position:absolute;left:var(--gs-x,50%);top:var(--gs-y,50%);transform:translate(-50%,-50%);z-index:4;width:28px;height:28px;border-radius:999px;border:2px solid #ffffff;background:var(--accent,var(--gs-site-accent,#d97706));color:#ffffff;cursor:pointer;display:grid;place-items:center;font-size:12px;font-weight:700;box-shadow:0 6px 20px rgba(0,0,0,0.35);transition:transform 0.22s ease,background 0.22s ease}",
  ":where(body.bespoke-site [data-gs-pin])::after{content:'';position:absolute;inset:-6px;border-radius:999px;border:1.5px solid currentColor;opacity:0.6;animation:gs-pin-pulse 2.2s cubic-bezier(0,0,0.2,1) infinite;pointer-events:none}",
  ":where(body.bespoke-site [data-gs-pin]:hover),:where(body.bespoke-site [data-gs-pin].is-active){transform:translate(-50%,-50%) scale(1.16)}",
  ":where(body.bespoke-site [data-gs-pin-card]){transition:opacity 0.35s ease,transform 0.35s cubic-bezier(0.16,1,0.3,1)}",
  ":where(body.bespoke-site [data-gs-compare-slider]){position:relative;overflow:hidden;user-select:none;touch-action:pan-y;cursor:ew-resize}",
  ":where(body.bespoke-site [data-gs-compare-before]){position:relative;width:100%;height:100%}",
  ":where(body.bespoke-site [data-gs-compare-after]){position:absolute;inset:0;width:100%;height:100%;clip-path:inset(0 calc((1 - var(--gs-split,0.5)) * 100%) 0 0)}",
  ":where(body.bespoke-site [data-gs-compare-handle]){position:absolute;top:0;bottom:0;left:calc(var(--gs-split,0.5) * 100%);width:2px;transform:translateX(-50%);background:rgba(255,255,255,0.92);z-index:5;cursor:ew-resize;border:0;padding:0;box-shadow:0 0 18px rgba(0,0,0,0.45)}",
  ":where(body.bespoke-site [data-gs-compare-handle])::after{content:'<>';position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:42px;height:42px;border-radius:999px;display:grid;place-items:center;background:#11161c;color:#ffffff;border:1.5px solid rgba(255,255,255,0.85);font:600 12px/1 system-ui,sans-serif;letter-spacing:0.08em;box-shadow:0 8px 24px rgba(0,0,0,0.4)}",
  ":where(body.bespoke-site [data-gs-marquee]){overflow:hidden;-webkit-mask-image:linear-gradient(90deg,transparent,#000 8%,#000 92%,transparent);mask-image:linear-gradient(90deg,transparent,#000 8%,#000 92%,transparent)}",
  ":where(body.bespoke-site [data-gs-marquee-track]){display:flex;align-items:center;gap:clamp(24px,4vw,56px);width:max-content;animation:gs-marquee 30s linear infinite}",
  ":where(body.bespoke-site [data-gs-marquee]:hover [data-gs-marquee-track]){animation-play-state:paused}",
  ":where(body.bespoke-site [data-gs-rail-track]){display:flex;gap:clamp(14px,2vw,24px);overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;-webkit-overflow-scrolling:touch;cursor:grab}",
  ":where(body.bespoke-site [data-gs-rail-track])::-webkit-scrollbar{display:none}",
  ":where(body.bespoke-site [data-gs-rail-track].is-dragging){cursor:grabbing;scroll-snap-type:none;user-select:none}",
  ":where(body.bespoke-site [data-gs-rail-track] > *){scroll-snap-align:start;flex:0 0 auto}",
  "@keyframes gs-fade-up{from{opacity:0;transform:translate3d(0,14px,0)}to{opacity:1;transform:none}}",
  "@keyframes gs-pin-pulse{0%{transform:scale(0.92);opacity:0.75}100%{transform:scale(1.85);opacity:0}}",
  "@keyframes gs-marquee{from{transform:translate3d(0,0,0)}to{transform:translate3d(-50%,0,0)}}",
  "@media (prefers-reduced-motion:reduce){body.bespoke-site *{scroll-behavior:auto!important;transition-duration:0.01ms!important;animation-duration:0.01ms!important;animation-iteration-count:1!important}body.bespoke-site [data-gs-reveal],body.bespoke-site [data-gs-stagger] > *{opacity:1!important;transform:none!important;filter:none!important}body.bespoke-site [data-gs-parallax],body.bespoke-site [data-gs-scale-scroll],body.bespoke-site [data-gs-tilt]{transform:none!important}}",
].join("\n");

export type CompiledBespokePage = {
  html: string;
  brandCss: string;
  brandCssHash: string;
  pageCss: string;
  pageCssHash: string;
  errors: BespokeCompileError[];
  usedAssetIds: string[];
  usedFactRefs: Array<{ factId: string; revision: number }>;
};

export function compileBespokePage(
  snapshot: Snapshot,
  page: SnapshotPage,
  options: StaticRenderOptions & {
    structuredData?: (file: string, data: string) => void;
    brandCssHref?: string;
    pageCssHref?: string;
    includeFontFaces?: boolean;
  } = {},
): CompiledBespokePage {
  const copy = getStorefrontCopy(snapshot.site.language);
  const designSystem = snapshot.site.bespokeDesignSystem ?? null;
  const source = page.bespokeSource;
  const brandMark = designSystem?.brandMark ?? null;
  const vectorEmblem = designSystem?.vectorEmblem ?? null;
  const conceptLabel =
    copy.lang === "zh" ? "概念示意图" : "Illustrative visual";

  const inquiryHtml = renderInquiry(snapshot, page);
  const headerResult = designSystem?.headerHtml
    ? compileBespokeHtmlFragment(designSystem.headerHtml, {
        snapshot,
        page,
        brandMark,
        vectorEmblem,
        conceptCaptionLabel: conceptLabel,
      })
    : {
        html:
          '<header class="gs-default-header"><a href="/">' +
          compileBrandWordmarkSvg(snapshot.site.name, brandMark, { expanded: true }) +
          "</a></header>",
        errors: [],
        usedAssetIds: [],
        usedFactRefs: [],
        hasInquiryMount: false,
        hasConceptImage: false,
      };

  const mainResult = compileBespokeHtmlFragment(source?.html ?? "", {
    snapshot,
    page,
    brandMark,
    vectorEmblem,
    inquiryHtml,
    conceptCaptionLabel: conceptLabel,
  });

  const footerResult = designSystem?.footerHtml
    ? compileBespokeHtmlFragment(designSystem.footerHtml, {
        snapshot,
        page,
        brandMark,
        vectorEmblem,
        conceptCaptionLabel: conceptLabel,
      })
    : {
        html:
          '<footer class="gs-default-footer"><p>' +
          esc(snapshot.site.name) +
          "</p></footer>",
        errors: [],
        usedAssetIds: [],
        usedFactRefs: [],
        hasInquiryMount: false,
        hasConceptImage: false,
      };

  const brandCompiled: CompiledBespokeCssResult = compileBespokeCss(
    designSystem?.brandCss ?? "",
  );
  const pageCompiled: CompiledBespokeCssResult = compileBespokeCss(
    source?.css ?? "",
  );

  const rawBrandHex = String(snapshot.site.brandColor ?? "").trim();
  const safeBrandHex = /^#[0-9a-fA-F]{6}$/.test(rawBrandHex) ? rawBrandHex : "#11161c";
  const rC = parseInt(safeBrandHex.slice(1, 3), 16) / 255;
  const gC = parseInt(safeBrandHex.slice(3, 5), 16) / 255;
  const bC = parseInt(safeBrandHex.slice(5, 7), 16) / 255;
  const toLin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lum = 0.2126 * toLin(rC) + 0.7152 * toLin(gC) + 0.0722 * toLin(bC);
  const accentInk = lum > 0.34 ? "#11161c" : "#ffffff";
  const siteBrandVars = `:where(:root){--gs-site-accent:${safeBrandHex};--gs-site-accent-ink:${accentInk}}`;
  const fontFaces = options.includeFontFaces !== false ? compileLocalFontFacesCss() : "";
  const fullBrandCss = [fontFaces, siteBrandVars, BESPOKE_BASE_RESET_CSS, brandCompiled.css]
    .filter(Boolean)
    .join("\n");
  const brandCssHash = createHash("sha256")
    .update(fullBrandCss)
    .digest("hex")
    .slice(0, 16);

  const privateDemo = !!snapshot.site.demoOnly;
  const interactive = !privateDemo && !options.canvas && !options.preview;
  const baseUrl = snapshot.settings?.canonicalBaseUrl || "https://preview.invalid";
  const canonical = new URL(page.path || "/", baseUrl).href;

  const schemaGraph = [
    {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: page.title,
      description: page.metaDescription ?? "",
      url: canonical,
    },
  ];
  const schemaJson = JSON.stringify(schemaGraph);
  const schemaFile =
    "schema-" +
    createHash("sha256").update(schemaJson).digest("hex").slice(0, 24) +
    ".jsonld";
  if (!privateDemo) options.structuredData?.(schemaFile, schemaJson);

  const brandCssHref = options.brandCssHref ?? "/assets/bespoke-brand.css";
  const pageCssHref =
    options.pageCssHref ?? `/assets/bespoke-page-${pageCompiled.hash}.css`;
  const logoAsset = snapshot.site.logoId
    ? snapshot.assets[String(snapshot.site.logoId)]
    : null;

  const pageTypeClass = "bespoke-page-" + (page.type || "page").replace(/[^a-z0-9-]/gi, "");
  const fallbackInquiry =
    !mainResult.hasInquiryMount && page.type === "contact"
      ? `<section class="gs-inquiry-shell" id="inquiry">${inquiryHtml}</section>`
      : "";

  // Unwrap redundant outer <main>...</main> authored by the model so the final document never nests <main id="main"><main>.
  const trimmedMain = mainResult.html.trim();
  const unwrappedMain =
    /^<main\b[^>]*>[\s\S]*<\/main>$/i.test(trimmedMain) &&
    (trimmedMain.match(/<main\b/gi)?.length ?? 0) === 1
      ? trimmedMain.replace(/^<main\b[^>]*>/i, "").replace(/<\/main>$/i, "").trim()
      : mainResult.html;

  const doc =
    '<!DOCTYPE html><html lang="' +
    esc(copy.lang) +
    '" dir="' +
    esc(copy.dir) +
    '"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    (privateDemo ? '<meta name="robots" content="noindex,nofollow">' : "") +
    "<title>" +
    esc(page.title) +
    '</title><meta name="description" content="' +
    esc(page.metaDescription ?? "") +
    '"><link rel="canonical" href="' +
    esc(canonical) +
    '">' +
    (logoAsset
      ? '<link rel="icon" href="' + esc(logoAsset.path) + '">'
      : '<link rel="icon" href="/favicon.svg" type="image/svg+xml">') +
    '<link rel="stylesheet" href="' +
    esc(brandCssHref) +
    '">' +
    (pageCompiled.css
      ? '<link rel="stylesheet" href="' + esc(pageCssHref) + '">'
      : "") +
    (!privateDemo
      ? '<link rel="alternate" type="application/ld+json" href="/assets/' +
        schemaFile +
        '">'
      : "") +
    (interactive
      ? '<script src="/assets/inquiry.js" defer></script><script defer src="/assets/storefront-interact.js"></script>'
      : "") +
    '</head><body class="bespoke-site ' +
    esc(pageTypeClass) +
    '" data-i18n-add="' +
    esc(copy.addToInquiry) +
    '" data-i18n-added="' +
    esc(copy.addedToInquiry) +
    '">' +
    headerResult.html +
    '<main id="main">' +
    unwrappedMain +
    fallbackInquiry +
    "</main>" +
    footerResult.html +
    renderConsent(snapshot) +
    "</body></html>";

  const errors = [
    ...headerResult.errors,
    ...mainResult.errors,
    ...footerResult.errors,
  ];
  const usedAssetIds = [
    ...new Set([
      ...headerResult.usedAssetIds,
      ...mainResult.usedAssetIds,
      ...footerResult.usedAssetIds,
    ]),
  ];
  const factRefMap = new Map<string, { factId: string; revision: number }>();
  for (const r of [
    ...headerResult.usedFactRefs,
    ...mainResult.usedFactRefs,
    ...footerResult.usedFactRefs,
  ]) {
    factRefMap.set(`${r.factId}:${r.revision}`, r);
  }

  return {
    html: doc,
    brandCss: fullBrandCss,
    brandCssHash,
    pageCss: pageCompiled.css,
    pageCssHash: pageCompiled.hash,
    errors,
    usedAssetIds,
    usedFactRefs: [...factRefMap.values()],
  };
}
