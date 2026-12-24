import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  imageProviderInput,
  configureImages,
  generateImage,
  imageBrief,
  imageStatus,
  studioRestageImage,
  purifyOemImage,
  batchPurifyOemImages,
} from "../services/image-studio.service";
import { generateProductDatasheet } from "../services/pdf-datasheet.service";
import { z } from "zod";
import multer from "multer";
import {
  Product,
  FactSheet,
  FactRevision,
  ProductImport,
  AgentRun,
  WebsiteRead,
  Asset,
  AssetHarvestJob,
  Task,
} from "../models";
import { requireRole } from "../middleware/auth.middleware";
import { AppError, ensure } from "../errors";
import * as v from "../validators/catalog.validator";
import {
  saveProduct,
  productDto,
  saveFact,
  factDto,
  transitionFact,
  batchConfirmFacts,
} from "../services/catalog.service";
import {
  prepareImport,
  remapImport,
  confirmImport,
  importDto,
  csv,
} from "../services/product-import.service";
import {
  queueCanvasExtraction,
  queueExtraction,
  runDto,
} from "../services/catalog-run.service";
import { canvasExtractionCapabilities } from "../services/fact-ai.service";
import {
  publicAsset,
  readAsset,
  store,
  removeAsset,
} from "../services/storage.service";
import {
  harvestJobDto,
  queueAssetHarvest,
} from "../services/asset-harvest.service";
import { websiteUrl, WebsiteError } from "../services/website/public-web";
import mongoose from "mongoose";
const router = Router(),
  edit = requireRole("admin", "editor"),
  admin = requireRole("admin");
const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res).catch(next);
  };
router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});
const ok = (res: Response, data: unknown, status = 200) =>
  res.status(status).json({ success: true, data });
