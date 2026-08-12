import semver from "semver";

// Image reference parsing, tag validation, and semver coercion.

export const CHANNEL_TAGS = new Set(["latest", "ready", "testing"]);
export const LOCAL_TAGS = new Set(["local", "development", "main"]);

const NAME_PART = /^[a-z0-9][a-z0-9._-]*$/;

export interface ParsedImageRef {
  repository: string;
  tag: string;
  reference: string;
}

export function parseImageReference(ref: string): ParsedImageRef {
  if (ref.length === 0 || ref.length > 512) {
    throw new Error("Invalid image reference");
  }
  let input = ref;
  let tag = "latest";
  const lastColon = input.lastIndexOf(":");
  const firstSlash = input.indexOf("/");
  if (lastColon > -1 && (firstSlash === -1 || lastColon > firstSlash)) {
    const candidate = input.slice(lastColon + 1);
    if (candidate.length > 0 && !candidate.includes("/")) {
      tag = candidate;
      input = input.slice(0, lastColon);
    }
  }
  const parts = input.split("/");
  const last = parts[parts.length - 1]!;
  if (!last || !NAME_PART.test(last)) {
    throw new Error("Invalid image name");
  }
  if (!isSafeTag(tag)) {
    throw new Error("Invalid image tag");
  }
  return { repository: input, tag, reference: `${input}:${tag}` };
}

export function isSafeTag(tag: string): boolean {
  if (tag.length === 0 || tag.length > 128) return false;
  if (CHANNEL_TAGS.has(tag) || LOCAL_TAGS.has(tag)) return true;
  return /^v?\d+\.\d+(\.\d+)?(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.test(tag);
}

export function semverFromTag(tag: string): string | null {
  if (!isSafeTag(tag)) return null;
  const cleaned = tag.replace(/^v/, "");
  if (CHANNEL_TAGS.has(tag) || LOCAL_TAGS.has(tag)) return null;
  const parsed = semver.valid(cleaned);
  if (parsed) return parsed;
  const coerced = semver.coerce(cleaned);
  return coerced?.version ?? null;
}

export function sortTags(tags: string[]): string[] {
  const entries = tags.map((t) => ({ tag: t, v: semverFromTag(t) }));
  const ordered = entries
    .filter((e) => e.v !== null)
    .sort((a, b) => semver.rcompare(a.v!, b.v!));
  const channels = entries
    .filter((e) => e.v === null)
    .sort((a, b) => a.tag.localeCompare(b.tag));
  return [...ordered, ...channels].map((e) => e.tag);
}
