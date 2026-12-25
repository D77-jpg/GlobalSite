import sharp from "sharp";
import { z } from "zod";
import { lightingMoodSchema, type LightingMood } from "./creative-compiler.service";
import { presentation } from "../validators/sites.validator";
import { AgentAiProvider, Asset, Product } from "../models";
import { tenantContext } from "../models/tenant-context";
import { encrypt } from "./credential-crypto";
import { audit } from "./audit.service";
import { AppError, ensure } from "../errors";
import { reserve, settle } from "./usage.service";
import { detectMime, readAsset, store } from "./storage.service";
import { aiBase, aiFetch, localAiBase } from "./ai-target";
import { publicUrl } from "./website/public-web";
import { resolveImageProvider, settingsManaged } from "./ai-provider-resolve";
import {
  getShippedSkill,
  getShippedSkillByPack,
} from "./skill-registry.service";

const defaultBase = () => localAiBase() ?? "https://api.openai.com/v1";
const defaultModel = "gpt-image-1";

export const imageMode = z.enum(["auto", "images", "chat"]);
export const imageModel = z.string().trim().min(1).max(120);
export const imageProviderInput = z
  .object({
    apiKey: z.string().trim().max(512).optional(),
    baseUrl: z.string().trim().url().max(500).optional(),
    model: imageModel.optional(),
    mode: imageMode.optional(),
  })
  .strict();

const shots = {
  campaign:
    "Wide 16:9 architectural editorial photograph shot on Hasselblad medium-format camera with 50mm lens, authentic physical material grain, natural optical falloff, restrained desaturated European color grading.",
  "still-life":
    "Clean industrial design studio product photograph. Full product silhouette centered with generous margin on a seamless matte warm-alabaster / light architectural stone backdrop, crisp directional studio key light, soft realistic contact shadow, razor-sharp metallic and material finish, zero moody dark shadows.",
  detail:
    "Authentic natural-daylight industrial documentary photograph. Bright workshop, precision metrology lab, cleanroom assembly, or real application site with natural architectural light and crisp tactile detail, zero dark cinematic vignette.",
  logo: "Flat geometric vector logo design on a plain solid background with 12% clearspace margin. Monochrome-first silhouette legible at 16px favicon scale, disciplined optical balance, max 3 geometric primitives, high contrast on light and dark backgrounds; zero gradients, drop shadows, 3D extrusions, generic globes, swooshes, or mockups.",
};
const paletteAtmosphere: Record<string, string> = {
  obsidian:
    "Moody dark architectural chiaroscuro lighting, honed black stone or brushed dark steel environment, subtle specular highlights, zero pure-white studio background.",
  ivory:
    "Warm gallery daylight, honed travertine limestone or alabaster surfaces, soft architectural shadows, refined editorial warmth.",
  clay: "Warm Mediterranean sunlight, terracotta and textured plaster backdrop, natural tactile warmth.",
  graphite:
    "Crisp German precision engineering studio lighting, cool brushed anodized aluminum and matte slate surfaces, high-clarity technical contrast.",
  cobalt:
    "Clean industrial automation studio lighting, cool steel and subtle deep cobalt architectural accents.",
  forest:
    "Natural diffused daylight with botanical organic textures, raw timber and matte sage stone surfaces.",
  ocean:
    "Bright clean-tech studio light, frosted glass, matte white and subtle deep teal architectural highlights.",
  violet:
    "Modern avant-garde studio lighting, sculptural matte neutral surfaces with subtle cool rim light.",
};

function skillLensPrompt(
  skillOrPack: string | undefined,
  composition: "campaign" | "still-life" | "detail" | "logo",
): string {
  if (!skillOrPack || composition === "logo") return "";
  const bundle =
    getShippedSkill(skillOrPack) ?? getShippedSkillByPack(skillOrPack);
  const lens = bundle?.artDirection?.lenses?.[composition];
  if (!lens || typeof lens !== "object") return "";
  const parts: string[] = [];
  for (const key of ["framing", "backdrop", "lighting", "surface", "mood"]) {
    const val = (lens as Record<string, unknown>)[key];
    if (typeof val === "string" && val.trim()) parts.push(val.trim());
  }
  const avoid = (lens as Record<string, unknown>).avoid;
  if (Array.isArray(avoid) && avoid.length) {
    parts.push("Avoid: " + avoid.map(String).join(", ") + ".");
  }
  return parts.join(" ");
}

