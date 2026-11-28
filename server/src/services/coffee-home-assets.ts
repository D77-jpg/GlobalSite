import type mongoose from "mongoose";
import { Asset, Product } from "../models";
import { ensure } from "../errors";
import type { AgentSnapshotAsset, AgentSnapshotFact } from "./agents/types";
import { coffeeBlocks } from "./coffee-home.service";
import type { PageInput } from "../validators/sites.validator";

const MAX_VISUALS = 64;
const MAX_SELECTION_IMAGES = 4;
type AssetMeta = {
  _id: unknown;
  mime: string;
  sha256: string;
  generatedConcept?: boolean;
};
type Ownership = { _id: unknown; assetIds?: unknown[] };

export function coffeePageAssets(page: PageInput): string[] {
  return [
    ...new Set(
      page.blocks
        .flatMap((b) => [b.assetId, ...(b.items ?? []).map((i) => i.assetId)])
        .filter((id): id is string => !!id),
    ),
  ];
}
export function coffeeUsedAssets(
  page: PageInput,
  facts: readonly AgentSnapshotFact[],
): string[] {
  const factMap = new Map(facts.map((f) => [f.id, f]));
  return [
    ...new Set([
      ...coffeePageAssets(page),
      ...page.blocks
        .filter((b) => b.key === coffeeBlocks.certifications)
        .flatMap((b) => b.items ?? [])
        .flatMap((i) => i.refs)
        .flatMap(({ factId }) => {
          const f = factMap.get(factId);
          return f?.source?.kind === "asset" && f.source.refId
            ? [f.source.refId]
            : [];
        }),
    ]),
  ];
}

async function ownersFor(ids: string[], session?: mongoose.ClientSession) {
  const owners = new Map<string, string[]>();
  const rows: Ownership[] = ids.length
    ? await Product.find({ assetIds: { $in: ids } })
        .select("_id assetIds")
        .session(session ?? null)
        .lean()
    : [];
  for (const row of rows)
    for (const id of row.assetIds ?? []) {
      const idText = String(id);
      const linked = owners.get(idText) ?? [];
      const owner = String(row._id);
      if (!linked.includes(owner)) linked.push(owner);
      owners.set(idText, linked);
    }
  return owners;
}

/** Ready media is chosen within the current tenant, not nominated by the model. */
export async function freezeCoffeeAssets(
  input: {
    products: { assetIds?: string[] }[];
    previousImages: string[];
    evidenceIds: string[];
  },
  session: mongoose.ClientSession,
): Promise<AgentSnapshotAsset[]> {
  const preferredIds = [
    ...new Set([
      ...input.previousImages,
      ...input.products.flatMap((p) =>
        (p.assetIds ?? []).slice(0, MAX_SELECTION_IMAGES),
      ),
    ]),
  ].slice(0, MAX_VISUALS);
  const selected = "_id mime sha256 generatedConcept";
  const preferred = preferredIds.length
    ? await Asset.find({
        _id: { $in: preferredIds },
        status: "ready",
        mime: /^image\//,
      })
        .select(selected)
        .session(session)
        .lean()
    : [];
  const remaining = MAX_VISUALS - preferred.length;
  const library =
    remaining > 0
      ? await Asset.find({
          _id: { $nin: preferredIds },
          status: "ready",
          mime: /^image\//,
        })
          .sort({ _id: -1 })
          .limit(remaining)
          .select(selected)
          .session(session)
          .lean()
      : [];
  const evidence = input.evidenceIds.length
    ? await Asset.find({
        _id: { $in: input.evidenceIds },
        status: "ready",
        mime: /^(?:application\/pdf$|image\/)/,
      })
        .select(selected)
        .session(session)
        .lean()
    : [];
  const assets: AssetMeta[] = [
    ...new Map(
      [...preferred, ...library, ...evidence].map((a) => [String(a._id), a]),
    ).values(),
  ];
  const owners = await ownersFor(
    assets.map((a) => String(a._id)),
    session,
  );
  return assets.map((a) => ({
    id: String(a._id),
    mime: a.mime,
    sha256: a.sha256,
    concept: a.generatedConcept === true,
    productIds: (owners.get(String(a._id)) ?? []).sort(),
  }));
}

/** Recheck *used* assets, not every unrelated library image on the allowlist. */
export async function assertCoffeeAssetVersions(
  assets: readonly AgentSnapshotAsset[],
  ids: string[],
  session?: mongoose.ClientSession,
): Promise<void> {
  if (!ids.length) return;
  const frozen = new Map(assets.map((a) => [a.id, a]));
  const rows: AssetMeta[] = await Asset.find({
    _id: { $in: ids },
    status: "ready",
  })
    .select("_id mime sha256 generatedConcept")
    .session(session ?? null)
    .lean();
  ensure(rows.length === new Set(ids).size, 409, "SOURCE_CHANGED");
  const owners = await ownersFor(ids, session);
  for (const row of rows) {
    const id = String(row._id);
    const expected = frozen.get(id);
    ensure(
      expected &&
        expected.mime === row.mime &&
        expected.sha256 === row.sha256 &&
        expected.concept === (row.generatedConcept === true) &&
        expected.productIds.join("|") ===
          (owners.get(id) ?? []).sort().join("|"),
      409,
      "SOURCE_CHANGED",
    );
  }
}
