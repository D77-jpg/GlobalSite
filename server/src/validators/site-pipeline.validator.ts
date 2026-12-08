import { z } from "zod";
import { objectId } from "./catalog.validator";

export const pipelineId = objectId;

export const pipelineStartInput = z
  .object({
    consent: z.literal(true),
    instructions: z.string().trim().max(1000).optional(),
    maxPages: z.number().int().min(2).max(30).optional(),
  })
  .strict();

export const pipelineConfirmPlanInput = z
  .object({
    revision: z.number().int().min(1),
    consent: z.boolean().optional(),
  })
  .strict();

export const pipelineChooseDesignInput = z
  .object({
    revision: z.number().int().min(1),
    key: z.enum(["primary", "alternate"]),
  })
  .strict();

export const pipelineLaunchInput = z
  .object({
    confirm: z.literal(true),
  })
  .strict();

export const pipelineResumeInput = z
  .object({
    consent: z.boolean().optional(),
  })
  .strict();

export const pipelineEmptyInput = z.object({}).strict();