const lighting: Record<LightingMood, string> = {
  "nordic-daylight":
    "Soft Nordic window daylight across matte architectural concrete, pale plaster and warm ash wood, calm high-key natural light with quiet feathered shadows, zero artificial studio glare.",
  "clinical-bright":
    "Bright clinical optical daylight environment, clean architectural white plaster and matte brushed aluminum, crisp glare-free natural edges, calm European industrial design photography.",
  "architectural-warm":
    "Warm gallery sunlight raking gently across honed travertine, microcement and natural linen surfaces, soft architectural shadow gradients, quiet editorial stillness.",
  "studio-minimal":
    "Minimal seamless white to pale cool-grey architectural studio, soft diffused overhead skylight, delicate realistic contact shadow, generous quiet space, no props.",
  "industrial-crisp":
    "Crisp European engineering architecture, cool diffused skylight across brushed steel and raw architectural concrete, controlled low-saturation reflections, no neon or colored light bars.",
  "cinematic-dark":
    "Cinematic low-key architectural chiaroscuro, single restrained natural skylight or soft directional rim light across honed dark basalt, matte charcoal concrete and raw brushed steel, understated desaturated shadows, strictly zero neon strips or glowing orange/blue LED accents.",
};
type HeroLayout = z.infer<typeof presentation.shape.heroLayout>;
const framing: Record<HeroLayout, string> = {
  split:
    "Place the subject to the right with quiet open space on the left, evenly lit to match the scene.",
  stacked:
    "Balance a full-width subject along the lower half with generous clear space above.",
  editorial:
    "Wide environmental portrait in architectural context, natural perspective and breathing room around the subject.",
  panorama:
    "Panoramic establishing view, long horizontal sight lines, subjects clear of both outer edges.",
  "asymmetric-data":
    "Offset the subject to the right, leave an uncluttered field on the lower left for the layout.",
  "centered-monolith":
    "Centered sculptural composition, frontal symmetry and equal clear space on both sides.",
  "dual-collage":
    "Single coherent scene with two depth planes and a clear silhouette suitable for a paired crop.",
  "spec-rail":
    "Keep the subject left of center and the right edge quiet for the specification rail.",
};
type ImageRequest = z.infer<typeof imageBrief> & { visualAnchor?: string };

// The anchor comes only from the frozen product snapshot, never the public request.
function photoDirection(input: ImageRequest) {
  const campaign = input.composition === "campaign";
  const layout = input.heroLayout;
  const mood =
    input.lightingMood ??
    (campaign && layout === "editorial" ? "nordic-daylight" : undefined);
  const legacyDark =
    campaign && !mood && !layout && input.palette === "obsidian";
  const shot =
    mood && input.composition === "still-life"
      ? "Still-life studio product portrait, full silhouette centered with generous margin and realistic contact shadows."
      : mood && input.composition === "detail"
        ? "Close documentary detail photograph in real use, tactile finish in sharp focus."
        : shots[input.composition];
  const isInstrumentSubject =
    /(?:analyzer|diagnostic|scanner|monitor|instrument|screen|display|cleanroom|optical|medical|clinical|sensor|cnc|panel|device|meter)/i.test(
      input.subject,
    );
  return [
    shot,
    campaign &&
      (legacyDark
        ? "Product in the right third, left 45% calm dark negative space."
        : framing[layout ?? "split"]),
    // Older skill lenses bundle framing and illumination. They must not override
    // an explicit lighting or layout choice.
    !mood &&
      (!campaign || legacyDark) &&
      skillLensPrompt(input.skillId, input.composition),
    mood
      ? lighting[mood]
      : campaign && input.palette && paletteAtmosphere[input.palette],
    campaign && !mood && !layout && input.artDirectionNote?.trim(),
    input.subject,
    input.visualAnchor,
    "Strictly zero text, zero letters, zero digits, zero labels, zero brand logos, zero screen readouts or engraved markings on machines or packaging." +
      (isInstrumentSubject
        ? " Abstract non-textual luminous waveform or soft status glow is permitted on instrument displays."
        : " Strictly no people, no human faces or hands, no posing models, no glowing sci-fi screens, no neon LED strips, no plastic 3D CGI rendering, no cluttered multi-product pileup.") +
      " No watermarks, fake certification marks, badges or garbled typography.",
  ]
    .filter(Boolean)
    .join(" ");
}

export function buildImagePrompt(input: ImageRequest): string {
  if (input.composition === "logo") {
    const symbolOnly = /symbol\s*only|zero\s*text/i.test(input.subject);
    return [
      shots.logo,
      input.subject,
      symbolOnly
        ? "Original pure geometric symbol mark ONLY on solid pure white #FFFFFF background, pure flat solid black #000000 shapes, generous 14% white margin on all four sides. STRICTLY zero text, zero letters, zero words, zero gradients, zero 3D, zero shadows, zero mockups."
        : "Original logo concept. No photorealistic people, no watermark, badges or certification marks; no text other than the exact brand name given.",
    ].join(" ");
  }
  return "Authentic editorial photography. " + photoDirection(input);
}

export const imageBrief = z
  .object({
    subject: z.string().trim().min(3).max(600),
    composition: z.enum(["campaign", "still-life", "detail", "logo"]),
    palette: z
      .enum([
        "obsidian",
        "ivory",
        "clay",
        "graphite",
        "cobalt",
        "forest",
        "ocean",
        "violet",
        "brand",
      ])
      .optional(),
    skillId: z.string().trim().max(64).optional(),
    lightingMood: lightingMoodSchema.optional(),
    heroLayout: presentation.shape.heroLayout.optional(),
    artDirectionNote: z.string().trim().max(280).optional(),
  })
  .strict();
const purpose = () => "image-provider:" + tenantContext()!.organizationId;

