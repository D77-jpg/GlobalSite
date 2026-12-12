import path from "node:path";
import express, {
  Router,
  type Request,
  type Response,
  type RequestHandler,
  type ErrorRequestHandler,
} from "express";
import { z } from "zod";
import { assertOrigin, requireRole } from "../middleware/auth.middleware";
import { objectId } from "../validators/catalog.validator";
import { AppError } from "../errors";
import * as share from "../services/share.service";

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) =>
    void fn(req, res).catch(next);
const ok = (res: Response, data: unknown, status = 200) =>
  res
    .set("Cache-Control", "private, no-store")
    .status(status)
    .json({ success: true, data });
const admin = requireRole("admin");
export const shareRoutes = Router();
shareRoutes.get(
  "/site-versions/:id/share-links",
  admin,
  wrap(async (req, res) =>
    ok(res, await share.listLinks(objectId.parse(req.params.id))),
  ),
);
shareRoutes.post(
  "/site-versions/:id/share-links",
  admin,
  wrap(async (req, res) =>
    ok(
      res,
      await share.createLink(
        objectId.parse(req.params.id),
        req.auth!.userId,
        share.createInput.parse(req.body),
      ),
      201,
    ),
  ),
);
shareRoutes.post(
  "/share-links/:id/revoke",
  admin,
  wrap(async (req, res) => {
    z.object({}).strict().parse(req.body);
    return ok(res, await share.revoke(objectId.parse(req.params.id)));
  }),
);
shareRoutes.get(
  "/sites/:id/share-comments",
  requireRole("admin", "editor"),
  wrap(async (req, res) =>
    ok(
      res,
      await share.listComments(
        objectId.parse(req.params.id),
        objectId.optional().parse(req.query.before),
      ),
    ),
  ),
);

export const reviewRoutes = Router();
reviewRoutes.use((_req, res, next) => {
  res.set({
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
    "Content-Security-Policy":
      "default-src 'none'; script-src 'self'; style-src 'self' blob:; img-src data:; font-src data:; frame-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
  next();
});
for (const file of ["index.html", "view.css", "view.js"]) {
  reviewRoutes.get(file === "index.html" ? "/" : "/" + file, (_req, res) => {
    res.sendFile(path.resolve(__dirname, "../../builder/share", file), {
      cacheControl: false,
    });
  });
}
reviewRoutes.use((req, _res, next) => {
  void share.limit("ip:" + req.ip, 90).then(() => next(), next);
});
reviewRoutes.get(
  "/page",
  wrap(async (req, res) => {
    const { index } = z
      .object({
        index: z
          .string()
          .regex(/^(0|[1-9]\d{0,5})$/)
          .default("0"),
      })
      .strict()
      .parse(req.query);
    return ok(
      res,
      await share.withLink(req.headers.authorization, async (link) => {
        await share.limit("page:" + link._id, 60);
        return share.readPage(link, Number(index));
      }),
    );
  }),
);
reviewRoutes.get(
  "/status",
  wrap(async (req, res) =>
    ok(
      res,
      await share.withLink(req.headers.authorization, async () => ({
        active: true,
      })),
    ),
  ),
);
reviewRoutes.post(
  "/comments",
  express.json({ limit: "8kb" }),
  wrap(async (req, res) => {
    assertOrigin(req);
    return ok(
      res,
      await share.withLink(req.headers.authorization, async (link) => {
        await share.limit("post:" + link._id + ":" + req.ip, 5);
        await share.limit("post:" + link._id, 30);
        return share.receive(link, share.feedbackInput.parse(req.body));
      }),
      201,
    );
  }),
);
reviewRoutes.use((_req, _res, next) => next(new AppError(404, "NOT_FOUND")));
const publicError: ErrorRequestHandler = (error, _req, res, next) => {
  if (error instanceof AppError) {
    if (error.status === 429)
      res.set("Retry-After", String(60 - (Math.floor(Date.now() / 1000) % 60)));
    if (error.status !== 429 && error.code !== "CSRF_INVALID")
      return next(new AppError(404, "NOT_FOUND"));
  }
  next(error);
};
reviewRoutes.use(publicError);
