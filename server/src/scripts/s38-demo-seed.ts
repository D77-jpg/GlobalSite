// Imported only by the gated CLI. This is not a model, migration, API or worker.
import mongoose, { type ClientSession } from "mongoose";
import { config } from "../config";
import {
  Asset,
  AuditLog,
  FactRevision,
  FactSheet,
  Membership,
  Organization,
  Site,
  User,
} from "../models";
import { runIdentity, runWithTenant } from "../models/tenant-context";
import { hashPassword } from "../services/auth.service";
import { factDto, saveProduct, sha } from "../services/catalog.service";
import { validatePlan, writePage } from "../services/sites.service";
import { removeAsset, store } from "../services/storage.service";
import { productInput } from "../validators/catalog.validator";
import { pageInput, siteInput } from "../validators/sites.validator";
import {
  coffeeProductBindings,
  validatePage,
  validationIdentifiers,
} from "../services/page-validation.service";
import {
  angles,
  catalogFactSeeds,
  catalogInput,
  fixtureName,
  fixtureNotice,
  fixtureProducts,
  siteFlags,
} from "./s38-demo-data";
import {
  fixturePages,
  fixturePlan,
  type FixtureAssets,
  type FixtureRefs,
  type ProductIds,
} from "./s38-demo-pages";
import type { VerifiedMedia } from "./s38-demo-media";
import {
  assertS38Runtime,
  isolatedMongo,
  isolatedStorage,
  type DemoCredentials,
} from "./s38-demo";

const originPrefix = "s38:verona-catalogue-v1:";
const newId = () => new mongoose.Types.ObjectId().toHexString();
export const syntheticFactRows = (productIds: ProductIds) => {
  const capturedAt = new Date().toISOString();
  return catalogFactSeeds.map(({ key, sku, type, value, unit }) => ({
    key,
    _id: newId(),
    subjectType: sku ? "product" : "organization",
    ...(sku ? { subjectId: productIds[sku] } : {}),
    type,
    value,
    ...(unit ? { unit } : {}),
    source: {
      kind: "demo-fixture",
      quote: value,
      label: "S38 private fictional catalogue",
      capturedAt,
      textVerified: false,
    },
    status: "candidate",
    demoOnly: true,
    revision: 1,
    originKey: originPrefix + key,
  }));
};

const aid = (assets: FixtureAssets, sku: keyof ProductIds) =>
  angles.map((angle) => assets[`${sku}-${angle}`].id);
const syntheticSite = (productIds: ProductIds) =>
  siteInput.parse({
    name: fixtureName,
    templateId: "adaptive",
    targetMarkets: ["English-language demo"],
    language: "en",
    logoId: null,
    brandColor: "#304d69",
    productIds: fixtureProducts.map((p) => productIds[p.sku]),
    businessBrief: fixtureNotice,
    buyerProfile: {
      businessModel: "manufacturer",
      audiences: [
        "Specialty café buyers",
        "Hotel equipment teams",
        "Multi-site procurement",
      ],
      buyerNeeds: [
        "Size the machine and grinder around the service flow",
        "Check local utilities and cleaning access",
        "Compare variant and receiving requirements",
      ],
      primaryAction: "quote",
      referenceUrls: [],
    },
  });

export function buildFixtureDrafts(
  assets: FixtureAssets,
  pids: ProductIds,
  credits: readonly VerifiedMedia["credit"][],
) {
  const site = syntheticSite(pids);
  const plan = validatePlan(fixturePlan(pids), site);
  const facts = syntheticFactRows(pids);
  const refs: FixtureRefs = new Map(
    facts.map((f) => [f.key, { factId: f._id, revision: f.revision }]),
  );
  const raw = fixturePages(assets, refs, credits);
  const identifiers = validationIdentifiers(
    fixtureName,
    fixtureProducts,
    plan.nodes,
  );
  const pages = Object.fromEntries(
    plan.nodes.map((node) => {
      const data = pageInput.parse(raw[node.key]);
      const issues = validatePage(data, facts, {
        type: node.type,
        productId: node.productId,
        productIds: site.productIds,
        requiredProductSections: plan.strategy?.productSections,
        brandName: site.name,
        language: site.language,
        paths: plan.nodes.map((n) => n.path),
        allowDemoFacts: true,
        identifiers,
        coffeeProducts: coffeeProductBindings(
          plan.nodes,
          fixtureProducts.map((p) => ({ id: pids[p.sku], name: p.name })),
        ),
      });
      // A rights URL, published work title or author name can contain a number or
      // a token resembling a certification. Keep the original credit and the
      // normal validator result in the saved draft; never invent a commerce fact
      // for it. This exception is only to seeding, not approval or publication.
      const blocking = issues.find(
        (i) =>
          !(
            node.key === "media-sources" &&
            /^blocks\.credit-[a-z0-9-]+\.body$/.test(i.field) &&
            [
              "UNSOURCED_NUMBER",
              "UNSOURCED_CERTIFICATION",
              "UNSOURCED_YEAR",
              "UNSOURCED_CAPACITY",
              "COPY_AUDIT_LANGUAGE",
            ].includes(i.code)
          ),
      );
      if (blocking)
        throw new Error(
          `S38_DEMO_CONTENT_INVALID:${node.key}:${blocking.code}:${blocking.field}`,
        );
      return [node.key, data];
    }),
  );
  return { site, plan, facts, pages };
}

