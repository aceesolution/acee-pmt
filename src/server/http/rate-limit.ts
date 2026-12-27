import { ApiError } from "./errors";

type Bucket = { count: number; resetAt: number };

/** Fixed-window, in-memory limiter. Fine for a single app process; state resets on restart. */
export function createRateLimiter({ max, windowMs }: { max: number; windowMs: number }) {
  const buckets = new Map<string, Bucket>();
  return {
    check(key: string, now: number = Date.now()): void {
      const bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        return;
      }
      if (bucket.count >= max) {
        throw new ApiError("RATE_LIMITED", "Too many attempts. Try again later.", {
          retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000),
        });
      }
      bucket.count += 1;
    },
    reset(): void {
      buckets.clear();
    },
  };
}

/** Nginx sets X-Forwarded-For / X-Real-IP; see deploy/nginx/teamboard.conf. */
export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || req.headers.get("x-real-ip") || "unknown";
}
