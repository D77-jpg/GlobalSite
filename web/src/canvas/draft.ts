export type FactRef = { factId: string; revision: number };
export type PagePresentation = {
  navigationLabel: string;
  headline: string;
  summary: string;
  primaryActionLabel: string;
  [key: string]: unknown;
};
export type PageItem = {
  title: string;
  body: string;
  href: string | null;
  assetId: string | null;
  alt: string;
  refs: FactRef[];
};
export type PageBlock = {
  key: string;
  type: string;
  heading: string;
  body: string;
  assetId: string | null;
  alt: string;
  items?: PageItem[];
  [key: string]: unknown;
};
export type Draft = {
  title: string;
  metaDescription: string;
  presentation?: PagePresentation;
  refs: FactRef[];
  blocks: PageBlock[];
};
export type CanvasIssue = {
  code: string;
  field: string;
  blockKey: string | null;
};
export type PageRow = Draft & {
  id: string;
  siteId: string;
  nodeKey: string;
  path: string;
  type: string;
  productId: string | null;
  status: string;
  revision: number;
  hash: string;
  issues: CanvasIssue[];
};

export const canvasProductBlockKey = "s38-canvas-product-grid";
export type TextField =
  | "headline"
  | "summary"
  | "primaryActionLabel"
  | "heading"
  | "body"
  | "pitch";
type TextTarget = {
  kind: "text";
  key: string;
  field: TextField;
  limit: number;
  multiline: boolean;
  required: boolean;
  current: string;
  change: (draft: Draft, value: string) => Draft;
};
export type ImageValue = { id: string; alt: string };
type ImageTarget = {
  kind: "image";
  key: string;
  current: ImageValue;
  change: (draft: Draft, value: ImageValue) => Draft;
};
export type CanvasTarget = TextTarget | ImageTarget;

export function pageDraft(page: PageRow): Draft {
  return {
    title: page.title,
    metaDescription: page.metaDescription,
    ...(page.presentation ? { presentation: page.presentation } : {}),
    refs: page.refs,
    blocks: page.blocks,
  };
}

export function storefrontPath(path: string) {
  return path.replace(/\/+$/, "") || "/";
}

export function canvasTarget(
  key: string,
  draft: Draft,
  pages: readonly PageRow[],
): CanvasTarget | null {
  if (key === "headline" || key === "summary" || key === "primaryActionLabel") {
    const presentation = draft.presentation;
    if (!presentation) return null;
    return {
      kind: "text",
      key,
      field: key,
      limit: key === "headline" ? 100 : key === "summary" ? 240 : 32,
      required: true,
      multiline: false,
      current: presentation[key],
      change: (data, value) =>
        data.presentation
          ? { ...data, presentation: { ...data.presentation, [key]: value } }
          : data,
    };
  }
  const blockField = /^block:([a-z][a-z0-9-]{0,59}):(heading|body|image)$/.exec(
    key,
  );
  if (blockField) {
    const blockKey = blockField[1];
    const block = draft.blocks.find((candidate) => candidate.key === blockKey);
    if (!block) return null;
    if (blockField[2] === "image") {
      if (!block.assetId) return null;
      return {
        kind: "image",
        key,
        current: { id: block.assetId, alt: block.alt },
        change: (data, value) => ({
          ...data,
          blocks: data.blocks.map((b) =>
            b.key === blockKey
              ? { ...b, assetId: value.id, alt: value.alt }
              : b,
          ),
        }),
      };
    }
    const field = blockField[2] === "heading" ? "heading" : "body";
    return {
      kind: "text",
      key,
      field,
      limit: field === "body" ? 6000 : 160,
      required: true,
      multiline: field === "body",
      current: block[field],
      change: (data, value) => ({
        ...data,
        blocks: data.blocks.map((b) =>
          b.key === blockKey ? { ...b, [field]: value } : b,
        ),
      }),
    };
  }
  const card = /^product:([a-f0-9]{24}):pitch$/.exec(key);
  if (!card) return null;
  const productPath = pages.find(
    (p) => p.type === "product" && p.productId === card[1],
  )?.path;
  const block = draft.blocks.find(
    (b) => b.key === canvasProductBlockKey && b.type === "product-grid",
  );
  if (!productPath || !block?.items) return null;
  const matching = block.items.filter((item) => item.href === productPath);
  if (matching.length !== 1) return null;
  return {
    kind: "text",
    key,
    field: "pitch",
    limit: 180,
    required: true,
    multiline: false,
    current: matching[0].body,
    change: (data, value) => ({
      ...data,
      blocks: data.blocks.map((b) =>
        b.key === block.key
          ? {
              ...b,
              items: b.items?.map((item) =>
                item.href === productPath ? { ...item, body: value } : item,
              ),
            }
          : b,
      ),
    }),
  };
}

export function sameDraft(left: Draft, right: Draft): boolean {
  return left === right || JSON.stringify(left) === JSON.stringify(right);
}

export function isTargetTheSame(
  target: CanvasTarget,
  prior: CanvasTarget | null | undefined,
) {
  if (!prior || target.kind !== prior.kind) return false;
  return target.kind === "text"
    ? target.current === prior.current
    : prior.kind === "image" &&
        target.current.id === prior.current.id &&
        target.current.alt === prior.current.alt;
}