export async function imageStatus() {
  // S36: platform-managed image service; never expose its model or URL.
  if (settingsManaged("image")) {
    const available = !!(await resolveImageProvider());
    return { managed: true as const, enabled: available, configured: available };
  }
  const p = await AgentAiProvider.findOne({ name: "images" })
    .select("enabled modelName baseUrl mode")
    .lean();
  const mode = imageMode.safeParse(p?.mode).success
    ? (p!.mode as z.infer<typeof imageMode>)
    : "auto";
  return {
    configured: !!p?.enabled,
    model: p?.modelName || defaultModel,
    baseUrl: p?.baseUrl || defaultBase(),
    mode,
  };
}

export async function configureImages(
  input: z.infer<typeof imageProviderInput>,
  userId: string,
) {
  ensure(!settingsManaged("image"), 409, "PLATFORM_MANAGED");
  if (input.apiKey === "") {
    await AgentAiProvider.deleteOne({ name: "images" });
    await audit("ai.images.configured", userId);
    return imageStatus();
  }
  const existing = await AgentAiProvider.findOne({ name: "images" });
  const targetBase = (
    await aiBase(input.baseUrl ?? existing?.baseUrl ?? defaultBase())
  ).href.replace(/\/+$/, "");
  const model = input.model ?? existing?.modelName ?? defaultModel;
  const mode = input.mode ?? (imageMode.safeParse(existing?.mode).success ? existing!.mode : "auto");
  ensure(input.apiKey || existing?.secret, 400, "AI_KEY_REQUIRED");
  await AgentAiProvider.updateOne(
    { name: "images" },
    {
      $set: {
        enabled: true,
        modelName: model,
        baseUrl: targetBase,
        mode,
        ...(input.apiKey ? { secret: encrypt(input.apiKey, purpose()) } : {}),
      },
    },
    { upsert: true },
  );
  await audit("ai.images.configured", userId);
  return imageStatus();
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/**
 * S35: some OpenAI-compatible image services return a URL instead of
 * b64_json. Only public HTTPS URLs are accepted (same public-web SSRF guard,
 * no redirects, bounded time and size); the bytes are then sniffed locally.
 */
export async function downloadGeneratedImage(value: string): Promise<Buffer> {
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    throw new AppError(502, "IMAGE_RESPONSE_INVALID");
  }
  ensure(
    u.protocol === "https:" && !u.username && !u.password,
    502,
    "IMAGE_RESPONSE_INVALID",
  );
  try {
    await publicUrl(u.href);
  } catch {
    throw new AppError(502, "IMAGE_RESPONSE_INVALID");
  }
  let response: Response;
  try {
    response = await fetch(u.href, {
      redirect: "error",
      signal: AbortSignal.timeout(60000),
    });
  } catch {
    throw new AppError(502, "IMAGE_RESPONSE_INVALID");
  }
  ensure(response.ok && response.body, 502, "IMAGE_RESPONSE_INVALID");
  const declared = Number(response.headers.get("content-length") ?? 0);
  ensure(declared <= MAX_IMAGE_BYTES, 502, "IMAGE_RESPONSE_INVALID");
  const reader = response.body!.getReader();
  const parts: Buffer[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      ensure(size <= MAX_IMAGE_BYTES, 502, "IMAGE_RESPONSE_INVALID");
      parts.push(Buffer.from(part.value));
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return Buffer.concat(parts);
}

export async function decodeGeneratedImage(
  response: Response,
  fetchUrl?: (url: string) => Promise<Buffer>,
) {
  const reader = response.body?.getReader();
  ensure(reader, 502, "IMAGE_RESPONSE_INVALID");
  const parts: Buffer[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      ensure(size <= 15 * 1024 * 1024, 502, "IMAGE_RESPONSE_INVALID");
      parts.push(Buffer.from(part.value));
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(parts).toString());
  } catch {
    throw new AppError(502, "IMAGE_RESPONSE_INVALID");
  }
  const content = body?.choices?.[0]?.message?.content;
  const inline =
    typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content.find((v) => typeof v?.image_url?.url === "string")?.image_url
            .url
        : null;
  const encoded =
    body?.data?.[0]?.b64_json ??
    (typeof inline === "string"
      ? /data:image\/(?:png|jpeg|webp);base64,([a-zA-Z0-9+/=]+)/.exec(
          inline,
        )?.[1]
      : undefined);
  // URL responses are only followed when the caller supplies a guarded fetcher.
  const remote =
    typeof encoded === "string" && encoded.length > 0
      ? null
      : typeof body?.data?.[0]?.url === "string"
        ? body.data[0].url
        : typeof inline === "string"
          ? (/https:\/\/[^\s)"'<>]+/.exec(inline)?.[0] ?? null)
          : null;
  ensure(
    (typeof encoded === "string" && encoded.length > 0) ||
      (!!remote && !!fetchUrl),
    502,
    "IMAGE_RESPONSE_INVALID",
  );
  const bytes =
    typeof encoded === "string" && encoded.length > 0
      ? Buffer.from(encoded, "base64")
      : await fetchUrl!(remote!);
  const mime = detectMime(bytes);
  ensure(
    mime?.startsWith("image/") && bytes.length <= MAX_IMAGE_BYTES,
    502,
    "IMAGE_RESPONSE_INVALID",
  );
  return { bytes, mime: mime! };
}

export async function generateImage(
  input: ImageRequest,
  key: string,
  options: {
    originKey?: string;
    fileLabel?: string;
    reference?: { assetId: string; actorId: string; consent: true };
  } = {},
) {
  if (options.reference && input.composition !== "logo") {
    const ref = options.reference;
    return studioRestageImage(ref.assetId, {
      consent: ref.consent,
      scenePreset: "custom",
      customScene: "the product-specific campaign set",
      aspect: input.composition === "campaign" ? "16:9" : "1:1",
    }, key, ref.actorId, aiFetch, { brief: input, originKey: options.originKey });
  }
  // S36: platform image service or (non-production / ALLOW_ORG_AI_KEYS) the
  // organization's own; billing below stays on the organization's plan.
  const p = await resolveImageProvider();
  ensure(p, 409, "IMAGE_PROVIDER_MISSING");
  const baseUrl = (await aiBase(p.baseUrl || defaultBase())).href.replace(
    /\/+$/,
    "",
  );
  const operation = "image:" + key;
  ensure(await reserve("images", 1, operation), 409, "IMAGE_ALREADY_SUBMITTED");
  const prompt = buildImagePrompt(input);
  const model = imageModel.parse(p.modelName || defaultModel);
  const mode = p.mode;
  const chat = mode === "chat" || (mode === "auto" && /gemini/i.test(model));
  const payload = chat
    ? {
        model,
        messages: [{ role: "user", content: "Generate one image. " + prompt }],
      }
    : {
        model,
        prompt,
        n: 1,
        size: input.composition === "campaign" ? "1536x1024" : "1024x1024",
      };
  const provider = p;
  const send = async (body: unknown) => {
    try {
      return await aiFetch(
        baseUrl + (chat ? "/chat/completions" : "/images/generations"),
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(180000),
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + provider.apiKey(),
          },
          body: JSON.stringify(body),
        },
      );
    } catch {
      throw new AppError(502, "IMAGE_REQUEST_FAILED");
    }
  };
  let response = await send(payload);
  // S35: a provider that rejects optional parameters (size/n) gets exactly one
  // downgraded retry on the same reservation, so the image is billed at most once.
  if (!chat && [400, 422].includes(response.status)) {
    await response.body?.cancel();
    response = await send({ model, prompt });
  }
  if (!response.ok) {
    if ([400, 401, 403, 404, 422, 429].includes(response.status))
      await settle("images", operation, 0);
    await response.body?.cancel();
    throw new AppError(502, "IMAGE_REQUEST_FAILED");
  }
  await settle("images", operation, 1);
  const { bytes, mime } = await decodeGeneratedImage(
    response,
    downloadGeneratedImage,
  );
  const a = await store(
    bytes,
    mime,
    (options.fileLabel ?? "AI-concept-" + input.composition) +
      "-" +
      key.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8) +
      "." +
      mime.split("/")[1],
    "image",
    undefined,
    true,
  );
  if (options.originKey)
    await Asset.updateOne(
      { _id: a._id },
      { $set: { originKey: options.originKey } },
    ).catch(() => undefined);
  return { id: String(a._id) };
}

