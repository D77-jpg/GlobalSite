import { expect, test, type Locator, type Page } from "@playwright/test";
import { seedS38Canvas } from "./helpers/s38-fixture";
import { gotoWorkspace } from "./helpers/site-login";

const enabled =
  process.env.S38_E2E_ISOLATED === "1" &&
  process.env.E2E_BASE_URL === "http://127.0.0.1:5188";

const actionSelector =
  '.product-shell :is(button, a.button, a.gs-btn, [role="tab"], .gs-subnav a)';

async function seedCandidateFacts(page: Page, productId: string) {
  const origin = "http://127.0.0.1:5188";
  const csrf = (await page.context().cookies(origin)).find(
    (cookie) => cookie.name === "gs_csrf",
  )?.value;
  if (!csrf) throw Error("S43 authenticated CSRF cookie unavailable");
  const candidates = [
    {
      subjectType: "organization",
      type: "company.name",
      value: "Atlas Workshop Supply",
      source: {
        kind: "manual",
        quote: "The fictional company name is Atlas Workshop Supply.",
      },
    },
    {
      subjectType: "product",
      subjectId: productId,
      type: "product.material",
      value: "Steel",
      source: {
        kind: "manual",
        quote: "The fictional product material is Steel.",
      },
    },
  ];
  for (const data of candidates) {
    const send = async () => {
      try {
        return await page.request.post(`${origin}/api/v1/facts`, {
          headers: { Origin: origin, "X-CSRF-Token": csrf },
          data,
          maxRedirects: 0,
        });
      } catch {
        throw Error("S43 candidate fact HTTP request failed");
      }
    };
    let response = await send();
    if (response.status() === 429) {
      const retryAfter = response.headers()["retry-after"] ?? "60";
      const seconds = Number(retryAfter);
      await response.dispose();
      if (!/^\d+$/.test(retryAfter) || seconds < 0 || seconds > 60)
        throw Error("S43 candidate fact unexpected Retry-After");
      test.setTimeout(test.info().timeout + seconds * 1000 + 5000);
      await page.waitForTimeout(seconds * 1000);
      response = await send();
    }
    try {
      expect(response.status(), "S43 create candidate fact").toBe(201);
    } finally {
      await response.dispose();
    }
  }
}

async function settleTransitions(page: Page) {
  await page.evaluate(async () => {
    const visible = (element: Element) => {
      const box = element.getBoundingClientRect();
      if (!box.width || !box.height) return false;
      for (
        let item: Element | null = element;
        item;
        item = item.parentElement
      ) {
        if (item instanceof HTMLDetailsElement && !item.open) {
          const summary = item.querySelector(":scope > summary");
          if (!summary?.contains(element)) return false;
        }
        const style = getComputedStyle(item);
        if (
          style.display === "none" ||
          style.visibility !== "visible" ||
          Number(style.opacity) === 0
        )
          return false;
      }
      return true;
    };
    const settled = async () => {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
      await Promise.all(
        document
          .getAnimations()
          .filter((animation) => {
            const effect = animation.effect;
            const target =
              effect instanceof KeyframeEffect ? effect.target : null;
            return (
              animation.playState === "running" &&
              effect?.getTiming().iterations !== Infinity &&
              target instanceof Element &&
              visible(target)
            );
          })
          .map((animation) => animation.finished.catch(() => undefined)),
      );
    };
    // Hidden/paused decorative animations must never hold the audit open.
    await Promise.race([
      settled(),
      new Promise<void>((resolve) => setTimeout(resolve, 250)),
    ]);
  });
}

