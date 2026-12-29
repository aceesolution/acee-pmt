import { randomUUID } from "node:crypto";
import { type Page, expect, test } from "@playwright/test";
import { formError, hydrated, logInAs, statusMessage } from "./pages";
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

test("a lead renames, recolours, closes and reopens a board", async ({ page }) => {
  await logInAs(page, await createMember("team_lead"));
  const [name, newName] = [uniqueName(), uniqueName()];
  await createBoard(page, name);
  const settings = page.getByRole("button", { name: "Board settings" });
  const form = page.getByRole("form", { name: "Board settings" });

  await settings.click();
  await expect(form.getByLabel("Board name")).toBeFocused();
  await form.getByLabel("Board name").fill(newName);
  await form.getByRole("radio", { name: "Purple" }).check();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { level: 1, name: newName })).toBeVisible();
  await expect(settings).toBeFocused();
  await settings.click();
  await expect(form.getByRole("radio", { name: "Purple" })).toBeChecked();

  await form.getByRole("button", { name: "Close board" }).click();
  const reopen = page.getByRole("button", { name: "Reopen board" });
  await expect(reopen).toBeFocused();
  await expect(page.getByText("This board is closed")).toBeVisible();
  await expect(settings).toHaveCount(0);
  await expect(form).toHaveCount(0);

  await page.getByRole("link", { name: "Team Board" }).click();
  await expect(page.getByRole("region", { name: "Your team" }).getByRole("link", { name: newName })).toHaveCount(0);
  await page.getByRole("region", { name: "Closed boards" }).getByRole("link", { name: newName }).click();
  await reopen.click();
  await expect(settings).toBeFocused();
  await expect(page.getByText("This board is closed")).toHaveCount(0);
});

test("a member can star a board, but not change it", async ({ page, browser }) => {
  const name = uniqueName();
  const leadPage = await browser.newPage();
  await logInAs(leadPage, await createMember("team_lead"));
  await createBoard(leadPage, name);
  const url = leadPage.url();
  await leadPage.close();

  await logInAs(page, await createMember());
  await page.goto(url);
  const star = page.getByRole("button", { name: "Star this board" });
  await hydrated(star);
  await star.click();
  await expect(star).toHaveAttribute("aria-pressed", "true");
  await expect(statusMessage(page, `${name} starred`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Board settings" })).toHaveCount(0);

  await page.getByRole("link", { name: "Team Board" }).click();
  await page.getByRole("region", { name: "Starred" }).getByRole("link", { name }).click();
  await star.click();
  await expect(star).toHaveAttribute("aria-pressed", "false");
});

test("board settings keep up with changes someone else makes", async ({ page }) => {
  await logInAs(page, await createMember("team_lead"));
  const [name, theirName, lastName] = [uniqueName(), uniqueName(), uniqueName()];
  await createBoard(page, name);
  // Changes the board without this page knowing, like another person would.
  const changeElsewhere = async (data: object) => {
    const response = await page.request.patch(`/api/v1${new URL(page.url()).pathname}`, { data });
    expect(response.status()).toBe(200);
  };
  const settings = page.getByRole("button", { name: "Board settings" });
  const form = page.getByRole("form", { name: "Board settings" });
  const heading = page.getByRole("heading", { level: 1 });
  const reopen = page.getByRole("button", { name: "Reopen board" });

  // Saving only a colour keeps a name that changed while the form was open.
  await settings.click();
  await changeElsewhere({ name: theirName });
  await page.getByRole("button", { name: "Star this board" }).click();
  await expect(heading).toHaveText(theirName);
  await form.getByRole("radio", { name: "Purple" }).check();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(settings).toBeFocused();
  await expect(heading).toHaveText(theirName);

  // A save that is refused because the board was closed shows that it is closed.
  await settings.click();
  await changeElsewhere({ closed: true });
  await form.getByLabel("Board name").fill(name);
  await form.getByRole("button", { name: "Save" }).click();
  await expect(reopen).toBeFocused();
  await expect(form).toHaveCount(0);
  await expect(formError(page)).toContainText("closed");
  await reopen.click();
  await expect(settings).toBeFocused();
  await expect(form).toHaveCount(0);

  // Closing the board keeps what was typed.
  await settings.click();
  await form.getByLabel("Board name").fill(lastName);
  await form.getByRole("button", { name: "Close board" }).click();
  await expect(reopen).toBeFocused();
  await expect(heading).toHaveText(lastName);
});
