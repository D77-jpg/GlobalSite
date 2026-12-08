// Offline S38 quality regression. Run from the repository root after npm ci and
// `npx playwright install --with-deps chromium` (Linux CI; omit --with-deps on Windows).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import fs from "node:fs/promises";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { launch } from "chrome-launcher";
import { HtmlValidate } from "html-validate";
import lighthouse from "lighthouse";

const repository = fileURLToPath(new URL("../../", import.meta.url));
const require = createRequire(
  new URL("../../server/package.json", import.meta.url),
);
const { Parser } = require("htmlparser2");
const sharp = require("sharp");
const viewports = [
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 1000 },
];
const scoreFloor = 90;
const time = "2026-01-01T00:00:00.000Z";
const protectedHeaders = {
  "Cache-Control": "private, no-store",
  "Content-Security-Policy":
    "default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
};
const types = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".xml": "application/xml",
};
const validator = new HtmlValidate({
  extends: ["html-validate:recommended"],
  rules: {
    // Same compatibility exceptions as S5; layout/heading and disabled RFQ
    // are checked explicitly against each rendered S38 fixture page below.
    "no-inline-style": "off",
    "heading-level": "off",
    "wcag/h32": "off",
    "form-dup-name": [
      "error",
      { shared: ["radio", "checkbox", "submit", "button", "reset"] },
    ],
  },
});

function stableId(kind, name) {
  return createHash("sha256")
    .update(`s38-quality:${kind}:${name}`)
    .digest("hex")
    .slice(0, 24);
}

function modules() {
  // Read current TS directly, avoiding stale dist or writing over another build.
  // No seed CLI, database connection, fixture mutation, or release path is used.
  const unregister = require("tsx/cjs/api").register();
  try {
    return {
      ...require("./src/config.ts"),
      ...require("./src/scripts/s38-demo-data.ts"),
      ...require("./src/scripts/s38-demo-pages.ts"),
      ...require("./src/scripts/s38-demo-media.ts"),
      ...require("./src/services/static-builder.service.ts"),
      ...require("./src/services/storefront-presets.ts"),
      ...require("./src/validators/sites.validator.ts"),
    };
  } finally {
    unregister();
  }
}

async function fixtureCorpus(m) {
  const directory = await fs.realpath(
    path.join(repository, "server/demo/verona-media"),
  );
  const media = await m.loadDemoMedia(directory);
  const assetInputs = new Map();
  const assetSlots = Object.fromEntries(
    media.map(({ credit, body }) => {
      const id = stableId("asset", credit.id);
      assetInputs.set(id, body);
      return [credit.id, { id, alt: credit.alt.en }];
    }),
  );
  const products = m.fixtureProducts.map((product) => ({
    id: stableId("product", product.sku),
    name: product.name,
    category: m.categoryLabels[product.category],
    assetIds: m.angles.map((angle) => assetSlots[`${product.sku}-${angle}`].id),
  }));
  const ids = Object.fromEntries(
    m.fixtureProducts.map((p, i) => [p.sku, products[i].id]),
  );
  assert.equal(
    products.length,
    7,
    "The S38 acceptance corpus expects seven real fixture detail routes",
  );
  assert.equal(
    assetInputs.size,
    28,
    "The S38 acceptance corpus expects all 28 packaged photos",
  );
  const plan = m.plan.parse(m.fixturePlan(ids));
  const facts = m.catalogFactSeeds.map(({ key, sku, type, value, unit }) => ({
    id: stableId("fact", key),
    key,
    subjectType: sku ? "product" : "organization",
    ...(sku ? { subjectId: ids[sku] } : {}),
    type,
    value,
    unit,
    status: "candidate",
    revision: 1,
  }));
  const refs = new Map(
    facts.map(({ id, key, revision }) => [key, { factId: id, revision }]),
  );
  const drafts = m.fixturePages(
    assetSlots,
    refs,
    media.map((entry) => entry.credit),
  );
  assert.equal(
    plan.nodes.length,
    14,
    "The acceptance corpus expects all fourteen planned pages",
  );
  assert.deepEqual(
    Object.keys(drafts).sort(),
    plan.nodes.map((p) => p.key).sort(),
  );
  const pages = plan.nodes.map((node) => ({
    ...m.pageInput.parse(drafts[node.key]),
    id: stableId("page", node.key),
    nodeKey: node.key,
    path: node.path,
    type: node.type,
    productId: node.productId,
  }));
  const snapshot = {
    site: {
      ...m.siteFlags,
      id: stableId("site", "private-verona"),
      name: m.fixtureName,
      templateId: "adaptive",
      language: "en",
      logoId: null,
      brandColor: "#304d69",
      productIds: products.map(({ id }) => id),
      plan,
      buyerProfile: {
        businessModel: "manufacturer",
        audiences: [
          "Specialty café buyers",
          "Hotel equipment teams",
          "Multi-site procurement",
        ],
        primaryAction: "quote",
      },
    },
    pages,
    products,
    facts,
    assets: {},
    createdAt: time,
    settings: { canonicalBaseUrl: "https://s38-preview.invalid/" },
    inquiry: { enabled: false },
  };
  const readFixtureImages = async (id, variant) => {
    const body = assetInputs.get(id);
    assert(
      body && variant === "webp",
      "Unexpected image lookup outside the S38 corpus",
    );
    return { body, mime: "image/webp", asset: { generatedConcept: true } };
  };
  return { snapshot, readFixtureImages };
}

