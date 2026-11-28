import { Router } from "express";
import { requireRole } from "../middleware/auth.middleware";
import { objectId } from "../validators/catalog.validator";
import {
  getCanvasSuggestion,
  queueCanvasSuggestion,
} from "../services/canvas-suggestion.service";

const router = Router();
const edit = requireRole("admin", "editor");
router.post("/sites/:id/canvas-suggestions", edit, (req, res, next) => {
  void (async () => {
    res.set("Cache-Control", "private, no-store");
    const data = await queueCanvasSuggestion(
      objectId.parse(req.params.id),
      req.body,
      req.get("Idempotency-Key") ?? "",
      req.auth!.userId,
    );
    res.status(202).json({ success: true, data });
  })().catch(next);
});
router.get("/canvas-suggestions/:id", edit, (req, res, next) => {
  void (async () => {
    res.set("Cache-Control", "private, no-store");
    const data = await getCanvasSuggestion(
      objectId.parse(req.params.id),
      req.auth!.userId,
    );
    res.json({ success: true, data });
  })().catch(next);
});
export default router;
