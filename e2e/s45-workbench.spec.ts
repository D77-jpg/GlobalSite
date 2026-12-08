import { expect, test, type APIResponse, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { gotoWorkspace, login } from "./helpers/site-login";

const origin = process.env.E2E_BASE_URL ?? "http://localhost:5080";

async function cooldownIfLimited(page: Page, headers: Record<string, string>) {
  const seconds = Number(headers["retry-after"] ?? 60);
  const delay = Math.min(
    60000,
    Math.max(1000, Number.isFinite(seconds) ? seconds * 1000 : 60000),
  );
  test.setTimeout(test.info().timeout + delay + 5000);
  await page.waitForTimeout(delay);
}

async function apiRetry(page: Page, action: () => Promise<APIResponse>) {
  let res = await action();
  if (res.status() === 429) {
    await cooldownIfLimited(page, res.headers());
    res = await action();
  }
  return res;
}

async function openGuideWithPipelines(page: Page, siteId: string) {
  const pipePath = `/api/v1/sites/${siteId}/pipelines`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const pipePromise = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === pipePath && r.request().method() === "GET",
    );
    await gotoWorkspace(page, `/sites/${siteId}?tab=guide`);
    const pipeRes = await pipePromise;
    if (pipeRes.status() === 429 && attempt === 0) {
      await cooldownIfLimited(page, await pipeRes.allHeaders());
      continue;
    }
    expect(pipeRes.status(), "site pipelines response").toBe(200);
    return;
  }
}

async function csrfHeader(page: Parameters<typeof login>[0]) {
  const csrf = (await page.context().cookies()).find(
    (c) => c.name === "gs_csrf",
  )?.value;
  expect(csrf, "session csrf cookie").toBeTruthy();
  return { Origin: origin, "X-CSRF-Token": csrf! };
}

test("S45 workbench: intake drawer, one-stop SitePipeline start, refresh recovery, cancel & 4-viewport visual check", async ({
  page,
  request,
}) => {
  test.setTimeout(150000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await login(page, request, "S45 Machinery Studio");
  const headers = await csrfHeader(page);

  // Seed product & confirmed company fact
  const prodRes = await apiRetry(page, () =>
    page.request.post("/api/v1/products", {
      headers,
      data: { name: "Keller 5-Axis CNC", status: "active" },
    }),
  );
  expect(prodRes.status()).toBe(201);
  const productId = (await prodRes.json()).data.id as string;

  const siteRes = await apiRetry(page, () =>
    page.request.post("/api/v1/sites", {
      headers,
      data: {
        name: "Keller CNC Export",
        templateId: "adaptive",
        targetMarkets: ["Germany", "United States"],
        language: "en",
        brandColor: "#1f2a2e",
        logoId: null,
        productIds: [productId],
        businessBrief:
          "Precision 5-axis CNC machining centers for European industrial buyers.",
      },
    }),
  );
  expect(siteRes.status()).toBe(201);
  const siteId = (await siteRes.json()).data.id as string;

  await openGuideWithPipelines(page, siteId);

  // Verify 4-step journey ribbon & customer copy hygiene (zero token/model/provider leaks)
  const ribbon = page.locator(".s45-ribbon");
  await expect(ribbon).toBeVisible();
  await expect(ribbon.locator(".s45-ribbon-step")).toHaveCount(4);
  await expect(page.locator(".s45-estimate-grid")).toBeVisible();
  const bodyText = await page.locator(".s45-workbench").innerText();
  expect(bodyText).not.toMatch(/\btoken\b|openai|gemini|claude/i);
  expect(bodyText).toMatch(/%/); // relative quota percentage band shown

  // Verify S39a IntakeDrawer opens directly from workbench Stage 1
  await page.getByRole("button", { name: "倒入资料 / 照片 / PDF", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");

  // Start one-stop SitePipeline with explicit consent (button disabled until checked)
  const startBtn = page.getByRole("button", { name: "开始建站", exact: true });
  await expect(startBtn).toBeDisabled();
  await page.locator(".s45-consent-box input[type='checkbox']").check();
  await expect(startBtn).toBeEnabled();

  const [startResp] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url().includes(`/api/v1/sites/${siteId}/pipelines`) &&
        r.request().method() === "POST",
    ),
    startBtn.click(),
  ]);
  expect(startResp.status()).toBe(202);
  const pipelineId = (await startResp.json()).data.id as string;
  expect(pipelineId).toMatch(/^[a-f0-9]{24}$/);

  // Without external AI keys in Docker test stack, Worker advances and pauses cleanly (AI_UNCONFIGURED)
  await expect(
    page.locator(".s45-inspector-card").getByText("建站已暂停"),
  ).toBeVisible({ timeout: 30000 });

  // Refresh page -> verify full persistent recovery of active pipeline & pause state
  await gotoWorkspace(page, `/sites/${siteId}?tab=guide`);
  await expect(
    page.locator(".s45-inspector-card").getByText("建站已暂停"),
  ).toBeVisible();

  // Check responsive layout across all 4 mandatory viewports: 1440, 768, 390, 375
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
    { width: 375, height: 812 },
  ]) {
    await page.setViewportSize(vp);
    await expect(page.locator(".s45-ribbon")).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflow, `zero horizontal overflow at ${vp.width}px`).toBe(false);
    if (vp.width <= 768) {
      await expect(page.locator(".s45-mobile-cta-bar")).toBeVisible();
    }
  }

  // Cancel pipeline cleanly from desktop viewport
  await page.setViewportSize({ width: 1440, height: 900 });
  const [cancelResp] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url().includes(`/api/v1/sites/${siteId}/pipelines/${pipelineId}/cancel`) &&
        r.request().method() === "POST",
    ),
    page.getByRole("button", { name: "取消本次建站任务", exact: true }).click(),
  ]);
  expect(cancelResp.status(), await cancelResp.text()).toBe(200);
  await expect(
    page.getByRole("button", { name: "开始建站", exact: true }),
  ).toBeVisible({ timeout: 15000 });

  // History details fold stays collapsible and records the completed/cancelled run
  const historyFold = page.locator(".s45-history-fold");
  await expect(historyFold).not.toHaveAttribute("open");
  await historyFold.locator("summary").click();
  await expect(historyFold.locator(".s45-history-list li")).toHaveCount(1);

  expect(errors).toEqual([]);
});

