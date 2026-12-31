import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/auth/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/env", () => ({ env: () => ({ APP_URL: "http://localhost:3000" }) }));

const { getSessionUser } = await import("@/server/auth/session");
const { handler, json } = await import("@/server/http/handler");
const { ApiError } = await import("@/server/http/errors");
const { MAX_BODY_BYTES } = await import("@/server/http/body");
const { z } = await import("@/server/http/zod");

const member = { id: "u1", name: "M", email: "m@x", role: "member", teamId: null, active: true } as const;
const ctx = (params: Record<string, string> = {}) => ({ params: Promise.resolve(params) });
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost:3000/api/v1/x", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

/** A request that streams 1 MB, and how much of it has been taken so far. */
function streamedPost(headers: Record<string, string>) {
  let sent = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = new Uint8Array(16 * 1024).fill(0x20);
      sent += chunk.length;
      controller.enqueue(chunk);
      if (sent >= 1024 * 1024) controller.close();
    },
  });
  const init = { method: "POST", headers, body, duplex: "half" } as RequestInit;
  return { req: new Request("http://localhost:3000/api/v1/x", init), sentBytes: () => sent };
}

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

  it("refuses a request from a page that was made for someone else", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const run = vi.fn(async () => json({ ok: true }));
    const from = (user: string) => post({}, { "x-page-user": user });

    const refused = await handler({}, run)(from("u2"), ctx());
    expect(refused.status).toBe(409);
    expect((await refused.json()).error).toMatchObject({ code: "CONFLICT", details: { otherUser: true } });
    expect(run).not.toHaveBeenCalled();

    expect((await handler({}, run)(from(member.id), ctx())).status).toBe(200);
    // Accepting an invite works for anyone.
    expect((await handler({ auth: false }, run)(from("u2"), ctx())).status).toBe(200);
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

  it("accepts a body of exactly 64 KB", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const route = handler({ body: z.object({ text: z.string() }) }, async ({ body }) => json(body.text.length));
    const text = "x".repeat(MAX_BODY_BYTES - JSON.stringify({ text: "" }).length);
    const res = await route(post({ text }), ctx());
    expect(res.status).toBe(200);
    expect(await res.json()).toBe(text.length);
  });

  it("refuses one byte more than 64 KB with 413, counting bytes and not characters", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const fn = vi.fn(async () => json({}));
    const route = handler({ body: z.object({ text: z.string() }) }, fn);
    const empty = JSON.stringify({ text: "" }).length;
    for (const text of ["x".repeat(MAX_BODY_BYTES - empty + 1), "म".repeat(MAX_BODY_BYTES / 3)]) {
      const res = await route(post({ text }), ctx());
      expect(res.status).toBe(413);
      expect(await res.json()).toEqual({
        error: { code: "PAYLOAD_TOO_LARGE", message: "The request body is over 64 KB", details: {} },
      });
    }
    expect(fn).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, string>]>([
    ["no Content-Length", {}],
    ["a Content-Length that is too small", { "content-length": "2" }],
  ])("stops reading a streamed body at the limit with %s", async (_, headers) => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const { req, sentBytes } = streamedPost(headers);
    const res = await handler({ body: z.object({}) }, async () => json({}))(req, ctx());
    expect(res.status).toBe(413);
    expect(sentBytes()).toBeLessThan(2 * MAX_BODY_BYTES);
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

  it.each(["POST", "PATCH", "PUT", "DELETE"])("blocks a cookie-authenticated %s from another origin", async (method) => {
    vi.mocked(getSessionUser).mockResolvedValue(member);
    const run = vi.fn(async () => json({}));
    const send = (origin: string) =>
      handler({}, run)(new Request("http://localhost:3000/api/v1/x", { method, headers: { origin } }), ctx());

    expect((await send("https://evil.example")).status).toBe(403);
    expect(run).not.toHaveBeenCalled();

    expect((await send("http://localhost:3000")).status).toBe(200);
    expect(run).toHaveBeenCalledOnce();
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
