import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewPage } from "../src/services/review-page.service";

const pages = [
  { path: "/", title: "Home", type: "home", blocks: [] },
  { path: "/about", title: "Company", type: "about", blocks: [] },
];

const image = "assets/abcdef123456abcdef123456.webp";
const files = {
  "index.html": Buffer.from(`<html lang="ar" dir="rtl">
  <head><style>:root{--brand:#ab32EF}</style><style>body{display:none}</style>
  <script>secret()</script><link href="/api/v1/private"></head>
  <body data-analytics="secret" onload="secret()">
    <nav><a href="/about/#story">Company</a><a href="https://outside.invalid">Outside</a></nav>
    <div style="color:red" hidden>secret</div>
    <main><p>Visible &amp; useful &lt;script&gt;</p>
      <details open><summary>Specifications</summary>Test</details>
      <a href="#abcdef123456abcdef123456">jump</a>
      <a href="javascript:secret()">Other</a>
      <div data-cookie-panel>secret</div>
      <form action="/api/v1/private"><input value="secret">secret</form>
      <iframe src="/api/v1/private"></iframe>
      <svg onload="secret()"><script>secret()</script><path fill="url(https://outside.invalid)" /></svg>
      <img src="/${image}" srcset="https://outside.invalid" onerror="secret()" alt="Photo">
      <img src="/api/v1/note"><img src="data:image/svg+xml,secret">
      <p>https://platform.invalid/api/v1/private abcdef123456abcdef123456</p>
    </main></body></html>`),
  [image]: Buffer.from("photo"),
  "assets/fonts/latin.woff2": Buffer.from("font"),
  "assets/site.css": Buffer.from(
    '@font-face{src:url("/assets/fonts/latin.woff2")}body{background:url(https://outside.invalid)}',
  ),
};

test("S64 review keeps local navigation, brand, safe media and text without active content or backend references", () => {
  const { html, css } = reviewPage(files, pages, 0);
  assert.match(html, /lang="ar" dir="rtl"/);
  assert.match(html, /data-page="1" data-anchor="story"/);
  assert.match(html, /Visible &amp; useful &lt;script&gt;/);
  assert.match(html, /<details open>/);
  assert.match(html, /data:image\/webp;base64,cGhvdG8=/);
  assert.match(css, /data:font\/woff2;base64,Zm9udA==/);
  assert.match(css, /:root\{--brand:#ab32EF\}$/);
  assert.doesNotMatch(
    html + css,
    /secret|<script|<style|<form|<iframe|<input|style=|onload|onerror|srcset|https?:|javascript:|\/api\/|abcdef123456|display:none/i,
  );
});

test("S64 review fails closed on missing resources and imported stylesheets", () => {
  const missing = { ...files };
  delete (missing as Record<string, Buffer>)[image];
  assert.throws(() => reviewPage(missing, pages, 0), /NOT_FOUND/);
  assert.throws(() => reviewPage(files, pages, 1), /NOT_FOUND/);
  assert.throws(
    () =>
      reviewPage(
        {
          ...files,
          "assets/site.css": Buffer.from('@import "https://outside.invalid";'),
        },
        pages,
        0,
      ),
    /NOT_FOUND/,
  );
});
