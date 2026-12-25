import { catalogueHtml } from "./b2b-template.service";
import { renderPrivacy, privacyPath } from "./inquiry-template.service";
import { getStorefrontCopy } from "./storefront-i18n.service";
import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { zipSync, unzipSync } from "fflate";
import sharp from "sharp";
import { Parser } from "htmlparser2";
import { config } from "../config";
import { ensure, AppError } from "../errors";
import { readAsset } from "./storage.service";
import { compileFaviconSvg } from "./svg-logo-compiler.service";
import {
  renderStaticPage,
  pageComposition,
  storefrontMode,
  storefrontBrand,
  pageCreative,
  pageLayout,
  siteBrandMark,
  e,
  type Snapshot,
} from "./static-template.service";
import {
  compileBespokePage,
  extractBespokeReferences,
} from "./bespoke-compiler.service";
import { compileCreativeDesign } from "./creative-compiler.service";
import { buildLlmsTxt } from "./geo-growth.service";
export type Files = Record<string, Uint8Array>;
const builder = path.resolve(__dirname, "../../builder");
const bytes = (s: string) => Buffer.from(s);
export function outputChecks(files: Files) {
  const issues: string[] = [];
  for (const [name, body] of Object.entries(files)) {
    if (!name.endsWith(".html")) continue;
    const ids = new Set<string>(),
      links: string[] = [];
    let title = 0,
      description = 0,
      h1 = 0;
    const parser = new Parser({
      onopentag(tag, a) {
        if (a.id) ids.add(a.id);
        if (tag === "title") title++;
        if (tag === "meta" && a.name === "description" && a.content)
          description++;
        if (tag === "h1") h1++;
        if (tag === "img" && !a.alt?.trim()) issues.push("ALT_MISSING:" + name);
        for (const key of ["href", "src"])
          if (a[key] && !/^(https?:|mailto:|tel:|data:)/.test(a[key]))
            links.push(a[key]);
      },
    });
    parser.end(Buffer.from(body).toString("utf8"));
    if (title !== 1 || description !== 1 || h1 !== 1)
      issues.push("HTML_HEAD_INVALID:" + name);
    for (const href of links) {
      if (href.startsWith("#")) {
        if (!ids.has(href.slice(1))) issues.push("BROKEN_LINK:" + name);
        continue;
      }
      const file = href.split("#")[0].replace(/^\//, "");
      if (
        !files[file] &&
        !files[file.replace(/\/$/, "") + "/index.html"] &&
        !(file === "" && files["index.html"])
      )
        issues.push("BROKEN_LINK:" + name);
    }
  }
  return [...new Set(issues)];
}
export function unpack(body: Buffer): Files {
  let total = 0,
    count = 0;
  return unzipSync(body, {
    filter: (f) => {
      total += f.originalSize;
      count++;
      ensure(
        count <= 1000 &&
          total <= 100 * 1024 * 1024 &&
          f.originalSize <= 25 * 1024 * 1024 &&
          !/(^\/|\\|\.\.)/.test(f.name),
        413,
        "ARTIFACT_INVALID",
      );
      return true;
    },
  });
}
export async function buildStatic(
  snapshot: Snapshot,
  readImage = readAsset,
  mode: "release" | "review" = "release",
) {
  ensure(!snapshot.site.demoOnly || mode === "review", 409, "DEMO_ONLY");
  const parent = path.resolve(config.storage, ".builds"),
    root = path.join(parent, randomUUID());
  await fs.mkdir(path.join(root, "src/pages"), { recursive: true });
  await fs.mkdir(path.join(root, "public/assets"), { recursive: true });
  try {
    await fs.symlink(
      path.dirname(path.dirname(require.resolve("astro/package.json"))),
      path.join(root, "node_modules"),
      "junction",
    );
    // Immutable source data is the only variable input. No user-provided Astro/JS is compiled.
    // Note: styleReferenceAssetIds are private design-time cues and NEVER bundled into public sites.
    const bespokeAssetIds =
      snapshot.site.renderMode === "bespoke"
        ? [
            ...extractBespokeReferences(snapshot.site.bespokeDesignSystem?.headerHtml ?? "").assetIds,
            ...extractBespokeReferences(snapshot.site.bespokeDesignSystem?.footerHtml ?? "").assetIds,
            ...snapshot.pages.flatMap((p) =>
              p.bespokeSource
                ? extractBespokeReferences(p.bespokeSource.html).assetIds
                : [],
            ),
          ]
        : [];
    const images = new Set<string>(
      [
        snapshot.site.logoId,
        snapshot.settings?.seoAnalytics?.ogImageAssetId,
        ...(snapshot.products ?? []).flatMap((p) => p.assetIds.slice(0, 2)),
        ...bespokeAssetIds,
        ...snapshot.pages.flatMap((p) => [
          ...p.blocks.filter((b) => !!b.assetId).map((b) => b.assetId),
          ...p.blocks.flatMap((b) => (b.items ?? []).map((i) => i.assetId)),
        ]),
      ].filter((id): id is string => typeof id === "string" && !!id),
    );
    const assets: Snapshot["assets"] = {};
    const isFlagshipPack = pageComposition(snapshot)?.pack === "flagship";
    const storefrontHeroIds = new Set(
      snapshot.site.storefrontRecipe === "coffee-home-v1" || isFlagshipPack
        ? snapshot.pages.flatMap((p) => [
            ...p.blocks
              .filter((b) => b.type === "image" && b.assetId)
              .slice(0, 1)
              .map((b) => b.assetId),
            ...(isFlagshipPack && p.type === "product"
              ? p.blocks
                  .filter((b) => b.type === "gallery")
                  .flatMap((b) => (b.items ?? []).slice(0, 3).map((i) => i.assetId))
              : []),
          ])
        : [],
    );
    for (const id of images) {
      let a;
      try {
        a = await readImage(id, "webp");
      } catch {
        a = await readImage(id);
        ensure(a.mime === "application/pdf", 409, "ASSET_NOT_READY");
        const key =
          "assets/" +
          createHash("sha256").update(a.body).digest("hex").slice(0, 24) +
          ".pdf";
        await fs.writeFile(path.join(root, "public", key), a.body);
        assets[id] = { path: "/" + key, width: 0, height: 0 };
        continue;
      }
      ensure(a.mime === "image/webp", 409, "ASSET_NOT_READY");
      const data = await sharp(a.body)
        .resize({
          width: 1600,
          height: 1600,
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: 80 })
        .toBuffer({ resolveWithObject: true });
      const key =
        "assets/" +
        createHash("sha256").update(data.data).digest("hex").slice(0, 24) +
        ".webp";
      await fs.writeFile(path.join(root, "public", key), data.data);
      const responsive: NonNullable<Snapshot["assets"][string]["responsive"]> =
        [];
      if (storefrontHeroIds.has(id))
        for (const width of [480, 768]) {
          if (width >= data.info.width * 0.93) continue;
          const resized = await sharp(a.body)
            .resize({ width, withoutEnlargement: true })
            .webp({ quality: 76 })
            .toBuffer();
          const name =
            "assets/" +
            createHash("sha256").update(resized).digest("hex").slice(0, 24) +
            "-hero-" +
            width +
            ".webp";
          await fs.writeFile(path.join(root, "public", name), resized);
          responsive.push({ width, path: "/" + name });
        }
      assets[id] = {
        path: "/" + key,
        width: data.info.width,
        height: data.info.height,
        ...(responsive.length ? { responsive } : {}),
        // S35: generated illustrations are labelled on render.
        ...(a.asset?.generatedConcept ? { concept: true } : {}),
      };
    }
    snapshot = {
      ...snapshot,
      assets,
      ...(snapshot.site.demoOnly
        ? {
            inquiry: { enabled: false },
            settings: { canonicalBaseUrl: "https://preview.invalid" },
          }
        : {}),
    };
    const reviewOnly = snapshot.site.demoOnly;
    const noIndex = (html: string) =>
      reviewOnly
        ? html.replace(
            "</head>",
            '<meta name="robots" content="noindex,nofollow"></head>',
          )
        : html;
    const schemas = new Map<string, string>();
    const bespokeCssFiles = new Map<string, string>();
    const isBespokeSite =
      snapshot.site.renderMode === "bespoke" &&
      snapshot.pages.some((p) => !!p.bespokeSource);
    const enhanced = snapshot.pages.some((p) => storefrontMode(snapshot, p));
    const interactions = (enhanced || isBespokeSite) && mode === "release" && !reviewOnly;
    const pages = snapshot.pages.map((p) => {
      if (snapshot.site.renderMode === "bespoke" && p.bespokeSource) {
        const compiled = compileBespokePage(snapshot, p, {
          structuredData: (file, data) => schemas.set(file, data),
          ...(interactions ? {} : { preview: true }),
        });
        bespokeCssFiles.set("bespoke-brand.css", compiled.brandCss);
        if (compiled.pageCss) {
          bespokeCssFiles.set(`bespoke-page-${compiled.pageCssHash}.css`, compiled.pageCss);
        }
        return {
          slug: p.path === "/" ? undefined : p.path.replace(/^\/|\/$/g, ""),
          html: compiled.html,
        };
      }
      return {
        slug: p.path === "/" ? undefined : p.path.replace(/^\/|\/$/g, ""),
        html: renderStaticPage(snapshot, p, {
          structuredData: (file, data) => schemas.set(file, data),
          ...(enhanced && !interactions ? { preview: true } : {}),
        }),
      };
    });
    for (const [file, data] of schemas)
      await fs.writeFile(path.join(root, "public/assets", file), data);
    for (const [file, css] of bespokeCssFiles)
      await fs.writeFile(path.join(root, "public/assets", file), css);
    if (isBespokeSite && interactions) {
      await fs.copyFile(
        path.join(builder, "storefront-interact.js"),
        path.join(root, "public/assets/storefront-interact.js"),
      );
    }
    pages.push({
      slug: privacyPath(snapshot).replace(/^\//, ""),
      html: noIndex(renderPrivacy(snapshot)),
    });
    await fs.copyFile(
      path.join(builder, "inquiry.js"),
      path.join(root, "public/assets/inquiry.js"),
    );
    // Keep the script-free preview sandbox and the no-pack asset bytes intact.
    if (pages.some((p) => p.html.includes("<details data-mobile-faq>"))) {
      await fs.appendFile(
        path.join(root, "public/assets/inquiry.js"),
        "\n" + (await fs.readFile(path.join(builder, "pack-faq.js"), "utf8")),
      );
    }
    // S35 B2: deterministic favicon used when no logo asset is selected.
    await fs.writeFile(
      path.join(root, "public/favicon.svg"),
      compileFaviconSvg(
        siteBrandMark(snapshot),
        snapshot.site.brandColor,
        snapshot.site.renderMode === "bespoke",
        snapshot.site.bespokeDesignSystem?.vectorEmblem,
      ),
    );
    await fs.writeFile(path.join(root, "data.json"), JSON.stringify(pages));
    await fs.writeFile(
      path.join(root, "src/pages/[...slug].astro"),
      '---\nimport fs from "node:fs";\nexport function getStaticPaths(){return JSON.parse(fs.readFileSync(' +
        JSON.stringify(path.join(root, "data.json")) +
        ',"utf8")).map(p=>({params:{slug:p.slug},props:{html:p.html}}));}\nconst {html}=Astro.props;\n---\n<Fragment set:html={html} />',
    );
    await fs.cp(
      path.join(builder, "fonts"),
      path.join(root, "public/assets/fonts"),
      { recursive: true },
    );
    const compactCss = (raw: string) =>
      raw
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^[ \t]+/gm, "")
        .replace(/\r?\n+/g, "\n")
        .trim();
    // S35/S37: scoped rendering packs are appended only when a page selects them,
    // so sites without composition.pack keep a byte-identical stylesheet.
    const ALLOWED_PACK_FILES = [
      "precision",
      "atelier",
      "monolith",
      "flagship",
    ] as const;
    const activePacks = ALLOWED_PACK_FILES.filter((packName) =>
      snapshot.pages.some(
        (p) => pageComposition(snapshot, p)?.pack === packName,
      ),
    );
    let packCss = "";
    for (const packName of activePacks) {
      packCss +=
        "\n" +
        compactCss(
          await fs.readFile(
            path.join(builder, "pack-" + packName + ".css"),
            "utf8",
          ),
        );
    }
    const mobileCss = activePacks.length
      ? "\n" + compactCss(await fs.readFile(path.join(builder, "pack-mobile.css"), "utf8"))
      : "";
    const layouts = snapshot.pages.map((p) => pageLayout(snapshot, p));
    const layoutCss = new Set(layouts.flatMap((v) => v ? [v.css] : []));
    let editorialCss = "";
    const fullEditorial = await fs.readFile(path.join(builder, "editorial-v2.css"), "utf8");
    const [s65aSheet, s65dSheet = ""] = fullEditorial.split(
      "/* S65-D: flagship inner pages & interactive controls */",
    );
    if (layoutCss.size) {
      const active = layouts.some((layout) => layout?.extended)
        ? s65aSheet
        : s65aSheet.split("/* S65-A: optional layout rules */")[0];
      editorialCss = "\n" + [...layoutCss, compactCss(active)].join("\n");
    }
    const cssBundle =
      compactCss(await fs.readFile(path.join(builder, "site.css"), "utf8")) +
      "\n" +
      compactCss(
        await fs.readFile(path.join(builder, "composition.css"), "utf8"),
      ) +
      packCss +
      (pages.some((p) => p.html.includes(" storefront-themed"))
        ? "\n" +
          compactCss(
            await fs.readFile(
              path.join(builder, "storefront-presets.css"),
              "utf8",
            ),
          )
        : "") +
      // S35: scoped "Illustrative" label rules, only when a page shows one.
      (pages.some((p) => p.html.includes('class="concept-note"'))
        ? "\n" +
          compactCss(
            await fs.readFile(path.join(builder, "concept.css"), "utf8"),
          )
        : "") +
      (() => {
        // S49-C1: compile and append sandboxed bespoke creative CSS only when
        // a site or page defines a creative spec (byte-identical when unset).
        const seen = new Set<string>();
        const parts: string[] = [];
        for (const [i, p] of snapshot.pages.entries()) {
          const creative = pageCreative(snapshot, p);
          if (!creative) continue;
          const compiled = compileCreativeDesign(creative, !layouts[i]);
          if (compiled && !seen.has(compiled.hash)) {
            seen.add(compiled.hash);
            parts.push(compactCss(compiled.css));
          }
        }
        return parts.length ? "\n" + parts.join("\n") : "";
      })() +
      mobileCss + editorialCss;
    // Do not add inner-page CSS to the render-blocking bundle of the home page.
    if (enhanced) {
      await fs.writeFile(
        path.join(root, "public/assets/editorial-v2.css"),
        compactCss(s65dSheet || fullEditorial) + "\n" + storefrontBrand(snapshot),
      );
    }
    await fs.writeFile(path.join(root, "public/assets/site.css"), cssBundle);
    const copy404 = getStorefrontCopy(snapshot.site.language);
    await fs.writeFile(
      path.join(root, "public/404.html"),
      '<!DOCTYPE html><html lang="' +
        e(copy404.lang) +
        '" dir="' +
        e(copy404.dir) +
        '"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta name="description" content="' +
        e(copy404.notFoundDesc) +
        '"><title>' +
        e(copy404.notFoundTitle) +
        '</title><link rel="stylesheet" href="/assets/site.css"></head><body><main><h1>' +
        e(copy404.notFoundTitle) +
        '</h1><p><a href="/">' +
        e(copy404.returnHome) +
        "</a></p></main></body></html>",
    );
    const urls = snapshot.pages.map(
      (p) =>
        new URL(
          p.path.endsWith("/") ? p.path : p.path + "/",
          snapshot.settings.canonicalBaseUrl,
        ).href,
    );
    urls.push(
      new URL(privacyPath(snapshot) + "/", snapshot.settings.canonicalBaseUrl)
        .href,
    );
    await fs.writeFile(
      path.join(root, "public/sitemap.xml"),
      '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
        (reviewOnly
          ? ""
          : urls.map((u) => "<url><loc>" + e(u) + "</loc></url>").join("")) +
        "</urlset>",
    );
    await fs.writeFile(
      path.join(root, "public/robots.txt"),
      (reviewOnly
        ? ["User-agent: *", "Disallow: /", ""]
        : [
            "User-agent: *",
            "Allow: /",
            ...[
              "GPTBot",
              "OAI-SearchBot",
              "PerplexityBot",
              "Google-Extended",
            ].flatMap((a) => ["", "User-agent: " + a, "Allow: /"]),
            "",
            "Sitemap: " +
              new URL("/sitemap.xml", snapshot.settings.canonicalBaseUrl).href,
            "",
          ]
      ).join("\n"),
    );
    await fs.writeFile(
      path.join(root, "public/llms.txt"),
      reviewOnly ? "Private review only.\n" : buildLlmsTxt(snapshot),
    );
    await fs.writeFile(
      path.join(root, "public/catalogue.html"),
      noIndex(catalogueHtml(snapshot)),
    );
    const redirects = snapshot.settings?.seoAnalytics?.redirects ?? [];
    if (Array.isArray(redirects) && redirects.length) {
      const lines = redirects
        .filter(
          (r) =>
            typeof r?.from === "string" &&
            typeof r?.to === "string" &&
            (r.status === 301 || r.status === 302) &&
            !/[\r\n\s]/.test(r.from) &&
            !/[\r\n\s]/.test(r.to),
        )
        .map((r) => `${r.from} ${r.to} ${r.status}`);
      if (lines.length)
        await fs.writeFile(
          path.join(root, "public/_redirects"),
          lines.join("\n") + "\n",
        );
    }
    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [
          "--max-old-space-size=512",
          "--require",
          path.join(builder, "no-network.cjs"),
          path.join(builder, "run.mjs"),
          ...(interactions ? ["--storefront-interact"] : []),
        ],
        {
          cwd: root,
          windowsHide: true,
          env: {
            PATH: process.env.PATH,
            SystemRoot: process.env.SystemRoot,
            TEMP: root,
            TMP: root,
            HOME: root,
            USERPROFILE: root,
            ASTRO_TELEMETRY_DISABLED: "1",
            NODE_ENV: "production",
          },
          stdio: "ignore",
        },
      );
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new AppError(409, "BUILD_TIMEOUT"));
      }, 90000);
      child.on("error", () => {
        clearTimeout(timer);
        reject(new AppError(409, "BUILD_FAILED"));
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new AppError(409, "BUILD_FAILED"));
      });
    });
    const files: Files = {};
    let total = 0;
    async function walk(dir: string) {
      for (const name of await fs.readdir(dir)) {
        const target = path.join(dir, name),
          stat = await fs.lstat(target);
        ensure(!stat.isSymbolicLink(), 409, "ARTIFACT_INVALID");
        if (stat.isDirectory()) await walk(target);
        else {
          ensure(
            stat.isFile() && stat.size <= 25 * 1024 * 1024,
            413,
            "ARTIFACT_TOO_LARGE",
          );
          total += stat.size;
          ensure(
            total <= 75 * 1024 * 1024 && Object.keys(files).length < 999,
            413,
            "ARTIFACT_TOO_LARGE",
          );
          const relative = path
            .relative(path.join(root, "dist"), target)
            .split(path.sep)
            .join("/");
          const body = await fs.readFile(target);
          files[relative] = relative.endsWith(".html")
            ? Buffer.from(
                body
                  .toString("utf8")
                  .replace(/^<!doctype html>/i, "<!DOCTYPE html>"),
              )
            : body;
        }
      }
    }
    await walk(path.join(root, "dist"));
    const problems = outputChecks(files);
    // Private screenshot review must be able to diagnose broken draft links.
    // Release builds always retain the full output gate.
    ensure(
      !problems.some((p) => mode !== "review" || !p.startsWith("BROKEN_LINK:")),
      409,
      "BUILD_HTML_INVALID",
    );
    const manifest = Object.fromEntries(
      Object.entries(files)
        .sort()
        .map(([n, b]) => [n, createHash("sha256").update(b).digest("hex")]),
    );
    files["globalsite-manifest.json"] = bytes(
      JSON.stringify({ templateVersion: "b2b-site-v7", files: manifest }),
    );
    return {
      body: Buffer.from(
        zipSync(files, { level: 6, mtime: new Date("2026-01-01T00:00:00Z") }),
      ),
      files,
      report: {
        pages: pages.length,
        files: Object.keys(files).length,
        totalBytes: total,
        issues: problems,
      },
    };
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}
