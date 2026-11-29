import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import sharp from "sharp";
import type { PageInput } from "../../server/src/validators/sites.validator";

const origin = "http://127.0.0.1:5188";
const siteName = "Atlas Workshop Supply";
const productName = "Atlas Burr Grinder";
const productPath = "/products/atlas-grinder";
const productPitch =
  "Explore the Atlas Burr Grinder and discuss how it might fit your commercial coffee counter.";
const illustrationAlt = "Illustration of a grinder on a workshop bench";

type FixturePage = PageInput & {
  id: string;
  siteId: string;
  nodeKey: string;
  path: string;
  productId: string | null;
  revision: number;
  hash: string;
  status: "draft" | "blocked" | "approved" | "rejected";
  issues: { code: string; field: string; blockKey: string | null }[];
};
type SeededPage = FixturePage & {
  presentation: NonNullable<PageInput["presentation"]>;
};
type RequestOptions = NonNullable<Parameters<APIRequestContext["fetch"]>[1]>;

async function api<T>(
  request: APIRequestContext,
  label: string,
  path: string,
  status: number,
  options: RequestOptions = {},
): Promise<T> {
  const send = async () => {
    try {
      return await request.fetch(origin + "/api/v1" + path, {
        ...options,
        headers: { Origin: origin, ...options.headers },
        maxRedirects: 0,
      });
    } catch {
      // Do not include request metadata: dev-mail paths can carry a receipt.
      throw Error(`S38 ${label}: HTTP request failed`);
    }
  };
  let response = await send();
  if (response.status() === 429) {
    const seconds = Number(response.headers()["retry-after"] ?? 60);
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 60)
      throw Error(`S38 ${label}: unexpected Retry-After`);
    await response.dispose();
    test.setTimeout(test.info().timeout + seconds * 1000 + 5000);
    await delay(seconds * 1000);
    response = await send();
  }
  try {
    expect(response.status(), `S38 ${label}`).toBe(status);
    return (await response.json()).data;
  } finally {
    await response.dispose();
  }
}

// Registers a fresh organization owner, verifies the dev-mail address and
// signs in through page.request so the browser session shares the cookies.
// Exported for S39 specs that need an empty organization (trial caps at one
// site, so specs wanting extra sites must use their own org).
export async function login(page: Page, request: APIRequestContext) {
  const email = `s38-${randomBytes(12).toString("hex")}@example.invalid`;
  const password = `Fixture-${randomBytes(20).toString("hex")}`;
  const registration = await api<{ devReceipt?: string }>(
    request,
    "register",
    "/auth/register",
    202,
    {
      method: "POST",
      data: {
        name: "Atlas Fixture Owner",
        organizationName: siteName,
        locale: "en",
        email,
        password,
      },
    },
  );
  const receipt = registration.devReceipt;
  if (!receipt || !/^[a-f0-9]{24}\.[a-f0-9]{24}\.[a-f0-9]{64}$/.test(receipt))
    throw Error("S38 development mail receipt unavailable");
  const mail = await api<{ text: string }>(
    request,
    "read development mail",
    `/dev/mail/${receipt}`,
    200,
  );
  let token: string | null;
  try {
    const url = new URL(mail.text);
    if (url.origin !== origin || url.pathname !== "/verify-email")
      throw Error();
    token = url.searchParams.get("token");
  } catch {
    throw Error(
      "S38 development mail did not contain a local verification link",
    );
  }
  if (!token || !/^[a-f0-9]{64}$/.test(token))
    throw Error("S38 verification token unavailable");
  await api(request, "verify email", "/auth/verify-email", 200, {
    method: "POST",
    data: { token },
  });
  // page.request shares the browser context's real Set-Cookie session.
  const session = await api<{ authenticated: boolean }>(
    page.request,
    "sign in",
    "/auth/login",
    200,
    { method: "POST", data: { email, password } },
  );
  expect(session.authenticated, "S38 authenticated session").toBe(true);
  const actor = await api<{ role: "admin"; user: { emailVerified: boolean } }>(
    page.request,
    "verify session role",
    "/auth/me",
    200,
  );
  expect(actor.role).toBe("admin");
  expect(actor.user.emailVerified).toBe(true);
  return actor.role;
}

const block = (
  key: string,
  heading: string,
  body: string,
  type: PageInput["blocks"][number]["type"] = "text",
): PageInput["blocks"][number] => ({
  key,
  type,
  heading,
  body,
  table: null,
  faq: [],
  assetId: null,
  alt: "",
  refs: [],
});

