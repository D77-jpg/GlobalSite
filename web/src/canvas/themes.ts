import {
  storefrontPresets,
  type StorefrontPreset,
} from "../../../server/src/services/storefront-presets";

export const themeChoices: ReadonlyArray<{
  key: StorefrontPreset;
  zh: string;
  en: string;
}> = [
  { key: "flagship-editorial", zh: "瑞士旗舰", en: "Swiss flagship" },
  { key: "precision-industrial", zh: "德系工业", en: "Precision industrial" },
  { key: "editorial-brand", zh: "欧美精品", en: "Editorial brand" },
  { key: "wholesale-catalog", zh: "批发目录", en: "Wholesale catalogue" },
];
export type Theme = StorefrontPreset;
export function isTheme(value: string): value is Theme {
  return Object.hasOwn(storefrontPresets, value);
}

const themeClasses =
  /^(?:type-|palette-|products-|surface-|header-|radius-|pack-|storefront-(?:flagship|precision|editorial|wholesale))/;
export function paintTheme(
  document: Document,
  id: Theme | undefined,
  original: readonly string[],
) {
  const body = document.body;
  for (const value of Array.from(body.classList)) {
    if (
      themeClasses.test(value) ||
      value === "composed-site" ||
      value === "storefront-themed"
    )
      body.classList.remove(value);
  }
  if (!id) {
    body.classList.add(...original);
    return;
  }
  const p = storefrontPresets[id];
  body.classList.add(
    "composed-site",
    "storefront-themed",
    `storefront-${id}`,
    `type-${p.typography}`,
    `palette-${p.palette}`,
    `products-${p.productLayout}`,
    `surface-${p.surface}`,
    `header-${p.headerStyle}`,
    `radius-${p.radius}`,
  );
  if ("pack" in p) body.classList.add(`pack-${p.pack}`);
}

export function initialThemeClasses(body: HTMLElement) {
  return Array.from(body.classList).filter(
    (value) =>
      themeClasses.test(value) ||
      value === "composed-site" ||
      value === "storefront-themed",
  );
}
