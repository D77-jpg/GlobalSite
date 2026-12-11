import { z } from "zod";
import {
  AuditLog,
  FactSheet,
  Product,
  PublishingSettings,
  Site,
} from "../models";
import { ensure } from "../errors";
import { store } from "./storage.service";
import { objectId } from "../validators/catalog.validator";

export const datasheetInput = z
  .object({
    siteId: objectId.optional(),
  })
  .strict();

export type DatasheetContent = {
  brandName: string;
  brandHex?: string;
  productName: string;
  sku: string;
  category: string;
  description: string;
  specs: Array<{ label: string; value: string }>;
  facts: Array<{ label: string; value: string }>;
  contactLine: string;
  websiteUrl: string;
};

function sanitizePdfText(raw: string, maxLen = 110): string {
  // Pure PDF 1.4 Type1 Helvetica uses WinAnsi/ASCII; normalize smart punctuation cleanly
  return String(raw ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[—–]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/•|·/g, "-")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, maxLen);
}

function pdfEscape(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function wrapLines(text: string, maxChars: number, maxLines: number): string[] {
  const clean = sanitizePdfText(text, maxChars * maxLines + 40);
  if (!clean) return [];
  const words = clean.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxChars) {
      cur += " " + w;
    } else {
      lines.push(cur);
      cur = w;
      if (lines.length >= maxLines) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

function hexToRgbUnit(hex?: string): [string, string, string] {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? "");
  if (!m) return ["0.08", "0.15", "0.22"];
  const r = (parseInt(m[1], 16) / 255).toFixed(3);
  const g = (parseInt(m[2], 16) / 255).toFixed(3);
  const b = (parseInt(m[3], 16) / 255).toFixed(3);
  return [r, g, b];
}

/**
 * Pure, zero-dependency, deterministic PDF 1.4 generator for B2B product
 * technical datasheets. Produces a single clean A4 page with exact xref table
 * offsets readable by every browser, macOS Preview, Adobe Reader, and pdf-parse.
 */
export function buildProductDatasheetPdf(data: DatasheetContent): Buffer {
  const [br, bg, bb] = hexToRgbUnit(data.brandHex);
  const ops: string[] = [];
  const txt = (
    x: number,
    y: number,
    size: number,
    bold: boolean,
    rgb: [number, number, number],
    value: string,
  ) => {
    const safe = pdfEscape(sanitizePdfText(value, 120));
    if (!safe) return;
    ops.push(
      `BT /${bold ? "F2" : "F1"} ${size} Tf ${rgb[0]} ${rgb[1]} ${rgb[2]} rg 1 0 0 1 ${x} ${y} Tm (${safe}) Tj ET`,
    );
  };

  // Top Brand Header Band (A4: 595 x 842 pt)
  ops.push(`${br} ${bg} ${bb} rg 0 742 595 100 re f`);
  txt(42, 804, 10, true, [0.82, 0.88, 0.96], "TECHNICAL PRODUCT DATASHEET");
  txt(42, 774, 21, true, [1, 1, 1], data.productName || "Product Specification");
  txt(
    42,
    754,
    10,
    false,
    [0.86, 0.91, 0.97],
    `${data.brandName}  |  SKU: ${data.sku || "Standard"}  |  Category: ${data.category || "Industrial"}`,
  );

  let y = 716;
  // Overview Section
  txt(42, y, 12, true, [0.09, 0.13, 0.2], "1. Product Overview");
  y -= 10;
  ops.push(`0.84 0.87 0.91 RG 0.8 w 42 ${y} m 553 ${y} l S`);
  y -= 16;
  const descLines = wrapLines(
    data.description ||
      "Engineered for commercial B2B deployment with verified manufacturing documentation.",
    86,
    5,
  );
  for (const line of descLines) {
    txt(42, y, 10, false, [0.22, 0.27, 0.34], line);
    y -= 14;
  }

  // Technical Specifications Table
  y -= 10;
  txt(42, y, 12, true, [0.09, 0.13, 0.2], "2. Technical Specifications");
  y -= 10;
  ops.push(`0.84 0.87 0.91 RG 0.8 w 42 ${y} m 553 ${y} l S`);
  y -= 20;

  const specRows = data.specs.slice(0, 14);
  if (specRows.length === 0) {
    specRows.push(
      { label: "Model / SKU", value: data.sku || "Standard" },
      { label: "Category", value: data.category || "B2B Export" },
    );
  }
  for (let i = 0; i < specRows.length; i++) {
    const row = specRows[i];
    if (i % 2 === 0) {
      ops.push(`0.95 0.96 0.98 rg 42 ${y - 5} 511 19 re f`);
    }
    txt(50, y, 9.5, true, [0.16, 0.21, 0.29], row.label.slice(0, 34));
    txt(220, y, 9.5, false, [0.12, 0.16, 0.22], row.value.slice(0, 62));
    y -= 20;
    if (y < 230) break;
  }

  // Verified Company Facts & Sourcing Assurance
  if (data.facts.length > 0 && y > 170) {
    y -= 12;
    txt(
      42,
      y,
      12,
      true,
      [0.09, 0.13, 0.2],
      "3. Verified Manufacturing & Compliance Facts",
    );
    y -= 10;
    ops.push(`0.84 0.87 0.91 RG 0.8 w 42 ${y} m 553 ${y} l S`);
    y -= 18;
    for (const f of data.facts.slice(0, 8)) {
      if (y < 95) break;
      txt(48, y, 9.5, true, [0.16, 0.21, 0.29], f.label.slice(0, 30) + ":");
      txt(210, y, 9.5, false, [0.22, 0.27, 0.34], f.value.slice(0, 65));
      y -= 16;
    }
  }

  // Footer
  ops.push(`0.84 0.87 0.91 RG 0.8 w 42 66 m 553 66 l S`);
  txt(
    42,
    48,
    9,
    true,
    [0.14, 0.19, 0.27],
    `${data.brandName}  -  Verified B2B Specification Sheet`,
  );
  txt(
    42,
    34,
    8.5,
    false,
    [0.35, 0.4, 0.48],
    [data.websiteUrl, data.contactLine].filter(Boolean).join("  |  ") ||
      "Contact sales for CAD drawings, sample availability, and volume quotation.",
  );

  const stream = ops.join("\n");
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    `6 0 obj\n<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream\nendobj\n`,
  ];

  const header = "%PDF-1.4\n";
  const parts: string[] = [header];
  const offsets: number[] = [0];
  let cursor = Buffer.byteLength(header, "latin1");
  for (const obj of objects) {
    offsets.push(cursor);
    parts.push(obj);
    cursor += Buffer.byteLength(obj, "latin1");
  }
  const xrefPos = cursor;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  parts.push(xref, trailer);
  return Buffer.from(parts.join(""), "latin1");
}

