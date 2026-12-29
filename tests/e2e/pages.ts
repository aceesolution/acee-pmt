import { randomInt } from "node:crypto";
import { type Locator, type Page, expect } from "@playwright/test";

/**
 * Waits until React has taken over the element. The pages are rendered on the server, so they can be
 * filled and clicked before that: a click then submits the form natively, or is lost.
 */
export async function hydrated(element: Locator): Promise<void> {
  await expect
    .poll(() => element.evaluate((node) => Object.keys(node).some((key) => key.startsWith("__reactProps"))))
    .toBe(true);
}

/**
 * Fills in the login page and sends it. Each time from another address, as Nginx would report it:
 * together the tests log in more often than the server allows from one.
 */
export async function logIn(page: Page, email: string, password: string): Promise<void> {
  const address = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": address });
  await page.goto("/login");
  const button = page.getByRole("button", { name: "Log in" });
  await hydrated(button);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await button.click();
}

export function welcome(page: Page, name: string): Locator {
  return page.getByRole("heading", { name: `Welcome, ${name}` });
}

/** Logs in and waits for the home page, so that the next step does not cut the sign-in short. */
export async function logInAs(page: Page, user: { email: string; password: string; name: string }): Promise<void> {
  await logIn(page, user.email, user.password);
  await expect(welcome(page, user.name)).toBeVisible();
}

/** The error of a form. Scoped to <main>: Next's route announcer is an alert too. */
export function formError(page: Page): Locator {
  return page.getByRole("main").getByRole("alert");
}

/** A success message. Filtered by its text: Next's dev indicator is sometimes a status region too. */
export function statusMessage(page: Page, text: string): Locator {
  return page.getByRole("status").filter({ hasText: text });
}
