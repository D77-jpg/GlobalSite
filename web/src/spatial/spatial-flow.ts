export const ZOOM_STEPS = [75, 85, 100, 115, 125] as const;
export type ZoomLevel = (typeof ZOOM_STEPS)[number];

export type Point = { x: number; y: number };
export type RectLike = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type SpatialPageItem = {
  id: string;
  siteId?: string;
  nodeKey?: string;
  title: string;
  path: string;
  type?: string;
  status: string;
  revision: number;
  hash?: string;
  refs?: Array<{ factId?: string }>;
  blocks?: Array<{
    key?: string;
    type?: string;
    heading?: string;
    refs?: Array<{ factId?: string }>;
    items?: Array<{ refs?: Array<{ factId?: string }> }>;
  }>;
  issues?: Array<{ code?: string; field?: string }>;
  presentation?: {
    navigationLabel?: string;
    headline?: string;
    summary?: string;
  };
};

export type SpatialFactItem = {
  id: string;
  subjectType?: string;
  subjectId?: string | null;
  type?: string;
  scope?: string;
  key?: string;
  value?: string;
  unit?: string | null;
  status: string;
  revision: number;
  sourceText?: string;
  sourceNote?: string;
  productId?: string | null;
  demoOnly?: boolean;
};

export type SpatialReadiness = {
  ready?: boolean;
  issues?: Array<{ code?: string }>;
  pages?: Array<{ id?: string; issues?: Array<{ code?: string }> }>;
};

export type XraySlot = "top-brand" | "mid-specs" | "bottom-lead" | "bottom-ready";

export type XrayCallout = {
  id: string;
  slot: XraySlot;
  kind: "confirmed" | "pending" | "ready";
  title: string;
  detail: string;
  chips?: string[];
  badge: string;
  boundToPage: boolean;
  factId?: string;
  factRevision?: number;
  demoOnly?: boolean;
};

/**
 * Converts a port element's viewport bounding rect into unscaled world
 * coordinates relative to the transformed canvas container so SVG paths
 * stay locked onto node anchors across 75%–125% zoom and any viewport size.
 */
export function computeAnchorPoint(
  portRect: RectLike,
  worldRect: RectLike,
  zoomPercent: number,
): Point {
  const scale = zoomPercent > 0 ? zoomPercent / 100 : 1;
  return {
    x: Math.round(((portRect.left + portRect.width / 2 - worldRect.left) / scale) * 10) / 10,
    y: Math.round(((portRect.top + portRect.height / 2 - worldRect.top) / scale) * 10) / 10,
  };
}

/**
 * Generates a horizontal-tangent cubic Bézier SVG path between two anchor points.
 */
export function buildCubicBezierPath(from: Point, to: Point): string {
  const span = Math.abs(to.x - from.x);
  const offset = Math.max(48, Math.round(span * 0.52 * 10) / 10);
  const dir = to.x >= from.x ? 1 : -1;
  const cx1 = Math.round((from.x + dir * offset) * 10) / 10;
  const cx2 = Math.round((to.x - dir * offset) * 10) / 10;
  return `M ${from.x} ${from.y} C ${cx1} ${from.y}, ${cx2} ${to.y}, ${to.x} ${to.y}`;
}

export function stepZoom(current: ZoomLevel, delta: -1 | 1): ZoomLevel {
  const idx = ZOOM_STEPS.indexOf(current);
  const nextIdx = Math.min(ZOOM_STEPS.length - 1, Math.max(0, idx + delta));
  return ZOOM_STEPS[nextIdx];
}

export function extractPageFactIds(page?: SpatialPageItem | null): string[] {
  if (!page) return [];
  const ids = new Set<string>();
  const addRef = (r?: { factId?: string }) => {
    if (r?.factId) ids.add(String(r.factId));
  };
  for (const r of page.refs ?? []) addRef(r);
  for (const b of page.blocks ?? []) {
    for (const r of b.refs ?? []) addRef(r);
    for (const item of b.items ?? []) {
      for (const r of item.refs ?? []) addRef(r);
    }
  }
  return Array.from(ids);
}

export type PageFactBinding = {
  factId: string;
  blockKey: string | null;
  blockHeading: string;
};

export function extractPageFactBindings(
  page?: SpatialPageItem | null,
): Map<string, PageFactBinding> {
  const map = new Map<string, PageFactBinding>();
  if (!page) return map;
  for (const r of page.refs ?? []) {
    if (r?.factId && !map.has(String(r.factId))) {
      map.set(String(r.factId), {
        factId: String(r.factId),
        blockKey: null,
        blockHeading: "",
      });
    }
  }
  for (const b of page.blocks ?? []) {
    const key = b.key ? String(b.key) : null;
    const heading = String((b as { heading?: string }).heading ?? "").trim();
    const record = (id?: string) => {
      if (!id) return;
      const fid = String(id);
      const prev = map.get(fid);
      if (!prev || !prev.blockKey) {
        map.set(fid, { factId: fid, blockKey: key, blockHeading: heading });
      }
    };
    for (const r of b.refs ?? []) record(r?.factId);
    for (const item of b.items ?? []) {
      for (const r of item.refs ?? []) record(r?.factId);
    }
  }
  return map;
}