// ── S51 Step 2: Product-Fidelity Studio Scene Restaging (Image-to-Image) ────

export const STUDIO_SCENE_PRESETS = [
  "cleanroom-lab",
  "industrial-showroom",
  "minimal-stone",
  "architectural-daylight",
  "dark-flagship",
  "custom",
] as const;

export const studioRestageInput = z
  .object({
    scenePreset: z.enum(STUDIO_SCENE_PRESETS),
    customScene: z.string().trim().max(320).optional(),
    lighting: z
      .enum(["soft-daylight", "clinical-cool", "dramatic-rim", "warm-atelier"])
      .optional(),
    aspect: z.enum(["4:3", "16:9", "1:1"]).optional(),
    productId: z
      .string()
      .regex(/^[a-f0-9]{24}$/)
      .optional(),
    consent: z.literal(true),
  })
  .strict()
  .refine(
    (d) =>
      d.scenePreset !== "custom" ||
      (typeof d.customScene === "string" && d.customScene.trim().length >= 5),
    { message: "Custom scene description required when scenePreset is custom" },
  );

const SCENE_DESCRIPTIONS: Record<
  Exclude<(typeof STUDIO_SCENE_PRESETS)[number], "custom">,
  string
> = {
  "cleanroom-lab":
    "a bright ISO Class 7 Swiss medical/precision cleanroom stainless workbench with frosted glass partitions and softly blurred modern optical laboratory depth",
  "industrial-showroom":
    "a refined European precision engineering showroom plinth crafted from brushed slate and matte anodized aluminum with architectural depth",
  "minimal-stone":
    "a seamless matte warm-alabaster and honed limestone commercial studio surface with clean gallery negative space",
  "architectural-daylight":
    "a sunlit contemporary European architectural interior surface with travertine stone, subtle window daylight gradients, and natural shadow falloff",
  "dark-flagship":
    "a dark honed basalt and matte charcoal architectural flagship plinth with dramatic sculpted rim reflections and deep editorial negative space",
};

const LIGHTING_DESCRIPTIONS: Record<
  NonNullable<z.infer<typeof studioRestageInput>["lighting"]>,
  string
