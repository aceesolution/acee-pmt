import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/v1/health/route";
import { pool } from "@/db/client";
import { call } from "./helpers/http";
import { loginAs } from "./helpers/users";

afterEach(() => {
  vi.restoreAllMocks();
});

/** Every query goes through the pool, the session lookup included. */
function breakDatabase() {
  vi.spyOn(pool, "query").mockImplementation(() => Promise.reject(new Error("database is down")));
}

describe("GET /api/v1/health", () => {
  it("reports ok when the database answers", async () => {
    const res = await call(GET, { path: "/api/v1/health" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("reports unavailable when the database fails", async () => {
    breakDatabase();
    const res = await call(GET, { path: "/api/v1/health" });
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: "unavailable" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("reports unavailable, not an error, when the request carries a session", async () => {
    const { headers } = await loginAs("member");
    breakDatabase();
    const res = await call(GET, { path: "/api/v1/health", headers });
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: "unavailable" });
  });
});
