import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { parseDocument } from "htmlparser2";
import sharp from "sharp";
import {
  assertS38Invocation,
  isolatedMongo,
  isolatedStorage,
  privateCredentials,
} from "../src/scripts/s38-demo";
import {
  angles,
  catalogInput,
  categoryLabels,
  featuredSkus,
  fixtureProducts,
  neededMediaIds,
  productPath,
  productSkus,
  siteFlags,
} from "../src/scripts/s38-demo-data";
import {
  loadDemoMedia,
  parseDemoManifest,
  type MediaCredit,
} from "../src/scripts/s38-demo-media";
import type { FixtureAssets, ProductIds } from "../src/scripts/s38-demo-pages";
import { buildFixtureDrafts } from "../src/scripts/s38-demo-seed";
import {
  renderStaticPage,
  type Snapshot,
} from "../src/services/static-template.service";
import {
  validatePage,
  validationIdentifiers,
} from "../src/services/page-validation.service";
import {
  coffeeSpecValue,
  COFFEE_SPEC_LABELS,
  type CoffeeSpecKey,
} from "../src/services/coffee-home-facts";
import {
  productInput,
  sourceSchema,
} from "../src/validators/catalog.validator";

const hex = (i: number, n: number) => i.toString(16).padStart(n, "0");
const mockId = (i: number) => hex(i, 24);
const manifestRows = (): MediaCredit[] =>
  neededMediaIds.map((id, i) => ({
    id,
    file: `${id}.webp`,
    source: {
      title: "Synthetic test image — not an acquired photograph",
      photographer: "Synthetic test credit",
      provider: "Fixture-only provider field",
      // Structural URL examples only; never fetch these or install them as real media.
      page: `https://wordpress.org/photos/photo/${hex(i + 1, 12)}/`,
      downloadUrl: `https://pd.w.org/2026/test-only-${hex(i + 1, 12)}.webp`,
      sha256: hex(i + 1, 64),
    },
    license: {
      name: "CC0 1.0 (fixture placeholder)",
      url: "https://creativecommons.org/publicdomain/zero/1.0/",
    },
    alt: {
      en: "Illustration for a rendering unit test",
      zh: "仅渲染测试用途的示意图",
    },
    modifications: {
      en: "Procedural test image; not approved demo media",
      zh: "测试生成，禁止代替已审核演示照片",
    },
    illustrative: true,
    sha256: hex(i + 100, 64),
    width: 480,
    height: 360,
  }));

const permitted = () => ({
  S38_DEMO_FIXTURE: "1",
  NODE_ENV: "development",
  MONGODB_URI: isolatedMongo,
  STORAGE_ROOT: isolatedStorage,
  STORAGE_DRIVER: "local",
  PUBLIC_URL: "http://127.0.0.1:5188",
  SMTP_HOST: "",
});

test("S38 CLI refuses variants of the exact launcher-owned runtime contract", () => {
  assert.doesNotThrow(() => assertS38Invocation(["seed"], permitted()));
  for (const [key, value] of Object.entries({
    S38_DEMO_FIXTURE: "true",
    NODE_ENV: "production",
    MONGODB_URI: "mongodb://mongo:27017/globalsite?replicaSet=rs0",
    STORAGE_ROOT: "/app/storage/",
    STORAGE_DRIVER: "s3",
    PUBLIC_URL: "http://127.0.0.1:5080",
    SMTP_HOST: "smtp.example.invalid",
  }))
    assert.throws(
      () => assertS38Invocation(["seed"], { ...permitted(), [key]: value }),
      /^Error: S38_DEMO_ISOLATION_REQUIRED$/,
    );
  for (const uri of [
    `${isolatedMongo}&directConnection=true`,
    `${isolatedMongo} `,
    isolatedMongo.replace("s38rs", "rs0"),
    isolatedMongo.replace("globalsite", "globalcrm"),
    isolatedMongo.replace("s38-mongo", "s38-mongo,globalsite"),
  ])
    assert.throws(() =>
      assertS38Invocation(["seed"], { ...permitted(), MONGODB_URI: uri }),
    );
  assert.throws(() => assertS38Invocation([], permitted()));
  assert.throws(() => assertS38Invocation(["seed", "--force"], permitted()));
  assert.throws(() => assertS38Invocation(["seed"], {}));
});

