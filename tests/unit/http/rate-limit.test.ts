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

  it("takes back one hit on undo", () => {
    const limiter = createRateLimiter({ max: 2, windowMs: 1000 });
    limiter.undo("a");
    limiter.check("a", 0);
    limiter.check("a", 0);
    limiter.undo("a");
    expect(() => limiter.check("a", 0)).not.toThrow();
    expect(() => limiter.check("a", 0)).toThrow(ApiError);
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

  const ipOf = (address: string) => clientIp(new Request("http://x", { headers: { "x-forwarded-for": address } }));

  it("counts an IPv6 network (/64) as one address, however it is written", () => {
    const network = ipOf("2001:db8:1:2::1");
    for (const same of ["2001:0DB8:0001:0002:ffff:ffff:ffff:ffff", "2001:db8:1:2:3::", "2001:db8:1:2::192.0.2.1"]) {
      expect(ipOf(same), same).toBe(network);
    }
    for (const other of ["2001:db8:1:3::1", "2001:db8::1", "::1"]) expect(ipOf(other), other).not.toBe(network);
    expect(ipOf("fe80::1%eth0")).toBe(ipOf("fe80::2"));
  });

  it("treats an IPv4 address written as IPv6 as that IPv4 address", () => {
    for (const mapped of ["::ffff:192.0.2.1", "::FFFF:c000:201", "0:0:0:0:0:ffff:192.0.2.1"]) {
      expect(ipOf(mapped), mapped).toBe("192.0.2.1");
    }
    expect(ipOf("::ffff:192.0.2.2")).toBe("192.0.2.2");
  });

  it("leaves text that is not an address as it is", () => {
    expect(ipOf("not-an-address:1")).toBe("not-an-address:1");
  });
});
