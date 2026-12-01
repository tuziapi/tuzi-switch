import { invoke } from "@tauri-apps/api/core";
import {
  validateInstallerRelease,
  type InstallerRelease,
} from "./installerUpdater";
import { hasSignedRelease, validateSignedRelease } from "./signedRelease";

const repository = "tuziapi/tuzi-switch";
const snapshotUrl = "https://tuziapi.github.io/tuzi-switch/update-release.json";
const cacheMs = 60_000;
// JSON metadata only; supported on the minimum macOS 12.0 WebView too.
const cloneRelease = (release: InstallerRelease): InstallerRelease =>
  JSON.parse(JSON.stringify(release));

/** Session-only cache: no credentials, persisted state, or stale-on-error result. */
export function createReleaseDiscovery() {
  const cache = new Map<string, { release: InstallerRelease; until: number }>();
  const pending = new Map<string, Promise<InstallerRelease>>();
  let apiRetryAt = 0; // GitHub's anonymous quota is shared across repositories.

  async function request(
    url: string,
    timeout: number,
  ): Promise<{ ok: boolean; status: number; headers: Headers; data: unknown }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      // Cover response bodies as well as headers with the same deadline.
      return await Promise.race([
        (async () => {
          const response = await fetch(url, {
            signal: controller.signal,
            cache: "no-store",
            credentials: "omit",
            referrerPolicy: "no-referrer",
            headers: { Accept: "application/json" },
          });
          const data = response.ok ? await response.json() : null;
          return {
            ok: response.ok,
            status: response.status,
            headers: response.headers,
            data,
          };
        })(),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener(
            "abort",
            () => reject(Error("更新检查超时，请稍后重试。")),
            { once: true },
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function discover(
    repo: string,
    timeout: number,
  ): Promise<InstallerRelease> {
    let apiFailure: unknown;
    if (Date.now() >= apiRetryAt) {
      let response: Awaited<ReturnType<typeof request>> | undefined;
      try {
        // Reserve time for the fallback even when the API stalls.
        response = await request(
          `https://api.github.com/repos/${repo}/releases/latest`,
          Math.min(timeout / 3, 8000),
        );
      } catch (error) {
        apiFailure = error;
      }
      if (response?.ok) {
        // Invalid trusted-source data is a hard failure, never an unsigned fallback.
        return validateInstallerRelease(response.data, repo);
      }
      if (response) {
        apiFailure = Error(`版本服务暂不可用（HTTP ${response.status}）。`);
        if (response.status === 403 || response.status === 429) {
          const retry = response.headers.get("retry-after");
          const reset =
            Number(response.headers.get("x-ratelimit-reset")) * 1000;
          const after =
            retry && /^\d+$/.test(retry)
              ? Date.now() + Number(retry) * 1000
              : Date.parse(retry || "");
          const candidates = [Date.now() + 60_000, after, reset].filter(
            Number.isFinite,
          );
          apiRetryAt = Math.min(
            Date.now() + 3_600_000,
            Math.max(...candidates),
          );
        }
      }
    }
    if (repo === repository) {
      try {
        const response = await request(snapshotUrl, timeout / 3);
        if (!response.ok)
          throw Error(`备用版本服务暂不可用（HTTP ${response.status}）。`);
        const release = validateInstallerRelease(response.data, repo);
        if (!hasSignedRelease(release))
          throw Error("备用版本信息缺少完整签名附件。");
        // A stale Pages deployment must not hide a newer release as 'up to date'.
        let manifestTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          const manifest = await Promise.race([
            invoke<Record<string, unknown>>("fetch_official_update_manifest", {
              timeoutMs: Math.max(1, Math.floor(timeout / 3)),
            }),
            new Promise<never>((_, reject) => {
              manifestTimer = setTimeout(
                () => reject(Error("正式更新清单检查超时，请稍后重试。")),
                timeout / 3,
              );
            }),
          ]);
          validateSignedRelease(manifest, release);
        } finally {
          clearTimeout(manifestTimer);
        }
        return release;
      } catch (error) {
        const reason =
          error instanceof Error ? error.message : "备用版本服务连接失败。";
        if (apiRetryAt > Date.now())
          throw Error(
            `更新服务暂时限流，并非更新次数用完。可在 ${new Date(apiRetryAt).toLocaleTimeString()} 后重试检查，或前往官方下载页。\n${reason}`,
          );
        throw Error(
          `暂时无法检查更新，请稍后重试或前往官方下载页。\n${reason}`,
        );
      }
    }
    if (apiRetryAt > Date.now())
      throw Error(
        `更新服务暂时限流，并非更新次数用完。可在 ${new Date(apiRetryAt).toLocaleTimeString()} 后重试。`,
      );
    throw apiFailure ?? Error("版本服务暂不可用，请稍后重试。");
  }

  return async (repo: string, timeout: number): Promise<InstallerRelease> => {
    if (![repository, "AiW520/tuzi-switch"].includes(repo))
      throw Error("Unsupported installer repository");
    if (!Number.isFinite(timeout) || timeout <= 0)
      throw Error("Invalid update timeout");
    const hit = cache.get(repo);
    if (hit && hit.until > Date.now()) return cloneRelease(hit.release);
    // Different callers share requests, but never mutable cached metadata.
    let work = pending.get(repo);
    if (!work) {
      work = discover(repo, timeout)
        .then((release) => {
          cache.set(repo, {
            release: cloneRelease(release),
            until: Date.now() + cacheMs,
          });
          return release;
        })
        .finally(() => pending.delete(repo));
      pending.set(repo, work);
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return cloneRelease(
        await Promise.race([
          work,
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(Error("更新检查超时，请稍后重试。")),
              timeout,
            );
          }),
        ]),
      );
    } finally {
      clearTimeout(timer);
    }
  };
}

export const discoverInstallerRelease = createReleaseDiscovery();