> = {
  "soft-daylight": "diffused north-facing natural studio daylight with gentle realistic contact shadows",
  "clinical-cool": "crisp 5600K high-CRI clinical laboratory overhead lighting with razor-sharp surface clarity",
  "dramatic-rim": "controlled dark-studio directional key light plus subtle metallic edge rim highlights",
  "warm-atelier": "warm golden gallery side-lighting accentuating tactile material grain and finish",
};

export function buildStudioRestagePrompt(
  input: z.infer<typeof studioRestageInput>,
): string {
  const scene =
    input.scenePreset === "custom"
      ? (input.customScene ?? "").trim()
      : SCENE_DESCRIPTIONS[input.scenePreset];
  const lighting = input.lighting
    ? LIGHTING_DESCRIPTIONS[input.lighting]
    : LIGHTING_DESCRIPTIONS["soft-daylight"];
  return [
    "PRODUCT-FIDELITY COMMERCIAL STUDIO RESTAGING (Image-to-Image):",
    "Preserve the EXACT physical product from the input photograph 100% identically—keep its exact silhouette, geometry, proportions, ports, buttons, fasteners, surface finish, and real materials completely unchanged without morphing, redesigning, or inventing new parts.",
    `Remove the original background completely and restage the untouched real product naturally onto ${scene}.`,
    `Lighting: ${lighting}, with physically grounded contact shadow and natural surface reflections.`,
    "Commercial flagship B2B product photography. No people, no hands, no watermarks, no added text or fictional logos.",
  ].join(" ");
}

export async function studioRestageImage(
  sourceAssetId: string,
  rawInput: unknown,
  key: string,
  userId: string,
  fetchFn: typeof aiFetch = aiFetch,
  automatic?: { brief: ImageRequest; originKey?: string },
) {
  const input = studioRestageInput.parse(rawInput);
  const { asset: sourceAsset, body: rawBytes } = await readAsset(sourceAssetId);
  ensure(
    sourceAsset.kind === "image" && sourceAsset.mime.startsWith("image/"),
    400,
    "FILE_INVALID",
  );
  let targetProduct = null;
  if (input.productId) {
    targetProduct = await Product.findOne({ _id: input.productId });
    ensure(targetProduct, 404, "NOT_FOUND");
  }

  const p = await resolveImageProvider();
  ensure(p, 409, "IMAGE_PROVIDER_MISSING");
  const baseUrl = (await aiBase(p.baseUrl || defaultBase())).href.replace(
    /\/+$/,
    "",
  );
  const operation = (automatic ? "image:" : "restage:") + key;
  ensure(await reserve("images", 1, operation), 409, "IMAGE_ALREADY_SUBMITTED");

  const sourcePng = await sharp(rawBytes)
    .rotate()
    .resize({ width: 1536, height: 1536, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();

  const prompt = automatic
    ? [
        "Preserve the EXACT physical product from the input photograph, its silhouette, materials, finish, geometry and proportions. Change only the setting and lighting. No invented parts.",
        photoDirection(automatic.brief),
      ].join(" ")
    : buildStudioRestagePrompt(input);
  const model = imageModel.parse(p.modelName || defaultModel);
  const size = input.aspect === "1:1" ? "1024x1024" : "1536x1024";
  const preferChat =
    p.mode === "chat" || (p.mode === "auto" && /gemini/i.test(model));

  const callChatMultimodal = async () => {
    try {
      return await fetchFn(baseUrl + "/chat/completions", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(180000),
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + p.apiKey(),
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                {
                  type: "image_url",
                  image_url: {
                    url:
                      "data:image/png;base64," + sourcePng.toString("base64"),
                  },
                },
              ],
            },
          ],
        }),
      });
    } catch {
      throw new AppError(502, "IMAGE_REQUEST_FAILED");
    }
  };

  const callImagesEdit = async () => {
    const form = new FormData();
    form.append("model", model);
    form.append("prompt", prompt);
    form.append("size", size);
    form.append(
      "image",
      new Blob([new Uint8Array(sourcePng)], { type: "image/png" }),
      "product-source.png",
    );
    try {
      return await fetchFn(baseUrl + "/images/edits", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(180000),
        headers: {
          Authorization: "Bearer " + p.apiKey(),
        },
        body: form,
      });
    } catch {
      throw new AppError(502, "IMAGE_REQUEST_FAILED");
    }
  };

  const callImagesEditJson = async () => {
    try {
      return await fetchFn(baseUrl + "/images/edits", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(180000),
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + p.apiKey(),
        },
        body: JSON.stringify({
          model,
          prompt,
          images: [
            { image_url: "data:image/png;base64," + sourcePng.toString("base64") },
          ],
          size,
          n: 1,
        }),
      });
    } catch {
      throw new AppError(502, "IMAGE_REQUEST_FAILED");
    }
  };

  let response = preferChat
    ? await callChatMultimodal()
    : await callImagesEdit();

  // Graceful fallback for relays that accept JSON { images: [{ image_url }] } on /images/edits
  if (!preferChat && [400, 415, 422].includes(response.status)) {
    await response.body?.cancel().catch(() => undefined);
    response = await callImagesEditJson();
  }

  // Graceful fallback on the same reservation when a relay only accepts multimodal /chat/completions.
  if (!preferChat && [400, 404, 405, 415, 422].includes(response.status)) {
    await response.body?.cancel().catch(() => undefined);
    response = await callChatMultimodal();
  }

  if (!response.ok) {
    if ([400, 401, 403, 404, 422, 429].includes(response.status))
      await settle("images", operation, 0);
    await response.body?.cancel().catch(() => undefined);
    throw new AppError(502, "IMAGE_REQUEST_FAILED");
  }

  await settle("images", operation, 1);
  const { bytes, mime } = await decodeGeneratedImage(
    response,
    downloadGeneratedImage,
  );
  // Store with generatedConcept=false because this is the customer's real
  // physical product restaged into a clean commercial studio environment.
  const restaged = await store(
    bytes,
    mime,
    `studio-${input.scenePreset}-${key.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8)}.${mime.split("/")[1]}`,
    "image",
    undefined,
    false,
  );
  await Asset.updateOne(
    { _id: restaged._id },
    { $set: { originKey: automatic?.originKey ?? `restage:${sourceAssetId}:${input.scenePreset}` } },
  ).catch(() => undefined);

  let attachedProductId: string | null = null;
  if (targetProduct) {
    await Product.updateOne(
      { _id: targetProduct._id },
      { $addToSet: { assetIds: restaged._id }, $inc: { revision: 1 } },
    );
    attachedProductId = String(targetProduct._id);
  }

  await audit("asset.studio_restaged", userId, String(restaged._id), key);

  return {
    id: String(restaged._id),
    sourceAssetId,
    scenePreset: input.scenePreset,
    attachedProductId,
  };
}

