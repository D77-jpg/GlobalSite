type RecordStatus = { status: string };

export function publicationState(
  siteStatus: string,
  deployments?: RecordStatus[],
) {
  if (siteStatus === "archived") return "archived";
  if (
    siteStatus === "live" ||
    siteStatus === "published" ||
    deployments?.some((d) => d.status === "live")
  )
    return "published";
  // The endpoint returns at most 100 records. A truncated history cannot rule out an earlier launch.
  if (
    !deployments ||
    deployments.length >= 100 ||
    deployments.some((d) => d.status === "unknown")
  )
    return "unknown";
  return "draft";
}

export function contentProgress(
  site: {
    productIds?: string[];
    planConfirmed?: boolean;
    plan?: { nodes?: unknown[] };
  },
  stats: { total: number; approved: number },
) {
  const target = Math.max(stats.total, site.plan?.nodes?.length ?? 0);
  const fixed =
    (site.productIds?.length ? 25 : 0) + (site.planConfirmed ? 25 : 0);
  if (!target) return fixed;
  return fixed + Math.floor((25 * (stats.total + stats.approved)) / target);
}