test("S38 credentials are bounded to new reserved-domain mailbox shapes and sanitized on failure", () => {
  const supplied = {
    email: `s38-demo-${randomBytes(16).toString("hex")}@example.invalid`,
    password: randomBytes(20).toString("base64url"),
  };
  assert.deepEqual(privateCredentials(JSON.stringify(supplied)), supplied);
  assert.deepEqual(
    privateCredentials(
      JSON.stringify({ email: supplied.email }),
      supplied.password,
    ),
    supplied,
  );
  assert.throws(
    () => privateCredentials(JSON.stringify(supplied), supplied.password),
    /^Error: S38_DEMO_CREDENTIALS_INVALID$/,
  );
  for (const value of [
    JSON.stringify({
      email: "someone@example.com",
      password: supplied.password,
    }),
    JSON.stringify({ ...supplied, email: "root@example.invalid" }),
    JSON.stringify({ ...supplied, password: "123" }),
    JSON.stringify({ ...supplied, password: supplied.password + "\n" }),
    JSON.stringify({ ...supplied, password: "ü".repeat(128) }),
    JSON.stringify({ ...supplied, organizationId: mockId(5) }),
    JSON.stringify({ ...supplied, email: null }),
    `["${supplied.password}"]`,
  ])
    assert.throws(
      () => privateCredentials(value),
      /^Error: S38_DEMO_CREDENTIALS_INVALID$/,
    );
  const generated = privateCredentials("");
  assert.match(generated.email, /^s38-demo-[a-f0-9]{32}@example\.invalid$/);
  assert.ok(generated.password.length >= 32);
});

test("S38 manifest requires complete, licensed, byte-distinct and locally named media", () => {
  const entries = manifestRows();
  assert.equal(parseDemoManifest({ items: entries }).length, 28);
  const reject = (update: (value: MediaCredit[]) => void) => {
    const items = structuredClone(entries);
    update(items);
    assert.throws(
      () => parseDemoManifest({ items }),
      /^Error: S38_DEMO_MEDIA_MANIFEST_INVALID$/,
    );
  };
  reject((x) => {
    x.pop();
  });
  reject((x) => {
    x[2].file = `../${x[2].file}`;
  });
  reject((x) => {
    x[2].id = x[3].id;
    x[2].file = x[3].file;
  });
  reject((x) => {
    x[2].sha256 = x[3].sha256;
  });
  reject((x) => {
    x[2].source.sha256 = x[3].source.sha256;
  });
  reject((x) => {
    x[2].source.page = x[3].source.page;
  });
  reject((x) => {
    x[2].source.page = "https://wordpress.org.evil.invalid/photos/photo/foo/";
  });
  reject((x) => {
    x[2].source.downloadUrl = "http://pd.w.org/2026/test.webp";
  });
  reject((x) => {
    x[2].license.url = "https://creativecommons.org/licenses/by-sa/4.0/";
  });
  reject((x) => {
    x[2].modifications.en = "";
  });
  const commons = structuredClone(entries);
  commons[2].source.page =
    "https://commons.wikimedia.org/wiki/File:Illustration.webp";
  commons[2].source.downloadUrl =
    "https://upload.wikimedia.org/wikipedia/commons/a/b/Illustration.webp";
  commons[2].license = {
    name: "CC BY 4.0",
    url: "https://creativecommons.org/licenses/by/4.0/",
  };
  assert.equal(
    parseDemoManifest({ items: commons })[2].license.name,
    "CC BY 4.0",
  );
});

test("S38 media loader checks actual dimensions, WebP and digest before database work", async (t) => {
  const root = await fs.realpath(os.tmpdir());
  const dir = await fs.mkdtemp(path.join(root, "globalsite-s38-test-media-"));
  t.after(async () => {
    assert.equal(path.dirname(dir), root);
    assert.match(
      path.basename(dir),
      /^globalsite-s38-test-media-[A-Za-z0-9]+$/,
    );
    await fs.rm(dir, { recursive: true, force: true });
  });
  const rows = manifestRows();
  for (const [i, row] of rows.entries()) {
    const body = await sharp({
      create: {
        width: row.width,
        height: row.height,
        channels: 3,
        background: { r: 40 + 7 * i, g: 70 + 5 * i, b: 55 + 2 * i },
      },
    })
      .webp()
      .toBuffer();
    row.sha256 = createHash("sha256").update(body).digest("hex");
    await fs.writeFile(path.join(dir, row.file), body);
  }
  const index = path.join(dir, "manifest.json");
  await fs.writeFile(index, JSON.stringify({ items: rows }));
  assert.equal((await loadDemoMedia(dir)).length, neededMediaIds.length);
  ++rows[0].width;
  await fs.writeFile(index, JSON.stringify({ items: rows }));
  await assert.rejects(loadDemoMedia(dir), /^Error: S38_DEMO_MEDIA_INVALID$/);
  --rows[0].width;
  await fs.writeFile(index, JSON.stringify({ items: rows }));
  await fs.writeFile(path.join(dir, rows[0].file), "wrong bytes");
  await assert.rejects(loadDemoMedia(dir), /^Error: S38_DEMO_MEDIA_INVALID$/);
});