// ── S67-B: Industry-Agnostic Zero-Brush OEM Purification & Documentary HD ───
// Adapted from E:\D77\International Trade\社媒素材中心\BrandFlow_Studio\app\photo_retouch.py
// Generalized for ANY manufacturing/B2B export sector with strict S36 atomic billing & tenant isolation.

export const oemPurifyModeSchema = z.enum([
  "auto_blank_oem",
  "auto_your_brand",
  "documentary_hd",
  "studio_restyle",
]);

export type OemPurifyMode = z.infer<typeof oemPurifyModeSchema>;

export const oemPurifyInput = z
  .object({
    mode: oemPurifyModeSchema,
    customLogoText: z.string().trim().max(24).optional(),
    customNote: z.string().trim().max(240).optional(),
    lightingMood: lightingMoodSchema.optional(),
    scenePreset: studioRestageInput.shape.scenePreset.optional(),
    customScene: z.string().trim().max(320).optional(),
    aspect: z.enum(["4:3", "16:9", "1:1"]).optional(),
    productId: z
      .string()
      .regex(/^[a-f0-9]{24}$/)
      .optional(),
    replaceOnProduct: z.boolean().optional().default(false),
    consent: z.literal(true),
  })
  .strict();

export const batchOemPurifyInput = z
  .object({
    assetIds: z
      .array(z.string().regex(/^[a-f0-9]{24}$/))
      .min(1)
      .max(8)
      .refine((ids) => new Set(ids).size === ids.length, "DUPLICATE_ASSET_IDS"),
    mode: oemPurifyModeSchema,
    customLogoText: z.string().trim().max(24).optional(),
    customNote: z.string().trim().max(240).optional(),
    lightingMood: lightingMoodSchema.optional(),
    productId: z
      .string()
      .regex(/^[a-f0-9]{24}$/)
      .optional(),
    replaceOnProduct: z.boolean().optional().default(false),
    consent: z.literal(true),
  })
  .strict();

export type OemPurifyInput = z.infer<typeof oemPurifyInput>;

const ANTI_AI_DOCUMENTARY_RULES = [
  "CRITICAL PHOTO-REALISM RULES (ZERO AI PLASTIC LOOK):",
  "1. Keep the EXACT real-world composition, camera angle, physical product geometry, proportions, ports, fasteners, colors, background, and lighting 1-to-1.",
  "2. Preserve honest real-camera material textures: authentic surface grain, fine machining or molding texture, subtle natural imperfections, natural hand/skin texture if present, and realistic shadows.",
  "3. DO NOT turn the photograph into a glossy 3D CGI render, DO NOT add artificial neon rim lighting, DO NOT over-smooth realistic surfaces into plastic.",
  "4. Keep any standard functional scale markings, dimension indicators, or neutral hardware details crisp while completely erasing EVERY third-party brand name, competitor logo emblem, website URL, or corner watermark.",
].join(" ");