function labelFactType(t: string): string {
  const map: Record<string, string> = {
    "company.name": "Manufacturer",
    "company.location": "Location",
    "company.certifications": "Certifications",
    "company.certification": "Certification",
    "company.capacity": "Production Capacity",
    "company.leadTime": "Lead Time",
    "company.moq": "MOQ & Samples",
    "company.foundedYear": "Founded",
    "company.exportMarkets": "Export Markets",
    "company.email": "Sales Email",
  };
  return map[t] ?? t.replace(/^[^.]+\./, "");
}

export async function generateProductDatasheet(
  productId: string,
  rawInput: unknown,
  actor: string,
) {
  const input = datasheetInput.parse(rawInput ?? {});
  const product: any = await Product.findById(productId).lean();
  ensure(product, 404, "NOT_FOUND");

  const site: any = input.siteId
    ? await Site.findById(input.siteId).lean()
    : await Site.findOne({ productIds: product._id }).sort({ _id: -1 }).lean();
  const pub: any = site
    ? await PublishingSettings.findOne({ siteId: site._id }).lean()
    : null;

  const confirmedFacts: any[] = await FactSheet.find({
    status: "confirmed",
    $or: [
      { subjectType: "organization" },
      { subjectType: "product", subjectId: product._id },
    ],
  })
    .sort({ _id: -1 })
    .limit(30)
    .lean();

  const specs: Array<{ label: string; value: string }> = [];
  if (product.sku) specs.push({ label: "SKU / Model", value: String(product.sku) });
  if (product.category)
    specs.push({ label: "Category", value: String(product.category) });
  const rawSpecs = product.specs ?? product.attributes ?? {};
  if (rawSpecs && typeof rawSpecs === "object" && !Array.isArray(rawSpecs)) {
    for (const [k, v] of Object.entries(rawSpecs)) {
      if (v !== null && v !== undefined && String(v).trim()) {
        specs.push({ label: String(k), value: String(v) });
      }
    }
  } else if (Array.isArray(rawSpecs)) {
    for (const row of rawSpecs) {
      if (row?.name && row?.value)
        specs.push({ label: String(row.name), value: String(row.value) });
    }
  }
  for (const pf of confirmedFacts.filter((f) => f.subjectType === "product")) {
    specs.push({ label: labelFactType(String(pf.type)), value: String(pf.value) });
  }

  const orgFacts = confirmedFacts
    .filter(
      (f) =>
        f.subjectType === "organization" &&
        !["company.privacyEmail"].includes(String(f.type)),
    )
    .map((f) => ({
      label: labelFactType(String(f.type)),
      value: String(f.value),
    }));

  const brandName =
    site?.name ||
    orgFacts.find((f) => f.label === "Manufacturer")?.value ||
    "GlobalSite Export Manufacturer";
  const contactLine = [
    site?.brandChannels?.email ||
      confirmedFacts.find((f) => f.type === "company.email")?.value,
    site?.brandChannels?.phone,
  ]
    .filter(Boolean)
    .join("  |  ");
  const websiteUrl = pub?.canonicalBaseUrl || "";

  const pdfBuf = buildProductDatasheetPdf({
    brandName,
    brandHex: site?.brandColor,
    productName: String(product.name || "Product"),
    sku: String(product.sku || ""),
    category: String(product.category || ""),
    description: String(product.description || product.summary || ""),
    specs,
    facts: orgFacts,
    contactLine,
    websiteUrl,
  });

  const slug = String(product.sku || product.name || "product")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const fileName = `${slug || "product"}-datasheet.pdf`;

  const stored = await store(pdfBuf, "application/pdf", fileName, "document");
  await Product.updateOne(
    { _id: product._id },
    { $addToSet: { assetIds: stored._id }, $inc: { revision: 1 } },
  );
  await AuditLog.create({
    action: "product.datasheet.generated",
    actorId: actor,
    targetId: String(product._id),
  });

  return {
    assetId: String(stored._id),
    productId: String(product._id),
    fileName,
    bytes: pdfBuf.length,
    downloadUrl: `/api/v1/assets/${String(stored._id)}/download`,
  };
}
