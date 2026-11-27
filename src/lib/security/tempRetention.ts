import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const TEMP_ROOT_NAME = "voicevault-processing";

export function getTempRootDir(): string {
  return path.join(os.tmpdir(), TEMP_ROOT_NAME);
}

export function getTempRetentionPolicy(): {
  retentionMs: number;
  maxAgeMs: number;
} {
  const retentionRaw = Number(process.env.VOICEVAULT_TEMP_RETENTION_MS ?? 0);
  const maxAgeRaw = Number(process.env.VOICEVAULT_TEMP_MAX_AGE_MS ?? 300_000);
  return {
    retentionMs:
      Number.isFinite(retentionRaw) && retentionRaw >= 0 ? retentionRaw : 0,
    maxAgeMs:
      Number.isFinite(maxAgeRaw) && maxAgeRaw >= 1000 ? maxAgeRaw : 300_000,
  };
}

/**
 * Sweeps orphaned temporary processing directories older than maxAgeMs.
 */
export async function sweepExpiredTempDirs(
  maxAgeMsOverride?: number
): Promise<number> {
  const root = getTempRootDir();
  const maxAgeMs = maxAgeMsOverride ?? getTempRetentionPolicy().maxAgeMs;
  let removed = 0;

  try {
    const entries = await fs.readdir(root, { withFileTypes: true });
    const now = Date.now();
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const fullPath = path.join(root, entry.name);
      try {
        const stat = await fs.stat(fullPath);
        if (now - stat.mtimeMs >= maxAgeMs) {
          await fs.rm(fullPath, { recursive: true, force: true });
          removed++;
        }
      } catch {
        // Ignore race conditions on concurrent cleanup
      }
    }
  } catch {
    // Root directory may not exist yet
  }

  return removed;
}

/**
 * Executes work inside an isolated UUID-named temporary directory and guarantees
 * automatic deletion according to the configured retention policy.
 */
export async function withIsolatedTempDir<T>(
  fn: (dirPath: string) => Promise<T>
): Promise<T> {
  const root = getTempRootDir();
  await fs.mkdir(root, { recursive: true });
  void sweepExpiredTempDirs();

  const dirPath = path.join(root, randomUUID());
  await fs.mkdir(dirPath, { recursive: true });

  const { retentionMs } = getTempRetentionPolicy();

  try {
    return await fn(dirPath);
  } finally {
    if (retentionMs <= 0) {
      await fs.rm(dirPath, { recursive: true, force: true }).catch(() => {});
    } else {
      const timer = setTimeout(() => {
        void fs.rm(dirPath, { recursive: true, force: true }).catch(() => {});
      }, retentionMs);
      if (typeof timer.unref === "function") timer.unref();
    }
  }
}
