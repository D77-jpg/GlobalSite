import { expect, test } from "@playwright/test";
import { login } from "./helpers/s38-fixture";

const enabled =
  process.env.S38_E2E_ISOLATED === "1" &&
  process.env.E2E_BASE_URL === "http://127.0.0.1:5188";
const origin = "http://127.0.0.1:5188";

test("S39 opening scene: empty site shows intake, never an empty iframe", async ({
  page,
  request,
}) => {
  test.skip(!enabled, "Run with the isolated S38 launcher");
  test.setTimeout(90000);
  // A fresh organization: trial caps sites at one, so this spec owns its own
  // org and creates the single, empty site it needs (no seeded pages).
  await login(page, request);
  const csrf = (await page.context().cookies()).find(
    (cookie) => cookie.name === "gs_csrf",
  )?.value;
  expect(Boolean(csrf)).toBe(true);

  // A freshly created site with no products and no applied plan has no pages,
  // so the canvas must show the opening scene instead of an empty frame.
  const created = await page.request.post(`${origin}/api/v1/sites`, {
    headers: { Origin: origin, "X-CSRF-Token": csrf ?? "" },
    data: {
      name: "Opening Scene Workshop",
      templateId: "machinery",
      brandColor: "#283e4e",
      targetMarkets: ["UK"],
      language: "en",
      logoId: null,
      productIds: [],
    },
  });
  expect(created.status()).toBe(201);
  const createdBody = (await created.json().catch(() => null)) as {
    data?: { id: string };
    error?: { code: string };
  } | null;
  expect(
    createdBody?.error ?? undefined,
    "site creation error",
  ).toBeUndefined();
  const siteId = createdBody?.data?.id ?? "";
  expect(siteId).toMatch(/^[a-f0-9]{24}$/);

  await page.goto(`/sites/${siteId}/canvas`);
  const stage = page.locator(".decision-stage");
  await expect(stage.locator("iframe")).toHaveCount(0);
  const opening = page.locator(".decision-opening");
  await expect(opening).toBeVisible();
  await expect(
    opening.getByRole("heading", { name: /独立站|build your site/ }),
  ).toBeVisible();

  // Ribbon states are derived: intake active, plan and launch locked.
  const ribbon = opening.getByRole("list", { name: /建站进度|Launch progress/ });
  await expect(ribbon.locator("li[data-state='active']")).toHaveText(
    /准备资料|Prepare materials/,
  );
  await expect(ribbon.locator("li[data-state='locked']")).toHaveCount(2);

  // The intake drawer opens and the image channel uploads for real.
  await opening
    .getByRole("button", { name: /上传与导入资料|Upload & import materials/ })
    .click();
  const drawer = page.getByRole("dialog", { name: /上传与导入资料|Upload & import materials/ });
  await expect(drawer).toBeVisible();
  await drawer
    .getByRole("tab", { name: /产品图片|Product photos/ })
    .click();
  await drawer
    .locator("input[type='file']")
    .setInputFiles({
      name: "opening-photo.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        "base64",
      ),
    });
  await expect(
    drawer.locator(".decision-intake-status.decision-intake-done"),
  ).toContainText(/资料库|library/);

  // Stored material alone never fakes progress: the ribbon keeps deriving
  // from real product counts, so intake stays active after a bare upload.
  await drawer
    .getByRole("tab", { name: /旧网站网址|Legacy website URL/ })
    .click();
  await drawer.locator("input[type='url']").fill("not-a-url");
  await drawer.getByRole("button", { name: /开始读取|Start reading/ }).click();
  await expect(drawer.locator(".decision-intake-error")).toBeVisible();
  await drawer.getByRole("button", { name: /关闭上传窗口|Close import dialog/ }).click();
  await expect(ribbon.locator("li[data-state='active']")).toHaveText(
    /准备资料|Prepare materials/,
  );

  // A real product attached to the site advances the ribbon: intake done,
  // plan active. Derived again from live counters after a fresh navigation.
  const product = await page.request.post(`${origin}/api/v1/products`, {
    headers: { Origin: origin, "X-CSRF-Token": csrf ?? "" },
    data: {
      name: "Opening Product",
      sku: "OPENING-1",
      category: "Workshop machines",
      description: "A test product for the opening ribbon.",
      status: "draft",
    },
  });
  expect(product.status()).toBe(201);
  const productId = (await product.json()).data.id as string;
  const siteRow = await page.request.get(`${origin}/api/v1/sites/${siteId}`);
  const siteData = (await siteRow.json()).data;
  const patched = await page.request.patch(`${origin}/api/v1/sites/${siteId}`, {
    headers: { Origin: origin, "X-CSRF-Token": csrf ?? "" },
    data: {
      revision: siteData.revision,
      data: {
        name: siteData.name,
        templateId: siteData.templateId,
        targetMarkets: siteData.targetMarkets,
        language: siteData.language,
        brandColor: siteData.brandColor,
        logoId: siteData.logoId,
        productIds: [productId],
      },
    },
  });
  expect(patched.status()).toBe(200);
  await page.goto(`/sites/${siteId}/canvas`);
  await expect(ribbon.locator("li[data-state='done']")).toHaveText(
    /准备资料|Prepare materials/,
  );
  await expect(ribbon.locator("li[data-state='active']")).toHaveText(
    /确认方案|Confirm plan/,
  );
  await expect(
    opening.getByRole("button", { name: /进入建站工作台|Open site workbench/ }),
  ).toBeVisible();
  await expect(stage.locator("iframe")).toHaveCount(0);
});
