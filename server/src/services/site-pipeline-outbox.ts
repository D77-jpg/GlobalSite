import type mongoose from "mongoose";
import { SitePipeline, Task } from "../models";

export const SITE_PIPELINE_ADVANCE_KIND = "site.pipeline.advance";

/**
 * S45 T1 transactional Outbox helper.
 * Emits a deterministic `site.pipeline.advance` Task inside the caller's Mongo
 * transaction whenever a child AgentRun / SiteVersion / SiteDeployment reaches
 * a terminal/paused state or a user confirms a stage. Idempotent per triggerKey.
 */
export async function enqueuePipelineAdvance(
  siteId: string,
  triggerKey: string,
  session?: mongoose.ClientSession,
  pipelineId?: string,
): Promise<boolean> {
  const pipeline = pipelineId
    ? await SitePipeline.findOne({ _id: pipelineId, siteId, active: true }).session(
        session ?? null,
      )
    : await SitePipeline.findOne({ siteId, active: true }).session(session ?? null);
  if (!pipeline) return false;
  const pid = String(pipeline._id);
  const operationId = SITE_PIPELINE_ADVANCE_KIND + ":" + pid + ":" + triggerKey;
  const existing = await Task.exists({ operationId }).session(session ?? null);
  if (existing) return true;
  await Task.create(
    [
      {
        kind: SITE_PIPELINE_ADVANCE_KIND,
        operationId,
        payload: { pipelineId: pid, siteId: String(siteId) },
        status: "pending",
        nextAttemptAt: new Date(),
      },
    ],
    { session },
  );
  return true;
}
