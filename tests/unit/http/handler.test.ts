import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/auth/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/env", () => ({ env: () => ({ APP_URL: "http://localhost:3000" }) }));

const { getSessionUser } = await import("@/server/auth/session");
const { handler, json } = await import("@/server/http/handler");
const { ApiError } = await import("@/server/http/errors");
const { z } = await import("@/server/http/zod");

const member = { id: "u1", name: "M", email: "m@x", role: "member", teamId: null, active: true } as const;
const ctx = (params: Record<string, string> = {}) => ({ params: Promise.resolve(params) });
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost:3000/api/v1/x", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
});

describe("handler", () => {
  it("returns 401 when the route needs a session and there is none", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const route = handler({}, async () => json({ ok: true }));
    const res = await route(new Request("http://localhost:3000/api/v1/x"), ctx());
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("UNAUTHENTICATED");
  });

  it("runs public routes without a session", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const route = handler({ auth: false }, async ({ user }) => json({ user }));
    const res = await route(new Request("http://localhost:3000/api/v1/x"), ctx());
    expect(await res.json()).toEqual({ user: null });
  });

  it("gives public routes the signed-in user", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const route = handler({ auth: false }, async ({ user }) => json({ user }));
    const res = await route(new Request("http://localhost:3000/api/v1/x"), ctx());
    expect(await res.json()).toEqual({ user: member });
  });

  it("does not look up the session when the route opts out", async () => {
    vi.mocked(getSessionUser).mockRejectedValue(new Error("database is down"));
    const route = handler({ auth: false, session: false }, async ({ user }) => json({ user }));
    const res = await route(new Request("http://localhost:3000/api/v1/x"), ctx());
    expect(await res.json()).toEqual({ user: null });
    expect(getSessionUser).not.toHaveBeenCalled();
  });

  it("validates the body and returns 422 with field issues", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const route = handler({ body: z.object({ name: z.string().min(1) }) }, async ({ body }) => json(body));
    const res = await route(post({ name: "" }), ctx());
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error.code).toBe("VALIDATION_FAILED");
    expect(body.error.details.issues[0].path).toBe("name");
  });

  it("returns 422 for a body that is not JSON", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const route = handler({ body: z.object({}) }, async () => json({}));
    const req = new Request("http://localhost:3000/api/v1/x", { method: "POST", body: "not json" });
    expect((await route(req, ctx())).status).toBe(422);
  });

  it("parses params and query", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const route = handler(
      { params: z.object({ id: z.uuid() }), query: z.object({ q: z.string() }) },
      async ({ params, query }) => json({ id: params.id, q: query.q }),
    );
    const id = "6f1c2a52-6c55-4f3c-9a59-6b3f3b9e2b11";
    const res = await route(new Request("http://localhost:3000/api/v1/x?q=hello"), ctx({ id }));
    expect(await res.json()).toEqual({ id, q: "hello" });
  });

  it("turns ApiError into the error format", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const route = handler({}, async () => {
      throw new ApiError("NOT_FOUND", "Nope");
    });
    const res = await route(new Request("http://localhost:3000/api/v1/x"), ctx());
    expect(res.status).toBe(404);
  });

  it("blocks cookie-authenticated mutations from another origin", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const route = handler({ body: z.object({}) }, async () => json({}));
    const res = await route(post({}, { origin: "https://evil.example" }), ctx());
    expect(res.status).toBe(403);
  });

  it("allows same-origin and bearer-authenticated mutations", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const route = handler({ body: z.object({}) }, async () => json({ ok: true }));
    expect((await route(post({}, { origin: "http://localhost:3000" }), ctx())).status).toBe(200);
    expect(
      (await route(post({}, { origin: "https://evil.example", authorization: "Bearer t" }), ctx())).status,
    ).toBe(200);
  });

  it("blocks another origin when the Authorization header is not a bearer token", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const route = handler({ body: z.object({}) }, async () => json({}));
    // Browsers send Basic credentials on their own, together with the session cookie.
    const res = await route(
      post({}, { origin: "https://evil.example", authorization: "Basic dXNlcjpwYXNz" }),
      ctx(),
    );
    expect(res.status).toBe(403);
  });
});
