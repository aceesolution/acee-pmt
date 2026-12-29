import { expect } from "@playwright/test";
import { MAILPIT_URL } from "./env";

// Mailpit is shared with the developer's own mail, so nothing is ever deleted: every test uses
// addresses of its own.

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${MAILPIT_URL}${path}`);
  if (!res.ok) throw new Error(`Mailpit answered ${res.status} for ${path}`);
  return (await res.json()) as T;
}

/** Waits for an email to `to`, then returns the link matching `pattern` in the newest one. */
export async function waitForLink(to: string, pattern: RegExp): Promise<string> {
  let link: string | undefined;
  await expect
    .poll(
      async () => {
        const query = encodeURIComponent(`to:"${to}"`);
        const { messages } = await getJson<{ messages: { ID: string }[] }>(`/api/v1/search?query=${query}`);
        if (!messages.length) return false;
        const { Text } = await getJson<{ Text: string }>(`/api/v1/message/${messages[0].ID}`);
        link = Text.match(pattern)?.[0];
        return link !== undefined;
      },
      { message: `no email to ${to} with a link matching ${pattern}`, timeout: 30_000 },
    )
    .toBe(true);
  return link!;
}