async function gotoAuditRoute(page: Page, path: string, ready: string) {
  let retryAfter: string | null = null;
  const watch = (response: import("@playwright/test").Response) => {
    const pathname = new URL(response.url()).pathname;
    if (
      response.status() === 429 &&
      pathname.startsWith("/api/v1/") &&
      !pathname.startsWith("/api/v1/auth/")
    )
      retryAfter = response.headers()["retry-after"] ?? "60";
  };
  page.on("response", watch);
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      retryAfter = null;
      await gotoWorkspace(page, path);
      try {
        await expect(page.locator(ready)).toBeVisible({ timeout: 15000 });
      } catch (error) {
        // A route-level 429 can replace the ready shell before its body loads.
        // Honour the server's Retry-After instead of treating it as a UI failure.
        if (!retryAfter || attempt > 0) throw error;
      }
      if (retryAfter === null) {
        await expect(
          page.locator(
            "main.content .loading, main.content .ops-loading, main.content .asset-loading",
          ),
        ).toHaveCount(0);
        return;
      }
      const seconds = Number(retryAfter);
      if (!Number.isFinite(seconds) || seconds < 0 || seconds > 60)
        throw Error("S43 unexpected Retry-After");
      test.setTimeout(test.info().timeout + seconds * 1000 + 5000);
      await page.waitForTimeout(seconds * 1000);
    }
    throw Error("S43 workspace reads remain rate limited after Retry-After");
  } finally {
    page.off("response", watch);
  }
}

// Measure rendered text, including independently colored <small>/<span> labels.
// Compose transparent surfaces and opacity groups from the document canvas down
// to the text. SVG icons, hidden labels and disabled actions are not text tests.
async function actionContrast(page: Page, onlyIndex: number | null = null) {
  return page.evaluate(
    ({ selector, onlyIndex }) => {
      type Color = [number, number, number, number];
      type Pixels = { foreground: Color; background: Color };
      const parse = (css: string): Color => {
        const numbers = css.match(/[\d.]+/g)?.map(Number);
        if (!numbers || numbers.length < 3)
          throw Error("Computed action color unavailable");
        return [numbers[0], numbers[1], numbers[2], numbers[3] ?? 1];
      };
      const over = (front: Color, back: Color): Color => {
        const alpha = front[3] + back[3] * (1 - front[3]);
        return [
          ...[0, 1, 2].map(
            (i) =>
              (front[i] * front[3] + back[i] * back[3] * (1 - front[3])) /
              (alpha || 1),
          ),
          alpha,
        ] as Color;
      };
      const luminance = (color: Color) =>
        color.slice(0, 3).reduce((sum, channel, i) => {
          const value = channel / 255;
          const linear =
            value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
          return sum + linear * [0.2126, 0.7152, 0.0722][i];
        }, 0);
      const ratio = ({ foreground, background }: Pixels) => {
        const a = luminance(foreground),
          b = luminance(background);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      };
      const visible = (element: Element) => {
        const box = element.getBoundingClientRect();
        if (box.width < 2 || box.height < 4) return false;
        for (
          let item: Element | null = element;
          item;
          item = item.parentElement
        ) {
          if (item instanceof HTMLDetailsElement && !item.open) {
            const summary = item.querySelector(":scope > summary");
            if (!summary?.contains(element)) return false;
          }
          const style = getComputedStyle(item);
          if (
            style.display === "none" ||
            style.visibility !== "visible" ||
            Number(style.opacity) === 0 ||
            item.getAttribute("aria-hidden") === "true"
          )
            return false;
        }
        return true;
      };
      const textRatio = (element: Element) => {
        const chain: CSSStyleDeclaration[] = [];
        for (
          let item: Element | null = element;
          item;
          item = item.parentElement
        )
          chain.unshift(getComputedStyle(item));
        const render = (index: number, behind: Color): Pixels[] => {
          const style = chain[index];
          const surface = over(parse(style.backgroundColor), behind);
          // Checking all gradient stops is conservative: every possible label
          // position must remain readable, including midway through a hover.
          const stops =
            style.backgroundImage.match(/rgba?\([^)]*\)/g)?.map(parse) ?? [];
          if (style.backgroundImage !== "none" && stops.length === 0)
            throw Error("Action has an unmeasurable background image");
          const surfaces = stops.length
            ? stops.map((stop) => over(stop, surface))
            : [surface];
          const opacity = Number(style.opacity);
          return surfaces.flatMap((background) => {
            const values =
              index + 1 < chain.length
                ? render(index + 1, background)
                : [
                    {
                      background,
                      foreground: over(parse(style.color), background),
                    },
                  ];
            return values.map((value) => ({
              foreground: over(
                [...value.foreground.slice(0, 3), opacity] as Color,
                behind,
              ),
              background: over(
                [...value.background.slice(0, 3), opacity] as Color,
                behind,
              ),
            }));
          });
        };
        return Math.min(...render(0, [255, 255, 255, 1]).map(ratio));
      };
      return Array.from(document.querySelectorAll(selector)).flatMap(
        (control, index) => {
          if (
            (onlyIndex !== null && onlyIndex !== index) ||
            !visible(control) ||
            control.matches(':disabled, [aria-disabled="true"]')
          )
            return [];
          const labels: { text: string; contrast: number; cls: string }[] = [];
          const walker = document.createTreeWalker(
            control,
            NodeFilter.SHOW_TEXT,
          );
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const parent = node.parentElement;
            const text = node.textContent?.trim();
            if (!parent || !text || parent.closest("svg") || !visible(parent))
              continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            if (
              !Array.from(range.getClientRects()).some(
                (rect) => rect.width >= 2 && rect.height >= 4,
              )
            )
              continue;
            labels.push({
              text: text.slice(0, 90),
              contrast: textRatio(parent),
              cls: String(parent.className ?? "").slice(0, 80),
            });
          }
          if (!labels.length) return [];
          return [
            {
              index,
              primary: control.matches(".primary, .gs-btn-primary"),
              secondary: control.matches(".secondary, .gs-btn-ghost"),
              labels,
            },
          ];
        },
      );
    },
    { selector: actionSelector, onlyIndex },
  );
}

