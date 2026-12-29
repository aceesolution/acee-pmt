import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSessionRenewal } from "@/lib/session-renewal";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const MINUTE = 60_000;
const ok = { error: null };

it("renews at most once every 5 minutes", async () => {
  const getSession = vi.fn().mockResolvedValue(ok);
  const renew = createSessionRenewal(getSession);
  await renew();
  vi.advanceTimersByTime(5 * MINUTE - 1);
  await renew();
  expect(getSession).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  await renew();
  expect(getSession).toHaveBeenCalledTimes(2);
});

it.each([
  { name: "an error answer", fail: () => Promise.resolve({ error: { status: 500 } }) },
  { name: "a lost connection", fail: () => Promise.reject(new TypeError("Failed to fetch")) },
])("tries again 30 seconds after $name, not sooner", async ({ fail }) => {
  const getSession = vi.fn().mockImplementationOnce(fail).mockResolvedValue(ok);
  const renew = createSessionRenewal(getSession);
  await renew();
  vi.advanceTimersByTime(30_000 - 1);
  await renew();
  expect(getSession).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  await renew();
  expect(getSession).toHaveBeenCalledTimes(2);
});

it("does not start a second request while one is running", async () => {
  const getSession = vi.fn(() => new Promise<typeof ok>(() => {}));
  const renew = createSessionRenewal(getSession);
  void renew();
  void renew();
  expect(getSession).toHaveBeenCalledTimes(1);
});