// SEO cannot pass on a correctly non-indexable demo. Separate local-only
// synthetic inputs exercise the real storefront's indexable output; never
// remove demoOnly/noindex from Verona or promote its candidate facts.
async function publicEquivalent(origin, theme, buildStatic) {
  const id = stableId("asset", "seo-geometric-sample");
  const body = await sharp(
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="750"><rect width="1200" height="750" fill="#e3e8eb"/><path fill="#486272" d="M150 610h900v70H150zM237 202h720v349H237z"/><path fill="#bccace" d="M285 260h624v126H285z"/><path fill="#293d4b" d="M338 432h502v45H338z"/></svg>',
    ),
  )
    .webp()
    .toBuffer();
  const name = "Sample Coffee Layout";
  const detail = "/products/coffee-station";
  const choice = stableId("product", "seo-sample");
  const page = (url, key, type, title, headline, lead) => ({
    id: stableId("seo-page", key),
    nodeKey: key,
    path: url,
    type,
    ...(type === "product" ? { productId: choice } : {}),
    title: `${title} | ${name}`,
    metaDescription: lead,
    refs: [],
    presentation: {
      headline,
      summary: lead,
      navigationLabel: title,
      primaryActionLabel:
        type === "product" ? "Review inquiry fields" : "See the sample range",
      primaryActionTarget: type === "product" ? "inquiry" : "collection",
      heroLayout: type === "product" ? "split" : "editorial",
    },
    blocks: [
      {
        key: "image",
        type: "image",
        assetId: id,
        alt: "Geometric illustration of a coffee station",
        design: {
          fit: "contain",
          ratio: "landscape",
          frame: "story",
          focus: "center",
        },
      },
      {
        key: "planning",
        type: "text",
        heading: "Planning the counter layout",
        body: "Review the work surface, service area and pickup route before choosing equipment. The example illustrates how a catalogue introduces a range and how a detail page helps readers find the information that belongs in a purchasing brief.",
      },
      ...(type === "home"
        ? [
            {
              key: "range",
              type: "product-grid",
              heading: "Browse the sample range",
              body: "Open the sample to explore the information layout.",
            },
          ]
        : []),
    ],
  });
  const pages = [
    page(
      "/",
      "home",
      "home",
      "Coffee layout sample",
      "A sample coffee counter",
      "Explore a sample catalogue layout for coffee equipment, and see how the web page organizes product information and purchasing questions.",
    ),
    page(
      detail,
      "station",
      "product",
      "Coffee station layout",
      "Plan the coffee station",
      "Review a sample layout for a coffee station information page, including planning guidance and an example inquiry section.",
    ),
  ];
  const snapshot = {
    site: {
      id: stableId("seo-site", "separate-synthetic-input"),
      name,
      templateId: "adaptive",
      language: "en",
      brandColor: "#304d69",
      storefrontRecipe: "coffee-home-v1",
      storefrontTheme: theme,
      productIds: [choice],
      buyerProfile: {
        businessModel: "manufacturer",
        primaryAction: "quote",
        audiences: ["Coffee equipment buyers"],
      },
      plan: {
        nodes: pages.map((p) => ({
          key: p.nodeKey,
          path: p.path,
          type: p.type,
          title: p.title,
        })),
      },
    },
    pages,
    facts: [],
    assets: {},
    settings: { canonicalBaseUrl: `${origin}/` },
    products: [
      {
        id: choice,
        name: "Coffee station layout",
        category: null,
        assetIds: [id],
      },
    ],
    createdAt: time,
    inquiry: { enabled: false },
  };
  const built = await buildStatic(
    snapshot,
    async (key, variant) => {
      assert(
        key === id && variant === "webp",
        "Unexpected synthetic asset lookup",
      );
      return { body, mime: "image/webp", asset: {} };
    },
    "review",
  );
  return { built, paths: ["/", detail] };
}

const own = (files, name) =>
  Object.hasOwn(files, name) ? files[name] : undefined;
const prettyPath = (url) =>
  url === "/" || path.posix.extname(url) ? url : `${url.replace(/\/$/, "")}/`;