async function expectReadableActions(page: Page, context: string) {
  await page.mouse.move(0, 0);
  await settleTransitions(page);
  const samples = await actionContrast(page);
  expect(samples.length, `${context}: rendered action labels`).toBeGreaterThan(
    1,
  );
  const failures = (values: typeof samples) =>
    values.flatMap((action) =>
      action.labels
        .filter((label) => label.contrast < 4.5)
        .map((label) => ({
          text: label.text,
          ratio: Number(label.contrast.toFixed(2)),
          cls: label.cls,
        })),
    );
  expect(failures(samples), `${context}: default text contrast`).toEqual([]);

  // Exercise different button recipes, without submitting or changing records.
  const candidates = [
    samples.find((action) => action.primary),
    samples.find((action) => action.secondary),
    samples.find((action) => !action.primary && !action.secondary),
  ];
  for (const index of new Set(
    candidates.flatMap((item) => (item ? [item.index] : [])),
  )) {
    const action = page.locator(actionSelector).nth(index);
    await action.hover({ timeout: 5000 });
    await settleTransitions(page);
    await expect
      .poll(async () => failures(await actionContrast(page, index)), {
        message: `${context}: hover text contrast`,
      })
      .toEqual([]);
    await page.mouse.move(0, 0);
    await action.focus({ timeout: 5000 });
    await settleTransitions(page);
    await expect
      .poll(async () => failures(await actionContrast(page, index)), {
        message: `${context}: focus text contrast`,
      })
      .toEqual([]);
    await action.evaluate((node) => (node as HTMLElement).blur());
  }
}

