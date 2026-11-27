interface RateBucket {
  timestamps: number[];
}

const buckets = new Map<string, RateBucket>();

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export function getRateLimitConfig() {
  const windowMs = Number(process.env.VOICEVAULT_RATE_LIMIT_WINDOW_MS ?? 60_000);
  const maxRequests = Number(process.env.VOICEVAULT_RATE_LIMIT_MAX_REQUESTS ?? 30);
  return {
    windowMs: Number.isFinite(windowMs) && windowMs > 0 ? windowMs : 60_000,
    maxRequests:
      Number.isFinite(maxRequests) && maxRequests > 0 ? maxRequests : 30,
  };
}

export function checkRateLimit(
  key: string,
  override?: { windowMs?: number; maxRequests?: number },
  now = Date.now()
): RateLimitDecision {
  const defaults = getRateLimitConfig();
  const windowMs = override?.windowMs ?? defaults.windowMs;
  const maxRequests = override?.maxRequests ?? defaults.maxRequests;

  const bucket = buckets.get(key) ?? { timestamps: [] };
  const cutoff = now - windowMs;
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

  if (bucket.timestamps.length >= maxRequests) {
    const oldest = bucket.timestamps[0] ?? now;
    const retryAfterMs = Math.max(1000, oldest + windowMs - now);
    buckets.set(key, bucket);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    };
  }

  bucket.timestamps.push(now);
  buckets.set(key, bucket);

  // Prevent unbounded map growth
  if (buckets.size > 5000) {
    for (const [k, b] of buckets.entries()) {
      if (b.timestamps.every((t) => t <= cutoff)) {
        buckets.delete(k);
      }
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - bucket.timestamps.length),
    retryAfterSeconds: 0,
  };
}

export function resetRateLimitsForTests(): void {
  buckets.clear();
}