export function buildOemPurifyPrompt(input: OemPurifyInput): string {
  const extra = input.customNote?.trim()
    ? ` Extra refinement focus: ${input.customNote.trim()}.`
    : "";

  if (input.mode === "auto_your_brand") {
    const placeholder = (input.customLogoText?.trim() || "YOUR LOGO")
      .toUpperCase()
      .slice(0, 20);
    return [
      "Clean commercial B2B OEM product photography edit of this exact real photograph.",
      "Automatically detect and erase EVERY third-party brand name, competitor logo emblem, website URL, and corner watermark on the product and background.",
      `In the primary logo placement area on the product surface (where the original brand mark sat), seamlessly apply crisp, physically matched flush printed, stamped, or debossed lettering reading '${placeholder}' so international B2B buyers can visualize their own private-label customization.`,
      "Do NOT invent any other brand names or unrelated text.",
      ANTI_AI_DOCUMENTARY_RULES + extra,
    ].join(" ");
  }

  if (input.mode === "documentary_hd") {
    return [
      "Ultra-realistic documentary photograph restoration and motion-deblur of this exact real-world product, workshop, or video frame photograph.",
      "Automatically remove all third-party brand logos, text overlays, and watermarks cleanly, seamlessly reconstructing the matching surrounding material texture.",
      "Eliminate motion blur, low-resolution pixelation, and video compression artifacts to restore crisp 35mm DSLR optical focus as if captured on site at 1/500s shutter speed.",
      "Keep ordinary authentic workshop, showroom, or natural room lighting and honest shadows — DO NOT beautify into an artificial studio or add HDR glow.",
      ANTI_AI_DOCUMENTARY_RULES + extra,
    ].join(" ");
  }

  if (input.mode === "studio_restyle") {
    const moodHint = input.lightingMood
      ? lighting[input.lightingMood]
      : undefined;
    const baseScene =
      input.scenePreset === "custom" && input.customScene?.trim()
        ? input.customScene.trim()
        : input.scenePreset && input.scenePreset !== "custom"
          ? SCENE_DESCRIPTIONS[input.scenePreset]
          : "a clean minimalist architectural stone and brushed metal commercial photography plinth with refined editorial breathing room";
    return [
      "PRODUCT-FIDELITY OEM COMMERCIAL STUDIO RESTAGING (Image-to-Image):",
      "Preserve the EXACT physical product from the input photograph 100% identically — keep its silhouette, geometry, proportions, fasteners, and real material finish completely unchanged without redesigning or adding fictional parts.",
      "Completely erase EVERY third-party brand logo, competitor company name, and watermark from the product so it reads as an unbranded OEM factory sample.",
      `Replace only the cluttered background by restaging the untouched real product naturally onto ${baseScene}.`,
      moodHint
        ? `Lighting direction: ${moodHint}`
        : "Lighting: balanced commercial studio daylight with physically grounded contact shadows and natural reflections.",
      "No people, no hands, no watermarks, no fictional logos or added text." + extra,
    ].join(" ");
  }

  // Default: auto_blank_oem (Pure unbranded OEM factory sample)
  return [
    "Clean automatic third-party brand-removal edit of this exact real product photograph for an OEM/ODM contract manufacturer.",
    "Automatically detect and completely erase EVERY third-party brand logo, printed company name, embossed competitor mark, corner badge, website URL, and watermark across the product and background.",
    "Seamlessly fill each erased area with the exact matching surrounding blank material texture, color gradient, specular reflection, and natural camera grain so the product reads as an authentic unbranded OEM factory sample ready for private-label branding.",
    ANTI_AI_DOCUMENTARY_RULES + extra,
  ].join(" ");
}

