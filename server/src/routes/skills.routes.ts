import { z } from "zod";
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { requireRole } from "../middleware/auth.middleware";
import { objectId } from "../validators/catalog.validator";
import {
  getOrganizationSkillDetail,
  listOrganizationSkills,
  selectSiteSkill,
  setOrganizationSkillEntitlement,
} from "../services/skill-registry.service";
import { siteDto } from "../services/sites.service";

const r = Router();
const edit = requireRole("admin", "editor");
const admin = requireRole("admin");

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    void fn(req, res).catch(next);

const ok = (res: Response, data: unknown, status = 200) =>
  res.status(status).json({ success: true, data });

const skillIdParam = z.string().trim().regex(/^[a-z0-9-]+$/).max(64);

const entitlementBody = z
  .object({
    action: z.enum(["grant", "revoke"]),
    notes: z.string().trim().max(200).optional(),
  })
  .strict();

const selectSkillBody = z
  .object({
    skillId: skillIdParam,
    revision: z.number().int().min(1),
  })
  .strict();

r.get(
  "/skills",
  wrap(async (_req, res) => ok(res, await listOrganizationSkills())),
);

r.get(
  "/skills/:skillId",
  wrap(async (req, res) => {
    const skillId = skillIdParam.parse(req.params.skillId);
    return ok(res, await getOrganizationSkillDetail(skillId));
  }),
);

r.post(
  "/skills/:skillId/entitlement",
  admin,
  wrap(async (req, res) => {
    const skillId = skillIdParam.parse(req.params.skillId);
    const body = entitlementBody.parse(req.body);
    return ok(
      res,
      await setOrganizationSkillEntitlement(
        skillId,
        body.action,
        req.auth!.userId,
        body.notes,
      ),
    );
  }),
);

r.put(
  "/sites/:id/skill",
  edit,
  wrap(async (req, res) => {
    const siteId = objectId.parse(req.params.id);
    const body = selectSkillBody.parse(req.body);
    const saved = await selectSiteSkill(siteId, body, req.auth!.userId);
    return ok(res, siteDto(saved));
  }),
);

export default r;