async function newOwner(credentials: DemoCredentials) {
  const passwordHash = await hashPassword(credentials.password);
  const actor = newId(),
    org = newId(),
    slug = `s38-verona-fixture-${org}`;
  await mongoose.connection.transaction((session) =>
    runIdentity(async () => {
      // Never adopt or mutate a pre-existing account/organization, even a synthetic one.
      if (
        await User.exists({ emailNormalized: credentials.email }).session(
          session,
        )
      )
        throw new Error("S38_DEMO_ACCOUNT_EXISTS");
      await User.create(
        [
          {
            _id: actor,
            emailNormalized: credentials.email,
            passwordHash,
            name: "S38 Demo Owner",
            locale: "en",
          },
        ],
        { session },
      );
      await Organization.create(
        [
          {
            _id: org,
            name: `${fixtureName} · Private Demo`,
            slug,
            ownerUserId: actor,
            status: "fixture-seeding",
          },
        ],
        { session },
      );
    }),
  );
  return { org, slug, actor };
}

async function createAssets(
  media: readonly VerifiedMedia[],
): Promise<FixtureAssets> {
  const stored: Partial<FixtureAssets> = {};
  const canonicalHashes = new Set<string>();
  for (const { credit, body } of media) {
    const originKey = `${originPrefix}${credit.id}:${credit.sha256}`;
    // Existing storage service accounts for the original plus both image variants.
    const asset = await store(
      body,
      "image/webp",
      credit.file,
      "image",
      undefined,
      true,
    );
    const id = String(asset._id);
    try {
      if (canonicalHashes.has(asset.sha256))
        throw new Error("S38_DEMO_MEDIA_DUPLICATE");
      const tracked = await Asset.updateOne(
        { _id: id, status: "ready", generatedConcept: true },
        { $set: { originKey } },
      );
      if (tracked.modifiedCount !== 1)
        throw new Error("S38_DEMO_MEDIA_UNTRACKED");
    } catch (error) {
      await removeAsset(id);
      throw error;
    }
    canonicalHashes.add(asset.sha256);
    stored[credit.id] = { id, alt: credit.alt.en };
  }
  return stored as FixtureAssets;
}

async function createFacts(
  facts: ReturnType<typeof syntheticFactRows>,
  actor: string,
  session: ClientSession,
) {
  const rows = await FactSheet.create(
    facts.map(({ key: _key, ...row }) => row),
    { session, ordered: true },
  );
  if (
    rows.some(
      (f) =>
        f.demoOnly !== true ||
        f.source?.kind !== "demo-fixture" ||
        f.status !== "candidate",
    )
  )
    throw new Error("S38_DEMO_FACT_MARKER_REQUIRED");
  await FactRevision.create(
    rows.map((f) => ({
      factId: f._id,
      revision: f.revision,
      actorId: actor,
      action: "created",
      before: null,
      after: factDto(f),
    })),
    { session, ordered: true },
  );
  await AuditLog.create(
    rows.map((f) => ({
      action: "fact.created",
      actorId: actor,
      targetId: String(f._id),
    })),
    { session, ordered: true },
  );
}

