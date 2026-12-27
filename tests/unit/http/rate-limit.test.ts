import { describe, expect, it } from "vitest";
import { ApiError } from "@/server/http/errors";
import { clientIp, createRateLimiter } from "@/server/http/rate-limit";

describe("createRateLimiter", () => {
  it("allows up to max hits in a window, then throws RATE_LIMITED", () => {
    const limiter = createRateLimiter({ max: 2, windowMs: 1000 });
    limiter.check("ip", 0);
    limiter.check("ip", 10);
    expect(() => limiter.check("ip", 20)).toThrow(ApiError);
    try {
      limiter.check("ip", 20);
    } catch (e) {
      expect((e as ApiError).code).toBe("RATE_LIMITED");
      expect((e as ApiError).details.retryAfterSeconds).toBe(1);
    }
  });

  it("starts a new window after windowMs", () => {
    const limiter = createRateLimiter({ max: 1, windowMs: 1000 });
    limiter.check("ip", 0);
    expect(() => limiter.check("ip", 1000)).not.toThrow();
  });

  it("tracks keys separately", () => {
    const limiter = createRateLimiter({ max: 1, windowMs: 1000 });
    limiter.check("a", 0);
    expect(() => limiter.check("b", 0)).not.toThrow();
  });

  it("drops expired keys, so unbounded input cannot grow it forever", () => {
    const limiter = createRateLimiter({ max: 1, windowMs: 1000 });
    for (let i = 0; i < 100; i++) limiter.check(`old-${i}`, 0);
    limiter.check("live", 500);
    expect(limiter.size()).toBe(101);

    limiter.check("new", 1000);

    expect(limiter.size()).toBe(2);
    expect(() => limiter.check("live", 1000)).toThrow(ApiError);
  });

  it("forgets one key on clear", () => {
    const limiter = createRateLimiter({ max: 1, windowMs: 1000 });
    limiter.check("a", 0);
    limiter.check("b", 0);
    limiter.clear("a");
    expect(() => limiter.check("a", 0)).not.toThrow();
    expect(() => limiter.check("b", 0)).toThrow(ApiError);
  });
});

describe("clientIp", () => {
  it("uses the first x-forwarded-for address", () => {
    const req = new Request("http://x", { headers: { "x-forwarded-for": "1.1.1.1, 2.2.2.2" } });
    expect(clientIp(req)).toBe("1.1.1.1");
  });

  it("falls back to x-real-ip, then 'unknown'", () => {
    expect(clientIp(new Request("http://x", { headers: { "x-real-ip": "3.3.3.3" } }))).toBe("3.3.3.3");
    expect(clientIp(new Request("http://x"))).toBe("unknown");
  });
});
