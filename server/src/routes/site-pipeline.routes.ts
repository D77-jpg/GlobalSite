import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { requireRole } from "../middleware/auth.middleware";
import { objectId } from "../validators/catalog.validator";
import * as pv from "../validators/site-pipeline.validator";
import * as pipelines from "../services/site-pipeline.service";

const r = Router();
const edit = requireRole("admin", "editor");
const admin = requireRole("admin");

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    void fn(req, res).catch(next);

const ok = (res: Response, data: unknown, status = 200) =>
  res.status(status).json({ success: true, data });

const siteId = (req: Request) => objectId.parse(req.params.id);
const pipeId = (req: Request) => pv.pipelineId.parse(req.params.pipelineId);
const actor = (req: Request) => req.auth!.userId;

r.get(
  "/sites/:id/pipelines",
  wrap(async (req, res) => ok(res, await pipelines.listPipelines(siteId(req)))),
);

r.post(
  "/sites/:id/pipelines",
  edit,
  wrap(async (req, res) =>
    ok(
      res,
      await pipelines.startPipeline(
        siteId(req),
        req.body,
        String(req.headers["idempotency-key"] ?? ""),
        actor(req),
      ),
      202,
    ),
  ),
);

r.get(
  "/sites/:id/pipelines/:pipelineId",
  wrap(async (req, res) =>
    ok(res, await pipelines.getPipeline(siteId(req), pipeId(req))),
  ),
);

r.post(
  "/sites/:id/pipelines/:pipelineId/confirm-plan",
  admin,
  wrap(async (req, res) =>
    ok(
      res,
      await pipelines.confirmPlanPipeline(
        siteId(req),
        pipeId(req),
        req.body,
        actor(req),
      ),
    ),
  ),
);

r.post(
  "/sites/:id/pipelines/:pipelineId/choose-design",
  edit,
  wrap(async (req, res) =>
    ok(
      res,
      await pipelines.chooseDesignPipeline(
        siteId(req),
        pipeId(req),
        req.body,
        actor(req),
      ),
    ),
  ),
);

r.post(
  "/sites/:id/pipelines/:pipelineId/confirm-pilot",
  admin,
  wrap(async (req, res) =>
    ok(
      res,
      await pipelines.confirmPilotPipeline(
        siteId(req),
        pipeId(req),
        req.body,
        actor(req),
      ),
    ),
  ),
);

r.post(
  "/sites/:id/pipelines/:pipelineId/retry-pilot-review",
  edit,
  wrap(async (req, res) => {
    pv.pipelineEmptyInput.parse(req.body ?? {});
    return ok(
      res,
      await pipelines.retryPilotReviewPipeline(
        siteId(req),
        pipeId(req),
        actor(req),
      ),
    );
  }),
);

r.post(
  "/sites/:id/pipelines/:pipelineId/launch",
  edit,
  wrap(async (req, res) =>
    ok(
      res,
      await pipelines.launchPipeline(
        siteId(req),
        pipeId(req),
        req.body,
        actor(req),
        req.auth!.role as "admin" | "editor" | "viewer",
      ),
      202,
    ),
  ),
);

r.post(
  "/sites/:id/pipelines/:pipelineId/resume",
  edit,
  wrap(async (req, res) =>
    ok(
      res,
      await pipelines.resumePipeline(
        siteId(req),
        pipeId(req),
        req.body,
        actor(req),
      ),
    ),
  ),
);

r.post(
  "/sites/:id/pipelines/:pipelineId/cancel",
  edit,
  wrap(async (req, res) => {
    pv.pipelineEmptyInput.parse(req.body ?? {});
    return ok(
      res,
      await pipelines.cancelPipeline(siteId(req), pipeId(req), actor(req)),
    );
  }),
);

export default r;