const id = (req: Request) => v.objectId.parse(req.params.id);
async function owned(model: any, key: string) {
  const row = await model.findById(key);
  ensure(row, 404, "NOT_FOUND");
  return row;
}
async function listing(
  req: Request,
  res: Response,
  model: any,
  map: (r: any) => unknown,
  filter: any = {},
) {
  const q = v.listQuery.parse(req.query);
  if (q.cursor) filter._id = { $lt: q.cursor };
  const rows = await model
      .find(filter)
      .sort({ _id: -1 })
      .limit(q.limit + 1),
    items = rows.slice(0, q.limit);
  return ok(res, {
    items: items.map(map),
    ...(model === Asset && !q.cursor
      ? { total: rows.length > q.limit ? await Asset.countDocuments(filter) : items.length }
      : {}),
    hasMore: rows.length > q.limit,
    nextCursor: rows.length > q.limit ? String(items.at(-1)!._id) : null,
  });
}
router.get(
  "/products/imports",
  wrap((req, res) => listing(req, res, ProductImport, importDto)),
);
const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 1, fieldSize: 8192 },
});
router.post(
  "/products/imports",
  edit,
  importUpload.single("file"),
  wrap(async (req, res) => {
    ensure(req.file, 400, "FILE_INVALID");
    ok(
      res,
      await prepareImport(
        req.file.buffer,
        req.file.originalname,
        req.auth!.userId,
      ),
      201,
    );
  }),
);
router.get(
  "/products/imports/:id",
  wrap(async (req, res) =>
    ok(res, importDto(await owned(ProductImport, id(req)))),
  ),
);
router.patch(
  "/products/imports/:id",
  edit,
  wrap(async (req, res) => {
    await owned(ProductImport, id(req));
    const d = v.importMapBody.parse(req.body);
    ok(res, await remapImport(id(req), d.revision, d.mapping));
  }),
);
router.post(
  "/products/imports/:id/confirm",
  edit,
  wrap(async (req, res) => {
    await owned(ProductImport, id(req));
    const d = v.importConfirm.parse(req.body);
    ok(
      res,
      await confirmImport(id(req), d.revision, d.rows, req.auth!.userId),
      202,
    );
  }),
);
router.get(
  "/products/imports/:id/report.csv",
  wrap(async (req, res) => {
    const b = await owned(ProductImport, id(req));
    const rows: any[][] = [["row", "field", "error"]];
    for (const item of b.report.items)
      for (const e of item.errors) rows.push([item.row, e.field, e.code]);
    for (const r of b.results)
      if (r.status === "failed") rows.push([r.row, "", r.code]);
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="import-report.csv"',
    );
    res.type("text/csv").send(csv(rows));
  }),
);
router.get(
  "/products",
  wrap(async (req, res) => {
    const q = v.listQuery.parse(req.query),
      filter: any = {};
    if (q.status) filter.status = q.status;
    if (q.category) filter.category = q.category;
    if (q.q) {
      const value = q.q.replace(/[.*+?^{}()|[\]\\$]/g, "\\$&");
      filter.$or = [
        { name: new RegExp(value, "i") },
        { sku: new RegExp(value, "i") },
      ];
    }
    return listing(req, res, Product, productDto, filter);
  }),
);
router.post(
  "/products",
  edit,
  wrap(async (req, res) =>
    ok(res, await saveProduct(req.body, req.auth!.userId), 201),
  ),
);
router.get(
  "/products/:id",
  wrap(async (req, res) => ok(res, productDto(await owned(Product, id(req))))),
);
router.patch(
  "/products/:id",
  edit,
  wrap(async (req, res) => {
    await owned(Product, id(req));
    const d = v.productPatch.parse(req.body);
    ok(res, await saveProduct(d.data, req.auth!.userId, id(req), d.revision));
  }),
);
router.post(
  "/products/:id/datasheet",
  edit,
  wrap(async (req, res) =>
    ok(
      res,
      await generateProductDatasheet(id(req), req.body, req.auth!.userId),
      201,
    ),
  ),
);
router.get(
  "/assets",
  wrap((req, res) =>
    listing(req, res, Asset, publicAsset, {
      status: "ready",
      ...(req.query.kind ? { kind: v.listQuery.parse(req.query).kind } : {}),
    }),
  ),
);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 4, fieldSize: 1024 },
});
router.post(
  "/assets",
  edit,
  upload.single("file"),
  wrap(async (req, res) => {
    ensure(req.file, 400, "FILE_INVALID");
    const rawSource =
      req.body?.sourceKind === "video_frame" ? "video_frame" : "upload";
    const a = await store(
      req.file.buffer,
      req.file.mimetype,
      req.file.originalname,
      req.body.kind,
      undefined,
      false,
      rawSource === "video_frame"
        ? { sourceKind: "video_frame", purifyStatus: "raw" }
        : undefined,
    );
    ok(res, { id: String(a._id), bytes: a.bytes, mime: a.mime }, 201);
  }),
);
router.get(
  "/assets/image-provider",
  edit,
  wrap(async (_req, res) => ok(res, await imageStatus())),
);
router.put(
  "/assets/image-provider",
  admin,
  wrap(async (req, res) => {
    const parsed = imageProviderInput.parse(req.body);
    ok(res, await configureImages(parsed, req.auth!.userId));
  }),
);
router.post(
  "/assets/harvest",
  edit,
  wrap(async (req, res) =>
    ok(res, await queueAssetHarvest(req.body, req.auth!.userId), 202),
  ),
);
router.get(
  "/assets/harvest-jobs",
  wrap((req, res) => listing(req, res, AssetHarvestJob, harvestJobDto)),
);
router.get(
  "/assets/harvest-jobs/:id",
  wrap(async (req, res) =>
    ok(res, harvestJobDto(await owned(AssetHarvestJob, id(req)))),
  ),
);
router.post(
  "/assets/generate-image",
  edit,
  wrap(async (req, res) => {
    const key = z.string().uuid().parse(req.headers["idempotency-key"]);
    ok(res, await generateImage(imageBrief.parse(req.body), key), 201);
  }),
);
router.post(
  "/assets/batch-purify",
  edit,
  wrap(async (req, res) => {
    const key = z.string().uuid().parse(req.headers["idempotency-key"]);
    ok(
      res,
      await batchPurifyOemImages(req.body, key, req.auth!.userId),
      200,
    );
  }),
);
router.post(
  "/assets/:id/oem-purify",
  edit,
  wrap(async (req, res) => {
    const key = z.string().uuid().parse(req.headers["idempotency-key"]);
    ok(
      res,
      await purifyOemImage(id(req), req.body, key, req.auth!.userId),
      201,
    );
  }),
);
router.post(
  "/assets/:id/studio-restyle",
  edit,
  wrap(async (req, res) => {
    const key = z.string().uuid().parse(req.headers["idempotency-key"]);
    ok(
      res,
      await studioRestageImage(id(req), req.body, key, req.auth!.userId),
      201,
    );
  }),
);
router.get(
  "/assets/:id/download",
  wrap(async (req, res) => {
    const { body, mime } = await readAsset(id(req));
    res.setHeader("Content-Disposition", 'attachment; filename="asset"');
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.type(mime).send(body);
  }),
);
router.get(
  "/assets/:id",
  wrap(async (req, res) => {
    const { body, mime } = await readAsset(
      id(req),
      typeof req.query.variant === "string" ? req.query.variant : undefined,
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (mime === "application/pdf")
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="document.pdf"',
      );
    res.type(mime).send(body);
  }),
);
router.delete(
  "/assets/:id",
  edit,
  wrap(async (req, res) => {
    await removeAsset(id(req));
    ok(res, { deleted: true });
  }),
);
router.get(
  "/facts/extraction-capabilities",
  wrap(async (_req, res) => ok(res, await canvasExtractionCapabilities())),
);
router.post(
  "/assets/:id/canvas-extraction",
  edit,
  wrap(async (req, res) => {
    v.canvasExtraction.parse(req.body);
    const requestId = v.canvasExtractionKey.parse(
      req.headers["idempotency-key"],
    );
    ok(
      res,
      await queueCanvasExtraction(id(req), req.auth!.userId, requestId),
      202,
    );
  }),
);
router.post(
  "/facts/extractions",
  edit,
  wrap(async (req, res) => {
    const d = v.extraction.parse(req.body);
    ok(res, await queueExtraction(d.kind, d.id, req.auth!.userId), 202);
  }),
);
router.get(
  "/facts/extractions/:id",
  wrap(async (req, res) => ok(res, runDto(await owned(AgentRun, id(req))))),
);
router.get(
  "/facts",
  wrap((req, res) => {
    const q = v.listQuery.parse(req.query);
    return listing(req, res, FactSheet, factDto, {
      ...(q.status ? { status: q.status } : {}),
      ...(q.subjectId ? { subjectId: q.subjectId } : {}),
      ...(q.source ? { "source.kind": q.source } : {}),
    });
  }),
);
router.post(
  "/facts",
  edit,
  wrap(async (req, res) =>
    ok(res, await saveFact(req.body, req.auth!.userId), 201),
  ),
);
router.patch(
  "/facts/:id",
  edit,
  wrap(async (req, res) => {
    await owned(FactSheet, id(req));
    const d = v.factPatch.parse(req.body);
    ok(res, await saveFact(d.data, req.auth!.userId, id(req), d.revision));
  }),
);
router.post(
  "/facts/batch-confirm",
  admin,
  wrap(async (req, res) => {
    const d = z
      .object({
        items: z
          .array(
            z
              .object({ id: v.objectId, revision: v.revision })
              .strict(),
          )
          .min(1)
          .max(50),
        reason: z.string().trim().max(500).optional(),
      })
      .strict()
      .refine((x) => new Set(x.items.map((i) => i.id)).size === x.items.length)
      .parse(req.body);
    ok(res, await batchConfirmFacts(d.items, req.auth!.userId, d.reason));
  }),
);
for (const [action, status] of [
  ["confirm", "confirmed"],
  ["reject", "rejected"],
] as const)
  router.post(
    "/facts/:id/" + action,
    admin,
    wrap(async (req, res) => {
      await owned(FactSheet, id(req));
      const d = v.transition.parse(req.body);
      ok(
        res,
        await transitionFact(
          id(req),
          d.revision,
          status,
          req.auth!.userId,
          d.reason,
        ),
      );
    }),
  );