const presentation = (
  headline: string,
  summary: string,
  isHome: boolean,
): NonNullable<PageInput["presentation"]> => ({
  headline,
  summary,
  navigationLabel: isHome ? "Home" : "Atlas Grinder",
  primaryActionLabel: isHome ? "Explore the grinder" : "Request details",
  primaryActionTarget: isHome ? "collection" : "inquiry",
  visualStyle: "industrial",
  heroLayout: "split",
  designNotes: "Fictional precision-pack canvas fixture.",
  composition: {
    version: "v1",
    typography: "technical",
    palette: "graphite",
    navigation: "catalogue",
    productLayout: "cards",
    radius: "sharp",
    pack: "precision",
  },
});

async function illustration() {
  // Original procedural artwork, no external asset, fonts, AI, or claims.
  return sharp(
    Buffer.from(`
    <svg xmlns="http://www.w3.org/2000/svg" width="480" height="300" viewBox="0 0 480 300">
      <rect width="480" height="300" fill="#202831"/>
      <path d="M0 254h480v46H0z" fill="#15202b"/>
      <path d="M24 66h432M24 194h432M98 30v220m284-220v220" stroke="#344552" fill="none"/>
      <rect x="156" y="219" width="172" height="26" rx="4" fill="#8d9da5"/>
      <path d="M220 60h96l-22 69h-63z" fill="#b5c6c7"/>
      <rect x="212" y="52" width="108" height="18" rx="5" fill="#718591"/>
      <path d="M223 125h82v96h-82v-35h-47v-32h47z" fill="#647681"/>
      <circle cx="271" cy="160" r="17" fill="#e7a84e"/>
      <path d="M270 152v16m-52 25h-33v16h33" fill="none" stroke="#283e4e" stroke-width="4"/>
    </svg>
  `),
  )
    .png()
    .toBuffer();
}

