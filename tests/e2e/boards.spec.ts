import { randomUUID } from "node:crypto";
import { type Page, expect, test } from "@playwright/test";
import { hydrated, logInAs, statusMessage } from "./pages";
import { createMember, newPerson } from "./users";

const uniqueName = () => newPerson().name.replace("Member", "Board");

/** Creates a board from the home page, and waits until it is open. */
async function createBoard(page: Page, name: string) {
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

test("a lead creates a board and sees four lists", async ({ page }) => {
  await logInAs(page, await createMember("team_lead"));
  const name = uniqueName();
  await createBoard(page, name);
  await expect(statusMessage(page, `Board ${name} created`)).toBeVisible();
  await expect(page).toHaveURL(/\/boards\/[0-9a-f-]{36}$/);
  await expect(page).toHaveTitle(`${name} · Team Board`);
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["To Do", "In Progress", "Review", "Done"]);

  await page.getByRole("link", { name: "Team Board" }).click();
  await page.getByRole("region", { name: "Your team" }).getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
});

test("closing the create form gives the focus back", async ({ page }) => {
  await logInAs(page, await createMember("team_lead"));
  const open = page.getByRole("button", { name: "Create board" });
  await hydrated(open);
  await open.click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(open).toBeFocused();
});

test("a long list scrolls by itself, not the page", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());
  const id = page.url().split("/").pop();
  const { columns } = await (await page.request.get(`/api/v1/boards/${id}`)).json();
  for (let n = 1; n <= 20; n++) {
    const res = await page.request.post(`/api/v1/columns/${columns[0].id}/cards`, { data: { title: `Card ${n}` } });
    expect(res.ok()).toBe(true);
  }
  await page.reload();

  const last = page.getByRole("region", { name: "To Do" }).getByText("Card 20", { exact: true });
  await expect(last).not.toBeInViewport();
  // Not every browser lets the keyboard reach a scrolling list by itself.
  const list = page.getByRole("list", { name: "To Do" });
  await expect(list).toHaveAttribute("tabindex", "0");
  await list.press("End");
  await expect(last).toBeInViewport();
  await list.press("Home");
  await expect(last).not.toBeInViewport();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  const overflow = await page.evaluate(() => {
    const { scrollHeight, clientHeight, scrollWidth, clientWidth } = document.documentElement;
    return { down: scrollHeight - clientHeight, across: scrollWidth - clientWidth, scrolled: window.scrollY };
  });
  expect(overflow).toEqual({ down: 0, across: 0, scrolled: 0 });
});

test("a member cannot create boards, and an unknown board says so", async ({ page }) => {
  await logInAs(page, await createMember());
  await expect(page.getByRole("button", { name: "Create board" })).toHaveCount(0);

  for (const id of [randomUUID(), "not-an-id"]) {
    await page.goto(`/boards/${id}`);
    await expect(page.getByRole("heading", { name: "Board not found" })).toBeVisible();
  }
  await page.getByRole("link", { name: "See all boards" }).click();
  await expect(page).toHaveURL(/\/$/);
});
