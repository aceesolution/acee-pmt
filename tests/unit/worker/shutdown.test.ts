import { afterEach, describe, expect, it, vi } from "vitest";
import { createShutdown } from "@/worker/shutdown";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createShutdown", () => {
  it("stops once, and a second call does not exit before the first stop finishes", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    let finish: () => void = () => {};
    const stop = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const exit = vi.fn();
    const shutdown = createShutdown(stop, exit);

    const first = shutdown();
    await shutdown();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(exit).not.toHaveBeenCalled();

    finish();
    await first;
    expect(exit.mock.calls).toEqual([[0]]);
  });

  it("logs a failed stop and exits 1", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const exit = vi.fn();
    const failure = Object.assign(new Error("connection lost"), { code: "57P01", detail: "private" });

    await createShutdown(() => Promise.reject(failure), exit)();

    expect(error).toHaveBeenCalledWith("worker stop failed", { message: "connection lost", code: "57P01", stack: failure.stack });
    expect(exit.mock.calls).toEqual([[1]]);
  });
});
