// S39a opening-scene ribbon. Pure derivation so tests cover the state machine
// without a DOM; the storefront ribbon reuses it once the pipeline lands (S39b).
export type OpeningFacts = {
  /** Products attached to the site (site.productIds.length). */
  products: number;
  /** Generated pages (site pages list length). */
  pages: number;
};

export type RibbonKey = "intake" | "plan" | "launch";
export type RibbonState = "active" | "done" | "locked";
export type RibbonStep = { key: RibbonKey; state: RibbonState };

/**
 * 交底料 → 出方案 → 拍板上线. States derive only from real data:
 * intake completes with the first product, the plan completes when pages
 * exist, and launch stays locked until there is something to approve.
 */
export function openingSteps(facts: OpeningFacts): RibbonStep[] {
  const intake = facts.products > 0;
  const plan = facts.pages > 0;
  return [
    { key: "intake", state: intake ? "done" : "active" },
    { key: "plan", state: plan ? "done" : intake ? "active" : "locked" },
    { key: "launch", state: plan ? "active" : "locked" },
  ];
}