router.get(
  "/facts/:id/history",
  wrap(async (req, res) => {
    await owned(FactSheet, id(req));
    return listing(
      req,
      res,
      FactRevision,
      (r) => ({
        id: String(r._id),
        factId: String(r.factId),
        revision: r.revision,
        action: r.action,
        actorId: String(r.actorId),
        before: r.before ?? null,
        after: r.after,
        createdAt: r.createdAt,
      }),
      { factId: id(req) },
    );
  }),
);
router.get(
  "/website-reads",
  wrap((req, res) => listing(req, res, WebsiteRead, runDto)),
);
router.post(
  "/website-reads",
  edit,
  wrap(async (req, res) => {
    const d = v.websiteInput.parse(req.body);
    let url: URL;
    try {
      url = websiteUrl(d.url);
    } catch (e) {
      if (e instanceof WebsiteError) throw new AppError(400, "URL_UNSAFE");
      throw e;
    }
    let run: any;
    await mongoose.connection.transaction(async (session) => {
      [run] = await WebsiteRead.create(
        [{ url: url.href, maxPages: d.maxPages, actorId: req.auth!.userId }],
        { session },
      );
      await Task.create(
        [
          {
            kind: "catalog.website",
            operationId: "website:" + run._id,
            payload: { runId: String(run._id) } as any,
          },
        ],
        { session },
      );
    });
    ok(res, runDto(run), 202);
  }),
);
router.get(
  "/website-reads/:id",
  wrap(async (req, res) => ok(res, runDto(await owned(WebsiteRead, id(req))))),
);
router.get(
  "/website-reads/:id/migration.csv",
  wrap(async (req, res) => {
    const run = await owned(WebsiteRead, id(req));
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="migration-urls.csv"',
    );
    res
      .type("text/csv")
      .send(
        csv([
          ["oldUrl", "title", "status"],
          ...run.pages.map((p: any) => [p.url, p.title, p.status]),
        ]),
      );
  }),
);
export default router;