function draftFixture(credits = manifestRows()) {
  const productIds = Object.fromEntries(
    productSkus.map((sku, i) => [sku, mockId(i + 1)]),
  ) as ProductIds;
  const assets = Object.fromEntries(
    credits.map((credit, i) => [
      credit.id,
      { id: mockId(i + 30), alt: credit.alt.en },
    ]),
  ) as FixtureAssets;
  return {
    assets,
    productIds,
    credits,
    ...buildFixtureDrafts(assets, productIds, credits),
  };
}

test(
  "optional S38 release preflight decodes the actual credited package",
  {
    skip: process.env.S38_VERIFY_PACKAGED_MEDIA !== "1",
  },
  async () => {
    const dir = await fs.realpath(
      path.resolve(__dirname, "../demo/verona-media"),
    );
    const media = await loadDemoMedia(dir);
    assert.equal(media.length, 28);
    const drafted = draftFixture(media.map((item) => item.credit));
    assert.equal(Object.keys(drafted.pages).length, 14);
  },
);

test("full S38 catalog drafts use real path graph, candidate facts, applicable specs and unique FAQs", () => {
  const data = draftFixture();
  const { plan, site, facts, pages, assets, productIds } = data;
  assert.equal(plan.nodes.length, 14);
  assert.equal(Object.keys(pages).length, plan.nodes.length);
  assert.ok(facts.length <= 100, "must fit within S37's preview snapshot cap");
  assert.equal(facts.length, 94);
  for (const f of facts) {
    assert.equal(f.status, "candidate");
    assert.equal(f.demoOnly, true);
    assert.equal(f.source.kind, "demo-fixture");
    assert.equal(f.source.quote, f.value);
    assert.equal(
      sourceSchema.safeParse(f.source).success,
      false,
      "no customer/API ingest of synthetic facts",
    );
  }
  const allQuestions = Object.values(pages).flatMap((page) =>
    page.blocks.flatMap((b) => b.faq.map((f) => f.question)),
  );
  assert.ok(allQuestions.length >= plan.nodes.length * 2);
  assert.equal(new Set(allQuestions).size, allQuestions.length);
  for (const product of fixtureProducts) {
    const productId = productIds[product.sku];
    const node = plan.nodes.find((x) => x.productId === productId)!;
    assert.equal(node.path, productPath(product));
    assert.equal(
      plan.nodes.find((x) => x.key === node.parentKey)?.path,
      `/products/${product.category}`,
    );
    assert.equal(
      plan.nodes.find((x) => x.key === `${product.category}`)?.parentKey,
      "products",
    );
    const assetIds = angles.map(
      (angle) => assets[`${product.sku}-${angle}`].id,
    );
    const input = productInput.parse(catalogInput(product, assetIds));
    assert.equal(input.sku, product.sku.toUpperCase());
    assert.equal(input.category, categoryLabels[product.category]);
    const detail = pages[product.sku];
    const specs = detail.blocks.find((b) => b.key === "specs")!;
    assert.deepEqual(input.specTable, specs.table);
    assert.ok(specs.table!.rows.length >= 10);
    assert.ok(specs.table!.rows.some((r) => /Packaging/.test(r[0])));
    assert.ok(specs.table!.rows.some((r) => /Minimum order/.test(r[0])));
    assert.ok(specs.table!.rows.some((r) => /lead time/.test(r[0])));
    const gallery = detail.blocks.find((b) => b.type === "gallery")!;
    assert.deepEqual(
      gallery.items!.map((x) => x.assetId),
      assetIds,
    );
    assert.equal(new Set(gallery.items!.map((x) => x.assetId)).size, 3);
    if (product.category === "accessories") {
      assert.doesNotMatch(
        specs.table!.rows.flat().join(" "),
        /voltage|\d+\s*(?:V|W|kW)\b|motor rating/i,
      );
    }
    const ctx = {
      productId,
      type: "product",
      productIds: site.productIds,
      language: "en",
      brandName: site.name,
      requiredProductSections: plan.strategy?.productSections,
      paths: plan.nodes.map((n) => n.path),
      identifiers: validationIdentifiers(
        site.name,
        fixtureProducts,
        plan.nodes,
      ),
    };
    assert.deepEqual(
      validatePage(detail, facts, { ...ctx, allowDemoFacts: true }),
      [],
    );
    assert.ok(
      validatePage(detail, facts, { ...ctx, allowDemoFacts: false }).some(
        (issue) => issue.code === "FACT_REFERENCE_STALE",
      ),
    );
  }
});