const FACT_KEY_LABELS: Record<string, [string, string]> = {
  "company.name": ["品牌与公司名称", "Company Name"],
  "company.founded": ["成立年份", "Year Founded"],
  "company.established": ["成立年份", "Established"],
  "company.location": ["工厂位置", "Facility Location"],
  "company.address": ["工厂与办公地址", "Facility Address"],
  "company.capacity": ["产能与工厂规模", "Capacity & Scale"],
  "company.certification": ["体系与合规认证", "Certification"],
  "company.certifications": ["体系与合规认证", "Certifications"],
  "company.quality_testing": ["质检与测试标准", "Quality & Testing"],
  "company.customization": ["OEM / 定制能力", "OEM & Customization"],
  "company.lead_time": ["交付周期", "Lead Time"],
  "company.moq": ["起订量 MOQ", "MOQ"],
  "company.exportcountries": ["主要出口市场", "Export Markets"],
  "company.oem": ["OEM / 定制能力", "OEM / Customization"],
  "product.material": ["材质与工艺参数", "Material & Spec"],
  "product.pressure_rating": ["压力等级与口径", "Pressure & Size"],
  "product.temperature_range": ["耐温范围与测试", "Temperature Range"],
  "product.surface_finish": ["表面光洁度与合规", "Surface Finish"],
  "product.cycle_life": ["额定寿命与控制", "Cycle Life & Control"],
  "product.leadtime": ["交付周期", "Lead Time"],
  "product.moq": ["起订量 MOQ", "MOQ"],
  "product.application": ["产品用途", "Application"],
  "product.packaging": ["包装与发运", "Packaging"],
  "product.warranty": ["质保承诺", "Warranty"],
  "product.spec": ["核心技术规格", "Technical Spec"],
  company_name: ["品牌与公司名称", "Company Name"],
  established_year: ["成立年份", "Established"],
  factory_area: ["工厂面积", "Factory Area"],
  moq: ["起订量 MOQ", "MOQ"],
  lead_time: ["交付周期", "Lead Time"],
  delivery_time: ["交付周期", "Delivery Time"],
  certification: ["质量与合规认证", "Certification"],
  material: ["核心材质与规格", "Material & Spec"],
  capacity: ["产能规模", "Production Capacity"],
  warranty: ["质保承诺", "Warranty"],
  export_market: ["主要出口市场", "Export Markets"],
  application: ["应用场景", "Application"],
  packaging: ["包装与发运", "Packaging"],
  oem_odm: ["OEM / ODM 定制", "OEM / ODM"],
};

export function labelFactKey(key: string | undefined, zh: boolean): string {
  if (!key) return zh ? "企业事实" : "Business Fact";
  const mapped = FACT_KEY_LABELS[key.toLowerCase()];
  if (mapped) return mapped[zh ? 0 : 1];
  return key.replace(/^(company|product)\./i, "").replace(/[_-]+/g, " ");
}

function formatFactValue(fact: SpatialFactItem): string {
  const v = String(fact.value ?? "").trim();
  const unit = String(fact.unit ?? "").trim();
  const needsUnit =
    Boolean(unit) && !v.toLowerCase().endsWith(unit.toLowerCase());
  const combined = needsUnit ? `${v} ${unit}`.trim() : v;
  return combined.length > 64 ? `${combined.slice(0, 61)}…` : combined;
}

/**
 * Resolves up to 4 non-overlapping X-Ray fact callouts for the current page.
 * Strictly grounded in real page refs, real facts, and real readiness data.
 */