export async function purifyOemImage(
  sourceAssetId: string,
  rawInput: unknown,
  key: string,
  userId: string,
  fetchFn: typeof aiFetch = aiFetch,
) {
  const input = oemPurifyInput.parse(rawInput);
  const { asset: sourceAsset, body: rawBytes } = await readAsset(sourceAssetId);
  ensure(
    sourceAsset.kind === "image" && sourceAsset.mime.startsWith("image/"),
    400,
    "FILE_INVALID",
  );

  let targetProduct = null;
  if (input.productId) {
    targetProduct = await Product.findOne({
      _id: input.productId,
      status: { $ne: "archived" },
    });
    ensure(targetProduct, 404, "NOT_FOUND");
  }

  const p = await resolveImageProvider();
  ensure(p, 409, "IMAGE_PROVIDER_MISSING");
  const baseUrl = (await aiBase(p.baseUrl || defaultBase())).href.replace(
    /\/+$/,
    "",
  );
  const operation = `purify:${key}`;
  ensure(await reserve("images", 1, operation), 409, "IMAGE_ALREADY_SUBMITTED");

  const meta = await sharp(rawBytes).rotate().metadata();
  const w = meta.width ?? 1200;
  const h = meta.height ?? 900;
  const ratio = w / Math.max(1, h);
  const derivedSize =
    input.aspect === "1:1"
      ? "1024x1024"
      : input.aspect === "16:9"
        ? "1536x1024"
        : ratio < 0.85
          ? "1024x1536"
          : ratio > 1.2
            ? "1536x1024"
            : "1024x1024";

  const sourcePng = await sharp(rawBytes)
    .rotate()
    .resize({ width: 1536, height: 1536, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();

  const prompt = buildOemPurifyPrompt(input);
  const model = imageModel.parse(p.modelName || defaultModel);
  const preferChat =
    p.mode === "chat" || (p.mode === "auto" && /gemini/i.test(model));

  const callChatMultimodal = async () => {
    try {
      return await fetchFn(baseUrl + "/chat/completions", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(180000),
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + p.apiKey(),
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                {
                  type: "image_url",
                  image_url: {
                    url: "data:image/png;base64," + sourcePng.toString("base64"),
                  },
                },
              ],
            },
          ],
        }),
      });
    } catch {
      throw new AppError(502, "IMAGE_REQUEST_FAILED");
    }
  };

  const callImagesEdit = async () => {
    const form = new FormData();
    form.append("model", model);
    form.append("prompt", prompt);
    form.append("size", derivedSize);
    form.append(
      "image",
      new Blob([new Uint8Array(sourcePng)], { type: "image/png" }),
      "oem-source.png",
    );
    try {
      return await fetchFn(baseUrl + "/images/edits", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(180000),
        headers: {
          Authorization: "Bearer " + p.apiKey(),
        },
        body: form,
      });
    } catch {
      throw new AppError(502, "IMAGE_REQUEST_FAILED");
    }
  };

  const callImagesEditJson = async () => {
    try {
      return await fetchFn(baseUrl + "/images/edits", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(180000),
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + p.apiKey(),
        },
        body: JSON.stringify({
          model,
          prompt,
          images: [
            { image_url: "data:image/png;base64," + sourcePng.toString("base64") },
          ],
          size: derivedSize,
          n: 1,
        }),
      });
    } catch {
      throw new AppError(502, "IMAGE_REQUEST_FAILED");
    }
  };

  let response = preferChat
    ? await callChatMultimodal()
    : await callImagesEdit();

  if (!preferChat && [400, 415, 422].includes(response.status)) {
    await response.body?.cancel().catch(() => undefined);
    response = await callImagesEditJson();
  }

  if (!preferChat && [400, 404, 405, 415, 422].includes(response.status)) {
    await response.body?.cancel().catch(() => undefined);
    response = await callChatMultimodal();
  }

  if (!response.ok) {
    if ([400, 401, 403, 404, 422, 429].includes(response.status))
      await settle("images", operation, 0);
    await response.body?.cancel().catch(() => undefined);
    throw new AppError(502, "IMAGE_REQUEST_FAILED");
  }

  await settle("images", operation, 1);
  const { bytes, mime } = await decodeGeneratedImage(
    response,
    downloadGeneratedImage,
  );

  const purified = await store(
    bytes,
    mime,
    `oem-${input.mode.replace(/_/g, "-")}-${key.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8)}.${mime.split("/")[1]}`,
    "image",
    undefined,
    false,
    {
      sourceKind: "oem_purified",
      sourceDomain: sourceAsset.sourceDomain ?? undefined,
      purifyStatus: "purified",
      purifyMode: input.mode,
      sourceAssetId,
    },
  );
  await Asset.updateOne(
    { _id: purified._id },
    { $set: { originKey: `oem-purify:${sourceAssetId}:${input.mode}:${key.slice(0, 8)}` } },
  ).catch(() => undefined);

  let attachedProductId: string | null = null;
  let replacedOnProduct = false;
  if (targetProduct) {
    const existingIds = (targetProduct.assetIds ?? []).map(String);
    let nextIds: string[];
    if (input.replaceOnProduct && existingIds.includes(sourceAssetId)) {
      nextIds = existingIds.map((aid: string) =>
        aid === sourceAssetId ? String(purified._id) : aid,
      );
      replacedOnProduct = true;
    } else {
      nextIds = [...new Set([...existingIds, String(purified._id)])].slice(0, 20);
    }
    await Product.updateOne(
      { _id: targetProduct._id },
      { $set: { assetIds: nextIds }, $inc: { revision: 1 } },
    );
    attachedProductId = String(targetProduct._id);
  }

  await audit("asset.oem_purified", userId, String(purified._id), key);

  return {
    id: String(purified._id),
    sourceAssetId,
    mode: input.mode,
    purifyStatus: "purified" as const,
    attachedProductId,
    replacedOnProduct,
  };
}

export async function batchPurifyOemImages(
  rawInput: unknown,
  batchKey: string,
  userId: string,
  fetchFn: typeof aiFetch = aiFetch,
) {
  const input = batchOemPurifyInput.parse(rawInput);
  const results: Array<{
    sourceAssetId: string;
    ok: boolean;
    id?: string;
    mode?: string;
    errorCode?: string;
  }> = [];
  let succeeded = 0;
  let failed = 0;

  for (let idx = 0; idx < input.assetIds.length; idx++) {
    const assetId = input.assetIds[idx];
    const itemKey = `${batchKey}-${idx}`;
    try {
      const res = await purifyOemImage(
        assetId,
        {
          mode: input.mode,
          ...(input.customLogoText ? { customLogoText: input.customLogoText } : {}),
          ...(input.customNote ? { customNote: input.customNote } : {}),
          ...(input.lightingMood ? { lightingMood: input.lightingMood } : {}),
          ...(input.productId ? { productId: input.productId } : {}),
          replaceOnProduct: input.replaceOnProduct,
          consent: true,
        },
        itemKey,
        userId,
        fetchFn,
      );
      succeeded++;
      results.push({
        sourceAssetId: assetId,
        ok: true,
        id: res.id,
        mode: res.mode,
      });
    } catch (err) {
      failed++;
      results.push({
        sourceAssetId: assetId,
        ok: false,
        errorCode: err instanceof AppError ? err.code : "PURIFY_FAILED",
      });
    }
  }

  return {
    total: input.assetIds.length,
    succeeded,
    failed,
    results,
  };
}