test("S45 workbench: 0-product brief-only gate & editor RBAC boundaries", async ({
  page,
  request,
}) => {
  test.setTimeout(150000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await login(page, request, "S45 Brief OEM Studio");
  const headers = await csrfHeader(page);

  // Create a 0-product site WITH brief but 0 confirmed org facts -> blocked by CONFIRMED_COMPANY_FACT_REQUIRED
  const siteRes = await apiRetry(page, () =>
    page.request.post("/api/v1/sites", {
      headers,
      data: {
        name: "Ningbo Precision OEM",
        templateId: "adaptive",
        targetMarkets: ["United States"],
        language: "en",
        brandColor: "#12305f",
        logoId: null,
        productIds: [],
        businessBrief:
          "Custom CNC turned and milled metal parts for overseas OEM assemblies.",
      },
    }),
  );
  expect(siteRes.status()).toBe(201);
  const siteId = (await siteRes.json()).data.id as string;

  await openGuideWithPipelines(page, siteId);
  await expect(
    page.getByText("0 产品起步需要至少 1 条已确认的基础公司资料", { exact: true }),
  ).toBeVisible({ timeout: 15000 });

  // Confirm 1 company capability fact -> 0-product start unblocks!
  const factRes = await apiRetry(page, () =>
    page.request.post("/api/v1/facts", {
      headers,
      data: {
        subjectType: "organization",
        type: "company.capability",
        value: "CNC turning and milling workshop serving export OEM orders.",
        source: { kind: "manual", label: "Owner brief", quote: "CNC workshop" },
      },
    }),
  );
  expect(factRes.status()).toBe(201);
  const fact = (await factRes.json()).data;
  const confRes = await apiRetry(page, () =>
    page.request.post(`/api/v1/facts/${fact.id}/confirm`, {
      headers,
      data: { revision: fact.revision },
    }),
  );
  expect(confRes.status()).toBe(200);

  await openGuideWithPipelines(page, siteId);
  await expect(
    page.getByRole("button", { name: "开始建站", exact: true }),
  ).toBeVisible({ timeout: 15000 });

  // Invite an editor into the same organization and verify RBAC gates return 403 (never 500)
  const editorEmail = "ed-" + randomBytes(6).toString("hex") + "@example.invalid";
  const editorPass = "Fixture-" + randomBytes(20).toString("hex");
  const invRes = await apiRetry(page, () =>
    page.request.post("/api/v1/invitations", {
      headers,
      data: { email: editorEmail, role: "editor" },
    }),
  );
  expect(invRes.status()).toBe(201);
  const invReceipt = (await invRes.json()).data.devReceipt as string;
  const invMail = await apiRetry(page, () =>
    page.request.get(`/api/v1/dev/mail/${invReceipt}`),
  );
  expect(invMail.status()).toBe(200);
  const invToken = new URL((await invMail.json()).data.text).searchParams.get("token");

  // Sign out admin, register + verify + login as invited editor, then accept invitation
  await apiRetry(page, () =>
    page.request.post("/api/v1/auth/logout", { headers }),
  );
  const edReg = await apiRetry(page, () =>
    page.request.post("/api/v1/auth/register", {
      headers: { Origin: origin },
      data: {
        name: "S45 Editor",
        organizationName: "S45 Editor Org",
        email: editorEmail,
        password: editorPass,
        locale: "en",
      },
    }),
  );
  expect(edReg.status()).toBe(202);
  const edRegReceipt = (await edReg.json()).data.devReceipt as string;
  const edRegMail = await apiRetry(page, () =>
    page.request.get(`/api/v1/dev/mail/${edRegReceipt}`),
  );
  expect(edRegMail.status()).toBe(200);
  const edVerifyToken = new URL((await edRegMail.json()).data.text).searchParams.get("token");
  const edVerified = await apiRetry(page, () =>
    page.request.post("/api/v1/auth/verify-email", {
      headers: { Origin: origin },
      data: { token: edVerifyToken },
    }),
  );
  expect(edVerified.status()).toBe(200);
  const edLogin = await apiRetry(page, () =>
    page.request.post("/api/v1/auth/login", {
      headers: { Origin: origin },
      data: { email: editorEmail, password: editorPass },
    }),
  );
  expect(edLogin.status()).toBe(200);
  const edLoginHeaders = await csrfHeader(page);
  const acceptRes = await apiRetry(page, () =>
    page.request.post("/api/v1/invitations/accept", {
      headers: edLoginHeaders,
      data: { token: invToken },
    }),
  );
  expect(acceptRes.status(), await acceptRes.text()).toBe(200);
  const acceptedOrgId = (await acceptRes.json()).data.organizationId as string;
  const swHeaders = await csrfHeader(page);
  const swRes = await apiRetry(page, () =>
    page.request.post(`/api/v1/organizations/${acceptedOrgId}/select`, {
      headers: swHeaders,
      data: {},
    }),
  );
  expect(swRes.status(), await swRes.text()).toBe(200);
  const edHeaders = await csrfHeader(page);

  // Editor starts pipeline (allowed: 202), but is strictly blocked with 403 on admin-only endpoints
  const edStartKey = "ed-start-" + randomBytes(6).toString("hex");
  const edStart = await apiRetry(page, () =>
    page.request.post(`/api/v1/sites/${siteId}/pipelines`, {
      headers: {
        ...edHeaders,
        "Idempotency-Key": edStartKey,
      },
      data: { consent: true },
    }),
  );
  expect(edStart.status()).toBe(202);
  const pid = (await edStart.json()).data.id as string;

  const edConfirmPlan = await apiRetry(page, () =>
    page.request.post(`/api/v1/sites/${siteId}/pipelines/${pid}/confirm-plan`, {
      headers: edHeaders,
      data: { revision: 1 },
    }),
  );
  expect(edConfirmPlan.status()).toBe(403);

  const edConfirmPilot = await apiRetry(page, () =>
    page.request.post(
      `/api/v1/sites/${siteId}/pipelines/${pid}/confirm-pilot`,
      { headers: edHeaders, data: {} },
    ),
  );
  expect(edConfirmPilot.status()).toBe(403);

  const edFactConfirm = await apiRetry(page, () =>
    page.request.post(`/api/v1/facts/${fact.id}/confirm`, {
      headers: edHeaders,
      data: { revision: fact.revision },
    }),
  );
  expect(edFactConfirm.status()).toBe(403);

  expect(errors).toEqual([]);
});
