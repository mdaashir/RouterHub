import { isSafeTag, semverFromTag, sortTags } from "../docker_adapter/registry";

// Shared validation and ordering for router release tags.

export const CHANNEL_TAGS = new Set(["latest", "ready", "testing"]);
export const LOCAL_TAGS = new Set(["local", "development", "main"]);

export function isInstallableTag(tag: string): boolean {
  return isSafeTag(tag);
}

export function isValidReleaseTag(tag: string): boolean {
  return semverFromTag(tag) !== null;
}

export function orderReleases(tags: string[]): string[] {
  return sortTags(tags);
}
