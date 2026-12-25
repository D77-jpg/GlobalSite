import { z } from "zod";
import {
  cleanBrandName,
  escapeBrandText,
  faviconSvg,
  wordmarkSvg,
  wordmarkTextWidth,
  type BrandMarkStyle,
} from "./brand-mark.service";

const hex = /^#[0-9a-fA-F]{6}$/;
const coordinate = z.number().min(4).max(36);
const length = z.number().positive().max(32);
const paint = z.enum(["currentColor", "accent", "none"]);
const ink = {
  fill: paint.optional(),
  stroke: paint.optional(),
  strokeWidth: z.number().min(1.2).max(3.6).optional(),
};
const primitive = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("path"),
    d: z.string().regex(/^[MLHVCSQTAZmlhvcsqtaz0-9.,\s+-]{2,260}$/),
    ...ink,
  }),
  z.strictObject({
    type: z.literal("circle"),
    cx: coordinate,
    cy: coordinate,
    r: length.max(16),
    ...ink,
  }),
  z.strictObject({
    type: z.literal("rect"),
    x: coordinate,
    y: coordinate,
    width: length,
    height: length,
    rx: z.number().min(0).max(16).optional(),
    ...ink,
  }),
  z.strictObject({
    type: z.literal("line"),
    x1: coordinate,
    y1: coordinate,
    x2: coordinate,
    y2: coordinate,
    ...ink,
  }),
  z.strictObject({
    type: z.literal("polygon"),
    points: z
      .string()
      .min(11)
      .max(260)
      .regex(/^[0-9., ]+$/),
    ...ink,
  }),
]);
const bespokePrimitive = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("path"),
    d: z.string().regex(/^[MLHVCSQTAZmlhvcsqtaz0-9.,\s+-]{2,600}$/),
    ...ink,
  }),
  z.strictObject({
    type: z.literal("circle"),
    cx: coordinate,
    cy: coordinate,
    r: length.max(16),
    ...ink,
  }),
  z.strictObject({
    type: z.literal("rect"),
    x: coordinate,
    y: coordinate,
    width: length,
    height: length,
    rx: z.number().min(0).max(16).optional(),
    ...ink,
  }),
  z.strictObject({
    type: z.literal("line"),
    x1: coordinate,
    y1: coordinate,
    x2: coordinate,
    y2: coordinate,
    ...ink,
  }),
  z.strictObject({
    type: z.literal("polygon"),
    points: z
      .string()
      .min(11)
      .max(600)
      .regex(/^[0-9., ]+$/),
    ...ink,
  }),
  z.strictObject({
    type: z.literal("polyline"),
    points: z
      .string()
      .min(7)
      .max(600)
      .regex(/^[0-9., ]+$/),
    ...ink,
  }),
]);
type Primitive = z.infer<typeof bespokePrimitive>;
type Point = [number, number];
const command = /^[a-z]$/i;
const inside = (n: number, margin: number) =>
  Number.isFinite(n) && n >= 4 + margin && n <= 36 - margin;