// Seeds drafts only; no AI/approval/publish/storage shortcuts, and no returned credentials.
export async function seedS38Canvas({
  page,
  request = page.request,
}: {
  page: Page;
  request?: APIRequestContext;
}) {
  if (
    process.env.S38_E2E_ISOLATED !== "1" ||
    process.env.E2E_BASE_URL !== origin
  )
    throw Error("S38 fixture requires the dedicated S38 Compose test launcher");
  const role = await login(page, request);
  const csrf = (await page.context().cookies(origin)).find(
    (c) => c.name === "gs_csrf",
  );
  if (!csrf) throw Error("S38 CSRF cookie unavailable");
  const headers = { "X-CSRF-Token": csrf.value };
  const write = <T>(
    method: "POST" | "PUT" | "PATCH",
    path: string,
    status: 200 | 201,
    data: unknown,
  ) =>
    api<T>(page.request, `${method} ${path}`, path, status, {
      method,
      headers,
      data,
    });

  const { id: assetId } = await api<{ id: string }>(
    page.request,
    "upload original illustration",
    "/assets",
    201,
    {
      method: "POST",
      headers,
      multipart: {
        kind: "image",
        file: {
          name: "atlas-grinder-study.png",
          mimeType: "image/png",
          buffer: await illustration(),
        },
      },
    },
  );
  const { id: productId } = await write<{ id: string }>(
    "POST",
    "/products",
    201,
    {
      name: productName,
      sku: "ATLAS-GRINDER",
      category: "Commercial coffee grinders",
      description: "Explore this grinder for your commercial coffee counter.",
      status: "draft",
      assetIds: [assetId],
    },
  );
  const { id: siteId, planRevision } = await write<{
    id: string;
    planRevision: number;
  }>("POST", "/sites", 201, {
    name: siteName,
    templateId: "machinery",
    brandColor: "#283e4e",
    targetMarkets: ["UK"],
    language: "en",
    logoId: null,
    productIds: [productId],
    buyerProfile: {
      businessModel: "manufacturer",
      audiences: ["Trade coffee equipment buyers"],
      buyerNeeds: ["Review equipment for a commercial coffee counter"],
      primaryAction: "quote",
      referenceUrls: [],
    },
  });
  const sitePath = `/sites/${siteId}`;
  const nodes = [
    {
      key: "home",
      path: "/",
      title: "Industrial sourcing",
      type: "home",
      parentKey: null,
      productId: null,
      keywords: [],
      intent: "source",
    },
    {
      key: "model",
      path: productPath,
      title: productName,
      type: "product",
      parentKey: "home",
      productId,
      keywords: [],
      intent: "specify",
    },
  ];
  const plan = await write<{ planRevision: number }>(
    "PUT",
    `${sitePath}/plan`,
    200,
    {
      revision: planRevision,
      nodes,
      keywords: [],
      clusters: [],
    },
  );
  await write("POST", `${sitePath}/plan/confirm`, 200, {
    revision: plan.planRevision,
  });

  const saveDraft = async (
    draft: FixturePage,
    data: PageInput,
  ): Promise<SeededPage> => {
    const saved = await write<FixturePage>("PATCH", `/pages/${draft.id}`, 200, {
      revision: draft.revision,
      data,
    });
    if (saved.presentation?.composition?.pack !== "precision")
      throw Error("S38 draft did not retain its precision presentation");
    return { ...saved, presentation: saved.presentation };
  };
  const createPage = (nodeKey: string) =>
    write<FixturePage>("POST", `${sitePath}/pages`, 201, { nodeKey });
  const image = {
    ...block("illustration", "Grinder illustration", "", "image"),
    assetId,
    alt: illustrationAlt,
  };
  const detail = await createPage("model");
  const productPage = await saveDraft(detail, {
    title: productName,
    metaDescription:
      "Review the Atlas Burr Grinder and plan a model inquiry for your coffee counter.",
    presentation: presentation(
      "Meet the Atlas Burr Grinder",
      "Consider the Atlas Burr Grinder when planning a commercial coffee counter.",
      false,
    ),
    refs: [],
    blocks: [
      block(
        "overview",
        "A closer look at the model",
        "Use this model overview to discuss the grinding station with the people who will work at the counter. Describe your drink menu, the working space and how you want to move beans from storage to service. Bring notes about the equipment that will sit nearby so a conversation about fit can start with the layout you already have.",
      ),
      block(
        "model-request",
        "Request model details",
        "Share your intended use and the questions you need answered before comparing suppliers. Include any access, cleaning or handling concerns for your staff. If the grinder will replace existing equipment, outline what works today and what you want to change. These details give your purchasing team a clear starting point for discussing the model and the surrounding workflow.",
      ),
      image,
      ...detail.blocks, // Keep the API's existing required, unclaimed product sections.
    ],
  });
  const homePage = await saveDraft(await createPage("home"), {
    title: "Industrial sourcing",
    metaDescription:
      "Explore commercial coffee equipment and prepare a sourcing brief with Atlas Workshop Supply.",
    presentation: presentation(
      "Precision for commercial coffee counters",
      "Discover equipment for trade coffee service and prepare a practical sourcing brief.",
      true,
    ),
    refs: [],
    blocks: [
      block(
        "overview",
        "Purchasing support",
        "Start by outlining what your coffee counter needs to do during service. Note where people will prepare drinks and where they will clean equipment between orders. If you have a drawing of the counter, use it to discuss access and placement with the team. A brief based on the actual workspace makes it easier to explain your priorities when comparing equipment.",
      ),
      {
        ...block(
          "s38-canvas-product-grid",
          "Explore our grinding equipment",
          "Browse the equipment overview before moving to the model page. It is a starting point for trade buyers who want to review the surrounding setup before asking a supplier for model details, installation guidance or information about an unfamiliar part of the workflow.",
          "product-grid",
        ),
        items: [
          {
            title: productName,
            body: productPitch,
            href: productPage.path,
            assetId: null,
            alt: "",
            refs: [],
          },
        ],
      },
      block(
        "preparation",
        "Prepare a sourcing brief",
        "Write down the drinks you expect to serve and describe how the counter will operate at its busiest. Note how staff move between the grinder, the espresso machine and the serving area. Include examples of anything that makes the current setup hard to use. Share the brief when you contact our team so we can discuss which questions matter for your project.",
      ),
      block(
        "workspace",
        "Consider the workspace",
        "When comparing models, think about how a person would approach the grinder while another person uses the rest of the counter. Describe access to cleaning supplies and how you would store spare accessories. If your equipment must fit a specific cabinet or recess, bring a sketch of the surrounding area to the discussion.",
        "features",
      ),
      block(
        "next-steps",
        "From brief to discussion",
        "Open the model page, gather questions from the people responsible for the counter, and include them in your inquiry. Use the conversation to understand what the specification needs to cover. Ask for written information before making purchasing decisions, and confirm the delivery destination with your team before you ask about available shipping arrangements.",
        "process",
      ),
      image,
    ],
  });
  return { siteId, productId, assetId, role, homePage, productPage };
}