test("S38 seven home slots and SKU-specific exact claims render via the real storefront", () => {
  const { assets, productIds, site, plan, facts, pages, credits } =
    draftFixture();
  assert.deepEqual(
    pages.home.blocks.map((b) => b.key),
    [
      "s38-coffee-hero",
      "s38-coffee-trust-metrics",
      "s38-canvas-product-grid",
      "s38-coffee-applications",
      "s38-coffee-factory-qc",
      "s38-coffee-oem-process",
      "s38-coffee-faq",
    ],
  );
  const matrix = pages.home.blocks.find(
    (b) => b.key === "s38-canvas-product-grid",
  )!;
  assert.equal(matrix.items!.length, featuredSkus.length);
  for (const [model, label, value] of matrix.table!.rows) {
    const card = matrix.items!.find((i) => i.title === model)!;
    const product = fixtureProducts.find((p) => p.name === model)!;
    const key = Object.entries(COFFEE_SPEC_LABELS).find(
      ([, title]) => title === label,
    )![0] as CoffeeSpecKey;
    assert.ok(
      facts.some(
        (f) =>
          f.subjectId === productIds[product.sku] &&
          card.refs.some((r) => r.factId === f._id) &&
          coffeeSpecValue(key, f) === value,
      ),
    );
  }
  const snapshot: Snapshot = {
    site: { ...site, ...siteFlags, plan },
    pages: plan.nodes.map((n) => ({
      ...pages[n.key],
      path: n.path,
      type: n.type,
      productId: n.productId,
    })),
    products: fixtureProducts.map((p) => ({
      id: productIds[p.sku],
      name: p.name,
      category: categoryLabels[p.category],
      assetIds: angles.map((angle) => assets[`${p.sku}-${angle}`].id),
    })),
    facts,
    assets: Object.fromEntries(
      credits.map((c) => [
        assets[c.id].id,
        {
          path: `/api/v1/assets/${assets[c.id].id}`,
          width: c.width,
          height: c.height,
          mime: "image/webp",
          concept: true,
        },
      ]),
    ),
    settings: { canonicalBaseUrl: "https://preview.invalid" },
    createdAt: new Date(0).toISOString(),
  };
  const html = (p: string) =>
    renderStaticPage(snapshot, snapshot.pages.find((x) => x.path === p)!, {
      canvas: true,
    });
  const home = html("/");
  assert.match(home, /data-endpoint=""/);
  assert.match(home, /data-inquiry-fields disabled/);
  assert.match(home, /href="\/media-sources"/);
  assert.match(home, /class="concept-note">Industry reference photo/);
  assert.match(home, /Demo figures/);
  assert.doesNotMatch(home, /confirmed figures/i);
  assert.doesNotMatch(home, /href="\/catalogue\.html"/);
  assert.match(home, /<dt>Voltage<\/dt><dd>220–240 V, single-phase<\/dd>/);
  assert.doesNotMatch(home, /data-lightbox-trigger/); // The home uses context cards; only the detail galleries open a lightbox.
  const catalogue = html("/products");
  for (const [c, count] of [
    ["machines", 3],
    ["grinders", 2],
    ["accessories", 2],
  ] as const) {
    assert.equal(
      [
        ...catalogue.matchAll(
          new RegExp(`data-product-card data-category="/products/${c}"`, "g"),
        ),
      ].length,
      count,
    );
    assert.match(catalogue, new RegExp(`<option value="/products/${c}">`));
    assert.equal(
      [...html(`/products/${c}`).matchAll(/data-product-card /g)].length,
      count,
    );
  }
  for (const product of fixtureProducts) {
    const detail = html(productPath(product));
    assert.equal([...detail.matchAll(/data-lightbox-trigger/g)].length, 3);
    for (const angle of angles)
      assert.match(detail, new RegExp(assets[`${product.sku}-${angle}`].id));
    assert.match(
      detail,
      /<caption>Specifications and purchasing terms<\/caption>/,
    );
    assert.doesNotMatch(detail, /data-endpoint="[^"]+/);
  }
  const rights = html("/media-sources");
  assert.ok(rights.includes(credits[0].source.page));
  assert.ok(rights.includes(credits[0].license.url));
  assert.ok(rights.includes(credits[0].modifications.en));
  assert.equal(parseDocument(home).type, "root");
});
