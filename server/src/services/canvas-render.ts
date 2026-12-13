export type StaticRenderOptions = Readonly<{ canvas?: true; preview?: true; storefront?: boolean }>;

type CanvasField =
  | "headline"
  | "summary"
  | "primaryActionLabel"
  | `block:${string}:${"heading" | "body" | "image"}`
  | `product:${string}:pitch`;

// Page field names are fixed. Block keys and product IDs must match their
// existing system grammars even if a caller supplies an older snapshot.
const fieldPattern =
  /^(?:headline|summary|primaryActionLabel|block:[a-z][a-z0-9-]{0,59}:(?:heading|body|image)|product:[a-f0-9]{24}:pitch)$/;

export function canvasField(
  options: StaticRenderOptions | undefined,
  field: CanvasField,
) {
  return options?.canvas && fieldPattern.test(field)
    ? ` data-canvas-field="${field}"`
    : "";
}

// For blocks rendered in another landmark (collection, hero, etc.): preserve
// its normal ID/layout and put the ordinary block ID on an existing element.
export function canvasBlockId(
  options: StaticRenderOptions | undefined,
  key: string,
) {
  return options?.canvas && /^[a-z][a-z0-9-]{0,59}$/.test(key)
    ? ` id="block-${key}"`
    : "";
}
