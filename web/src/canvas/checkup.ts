export type CheckupItem = {
  id: string;
  blockKey: string | null;
  code: string;
  severity: "info" | "warning" | "error";
  action?: "simplify-cta" | "complete-alt";
};
export type Checkup = {
  pageRevision: number;
  siteRevision: number;
  readiness: number | null;
  checks: CheckupItem[];
  matchedReport: null | {
    reviewMode: "text" | "structural" | "visual";
    structuralScore: number | null;
    findings: Array<
      Omit<CheckupItem, "id" | "action"> & { recommendation: string }
    >;
  };
};
export type FrameCheckupItem = CheckupItem & { message: string };

const labels: Record<string, readonly [string, string]> = {
  CTA_REDUNDANT: [
    "这个报价按钮与下方询盘重复，可保留一个明确入口。",
    "This quote action duplicates the inquiry just below. Keep one clear action.",
  ],
  IMAGE_ALT_REQUIRED: [
    "图片需要一段简明说明，方便看不到图片的买家理解。",
    "Describe the image briefly for buyers who cannot see it.",
  ],
  HERO_HEADLINE_LONG: [
    "试着缩短首屏标题，让买家能快速读清品类与重点。",
    "Shorten the headline so buyers can scan the category and key benefit.",
  ],
  HERO_HEADLINE_MISSING: [
    "这页需要清晰的首屏标题。",
    "Add a clear storefront headline.",
  ],
  HERO_IMAGE_MISSING: [
    "首屏没有有效主图。若已有授权素材，可从资料库选用。",
    "No hero image is visible. Choose an approved asset if one is available.",
  ],
  HERO_SUMMARY_MISSING: [
    "补一句面向采购商的选型或合作说明。",
    "Add a short buying or selection summary.",
  ],
  PRIMARY_ACTION_UNCLEAR: [
    "买家需要一个能到达对应位置的主按钮。",
    "The main action should take buyers to a useful next step.",
  ],
  DEMO_ONLY: [
    "虚构演示资料仅用于私有预览。",
    "Fictional demo content is private preview only.",
  ],
  DEMO_FACTS_UNCONFIRMED: [
    "此页用了未经确认的演示资料。",
    "This page cites unconfirmed demo data.",
  ],
};
export function checkupLabel(code: string, zh: boolean) {
  return labels[code]?.[zh ? 0 : 1];
}
