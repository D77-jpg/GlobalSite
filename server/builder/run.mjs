import { copyFile } from "node:fs/promises";
import { build } from "astro";
import { pathToFileURL } from "node:url";
// Fixed, first-party asset only. No path or script content from page data.
if (process.argv.includes("--storefront-interact")) {
  await copyFile(
    new URL("./storefront-interact.js", import.meta.url),
    "public/assets/storefront-interact.js",
  );
}
await build({
  root: pathToFileURL(process.cwd() + "/"),
  configFile: false,
  cacheDir: "./.astro-cache/",
  output: "static",
  trailingSlash: "always",
  logLevel: "silent",
  devToolbar: { enabled: false },
  vite: {
    cacheDir: process.cwd() + "/.vite",
    build: { minify: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  },
});
