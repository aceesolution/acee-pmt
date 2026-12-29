import { type Page, expect } from "@playwright/test";
import { hydrated } from "./pages";
import { newPerson } from "./users";

export const uniqueName = () => newPerson().name.replace("Member", "Board");

/** Creates a board from the home page, and waits until it is open. */
export async function createBoard(page: Page, name: string) {
  const open = page.getByRole("button", { name: "Create board" });
  await hydrated(open);
  await open.click();
  const form = page.getByRole("form", { name: "Create board" });
  await expect(form.getByLabel("Board name")).toBeFocused();
  await form.getByLabel("Board name").fill(name);
  await form.getByRole("radio", { name: "Blue" }).check();
  await form.getByRole("button", { name: "Create board" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}
