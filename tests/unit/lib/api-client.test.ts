import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClientError, api, errorMessage, setPageUser } from "@/lib/api-client";

const reply = (response: Response) => vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));

async function failure(): Promise<ApiClientError> {
  const err = await api("/things").catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ApiClientError);
  return err as ApiClientError;
}

afterEach(() => vi.unstubAllGlobals());

describe("api", () => {
  it("sends a GET with the session cookie and no body", async () => {
    reply(Response.json({}));
    await api("/things");
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/v1/things", {
      method: "GET",
      headers: {},
      body: undefined,
      credentials: "same-origin",
    });
  });

  it("sends a change as JSON with the session cookie", async () => {
    reply(Response.json({}));
    await api("/things/1", { method: "PATCH", body: { name: null } });
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/v1/things/1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: '{"name":null}',
      credentials: "same-origin",
    });
  });

  it("says whose page it is once that is known", async () => {
    reply(Response.json({}));
    setPageUser("u1");
    await api("/things");
    setPageUser("");
    expect(fetch).toHaveBeenCalledWith("/api/v1/things", expect.objectContaining({ headers: { "x-page-user": "u1" } }));
  });

  it("returns the parsed body", async () => {
    reply(Response.json({ id: 1 }));
    await expect(api("/things")).resolves.toEqual({ id: 1 });
  });

  it("returns undefined for a 204", async () => {
    reply(new Response(null, { status: 204 }));
    await expect(api("/things/1", { method: "DELETE" })).resolves.toBeUndefined();
  });

  it("throws the server's code, message and details", async () => {
    reply(Response.json({ error: { code: "CONFLICT", message: "Taken", details: { a: 1 } } }, { status: 409 }));
    expect(await failure()).toMatchObject({ code: "CONFLICT", message: "Taken", details: { a: 1 } });
  });

  it("accepts an error body without details", async () => {
    reply(Response.json({ error: { code: "NOT_FOUND", message: "Gone" } }, { status: 404 }));
    expect(await failure()).toMatchObject({ code: "NOT_FOUND", details: {} });
  });

  it("throws ApiClientError for a proxy's HTML 502", async () => {
    reply(new Response("<html>Bad Gateway</html>", { status: 502 }));
    const err = await failure();
    expect(err.code).toBe("INTERNAL");
    expect(errorMessage(err)).toBe("Something went wrong. Try again.");
  });

  it("throws ApiClientError for an HTML 200", async () => {
    reply(new Response("<html>Sign in to the Wi-Fi</html>"));
    expect((await failure()).code).toBe("INTERNAL");
  });

  it("throws ApiClientError when the connection is lost", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const err = await failure();
    expect(err.code).toBe("INTERNAL");
    expect(errorMessage(err)).toBe("Something went wrong. Try again.");
  });
});

describe("errorMessage", () => {
  it("prefers the first field message", () => {
    const err = new ApiClientError("VALIDATION_FAILED", "Some fields are invalid", {
      issues: [{ path: "name", message: "Enter a name" }],
    });
    expect(errorMessage(err)).toBe("Enter a name");
  });

  it("hides the wording of a server fault", () => {
    expect(errorMessage(new ApiClientError("INTERNAL", "Something went wrong", {}))).toBe(
      "Something went wrong. Try again.",
    );
  });
});
