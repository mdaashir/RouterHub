import https from "https";
import { isInstallableTag } from "./docker_manager/release_tags";

// GitHub release discovery for router backend versions. Public, no auth needed.

const GITHUB_API = "https://api.github.com";

interface GitHubRelease {
  tag_name: string;
  name: string;
  published_at: string;
  draft: boolean;
  prerelease: boolean;
}

interface ReleaseEntry {
  tag: string;
  name: string;
  publishedAt: string;
}

function ghGet(pathname: string, timeoutMs = 15000): Promise<GitHubRelease[]> {
  return new Promise((resolve, reject) => {
    const url = new URL(pathname, GITHUB_API);
    const req = https.request(
      url,
      {
        method: "GET",
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "router-launcher",
        },
        timeout: timeoutMs,
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (d: string) => {
          body += d;
        });
        res.on("end", () => {
          if (res.statusCode !== 200) {
            reject(new Error(`GitHub API ${res.statusCode}`));
            return;
          }
          try {
            const parsed: unknown = JSON.parse(body);
            if (!Array.isArray(parsed)) throw new Error("Invalid GitHub release response");
            resolve(parsed as GitHubRelease[]);
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on("timeout", () => req.destroy(new Error("GitHub API timeout")));
    req.on("error", reject);
    req.end();
  });
}

export class ReleasesClient {
  private cache = new Map<string, ReleaseEntry[]>();

  constructor(_logger?: Console) {
    // Logger intentionally unused for now; kept for future injection.
  }

  async listReleases(repo: string, force = false): Promise<ReleaseEntry[]> {
    const key = `releases:${repo}`;
    if (!force && this.cache.has(key)) return this.cache.get(key)!;
    const data = await ghGet(`/repos/${repo}/releases?per_page=30`);
    const releases: ReleaseEntry[] = data
      .filter((r) => !r.draft && !r.prerelease && typeof r.tag_name === "string" && isInstallableTag(r.tag_name))
      .map((r) => ({
        tag: r.tag_name,
        name: r.name || r.tag_name,
        publishedAt: r.published_at || "",
      }));
    this.cache.set(key, releases);
    return releases;
  }

  async repoExists(repo: string): Promise<boolean> {
    try {
      await ghGet(`/repos/${repo}`);
      return true;
    } catch {
      return false;
    }
  }
}