// SVG endpoint-to-center conversion. Enclose the entire rotated ellipse,
// including any implicit radii correction, rather than sampling the arc.
function arcFits([x, y]: Point, [u, v]: Point, args: number[], margin: number) {
  let [rx, ry] = args;
  const [, , rotation, large, sweep] = args;
  if (
    rx <= 0 ||
    ry <= 0 ||
    rx > 32 ||
    ry > 32 ||
    Math.abs(rotation) > 360 ||
    (x === u && y === v)
  )
    return false;
  const a = (rotation * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  const dx = (x - u) / 2,
    dy = (y - v) / 2;
  const px = c * dx + s * dy,
    py = -s * dx + c * dy;
  const ratio = Math.hypot(px / rx, py / ry);
  if (ratio > 1) {
    rx *= ratio;
    ry *= ratio;
  }
  const k =
    (large === sweep ? -1 : 1) *
    Math.sqrt(Math.max(0, 1 / (ratio * ratio) - 1));
  const cx = (x + u) / 2 + k * ((c * rx * py) / ry + (s * ry * px) / rx);
  const cy = (y + v) / 2 + k * ((s * rx * py) / ry - (c * ry * px) / rx);
  const w = Math.hypot(c * rx, s * ry),
    h = Math.hypot(s * rx, c * ry);
  return [cx - w, cx + w, cy - h, cy + h].every((n) => inside(n, margin));
}

const arity: Record<string, number> = {
  M: 2,
  L: 2,
  H: 1,
  V: 1,
  C: 6,
  S: 4,
  Q: 4,
  T: 2,
  A: 7,
};
function safePath(d: string, margin: number, stroked: boolean) {
  // Reject malformed separators, partial commands and ambiguous compact arc flags.
  if (!/^\s*[Mm]/.test(d) || /[a-z]\s*,|,\s*(?:,|[a-z]|$)/i.test(d))
    return false;
  const tokens = d.match(/[a-z]|[+-]?(?:\d+(?:\.\d*)?|\.\d+)/gi) ?? [];
  if (tokens.join("") !== d.replace(/[,\s]/g, "")) return false;
  let pos: Point = [0, 0],
    start: Point = [0, 0],
    control: Point | undefined;
  let index = 0,
    op = "",
    previous = "",
    visible = false,
    area = false;
  let axis: Point | undefined;
  while (index < tokens.length) {
    if (command.test(tokens[index])) op = tokens[index++];
    const code = op.toUpperCase();
    if (code === "Z") {
      pos = start;
      control = undefined;
      previous = code;
      op = "";
      continue;
    }
    const count = arity[code];
    if (!count || index + count > tokens.length) return false;
    const raw = tokens.slice(index, index + count);
    index += count;
    const args = raw.map(Number);
    if (!args.every(Number.isFinite)) return false;
    const [x, y] = pos;
    const [ox, oy] = op === code ? [0, 0] : pos;
    const pair = (i: number): Point => [ox + args[i], oy + args[i + 1]];
    const end: Point =
      code === "H"
        ? [ox + args[0], y]
        : code === "V"
          ? [x, oy + args[0]]
          : pair(count - 2);
    const points: Point[] = [];
    if (code === "M") {
      start = end;
      axis = undefined;
      op = op === "M" ? "L" : "l";
    } else if (code === "A") {
      if (
        !/^[01]$/.test(raw[3]) ||
        !/^[01]$/.test(raw[4]) ||
        !arcFits(pos, end, args, margin)
      )
        return false;
      area = true;
    } else {
      // Béziers stay inside the convex hull of their endpoints and controls.
      if (
        (code === "S" && /[CS]/.test(previous)) ||
        (code === "T" && /[QT]/.test(previous))
      ) {
        if (!control) return false;
        points.push([2 * x - control[0], 2 * y - control[1]]);
      }
      for (let j = 0; j < count - 2; j += 2) points.push(pair(j));
    }
    control = points.at(-1) ?? (code === "T" ? pos : undefined);
    for (const p of [...points, end]) {
      if (!inside(p[0], margin) || !inside(p[1], margin)) return false;
      if (code !== "M" && (p[0] !== start[0] || p[1] !== start[1])) {
        visible = true;
        axis ??= p;
        if (
          (axis[0] - start[0]) * (p[1] - start[1]) !==
          (axis[1] - start[1]) * (p[0] - start[0])
        )
          area = true;
      }
    }
    previous = code;
    pos = end;
  }
  return visible && (stroked || area);
}

function paints(p: Primitive) {
  const stroke = p.stroke ?? (p.type === "line" ? "currentColor" : "none");
  const fill =
    p.type === "line"
      ? "none"
      : (p.fill ?? (stroke === "none" ? "currentColor" : "none"));
  return { stroke, fill, width: p.strokeWidth ?? 2.4 };
}
function fits(p: Primitive) {
  const { stroke, fill, width } = paints(p);
  if (stroke === "none" && fill === "none") return false;
  const margin = stroke === "none" ? 0 : width / 2;
  const valid = (...ns: number[]) => ns.every((n) => inside(n, margin));
  switch (p.type) {
    case "circle":
      return valid(p.cx - p.r, p.cy - p.r, p.cx + p.r, p.cy + p.r);
    case "rect":
      return (
        valid(p.x, p.y, p.x + p.width, p.y + p.height) &&
        (p.rx ?? 0) <= Math.min(p.width, p.height) / 2
      );
    case "line":
      return valid(p.x1, p.y1, p.x2, p.y2) && (p.x1 !== p.x2 || p.y1 !== p.y2);
    case "polygon":
    case "polyline": {
      const points = p.points.trim();
      if (/(^,|,$|, *,)/.test(points)) return false;
      const ns = points.split(/[ ,]+/).map(Number);
      if (ns.length < (p.type === "polyline" ? 4 : 6) || ns.length % 2 || !valid(...ns))
        return false;
      if (p.type === "polyline") {
        if (stroke === "none") return false;
        for (let i = 2; i < ns.length; i += 2) {
          if (ns[i] !== ns[0] || ns[i + 1] !== ns[1]) return true;
        }
        return false;
      }
      let area = 0;
      for (let i = 0; i < ns.length; i += 2)
        area +=
          ns[i] * ns[(i + 3) % ns.length] - ns[i + 1] * ns[(i + 2) % ns.length];
      return area !== 0;
    }
    case "path":
      return safePath(p.d, margin, stroke !== "none");
  }
}
export const brandMarkSpecSchema = z
  .strictObject({
    viewBox: z.literal("0 0 40 40").optional(),
    concept: z
      .string()
      .trim()
      .min(2)
      .max(120)
      .refine((v) => !/[<>]|https?:|javascript:|url\s*\(/i.test(v)),
    wordmarkCase: z.enum(["original", "upper", "title"]),
    wordmarkTracking: z.enum(["tight", "normal", "wide"]),
    accentColor: z.string().regex(hex).optional(),
    primitives: z.array(primitive).min(1).max(6),
  })
  .refine(
    (spec) =>
      spec.primitives.every(fits) &&
      spec.primitives.some((p) => {
        const { stroke, fill } = paints(p);
        return stroke === "currentColor" || fill === "currentColor";
      }),
    "Expected visible, adaptive geometry inside the safe area",
  );
export const bespokeBrandMarkSpecSchema = z
  .strictObject({
    viewBox: z.literal("0 0 40 40").optional(),
    concept: z
      .string()
      .trim()
      .min(2)
      .max(120)
      .refine((v) => !/[<>]|https?:|javascript:|url\s*\(/i.test(v)),
    wordmarkCase: z.enum(["original", "upper", "title"]),
    wordmarkTracking: z.enum(["tight", "normal", "wide"]),
    accentColor: z.string().regex(hex).optional(),
    primitives: z.array(bespokePrimitive).min(1).max(12),
  })
  .refine(
    (spec) =>
      spec.primitives.every(fits) &&
      spec.primitives.some((p) => {
        const { stroke, fill } = paints(p);
        return stroke === "currentColor" || fill === "currentColor";
      }),
    "Expected visible, adaptive geometry inside the safe area",
  );
export type BrandMarkSpec = z.infer<typeof bespokeBrandMarkSpecSchema>;

/**
 * S68-A: Strictly validated server-vectorized monochrome emblem path.
 * Only permits closed contour commands `M/L/Q/Z` and numeric coordinates inside 256x256.
 */
export const vectorEmblemSpecSchema = z.strictObject({
  viewBox: z.literal("0 0 256 256"),
  pathD: z
    .string()
    .trim()
    .min(12)
    .max(16000)
    .regex(/^[MLQZmlqz0-9.\s-]+$/),
  concept: z
    .string()
    .trim()
    .max(160)
    .refine((v) => !/[<>]|https?:|javascript:|url\s*\(/i.test(v))
    .optional(),
});
export type VectorEmblemSpec = z.infer<typeof vectorEmblemSpecSchema>;

export function compileVectorEmblemSvg(input: unknown): string | null {
  const parsed = vectorEmblemSpecSchema.safeParse(input);
  if (!parsed.success) return null;
  const d = parsed.data.pathD.replace(/\s+/g, " ").trim();
  return (
    '<svg class="brand-icon gs-brand-emblem" xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 256 256" aria-hidden="true" focusable="false">' +
    '<path d="' +
    d +
    '" fill="currentColor" fill-rule="evenodd"/>' +
    "</svg>"
  );
}

function shape(p: Primitive, accent: string) {
  const { stroke, fill, width } = paints(p);
  const color = (v: string) => (v === "accent" ? accent : v);
  let geometry: string;
  switch (p.type) {
    case "path":
      geometry = 'd="' + p.d.trim().replace(/\s+/g, " ") + '"';
      break;
    case "line":
      geometry =
        'x1="' +
        p.x1 +
        '" y1="' +
        p.y1 +
        '" x2="' +
        p.x2 +
        '" y2="' +
        p.y2 +
        '"';
      break;
    case "circle":
      geometry = 'cx="' + p.cx + '" cy="' + p.cy + '" r="' + p.r + '"';
      break;
    case "rect":
      geometry =
        'x="' +
        p.x +
        '" y="' +
        p.y +
        '" width="' +
        p.width +
        '" height="' +
        p.height +
        '" rx="' +
        (p.rx ?? 0) +
        '"';
      break;
    case "polygon":
    case "polyline":
      geometry = 'points="' + p.points.trim() + '"';
      break;
  }
  return (
    "<" +
    p.type +
    " " +
    geometry +
    ' fill="' +
    color(fill) +
    '"' +
    (stroke === "none"
      ? ""
      : ' stroke="' +
        color(stroke) +
        '" stroke-width="' +
        width +
        '" stroke-linecap="round" stroke-linejoin="round"') +
    "/>"
  );
}

export function compileBrandIconSvg(
  input: unknown,
  options: { expanded?: boolean } = {},
) {
  const parsed = (options.expanded ? bespokeBrandMarkSpecSchema : brandMarkSpecSchema).safeParse(
    input,
  );
  if (parsed.success) {
    const spec = parsed.data;
    return (
      '<svg class="brand-icon" xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 40 40" aria-hidden="true" focusable="false">' +
      spec.primitives
        .map((p) =>
          shape(p, spec.accentColor ?? "var(--brand-accent, currentColor)"),
        )
        .join("") +
      "</svg>"
    );
  }
  // S68-A: Clean Swiss architectural monolith chevron fallback (replaces legacy box-and-circle icon)
  return (
    '<svg class="brand-icon" xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 40 40" aria-hidden="true" focusable="false">' +
    '<polygon points="6,32 16,8 22,8 12,32" fill="currentColor"/>' +
    '<polygon points="20,32 30,8 34,8 24,32" fill="currentColor" opacity="0.58"/>' +
    "</svg>"
  );
}

export function compileBrandWordmarkSvg(
  siteName: string,
  input: unknown,
  options: { decorative?: boolean; style?: BrandMarkStyle; expanded?: boolean } = {},
) {
  const parsed = (options.expanded ? bespokeBrandMarkSpecSchema : brandMarkSpecSchema).safeParse(input);
  if (!parsed.success) return wordmarkSvg(siteName, options);
  const spec = parsed.data;
  const name = cleanBrandName(siteName);
  const label =
    spec.wordmarkCase === "upper"
      ? name.toUpperCase()
      : spec.wordmarkCase === "title"
        ? name.replace(/(^|\s)\p{L}/gu, (v) => v.toUpperCase())
        : name;
  const tracking = { tight: -0.4, normal: 0.6, wide: 1.8 }[
    spec.wordmarkTracking
  ];
  const width =
    48 +
    wordmarkTextWidth(label) +
    Math.ceil(Math.max(0, tracking) * [...label].length);
  const aria = options.decorative
    ? ' aria-hidden="true" focusable="false"'
    : ' role="img" aria-label="' + escapeBrandText(name) + '"';
  return (
    '<svg class="brand-wordmark" xmlns="http://www.w3.org/2000/svg" width="' +
    width +
    '" height="40" viewBox="0 0 ' +
    width +
    ' 40"' +
    aria +
    ">" +
    '<svg x="0" y="0" width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">' +
    spec.primitives
      .map((p) =>
        shape(p, spec.accentColor ?? "var(--brand-accent, currentColor)"),
      )
      .join("") +
    "</svg>" +
    '<text x="48" y="26.5" fill="currentColor"><tspan fill="currentColor" letter-spacing="' +
    tracking +
    '">' +
    escapeBrandText(label) +
    "</tspan></text></svg>"
  );
}

export function compileFaviconSvg(
  input: unknown,
  bgHex?: string,
  expanded = false,
  vectorEmblem?: unknown,
) {
  const vec = vectorEmblemSpecSchema.safeParse(vectorEmblem);
  if (vec.success) {
    const bg = bgHex && hex.test(bgHex) ? bgHex : "#101113";
    const [r, g, b] = bg
      .slice(1)
      .match(/../g)!
      .map((v) => parseInt(v, 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const fg =
      0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000000" : "#ffffff";
    const d = vec.data.pathD.replace(/\s+/g, " ").trim();
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="16" height="16" color="' +
      fg +
      '"><rect width="256" height="256" rx="36" fill="' +
      bg +
      '"/><path d="' +
      d +
      '" fill="currentColor" fill-rule="evenodd"/></svg>'
    );
  }
  const spec = (expanded ? bespokeBrandMarkSpecSchema : brandMarkSpecSchema).safeParse(input);
  if (!spec.success) return faviconSvg(bgHex);
  const bg = bgHex && hex.test(bgHex) ? bgHex : "#101113";
  const [r, g, b] = bg
    .slice(1)
    .match(/../g)!
    .map((v) => parseInt(v, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const fg =
    0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000000" : "#ffffff";
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="16" height="16" color="' +
    fg +
    '"><rect width="40" height="40" rx="6" fill="' +
    bg +
    '"/>' +
    spec.data.primitives.map((p) => shape(p, "currentColor")).join("") +
    "</svg>"
  );
}