export function resolveXrayCallouts(
  page: SpatialPageItem | null | undefined,
  facts: SpatialFactItem[],
  readiness: SpatialReadiness | null | undefined,
  siteName: string,
  zh: boolean,
): XrayCallout[] {
  const boundIds = new Set(extractPageFactIds(page));
  const boundFacts = facts.filter((f) => boundIds.has(f.id));
  const otherFacts = facts.filter((f) => !boundIds.has(f.id) && f.status !== "rejected");
  const ordered = [
    ...boundFacts.filter((f) => f.status === "confirmed"),
    ...boundFacts.filter((f) => f.status !== "confirmed" && f.status !== "rejected"),
    ...otherFacts.filter((f) => f.status === "candidate"),
    ...otherFacts.filter((f) => f.status === "confirmed"),
  ];

  const callouts: XrayCallout[] = [];
  const pickedIds = new Set<string>();

  const pushFact = (slot: XraySlot, fact: SpatialFactItem) => {
    pickedIds.add(fact.id);
    const isConfirmed = fact.status === "confirmed";
    const keyLabel = labelFactKey(fact.type ?? fact.key, zh);
    const isProduct = (fact.subjectType ?? fact.scope) === "product";
    const val = formatFactValue(fact);
    callouts.push({
      id: `fact-${fact.id}`,
      slot,
      kind: isConfirmed ? "confirmed" : "pending",
      title: `${keyLabel} · ${val || (zh ? "未填值" : "No value")}`,
      detail: boundIds.has(fact.id)
        ? zh
          ? "当前页已引用此事实"
          : "Referenced on this page"
        : zh
          ? "站点关联事实"
          : "Linked site fact",
      chips: [
        isProduct
          ? zh
            ? "产品事实"
            : "Product"
          : zh
            ? "企业事实"
            : "Company",
        `v${fact.revision}`,
      ],
      badge: isConfirmed
        ? zh
          ? "已确认 · 已锁"
          : "Confirmed"
        : zh
          ? "待核对"
          : "Needs review",
      boundToPage: boundIds.has(fact.id),
      factId: fact.id,
      factRevision: fact.revision,
      demoOnly: Boolean(fact.demoOnly),
    });
  };

  // Slot 1: top-brand (prefer confirmed company/brand fact, else brand binding summary)
  const brandFact =
    ordered.find(
      (f) =>
        f.status === "confirmed" &&
        ["company", "organization"].includes(f.subjectType ?? f.scope ?? ""),
    ) ?? ordered.find((f) => f.status === "confirmed");
  if (brandFact) {
    pushFact("top-brand", brandFact);
  } else {
    callouts.push({
      id: "brand-summary",
      slot: "top-brand",
      kind: "ready",
      title: `${siteName} · ${zh ? "品牌标识已绑定" : "Brand identity bound"}`,
      detail:
        boundIds.size > 0
          ? zh
            ? `本页共关联 ${boundIds.size} 条真实资料`
            : `${boundIds.size} verified refs on this page`
          : zh
            ? "可前往事实库补充并确认品牌信息"
            : "Confirm brand facts in the Fact Library",
      badge: zh ? "站点身份" : "Identity",
      boundToPage: true,
    });
  }

  // Slot 2: mid-specs (next confirmed or product-scoped fact)
  const specFact = ordered.find(
    (f) =>
      !pickedIds.has(f.id) &&
      ((f.subjectType ?? f.scope) === "product" || f.status === "confirmed"),
  );
  if (specFact) {
    pushFact("mid-specs", specFact);
  }

  // Slot 3: bottom-lead (prioritize a pending/candidate fact so user can one-click confirm!)
  const pendingFact =
    ordered.find((f) => !pickedIds.has(f.id) && f.status === "candidate") ??
    ordered.find((f) => !pickedIds.has(f.id));
  if (pendingFact) {
    pushFact("bottom-lead", pendingFact);
  }

  // Slot 4: bottom-ready (real page approval & readiness check summary)
  const pageIssueCount = page?.issues?.length ?? 0;
  const totalBlockers =
    (readiness?.issues?.length ?? 0) +
    (readiness?.pages ?? []).reduce((sum, p) => sum + (p.issues?.length ?? 0), 0);
  const pageApproved = page?.status === "approved";

  callouts.push({
    id: "page-readiness",
    slot: "bottom-ready",
    kind: pageIssueCount === 0 && pageApproved ? "confirmed" : pageIssueCount > 0 ? "pending" : "ready",
    title: pageApproved
      ? zh
        ? "当前页面已批准 · 可参与构建"
        : "Page approved · Build ready"
      : pageIssueCount > 0
        ? zh
          ? `当前页有 ${pageIssueCount} 项证据待补齐`
          : `${pageIssueCount} evidence issue(s) on page`
        : zh
          ? "结构与引用校验通过 · 待管理员批准"
          : "Checks passed · Ready to approve",
    detail:
      totalBlockers === 0 && readiness?.ready
        ? zh
          ? "整站发布体检已就绪"
          : "Site pre-launch checks passed"
        : zh
          ? `当前页引用 ${boundIds.size} 条事实 · 全站阻断 ${totalBlockers} 项`
          : `${boundIds.size} page refs · ${totalBlockers} site blocker(s)`,
    badge: pageApproved
      ? zh
        ? "已批准"
        : "Approved"
      : pageIssueCount > 0
        ? zh
          ? "待修复"
          : "Action needed"
        : zh
          ? "待审批"
          : "Pending",
    boundToPage: true,
  });

  return callouts;
}
