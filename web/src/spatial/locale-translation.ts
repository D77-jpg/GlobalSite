export type TranslationRun = {
  id: string;
  siteId: string;
  step: string;
  status: string;
  errorCode?: string | null;
  steps?: { status: string }[];
};

export function translationProgress(run: Pick<TranslationRun, "steps">) {
  const units = run.steps ?? [];
  return units.length
    ? units.filter((s) => s.status === "succeeded").length + "/" + units.length
    : "";
}

export function translationRequest(
  site: {
    id: string;
    isLocaleClone?: boolean;
    demoOnly?: boolean;
    status: string;
  },
  role: "admin" | "viewer" | "editor",
  consent: boolean,
  run?: TranslationRun,
) {
  if (
    !consent ||
    !site.isLocaleClone ||
    site.demoOnly ||
    site.status === "archived" ||
    role === "viewer" ||
    (run &&
      (run.siteId !== site.id ||
        run.step !== "translate" ||
        ["queued", "running"].includes(run.status)))
  )
    return null;
  const resume =
    run &&
    (run.status === "paused" ||
      (run.status === "failed" && run.errorCode !== "SOURCE_CHANGED"));
  return {
    path: resume
      ? "/agent-runs/" + run.id + "/retry"
      : "/sites/" + site.id + "/translate-drafts",
    body: { consent: true },
    resume: !!resume,
  };
}

export const translationLabel = ["翻译分站草稿", "Translate drafts"] as const;
export const translationStates: Record<string, [string, string]> = {
  queued: ["已排队", "Queued"],
  running: ["翻译中", "Translating"],
  paused: ["已暂停", "Paused"],
  failed: ["翻译未完成", "Translation failed"],
  cancelled: ["已取消", "Cancelled"],
  succeeded: ["翻译完成，待人工审核", "Translated · review required"],
};