function fileAt(files, pathname) {
  try {
    const name = decodeURIComponent(pathname).replace(/^\//, "");
    if (
      /[%\\]/.test(name) ||
      name.includes("\u0000") ||
      name.split("/").some((s) => s === ".." || s === ".")
    )
      return null;
    if (own(files, name)) return name;
    if (path.posix.extname(name)) return null;
    const index = name ? `${name.replace(/\/$/, "")}/index.html` : "index.html";
    return own(files, index) ? index : null;
  } catch {
    return null;
  }
}

async function listeningBundle(noindex) {
  let files = Object.create(null),
    gzipped = Object.create(null),
    origin;
  const server = http.createServer({ requestTimeout: 10000 }, (req, res) => {
    const headers = noindex
      ? { ...protectedHeaders, "X-Robots-Tag": "noindex, nofollow" }
      : protectedHeaders;
    const target = req.url ?? "";
    if (
      req.headers.host !== new URL(origin).host ||
      !["GET", "HEAD"].includes(req.method) ||
      !/^\/(?!\/)/.test(target) ||
      /[?#]/.test(target)
    ) {
      res.writeHead(404, headers).end();
      return;
    }
    const key = fileAt(files, target);
    if (!key) {
      res.writeHead(404, headers).end();
      return;
    }
    const withGzip =
      /(?:^|[, ])gzip(?:[, ]|$)/i.test(
        String(req.headers["accept-encoding"] ?? ""),
      ) && own(gzipped, key);
    const bytes = withGzip ? gzipped[key] : files[key];
    res.writeHead(200, {
      ...headers,
      ...(own(gzipped, key) ? { Vary: "Accept-Encoding" } : {}),
      ...(withGzip ? { "Content-Encoding": "gzip" } : {}),
      "Content-Type":
        types[path.posix.extname(key)] ?? "application/octet-stream",
      "Content-Length": bytes.byteLength,
    });
    res.end(req.method === "HEAD" ? undefined : bytes);
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen({ port: 0, host: "127.0.0.1", exclusive: true }, () => {
      server.removeListener("error", reject);
      resolve();
    });
  });
  origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    use(next) {
      files = next;
      // Match HTTP compression used by a normal static host; never compress already encoded media.
      gzipped = Object.fromEntries(
        Object.entries(next)
          .filter(
            ([name, data]) =>
              /\.(?:css|html|js|json|xml|svg|txt)$/.test(name) &&
              data.byteLength >= 512,
          )
          .map(([name, data]) => [name, gzipSync(data)]),
      );
    },
    async close() {
      const done = new Promise((resolve) => server.close(resolve));
      server.closeAllConnections();
      await done;
    },
  };
}

function htmlIndex(html) {
  const info = {
    ids: new Set(),
    links: [],
    robots: "",
    jsonLd: 0,
    forms: [],
    endpoints: [],
    accreditations: [],
  };
  new Parser({
    onopentag(tag, a) {
      if (a.id) info.ids.add(a.id);
      if (tag === "a" && Object.hasOwn(a, "href")) info.links.push(a.href);
      if (tag === "meta" && a.name?.toLowerCase() === "robots")
        info.robots = a.content ?? "";
      if (tag === "script" && a.type === "application/ld+json") info.jsonLd++;
      if (tag === "fieldset" && Object.hasOwn(a, "data-inquiry-fields"))
        info.forms.push(Object.hasOwn(a, "disabled"));
      if (tag === "form" && Object.hasOwn(a, "data-gs-inquiry"))
        info.endpoints.push(a["data-endpoint"]);
      for (const link of [a.href, a.src].filter(Boolean))
        if (
          /verona-compliance|(?:^|\/)(?:ce|ul|nsf|iso9001)\.svg(?:$|[?#])/i.test(
            link,
          )
        )
          info.accreditations.push(link);
    },
  }).end(html);
  return info;
}

async function inspectHtml(built, routes, origin, mode) {
  const problems = built.report.issues.map((entry) => ({
    code: "BUILDER_REPORT",
    file: entry,
  }));
  const index = new Map();
  let filesChecked = 0;
  for (const [file, body] of Object.entries(built.files)) {
    if (!file.endsWith(".html")) continue;
    const html = Buffer.from(body).toString("utf8");
    index.set(file, htmlIndex(html));
    const result = await validator.validateString(html, file);
    filesChecked++;
    for (const error of result.results.flatMap((item) => item.messages))
      if (error.severity === 2)
        problems.push({
          code: "HTML_INVALID",
          file,
          line: error.line,
          column: error.column,
          rule: error.ruleId,
          message: error.message,
        });
    for (const ref of index.get(file).accreditations)
      problems.push({ code: "ACCREDITATION_ARTWORK_EXPOSED", file, ref });
  }
  for (const [file, entry] of index) {
    const base = new URL(
      `/${file === "index.html" ? "" : file.replace(/\/index\.html$/, "/")}`,
      origin,
    );
    for (const raw of new Set(entry.links)) {
      if (!raw?.trim()) {
        problems.push({ code: "EMPTY_ANCHOR", file });
        continue;
      }
      let href;
      try {
        href = new URL(raw, base);
      } catch {
        problems.push({ code: "INVALID_ANCHOR", file, href: raw });
        continue;
      }
      if (href.origin !== origin) continue; // visible source credits are not followed or fetched
      const target = fileAt(built.files, href.pathname);
      if (!target) {
        problems.push({ code: "BROKEN_HREF", file, href: raw });
        continue;
      }
      if (href.hash && index.has(target)) {
        let fragment;
        try {
          fragment = decodeURIComponent(href.hash.slice(1));
        } catch {
          fragment = null;
        }
        if (!fragment || !index.get(target).ids.has(fragment))
          problems.push({ code: "BROKEN_FRAGMENT", file, href: raw });
      }
    }
  }
  for (const route of routes) {
    const file = fileAt(built.files, route);
    const entry = index.get(file);
    if (!entry) {
      problems.push({ code: "MISSING_PAGE_HTML", route });
      continue;
    }
    if (
      mode === "private" &&
      (!/\bnoindex\b/i.test(entry.robots) ||
        entry.jsonLd ||
        entry.forms.length !== 1 ||
        !entry.forms[0] ||
        entry.endpoints.length !== 1 ||
        entry.endpoints[0] !== "")
    )
      problems.push({
        code: "DEMO_PRIVACY_MARKERS",
        route,
        robots: entry.robots,
        schemaCount: entry.jsonLd,
        disabledFieldsets: entry.forms.length,
        hasEndpoint: entry.endpoints.some(Boolean),
      });
    if (mode === "seo" && (/\bnoindex\b/i.test(entry.robots) || !entry.jsonLd))
      problems.push({ code: "SYNTHETIC_INDEXABILITY", route });
  }
  return { filesChecked, problems };
}

async function measure(page, expected, width) {
  return page.evaluate(
    ({ expected, width }) => {
      const box = (n) => n?.getBoundingClientRect();
      const all = (selector) => [...document.querySelectorAll(selector)];
      const trim = (s) => (s ?? "").trim().replace(/\s+/g, " ");
      const round = (number) => Math.round(number * 10) / 10;
      const title = all(".hero h1");
      const heading = title[0];
      const headBox = box(heading);
      const hero = document.querySelector(".hero");
      const heroImage = hero?.querySelector(".hero-visual img");
      const firstAction = document.querySelector(".hero-actions a.cta");
      const callBox = box(firstAction);
      const viewport = document.documentElement.clientWidth;
      const visible = (n) => {
        const r = box(n);
        return (
          !!r &&
          r.width > 0 &&
          r.height > 0 &&
          getComputedStyle(n).visibility !== "hidden"
        );
      };
      const textRects = (n) => {
        if (!n) return [];
        const range = document.createRange();
        range.selectNodeContents(n);
        return [...range.getClientRects()].filter(
          (r) => r.height > 1 && r.width > 1,
        );
      };
      const headRects = textRects(heading);
      const lines = new Set(headRects.map((r) => Math.round(r.top))).size;
      const pageScrollWidth = Math.max(
        document.documentElement.scrollWidth,
        document.body.scrollWidth,
      );
      const issues = [];
      const add = (code, detail) => issues.push({ code, ...detail });
      const clipAncestors = (n, r) => {
        for (
          let parent = n;
          parent && parent !== document.body;
          parent = parent.parentElement
        ) {
          const css = getComputedStyle(parent),
            bounds = box(parent);
          if (
            (/^(hidden|clip)$/.test(css.overflowX) &&
              (r.left < bounds.left - 2 || r.right > bounds.right + 2)) ||
            (/^(hidden|clip)$/.test(css.overflowY) &&
              (r.top < bounds.top - 2 || r.bottom > bounds.bottom + 2))
          )
            return parent.id || parent.className || parent.localName;
        }
        return null;
      };
      if (pageScrollWidth > viewport + 1) {
        const outside = all("main section, main table, .site-header, footer")
          .filter((n) => visible(n) && box(n).right > viewport + 1)
          .slice(0, 8)
          .map((n) => n.id || n.className || n.localName);
        add("HORIZONTAL_OVERFLOW", {
          scrollWidth: pageScrollWidth,
          viewport,
          outside,
        });
      }
      if (
        title.length !== 1 ||
        trim(heading?.textContent) !== trim(expected.headline) ||
        !visible(heading)
      )
        add("H1_NOT_RENDERED", {
          count: title.length,
          text: trim(heading?.textContent),
          expected: expected.headline,
        });
      if (
        !lines ||
        lines > (width < 768 ? 5 : 4) ||
        (headBox?.width ?? 0) < (width >= 1440 ? 320 : width >= 768 ? 216 : 180)
      )
        add("HERO_HEADING_CRAMPED", {
          lines,
          width: round(headBox?.width ?? 0),
        });
      for (const [element, rects, kind] of [
        [heading, headRects, "H1"],
        [firstAction, textRects(firstAction), "CTA"],
      ]) {
        const over = rects.find(
          (r) =>
            r.left < -2 || r.right > viewport + 2 || clipAncestors(element, r),
        );
        if (over)
          add("HERO_TEXT_CLIPPED", {
            kind,
            clippedBy: clipAncestors(element, over) ?? "viewport",
            left: round(over.left),
            right: round(over.right),
          });
      }
      if (
        !firstAction ||
        !trim(firstAction.textContent) ||
        !visible(firstAction)
      )
        add("PRIMARY_CTA_NOT_VISIBLE", {});
      if (heroImage && !visible(heroImage)) add("HERO_VISUAL_NOT_VISIBLE", {});
      if (expected.heroImage && !heroImage) add("HERO_IMAGE_MISSING", {});
      if (document.querySelectorAll(".catalog-section.line-sheet").length)
        add("LEGACY_LAYOUT_LEAK", {});
      if (
        !document.body.classList.contains(`storefront-${expected.theme}`) ||
        !document.body.classList.contains("coffee-storefront")
      )
        add("PRESET_NOT_APPLIED", { classes: document.body.className });
      if (all(".desktop-nav > a, .desktop-nav > details").length > 5)
        add("TOO_MANY_NAV_ENTRIES", {});
      const images = all("main img");
      const knownImage = (img) => img.getAttribute("src")?.split("/").at(-1);
      const broken = images
        .filter((img) => !img.complete || !img.naturalWidth)
        .map(knownImage);
      if (broken.length) add("BROKEN_IMAGE", { files: [...new Set(broken)] });
      const contain = images.filter((img) =>
        img
          .closest(".fit-contain,.fit-cover")
          ?.classList.contains("fit-contain"),
      );
      if (expected.contain && contain.length === 0)
        add("CONTAIN_INTENT_LOST", {});
      for (const img of contain) {
        const css = getComputedStyle(img);
        if (css.objectFit !== "contain")
          add("CONTAIN_OVERRIDDEN", {
            slot: img.closest("section")?.id || "hero",
            fit: css.objectFit,
            file: knownImage(img),
          });
      }
      if (images.length && !all("main .concept-note").length)
        add("ILLUSTRATION_LABEL_MISSING", {});
      if (
        expected.type === "product" &&
        all("#block-product-gallery img").length !== 3
      )
        add("GALLERY_INCOMPLETE", {
          count: all("#block-product-gallery img").length,
        });
      const misplaced = [];
      const controls = [
        firstAction,
        ...all('.product-guide a[href^="#"]'),
      ].filter(Boolean);
      for (const a of controls) {
        const href = a.getAttribute("href") ?? "";
        if (!href.startsWith("#")) continue;
        let id;
        try {
          id = decodeURIComponent(href.slice(1));
        } catch {
          id = "";
        }
        const target = document.getElementById(id);
        if (!trim(a.innerText) || !target || !visible(target)) {
          misplaced.push({ href, reason: "missing target or visual label" });
          continue;
        }
        target.scrollIntoView({ block: "start", behavior: "instant" });
        const goal = target.matches("h1,h2,h3,dt")
          ? target
          : (target.querySelector("h1,h2,h3,dt") ?? target);
        const goalBox = box(goal);
        const anchorLabel = trim(goal.textContent);
        const stickyBottom = Math.max(
          0,
          ...all(".site-header,.product-guide")
            .filter((n) => {
              const info = getComputedStyle(n),
                r = box(n);
              return (
                visible(n) &&
                (info.position === "fixed" ||
                  (info.position === "sticky" &&
                    r.top <= (parseFloat(info.top) || 0) + 2))
              );
            })
            .map((n) => box(n).bottom),
        );
        if (
          !anchorLabel ||
          goalBox.bottom <= stickyBottom + 1 ||
          goalBox.top < stickyBottom - 2 ||
          goalBox.top > innerHeight - 16
        )
          misplaced.push({
            href,
            target: anchorLabel.slice(0, 120),
            targetTop: round(goalBox.top),
            stickyBottom: round(stickyBottom),
            reason: "landing is obscured or not visible",
          });
      }
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      if (misplaced.length)
        add("UNCLEAR_ANCHOR_LANDING", { anchors: misplaced });
      const hcss = heading ? getComputedStyle(heading) : null;
      return {
        width,
        height: document.documentElement.scrollHeight,
        viewport,
        scrollWidth: pageScrollWidth,
        h1: {
          text: trim(heading?.textContent),
          width: round(headBox?.width ?? 0),
          lines,
          font: hcss?.fontFamily,
          fontSize: hcss?.fontSize,
        },
        hero: {
          height: round(box(hero)?.height ?? 0),
          ctaWithinFold: !!callBox && callBox.bottom <= innerHeight,
          imageFit: heroImage && getComputedStyle(heroImage).objectFit,
          imagePosition:
            heroImage && getComputedStyle(heroImage).objectPosition,
          background: hero && getComputedStyle(hero).backgroundColor,
        },
        images: images.length,
        containImages: contain.length,
        anchorsChecked: controls.filter((a) =>
          a.getAttribute("href")?.startsWith("#"),
        ).length,
        issues,
      };
    },
    { expected, width },
  );
}

async function settleLayoutState(page) {
  // Loading an entire offscreen dropdown in a script-free context can leave browser-native
  // deferred images incomplete. Check actual content photos, not images in closed menus.
  const done = await page.evaluate(async () => {
    const images = [...document.querySelectorAll("main img")].filter((img) => {
      const bounds = img.getBoundingClientRect();
      return bounds.width > 0 && bounds.height > 0;
    });
    for (const img of images) img.loading = "eager";
    let timeout;
    try {
      return await Promise.race([
        Promise.all([
          document.fonts.ready,
          ...images.map((img) => img.decode().catch(() => undefined)),
        ]).then(() => true),
        new Promise((resolve) => {
          timeout = setTimeout(() => resolve(false), 3500);
        }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
  });
  assert(
    done,
    "Content fonts or photos did not settle within the browser probe deadline",
  );
}

async function settlePage(page, origin, route) {
  const response = await page.goto(origin + prettyPath(route), {
    waitUntil: "load",
    timeout: 15000,
  });
  assert(response?.ok(), `Missing fixture route ${route}`);
  assert.match(response.headers()["x-robots-tag"] ?? "", /\bnoindex\b/i);
  await settleLayoutState(page);
}

async function inspectLayout(
  browser,
  origin,
  snapshot,
  folder,
  captureScreenshots,
) {
  const prevented = new Set();
  const context = await browser.newContext({
    javaScriptEnabled: false,
    serviceWorkers: "block",
    acceptDownloads: false,
    reducedMotion: "reduce",
    locale: "en-US",
  });
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      prevented.add(url.origin);
      return route.abort();
    }
    return route.continue();
  });
  const rows = [],
    screenshots = [];
  try {
    const page = await context.newPage();
    for (const planPage of snapshot.pages) {
      const checks = [];
      rows.push({
        path: planPage.path,
        key: planPage.nodeKey,
        type: planPage.type,
        checks,
      });
      const expected = {
        theme: snapshot.site.storefrontTheme,
        type: planPage.type,
        headline: planPage.presentation.headline,
        heroImage:
          !(
            snapshot.site.storefrontTheme === "flagship-editorial" &&
            planPage.type === "category"
          ) && planPage.blocks.some((b) => b.type === "image" && b.assetId),
        contain: planPage.blocks.some(
          (b) =>
            b.design?.fit === "contain" &&
            (b.assetId || b.items?.some((item) => item.assetId)),
        ),
      };
      for (const viewport of viewports) {
        try {
          await page.setViewportSize(viewport);
          await settlePage(page, origin, planPage.path);
          checks.push(await measure(page, expected, viewport.width));
        } catch (error) {
          checks.push({
            width: viewport.width,
            issues: [
              {
                code: "BROWSER_PROBE_FAILED",
                message: String(error.message).split("\n")[0],
              },
            ],
          });
        }
      }
    }
    const height = (row) =>
      Math.max(0, ...row.checks.map((check) => check.height ?? 0));
    const longest = rows
      .filter((row) => row.type === "product")
      .sort((a, b) => height(b) - height(a) || a.path.localeCompare(b.path))[0];
    const home = rows.find((row) => row.type === "home");
    assert(home && longest);
    for (const row of captureScreenshots ? [home, longest] : []) {
      for (const viewport of viewports) {
        try {
          await page.setViewportSize(viewport);
          await settlePage(page, origin, row.path);
          const name = `${row.key}-${viewport.width}`;
          const files = [`${name}-full.jpg`, `${name}-fold.jpg`];
          await page.screenshot({
            path: path.join(folder, files[0]),
            fullPage: true,
            type: "jpeg",
            quality: 86,
            animations: "disabled",
            timeout: 15000,
          });
          await page.screenshot({
            path: path.join(folder, files[1]),
            type: "jpeg",
            quality: 86,
            animations: "disabled",
            timeout: 15000,
          });
          screenshots.push({ route: row.path, width: viewport.width, files });
        } catch (error) {
          screenshots.push({
            route: row.path,
            width: viewport.width,
            error: String(error.message).split("\n")[0],
          });
        }
      }
    }
    return {
      rows,
      longestProduct: longest.path,
      screenshots,
      blockedOrigins: [...prevented],
    };
  } finally {
    await context.close();
  }
}

async function mobileAudit(chrome, origin, route, category, prefix) {
  const result = await lighthouse(origin + prettyPath(route), {
    port: chrome.port,
    onlyCategories: [category],
    output: ["json", "html"],
    logLevel: "error",
    formFactor: "mobile",
    screenEmulation: {
      mobile: true,
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      disabled: false,
    },
    maxWaitForLoad: 30000,
  });
  if (!result) throw Error("Lighthouse returned no result");
  const { lhr, report } = result;
  await Promise.all([
    fs.writeFile(`${prefix}.json`, report[0]),
    fs.writeFile(`${prefix}.html`, report[1]),
  ]);
  if (lhr.runtimeError)
    throw Error(`${lhr.runtimeError.code}: ${lhr.runtimeError.message}`);
  const score = lhr.categories[category]?.score;
  const metrics = Object.fromEntries(
    [
      "first-contentful-paint",
      "largest-contentful-paint",
      "total-blocking-time",
      "cumulative-layout-shift",
      "speed-index",
    ]
      .filter((name) => lhr.audits[name])
      .map((name) => [name, lhr.audits[name].displayValue]),
  );
  const diagnostics = lhr.categories[category].auditRefs
    .map((r) => lhr.audits[r.id])
    .filter(
      (audit) => audit && typeof audit.score === "number" && audit.score < 0.95,
    )
    .slice(0, 14)
    .map((audit) => ({
      id: audit.id,
      title: audit.title,
      display: audit.displayValue,
      score: audit.score,
    }));
  const externalRequests = [
    ...new Set(
      (lhr.audits["network-requests"]?.details?.items ?? []).flatMap((r) => {
        try {
          const href = new URL(r.url);
          return /^https?:$/.test(href.protocol) && href.origin !== origin
            ? [href.origin]
            : [];
        } catch {
          return [];
        }
      }),
    ),
  ];
  return {
    route,
    category,
    score: score == null ? null : Math.round(score * 1000) / 10,
    met:
      score != null &&
      score * 100 >= scoreFloor &&
      externalRequests.length === 0,
    metrics,
    diagnostics,
    externalRequests,
    artifacts: [
      `${path.basename(prefix)}.json`,
      `${path.basename(prefix)}.html`,
    ],
    lighthouseVersion: lhr.lighthouseVersion,
  };
}

const chromeFlags = [
  "--no-sandbox",
  "--disable-dev-shm-usage",
  "--disable-background-networking",
  "--disable-component-update",
  "--no-proxy-server",
  "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
];

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help")) {
    console.log(
      "Usage: node scripts/ops/s38-quality.mjs [--layout-only | --all-lighthouse] [--theme=ID] [--no-screenshots]\nDefault: all pages HTML/layout; mobile Lighthouse on homepage and longest product for each theme; separate local synthetic SEO. --all-lighthouse also runs performance on each fixture route.",
    );
    return;
  }
  assert(
    args.length <= 3 &&
      args.every(
        (arg) =>
          ["--layout-only", "--all-lighthouse", "--no-screenshots"].includes(
            arg,
          ) ||
          /^--theme=(?:precision-industrial|editorial-brand|wholesale-catalog)$/.test(
            arg,
          ),
      ),
    "Use --help for supported options",
  );
  const onlyLayout = args.includes("--layout-only");
  const allPerformance = args.includes("--all-lighthouse");
  const themeOnly = args.find((arg) => arg.startsWith("--theme="))?.slice(8);
  const captureScreenshots = !args.includes("--no-screenshots");
  const reportBase = path.join(repository, "test-results", "s38-quality");
  await fs.mkdir(reportBase, { recursive: true });
  const folder = await fs.mkdtemp(path.join(reportBase, "run-"));
  const m = modules();
  m.config.storage = path.join(folder, "build-work");
  m.config.storageDriver = "local";
  const summary = {
    version: 1,
    startedAt: new Date().toISOString(),
    browser: {
      node: process.version,
      platform: `${process.platform}-${process.arch}`,
      cores: os.availableParallelism(),
    },
    modes: {
      demo: "actual 14-route private fixture via buildStatic(review), noindex via HTTP, static layout probes with JS off",
      seo: onlyLayout
        ? "not run (--layout-only)"
        : "unrelated local-only public-equivalent geometry/copy (not Verona); buildStatic(review); no indexing override",
      lighthouse: onlyLayout
        ? "not run (--layout-only)"
        : `390×844 mobile simulated throttling, ${allPerformance ? "all 14 private fixture routes" : "private home and longest product"} per theme; 2 separate public-equivalent SEO routes per theme`,
      scoresRequired: scoreFloor,
    },
    viewports,
    fixture: null,
    themes: [],
    problems: [],
  };
  const failures = summary.problems;
  let preview, seo, chrome, browser;
  try {
    const { snapshot, readFixtureImages } = await fixtureCorpus(m);
    assert(snapshot.site.demoOnly && snapshot.inquiry.enabled === false);
    summary.fixture = {
      pages: snapshot.pages.length,
      products: snapshot.products.length,
      photographs: 28,
      paths: snapshot.pages.map((p) => p.path),
    };
    preview = await listeningBundle(true);
    seo = onlyLayout ? null : await listeningBundle(false);
    browser = await chromium.launch({ headless: true, args: chromeFlags });
    summary.browser.chromium = browser.version();
    if (!onlyLayout)
      chrome = await launch({
        chromePath: chromium.executablePath(),
        chromeFlags: ["--headless=new", ...chromeFlags],
      });
    for (const theme of Object.keys(m.storefrontPresets).filter(
      (key) => !themeOnly || key === themeOnly,
    )) {
      const dir = path.join(folder, theme);
      await fs.mkdir(dir);
      const results = {
        theme,
        html: null,
        layout: null,
        seoHtml: null,
        audits: [],
      };
      summary.themes.push(results);
      const record = (finding) => failures.push({ theme, ...finding });
      try {
        const current = {
          ...snapshot,
          site: { ...snapshot.site, storefrontTheme: theme },
        };
        const start = Date.now();
        const built = await m.buildStatic(current, readFixtureImages, "review");
        results.build = {
          files: built.report.files,
          bytes: built.report.totalBytes,
          ms: Date.now() - start,
          packagedWebP: Object.keys(built.files).filter(
            (f) => f.endsWith(".webp") && !/-hero-\d+\.webp$/.test(f),
          ).length,
        };
        if (results.build.packagedWebP !== 28)
          record({
            code: "INCOMPLETE_MEDIA_CORPUS",
            count: results.build.packagedWebP,
          });
        const routes = snapshot.pages.map((p) => p.path);
        results.html = await inspectHtml(
          built,
          routes,
          preview.origin,
          "private",
        );
        results.html.problems.forEach(record);
        preview.use(built.files);
        results.layout = await inspectLayout(
          browser,
          preview.origin,
          current,
          dir,
          captureScreenshots,
        );
        for (const row of results.layout.rows)
          for (const check of row.checks)
            for (const issue of check.issues)
              record({ route: row.path, width: check.width, ...issue });
        for (const capture of results.layout.screenshots)
          if (capture.error) record({ code: "SCREENSHOT_FAILED", ...capture });
        if (results.layout.blockedOrigins.length)
          record({
            code: "OUTBOUND_REQUEST_BLOCKED",
            origins: results.layout.blockedOrigins,
          });
        if (chrome) {
          const run = async (origin, page, category, name) => {
            try {
              const audit = await mobileAudit(
                chrome,
                origin,
                page,
                category,
                path.join(dir, name),
              );
              results.audits.push(audit);
              if (!audit.met)
                record({
                  code: "LIGHTHOUSE_TARGET_MISSED",
                  route: page,
                  category,
                  score: audit.score,
                  metrics: audit.metrics,
                  diagnostics: audit.diagnostics,
                  externalRequests: audit.externalRequests,
                });
            } catch (error) {
              record({
                code: "LIGHTHOUSE_FAILED",
                route: page,
                category,
                message: String(error.message).split("\n")[0],
              });
            }
          };
          for (const route of allPerformance
            ? routes
            : ["/", results.layout.longestProduct]) {
            const key = snapshot.pages.find(
              (entry) => entry.path === route,
            ).nodeKey;
            await run(
              preview.origin,
              route,
              "performance",
              `${key}-mobile-perf`,
            );
          }
          const synthetic = await publicEquivalent(
            seo.origin,
            theme,
            m.buildStatic,
          );
          results.seoHtml = await inspectHtml(
            synthetic.built,
            synthetic.paths,
            seo.origin,
            "seo",
          );
          results.seoHtml.problems.forEach(record);
          seo.use(synthetic.built.files);
          for (const [i, route] of synthetic.paths.entries())
            await run(
              seo.origin,
              route,
              "seo",
              `synthetic-${i === 0 ? "home" : "product"}-mobile-seo`,
            );
        }
      } catch (error) {
        record({
          code: "THEME_RUN_FAILED",
          message: String(error.message).split("\n")[0],
        });
      }
      console.log(
        JSON.stringify({
          theme,
          html: results.html?.filesChecked,
          measured: results.layout?.rows.length,
          longest: results.layout?.longestProduct,
          audits: results.audits.map(({ route, score, category }) => ({
            route,
            score,
            category,
          })),
          issues: failures.filter((f) => f.theme === theme).length,
          samples: failures.filter((f) => f.theme === theme).slice(0, 6),
        }),
      );
    }
  } catch (error) {
    failures.push({
      code: "QUALITY_RUN_FAILED",
      message: String(error.message).split("\n")[0],
    });
  } finally {
    if (browser)
      await browser
        .close()
        .catch(() => failures.push({ code: "CHROMIUM_CLEANUP_FAILED" }));
    if (chrome) {
      try {
        await chrome.kill();
      } catch {
        failures.push({ code: "LIGHTHOUSE_CLEANUP_FAILED" });
      }
    }
    if (preview) await preview.close();
    if (seo) await seo.close();
    summary.finishedAt = new Date().toISOString();
    summary.passed = failures.length === 0;
    const file = path.join(folder, "report.json");
    await fs.writeFile(file, JSON.stringify(summary, null, 2) + "\n");
    if (failures.length) {
      console.error(
        `S38 quality: ${failures.length} failure(s)`,
        JSON.stringify(failures.slice(0, 8)),
      );
      process.exitCode = 1;
    }
    console.log(`S38 quality report: ${path.relative(repository, file)}`);
  }
}

await main();