async function expectControlsFit(page: Page, context: string) {
  const issues = await page.evaluate(() => {
    const selector = [
      ".topbar button",
      ".topbar .button",
      ".catalog-heading .button",
      ".gs-page-header .gs-btn",
      ".gs-studio-masthead .gs-btn",
      ".gs-visual-tabs button",
      ".gs-secondary-tabs button",
      ".guide-next button",
      ".guide-next a.button",
      ".gs-blueprint-tree button",
      ".gs-refine-bar button",
      ".gs-refine-area-switch button",
      ".gs-refine-vp-group button",
      ".gs-refine-inspector .gs-refine-tabs button",
      ".studio-top button",
      ".studio-top a",
      ".studio-rail a",
      ".studio-page-link",
      ".gs-refine-canvas-actions button",
      ".catalog-toolbar button",
      ".catalog-toolbar input:not([type=checkbox]):not([type=radio])",
      ".catalog-toolbar select",
      ".sn-filter-bar button",
      ".sn-filter-bar select",
      ".inquiry-filters button",
      ".inquiry-filters select",
      ".gs-subnav a",
      ".site-canvas-devices button",
    ].join(",");
    const controls = Array.from(
      document.querySelectorAll<HTMLElement>(selector),
    );
    const boxes: { element: HTMLElement; box: DOMRect; label: string }[] = [];
    const issues: string[] = [];
    const sidebar = document.querySelector<HTMLElement>(
      ".product-shell > .sidebar",
    );
    const sidebarBox = sidebar?.getBoundingClientRect();
    const sidebarStyle = sidebar ? getComputedStyle(sidebar) : null;
    const sidebarVisible =
      sidebar &&
      sidebarBox &&
      sidebarBox.width > 0 &&
      sidebarBox.height > 0 &&
      sidebarStyle?.visibility === "visible" &&
      Number(sidebarStyle.opacity) > 0 &&
      sidebarBox.right > 0 &&
      sidebarBox.left < innerWidth;
    for (const element of controls) {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      if (
        !box.width ||
        !box.height ||
        style.visibility !== "visible" ||
        box.bottom <= 0 ||
        box.top >= innerHeight
      )
        continue;
      // Data tables and horizontal subnavs may deliberately scroll. Their
      // descendants must not be mistaken for a page overflowing the viewport.
      let scrolling = false;
      let folded = false;
      for (
        let ancestor = element.parentElement;
        ancestor;
        ancestor = ancestor.parentElement
      ) {
        if (ancestor instanceof HTMLDetailsElement && !ancestor.open) {
          const summary = ancestor.querySelector(":scope > summary");
          if (!summary?.contains(element)) {
            folded = true;
            break;
          }
        }
        const overflow = getComputedStyle(ancestor).overflowX;
        if (
          ["auto", "scroll"].includes(overflow) &&
          ancestor.scrollWidth > ancestor.clientWidth + 1
        )
          scrolling = true;
      }
      if (scrolling || folded) continue;
      const label = (
        element.textContent ||
        element.getAttribute("aria-label") ||
        element.tagName
      )
        .trim()
        .slice(0, 60);
      if (box.left < -1 || box.right > innerWidth + 1)
        issues.push(`${label}: outside viewport`);
      if (element.closest("main.content") && sidebarVisible) {
        const left = Math.max(box.left, sidebarBox.left, 0);
        const right = Math.min(box.right, sidebarBox.right, innerWidth);
        const top = Math.max(box.top, sidebarBox.top, 0);
        const bottom = Math.min(box.bottom, sidebarBox.bottom, innerHeight);
        if (right - left > 2 && bottom - top > 2) {
          const stack = document.elementsFromPoint(
            (left + right) / 2,
            (top + bottom) / 2,
          );
          const sidebarIndex = stack.findIndex((item) =>
            sidebar.contains(item),
          );
          const actionIndex = stack.findIndex(
            (item) => element === item || element.contains(item),
          );
          if (
            sidebarIndex !== -1 &&
            (actionIndex === -1 || sidebarIndex < actionIndex)
          )
            issues.push(`${label}: main navigation intercepts action`);
        }
      }
      boxes.push({ element, box, label });
    }
    for (let a = 0; a < boxes.length; a++) {
      for (let b = a + 1; b < boxes.length; b++) {
        const first = boxes[a],
          second = boxes[b];
        if (
          first.element.contains(second.element) ||
          second.element.contains(first.element)
        )
          continue;
        const x =
          Math.min(first.box.right, second.box.right) -
          Math.max(first.box.left, second.box.left);
        const y =
          Math.min(first.box.bottom, second.box.bottom) -
          Math.max(first.box.top, second.box.top);
        if (x > 2 && y > 2)
          issues.push(`${first.label} / ${second.label}: overlap`);
      }
    }
    // S45 macOS shell renders the page header as `.mac-toolbar` inside the
    // stage; the retired `.studio-top` no longer exists on these routes.
    const topbar = (
      document.querySelector(".product-shell .sp-hud") ??
      document.querySelector(".product-shell .mac-toolbar") ??
      document.querySelector(".product-shell .catalog-heading") ??
      document.querySelector(".product-shell .studio-top") ??
      document.querySelector(".product-shell .topbar")
    )?.getBoundingClientRect();
    // Routes without a page header (or with a hidden legacy header) are valid;
    // only a rendered header must be usable and, when sticky/fixed, stay inside
    // the viewport.
    const header =
      document.querySelector<HTMLElement>(".product-shell .sp-hud") ??
      document.querySelector<HTMLElement>(".product-shell .mac-toolbar") ??
      document.querySelector<HTMLElement>(".product-shell .catalog-heading") ??
      document.querySelector<HTMLElement>(".product-shell .studio-top") ??
      document.querySelector<HTMLElement>(".product-shell .topbar");
    const rect = header?.getBoundingClientRect() ?? topbar;
    const usable = Boolean(rect && rect.height >= 24 && rect.width >= 120);
    if (
      usable &&
      rect &&
      header &&
      ["sticky", "fixed"].includes(getComputedStyle(header).position) &&
      (rect.top < -1 || rect.bottom > innerHeight + 1)
    )
      issues.push("sticky topbar outside viewport");
    if (document.documentElement.scrollWidth > innerWidth + 1)
      issues.push("document overflows viewport");
    return issues;
  });
  expect(issues, context).toEqual([]);
}