export async function seedFixture(
  credentials: DemoCredentials,
  media: readonly VerifiedMedia[],
) {
  await assertS38Runtime();
  if (mongoose.connection.readyState !== 0)
    throw new Error("S38_DEMO_ISOLATION_REQUIRED");
  if (
    config.env !== "development" ||
    config.mongo !== isolatedMongo ||
    config.storage !== isolatedStorage ||
    config.storageDriver !== "local" ||
    config.smtpHost ||
    !Site.schema.path("demoOnly") ||
    !FactSheet.schema.path("demoOnly")
  )
    throw new Error("S38_DEMO_ISOLATION_REQUIRED");

  const mockProducts = Object.fromEntries(
    fixtureProducts.map((p) => [p.sku, newId()]),
  ) as ProductIds;
  const mockAssets = Object.fromEntries(
    media.map(({ credit }) => [credit.id, { id: newId(), alt: credit.alt.en }]),
  ) as FixtureAssets;
  for (const p of fixtureProducts)
    productInput.parse(catalogInput(p, aid(mockAssets, p.sku)));
  const credits = media.map((m) => m.credit);
  buildFixtureDrafts(mockAssets, mockProducts, credits);

  try {
    // The healthy isolated API has already initialized the schema and indexes.
    // Deliberately skip connectDatabase()/migrate(): fixture owns no migration writes.
    await mongoose.connect(isolatedMongo, {
      dbName: "globalsite",
      serverSelectionTimeoutMS: 5000,
      autoIndex: false,
      autoCreate: false,
    });
    const { actor, org, slug } = await newOwner(credentials);
    return await runWithTenant(org, async () => {
      const assets = await createAssets(media);
      const products = {} as ProductIds;
      for (const p of fixtureProducts)
        products[p.sku] = (
          await saveProduct(catalogInput(p, aid(assets, p.sku)), actor)
        ).id;
      const { facts, site, plan, pages } = buildFixtureDrafts(
        assets,
        products,
        credits,
      );
      return mongoose.connection.transaction(async (session) => {
        await createFacts(facts, actor, session);
        // demoOnly is immutable and never accepted by the customer-facing saveSite API.
        // Initialize the synthetic navigation in the same transaction as the site.
        const [row] = await Site.create(
          [
            {
              ...site,
              ...siteFlags,
              plan,
              confirmedPlanHash: sha(JSON.stringify(plan)),
              planReviewedAt: new Date(),
              planReviewedBy: actor,
            },
          ],
          { session },
        );
        if (
          row.demoOnly !== true ||
          !row.demoMode ||
          row.storefrontTheme !== siteFlags.storefrontTheme ||
          row.storefrontRecipe !== siteFlags.storefrontRecipe
        )
          throw new Error("S38_DEMO_SITE_MARKER_REQUIRED");
        const siteId = String(row._id);
        const pageIds: Record<string, string> = {};
        for (const node of plan.nodes) {
          const saved = await writePage(
            row,
            node,
            pages[node.key],
            actor,
            session,
            0,
          );
          if (saved.reviewStatus !== "draft" || saved.approvedHash)
            throw new Error("S38_DEMO_PAGE_NOT_DRAFT");
          pageIds[node.key] = String(saved._id);
        }
        // Only the newly created identities can be activated. Until all draft
        // writes commit, this fixture has no usable membership, session or mail.
        await runIdentity(async () => {
          const readyUser = await User.updateOne(
            {
              _id: actor,
              emailNormalized: credentials.email,
              emailVerifiedAt: { $exists: false },
            },
            { $set: { emailVerifiedAt: new Date() } },
            { session },
          );
          const readyOrg = await Organization.updateOne(
            { _id: org, slug, ownerUserId: actor, status: "fixture-seeding" },
            { $set: { status: "active" } },
            { session },
          );
          if (readyUser.modifiedCount !== 1 || readyOrg.modifiedCount !== 1)
            throw new Error("S38_DEMO_IDENTITY_CHANGED");
        });
        await Membership.create(
          [{ userId: actor, role: "admin", status: "active" }],
          { session },
        );
        await AuditLog.create(
          [
            { action: "organization.created", actorId: actor, targetId: org },
            { action: "site.created", actorId: actor, targetId: siteId },
            { action: "site.plan.confirmed", actorId: actor, targetId: siteId },
          ],
          { session, ordered: true },
        );
        // Leave RFQ unset: no InquirySettings, gateway route, external sends or tasks.
        return { siteId, pages: pageIds, products };
      });
    });
  } finally {
    await mongoose.disconnect();
  }
}
