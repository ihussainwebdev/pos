import mongoose from "mongoose";

type Bucket = { count: number; resetAt: number };

const globalForRate = global as typeof globalThis & { __posRateLimits?: Map<string, Bucket> };
const buckets = globalForRate.__posRateLimits ?? new Map<string, Bucket>();
globalForRate.__posRateLimits = buckets;

export function getClientIp(request: Request): string {
  const raw =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-real-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0] ||
    "127.0.0.1";
  const cleaned = raw.trim().replace(/^::ffff:/i, "").slice(0, 64);
  return cleaned || "127.0.0.1";
}

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  // Periodic cleanup to prevent unbounded memory growth
  if (buckets.size > 5000) {
    for (const [k, b] of buckets.entries()) {
      if (b.resetAt <= now) buckets.delete(k);
    }
  }

  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (current.count >= maxRequests) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) };
  }

  current.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

export function isValidObjectId(id: string | null | undefined): id is string {
  return Boolean(id && mongoose.isValidObjectId(id));
}