async function storefrontAppearance(frame: Locator) {
  return frame.evaluate((node) => {
    const document = (node as HTMLIFrameElement).contentDocument;
    if (!document?.body) throw Error("Storefront document unavailable");
    const body = getComputedStyle(document.body);
    const heading = document.querySelector("h1");
    if (!heading) throw Error("Storefront heading unavailable");
    const title = getComputedStyle(heading);
    return {
      background: body.backgroundColor,
      color: body.color,
      titleColor: title.color,
      titleFont: title.fontFamily,
      classes: document.body.className,
      theme: document.documentElement.getAttribute("data-theme"),
      bodyTheme: document.body.getAttribute("data-theme"),
      scripts: document.querySelectorAll("script").length,
    };
  });
}

test.beforeEach(async ({ page }) => {
  test.skip(!enabled, "Requires the isolated S38 Compose stack and fixtures");
  test.setTimeout(300000);
  await page.addInitScript(() => {
    localStorage.setItem("globalsite_locale", "zh");
    localStorage.setItem("globalsite_studio_theme", "dark");
  });
});

test("S43 workspace: readable actions across themes and usable controls at four widths", async ({
  page,
  request,
}) => {
  const { siteId, productId, homePage } = await seedS38Canvas({
    page,
    request,
  });
  await seedCandidateFacts(page, productId);
  const agentRequests: string[] = [];
  const pageErrors: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      /\/agent-runs$/.test(new URL(request.url()).pathname)
    )
      agentRequests.push("agent-task");
  });
  page.on("pageerror", (error) => pageErrors.push(error.name));
  const routes = [
    {
      name: "workspace",
      path: "/workspace",
      ready: ".sn-page",
      responsive: true,
    },
    {
      name: "site-guide",
      path: `/sites/${siteId}?tab=guide`,
      ready: ".site-guide",
      responsive: true,
    },
    {
      name: "site-planning",
      path: `/sites/${siteId}?tab=planning`,
      ready: ".gs-blueprint-workbench",
      responsive: true,
    },
    {
      name: "products",
      path: "/products",
      ready: ".catalog",
      responsive: true,
    },
    {
      name: "product-edit",
      path: `/products/${productId}`,
      ready: ".catalog form",
      responsive: true,
    },
    {
      name: "assets",
      path: "/assets",
      ready: ".gs-dam-layout",
      responsive: true,
    },
    {
      name: "facts",
      path: "/facts",
      ready: ".catalog",
      responsive: true,
    },
    {
      name: "inquiries",
      path: "/inquiries",
      ready: ".sn-filter-bar",
      responsive: true,
    },
    {
      name: "organization",
      path: "/organization",
      ready: ".account-organization",
      responsive: true,
    },
    {
      name: "members",
      path: "/members",
      ready: ".account-members",
      responsive: false,
    },
    {
      name: "usage",
      path: "/usage",
      ready: ".account-usage",
      responsive: false,
    },
    {
      name: "security",
      path: "/security",
      ready: ".account-security",
      responsive: false,
    },
    {
      name: "publishing",
      path: `/sites/${siteId}/publishing`,
      ready: ".mac-publish-split",
      responsive: true,
    },
  ];
  for (const route of routes) {
    console.info(`S43 audit: ${route.name} load`);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await gotoAuditRoute(page, route.path, route.ready);
    if (route.name === "facts") {
      const factsSurface = page.locator(".mac-main-sheet");
      await expect(factsSurface).toContainText("Atlas Workshop Supply");
      await expect(factsSurface).toContainText("Steel");
    }
    for (const theme of ["dark", "light"] as const) {
      console.info(`S43 audit: ${route.name} ${theme}`);
      if ((await page.locator("html").getAttribute("data-theme")) !== theme)
        await page.locator(".theme-toggle").click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expectReadableActions(page, `${route.path} ${theme}`);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: test.info().outputPath(`s43-${route.name}-${theme}-1440.png`),
        fullPage: true,
      });
    }
    if (route.responsive) {
      for (const width of [375, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.evaluate(() => window.scrollTo(0, 0));
        await expectControlsFit(page, `${route.path} ${width}px`);
        if (route.name === "facts" && width < 768) {
          const overlap = await page
            .locator(".mac-fact-list > *")
            .evaluateAll((rows) =>
              rows.map((row) => {
                const checkbox = row.querySelector('input[type="checkbox"]');
                const heading = row.querySelector("strong");
                if (!checkbox || !heading)
                  throw Error("S43 candidate row controls unavailable");
                const check = checkbox.getBoundingClientRect();
                const title = heading.getBoundingClientRect();
                return {
                  type: heading.textContent?.trim(),
                  intersects:
                    Math.min(check.right, title.right) >
                      Math.max(check.left, title.left) &&
                    Math.min(check.bottom, title.bottom) >
                      Math.max(check.top, title.top),
                };
              }),
            );
          expect(overlap.length, `facts ${width}px candidate rows`).toBeGreaterThanOrEqual(1);
          expect(
            overlap.filter((row) => row.intersects),
            `facts ${width}px checkbox overlaps category`,
          ).toEqual([]);
        }
        if (
          width === 375 &&
          ["assets", "facts", "inquiries", "publishing"].includes(route.name)
        )
          await page.screenshot({
            path: test.info().outputPath(`s43-${route.name}-light-375.png`),
            fullPage: true,
          });
      }
    }
  }

  await gotoWorkspace(page, `/pages/${homePage.id}`);
  const frame = page.locator("iframe.gs-refine-iframe");
  await expect(
    page.frameLocator("iframe.gs-refine-iframe").locator("h1").first(),
  ).toHaveText(homePage.presentation.headline, { timeout: 20000 });
  await expect(frame).toHaveAttribute("sandbox", "allow-same-origin");
  const appearance = await storefrontAppearance(frame);
  expect(appearance.scripts).toBe(0);
  for (const theme of ["dark", "light"] as const) {
    console.info(`S43 audit: page-editor ${theme}`);
    if ((await page.locator("html").getAttribute("data-theme")) !== theme)
      await page.locator(".theme-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    expect(await storefrontAppearance(frame)).toEqual(appearance);
    await expectReadableActions(page, `page editor ${theme}`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: test.info().outputPath(`s43-page-editor-${theme}-1440.png`),
      fullPage: true,
    });
  }
  for (const width of [375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await settleTransitions(page);
    await expectControlsFit(page, `page editor ${width}px`);
  }
  expect(agentRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});
