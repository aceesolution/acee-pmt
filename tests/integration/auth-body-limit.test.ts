import { describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/auth/[...all]/route";
import { getAuth } from "@/server/auth/auth";
import { MAX_BODY_BYTES } from "@/server/http/body";
import { authPost } from "./helpers/auth-http";
import { createUser } from "./helpers/users";

const URL = "http://localhost:3000/api/auth/sign-in/email?from=test";
const headers = { origin: "http://localhost:3000", "content-type": "application/json", "x-test": "kept" };

/** What Better Auth is given for this request. */
async function received(req: Request): Promise<Request> {
  const handle = vi.spyOn(getAuth(), "handler").mockResolvedValue(new Response(null));
  try {
    await POST(req);
    return handle.mock.calls[0][0];
  } finally {
    handle.mockRestore();
  }
}

describe("body size under /api/auth", () => {
  it.each(["/sign-in/email", "/request-password-reset", "/reset-password", "/sign-out", "/no-such-path"])(
    "refuses more than 64 KB on %s with 413 before Better Auth sees it",
    async (path) => {
      const handle = vi.spyOn(getAuth(), "handler");
      const res = await authPost(path, { email: "a".repeat(MAX_BODY_BYTES) });
      expect(res.status).toBe(413);
      expect(res.body).toEqual({
        error: { code: "PAYLOAD_TOO_LARGE", message: "The request body is over 64 KB", details: {} },
      });
      expect(handle).not.toHaveBeenCalled();
      handle.mockRestore();
    },
  );

  it("still signs in with a body just under the limit", async () => {
    const u = await createUser({ email: "a@x.com" });
    const padding = "x".repeat(MAX_BODY_BYTES - 200);
    const res = await authPost("/sign-in/email", { email: u.email, password: u.password, padding });
    expect(res.status).toBe(200);
  });

  it("passes on the method, URL, headers and body unchanged", async () => {
    const body = JSON.stringify({ email: "सीता@x.com" });
    const req = await received(new Request(URL, { method: "POST", headers, body }));
    expect(req.method).toBe("POST");
    expect(req.url).toBe(URL);
    expect(Object.fromEntries(req.headers)).toEqual(headers);
    expect(await req.text()).toBe(body);
  });

  it("does not turn a missing body into an empty one, or the other way round", async () => {
    expect((await received(new Request(URL, { method: "POST", headers }))).body).toBeNull();
    const empty = await received(new Request(URL, { method: "POST", headers, body: "" }));
    expect(empty.body).not.toBeNull();
    expect(await empty.text()).toBe("");
  });
});
