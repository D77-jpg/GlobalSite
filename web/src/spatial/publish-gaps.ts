export type BuyerGap = {
  type: string;
  subjectId: string | null;
  severity: "required" | "recommended";
};
export type BuyerReadiness = { coverage: number; gaps: BuyerGap[] };
export type GapProduct = { id: string; name: string; sku?: string };
export type GapRole = "admin" | "editor" | "viewer";
export type GapFact = {
  id: string;
  revision: number;
  status: "candidate" | "confirmed" | "rejected";
  demoOnly?: boolean;
  value?: string;
  source?: { kind: string; quote?: string };
};

export function groupBuyerGaps(gaps: BuyerGap[]) {
  const groups = new Map<string, BuyerGap[]>();
  for (const gap of gaps) {
    const list = groups.get(gap.type) ?? [];
    list.push(gap);
    groups.set(gap.type, list);
  }
  return Array.from(groups, ([type, items]) => ({
    type,
    items,
    required: items.some((g) => g.severity === "required"),
  })).sort((a, b) => Number(b.required) - Number(a.required));
}

export function manualGapInput(
  gap: Pick<BuyerGap, "type" | "subjectId">,
  value: string,
  quote: string,
) {
  return {
    subjectType: gap.subjectId ? "product" : "organization",
    ...(gap.subjectId ? { subjectId: gap.subjectId } : {}),
    type: gap.type,
    value: value.trim(),
    source: {
      kind: "manual",
      quote: quote.trim(),
      label: "Buyer readiness quick fill",
    },
  };
}

type PostFact = (path: string, data: unknown) => Promise<GapFact>;
type Access = { role: GapRole; demoOnly: boolean };

export function canConfirmGap(access: Access, fact: GapFact) {
  return (
    access.role === "admin" &&
    !access.demoOnly &&
    !fact.demoOnly &&
    fact.source?.kind !== "demo-fixture" &&
    fact.status === "candidate" &&
    !!fact.id &&
    Number.isSafeInteger(fact.revision) &&
    fact.revision > 0
  );
}

// Keep the successful first write if confirmation fails. Retrying must only
// transition that exact candidate, using its original revision.
export async function confirmGapFact(
  post: PostFact,
  access: Access,
  fact: GapFact,
) {
  if (!canConfirmGap(access, fact)) throw new Error("CONFIRM_NOT_ALLOWED");
  return post("/facts/" + fact.id + "/confirm", { revision: fact.revision });
}

export async function saveGapFact(
  post: PostFact,
  access: Access,
  gap: BuyerGap,
  value: string,
  quote: string,
  confirm: boolean,
) {
  if (
    access.demoOnly ||
    (access.role !== "admin" && access.role !== "editor") ||
    (confirm && access.role !== "admin")
  )
    throw new Error("WRITE_NOT_ALLOWED");
  if (
    !value.trim() ||
    !quote.trim() ||
    value.length > 1200 ||
    quote.length > 1200 ||
    gap.type === "product.images" ||
    !(gap.subjectId
      ? gap.type.startsWith("product.")
      : gap.type.startsWith("company."))
  )
    throw new Error("INVALID_GAP");
  const candidate = await post("/facts", manualGapInput(gap, value, quote));
  if (!confirm) return { fact: candidate, confirmationFailed: false };
  try {
    const fact = await confirmGapFact(post, access, candidate);
    return { fact, confirmationFailed: fact.status !== "confirmed" };
  } catch {
    return { fact: candidate, confirmationFailed: true };
  }
}
