import { semverFromTag } from "../docker_adapter/registry";

// Retained instance pruning policy.

export interface RetainedInstance {
  releaseTag: string;
}

/**
 * Given the list of retained instances (each with a semver-like `releaseTag`),
 * return the tags that should be pruned so at most `retentionCount` remain.
 * Channel/local tags are never pruned.
 */
export function tagsToPrune(
  instances: RetainedInstance[],
  retentionCount: number
): string[] {
  if (!Number.isInteger(retentionCount) || retentionCount < 0) {
    throw new Error("retentionCount must be a non-negative integer");
  }
  const semverInstances = instances.filter(
    (i) => semverFromTag(i.releaseTag) !== null
  );
  if (semverInstances.length <= retentionCount) {
    return [];
  }
  const newestFirst = [...semverInstances].sort((a, b) => {
    const va = semverFromTag(a.releaseTag)!;
    const vb = semverFromTag(b.releaseTag)!;
    return va > vb ? -1 : va < vb ? 1 : 0;
  });
  return newestFirst.slice(retentionCount).map((i) => i.releaseTag);
}
