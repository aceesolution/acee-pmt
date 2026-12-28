import { isIPv6 } from "node:net";
import { ApiError } from "./errors";

type Bucket = { count: number; resetAt: number };

/** Fixed-window, in-memory limiter. Fine for a single app process; state resets on restart. */
export function createRateLimiter({ max, windowMs }: { max: number; windowMs: number }) {
  const buckets = new Map<string, Bucket>();
  let nextPruneAt = 0;

  // Once per window, so keys taken from input cannot accumulate and each hit stays cheap.
  function prune(now: number): void {
    if (now < nextPruneAt) return;
    nextPruneAt = now + windowMs;
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }

  return {
    check(key: string, now: number = Date.now()): void {
      prune(now);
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
    /** Takes back one hit. */
    undo(key: string): void {
      const bucket = buckets.get(key);
      if (bucket && bucket.count > 0) bucket.count -= 1;
    },
    clear(key: string): void {
      buckets.delete(key);
    },
    reset(): void {
      buckets.clear();
      nextPruneAt = 0;
    },
    size(): number {
      return buckets.size;
    },
  };
}

/**
 * Nginx sets X-Forwarded-For / X-Real-IP; see deploy/nginx/teamboard.conf. An IPv6 address counts as
 * its /64 network, because one customer usually has the whole network to pick addresses from.
 */
export function clientIp({ headers }: { headers: Headers }): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const address = forwarded || headers.get("x-real-ip") || "unknown";
  if (!isIPv6(address)) return address;

  const groups = ipv6Groups(address);
  if (groups.slice(0, 6).join(":") === "0:0:0:0:0:ffff") {
    return groups.slice(6).flatMap((g) => [parseInt(g, 16) >> 8, parseInt(g, 16) & 255]).join(".");
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}

/** The URL parser brings every way of writing the address into one form; `::` is filled in here. */
function ipv6Groups(address: string): string[] {
  const { hostname } = new URL(`http://[${address.split("%")[0]}]`);
  const [start, end] = hostname.slice(1, -1).split("::").map((part) => (part ? part.split(":") : []));
  return [...start, ...Array(8 - start.length - (end?.length ?? 0)).fill("0"), ...(end ?? [])];
}
