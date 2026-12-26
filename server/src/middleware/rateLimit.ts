import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";

interface BucketEntry {
  timestamps: number[];
  windowMs: number;
}

export interface QuotaResult {
  allowed: boolean;
  retryAfterSec: number;
}

export interface RateLimiterOptions {
  windowMs: number;
  max: number;
  keyFn?: (req: Request) => string;
  message: string;
  bucketName?: string;
}

const CLEANUP_INTERVAL_MS = 10 * 60 * 1000;
const buckets = new Map<string, BucketEntry>();

const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [id, entry] of buckets.entries()) {
    const cutoff = now - entry.windowMs;
    const alive = entry.timestamps.filter((ts) => ts > cutoff);
    if (alive.length === 0) {
      buckets.delete(id);
    } else {
      entry.timestamps = alive;
    }
  }
}, CLEANUP_INTERVAL_MS);
cleanupTimer.unref();

export function isRateLimitExemptUser(userId?: string | null): boolean {
  if (!userId) {
    return false;
  }
  const raw = process.env.RATE_LIMIT_EXEMPT_USER_IDS;
  if (!raw || raw.trim().length === 0) {
    return false;
  }
  const normalized = userId.trim();
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .some((entry) => entry.length > 0 && entry === normalized);
}

export function consumeQuota(
  bucketName: string,
  key: string,
  max: number,
  windowMs: number
): QuotaResult {
  const now = Date.now();
  const cutoff = now - windowMs;
  const id = `${bucketName}:${key}`;
  const existing = buckets.get(id);
  const alive = existing ? existing.timestamps.filter((ts) => ts > cutoff) : [];

  if (alive.length >= max) {
    const oldest = alive[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    buckets.set(id, { timestamps: alive, windowMs });
    return { allowed: false, retryAfterSec };
  }

  alive.push(now);
  buckets.set(id, { timestamps: alive, windowMs });
  return { allowed: true, retryAfterSec: 0 };
}

export function createRateLimiter(options: RateLimiterOptions) {
  const bucketName =
    options.bucketName ?? `rl_${crypto.randomBytes(4).toString("hex")}`;
  const keyFn =
    options.keyFn ??
    ((req: Request): string => req.ip || req.socket.remoteAddress || "unknown");

  return (req: Request, res: Response, next: NextFunction): void => {
    const key = keyFn(req);
    const result = consumeQuota(bucketName, key, options.max, options.windowMs);
    if (!result.allowed) {
      res.setHeader("Retry-After", String(result.retryAfterSec));
      res.status(429).json({ error: options.message });
      return;
    }
    next();
  };
}

