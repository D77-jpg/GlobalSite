import type { SnapshotSite } from "./static-template.service";

export const storefrontPresets = {
  "precision-industrial": {
    version: "v1",
    typography: "technical",
    palette: "graphite",
    navigation: "catalogue",
    productLayout: "cards",
    surface: "contrast",
    headerStyle: "minimal",
    radius: "sharp",
    pack: "precision",
  },
  "editorial-brand": {
    version: "v1",
    typography: "luxury",
    palette: "ivory",
    navigation: "solutions",
    productLayout: "gallery",
    surface: "warm",
    headerStyle: "editorial",
    radius: "rounded",
    pack: "atelier",
  },
  "wholesale-catalog": {
    version: "v1",
    typography: "geometric",
    palette: "cobalt",
    navigation: "catalogue",
    productLayout: "rows",
    surface: "light",
    headerStyle: "classic",
    radius: "subtle",
  },
  "flagship-editorial": {
    version: "v1",
    typography: "sans",
    palette: "obsidian",
    navigation: "catalogue",
    productLayout: "cards",
    surface: "light",
    headerStyle: "minimal",
    radius: "sharp",
    pack: "flagship",
  },
} as const;
export type StorefrontPreset = keyof typeof storefrontPresets;

export function themeFor(site: SnapshotSite): StorefrontPreset | null {
  const id =
    site.storefrontTheme ??
    (site.storefrontRecipe === "coffee-home-v1"
      ? "precision-industrial"
      : null);
  return id && Object.hasOwn(storefrontPresets, id)
    ? (id as StorefrontPreset)
    : null;
}

export function isCoffeeStorefront(site: SnapshotSite) {
  return site.storefrontRecipe === "coffee-home-v1";
}
