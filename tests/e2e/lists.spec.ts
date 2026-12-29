import { type Page, expect, test } from "@playwright/test";
import { createBoard, uniqueName } from "./board-steps";
import { formError, hydrated, logInAs } from "./pages";
import { createMember } from "./users";

const listNames = (page: Page) => page.getByRole("group", { name: "Lists" }).getByRole("heading", { level: 2 });

async function addCards(page: Page, list: string, count: number) {
  const { columns } = await (await page.request.get(`/api/v1${new URL(page.url()).pathname}`)).json();
  const { id } = columns.find((column: { name: string }) => column.name === list);
  for (let n = 1; n <= count; n++) {
    const response = await page.request.post(`/api/v1/columns/${id}/cards`, { data: { title: `Card ${n}` } });
    expect(response.ok()).toBe(true);
  }
  await page.reload();
}

test("a lead adds a list at the end", async ({ page }) => {
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());

  const add = page.getByRole("button", { name: "Add a list" });
  await add.click();
  const name = page.getByRole("form", { name: "Add a list" }).getByLabel("List name");
  await expect(name).toBeFocused();
  await name.fill("Testing");
  await name.press("Enter");
  await expect(listNames(page)).toHaveText(["To Do", "In Progress", "Review", "Done", "Testing"]);
  // Stays open for the next list.
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("");
  await name.press("Escape");
  await expect(add).toBeFocused();
});

test("a member can collapse a list, which is remembered, but not add one", async ({ page, browser }) => {
  const leadPage = await browser.newPage();
  await logInAs(leadPage, await createMember("team_lead"));
  await createBoard(leadPage, uniqueName());
  await addCards(leadPage, "To Do", 1);
  const url = leadPage.url();
  await leadPage.close();

  await logInAs(page, await createMember());
  await page.goto(url);
  const card = page.getByText("Card 1", { exact: true });
  const toggle = page.getByRole("button", { name: "Cards in To Do" });
  await expect(card).toBeVisible();
  await expect(page.getByRole("button", { name: "Add a list" })).toHaveCount(0);

  await hydrated(toggle);
  await toggle.click();
  await expect(card).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(card).toHaveCount(0);
  await toggle.click();
  await expect(card).toBeVisible();
});

test("adding a list to a board that someone just closed says why it failed", async ({ page }) => {
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());
  await page.getByRole("button", { name: "Add a list" }).click();
  const name = page.getByLabel("List name");
  await name.fill("Testing");
  const closed = await page.request.patch(`/api/v1${new URL(page.url()).pathname}`, { data: { closed: true } });
  expect(closed.ok()).toBe(true);

  await name.press("Enter");
  await expect(name).toHaveCount(0);
  await expect(formError(page)).toContainText("This board is closed");
  await expect(page.locator(":focus")).toContainText("This board is closed");
});

test("the next list name can be typed while the last one is saved", async ({ page }) => {
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/v1/boards/*/columns", async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole("button", { name: "Add a list" }).click();
  const name = page.getByLabel("List name");
  await name.fill("Testing");
  await name.press("Enter");
  await name.fill("Deployed");
  answer();
  await expect(listNames(page)).toHaveText(["To Do", "In Progress", "Review", "Done", "Testing"]);
  await expect(name).toHaveValue("Deployed");
});

test("a list collapses even when the browser blocks storage", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Blocked", "QuotaExceededError");
    };
  });
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());
  const toggle = page.getByRole("button", { name: "Cards in To Do" });
  await hydrated(toggle);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
});

test("Escape that only cancels a suggestion while typing keeps the new list's name", async ({ page }) => {
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());
  const add = page.getByRole("button", { name: "Add a list" });
  await hydrated(add);
  await add.click();
  const name = page.getByLabel("List name");
  await name.fill("Testing");
  await name.dispatchEvent("keydown", { key: "Escape", isComposing: true });
  await name.dispatchEvent("keydown", { key: "Escape", keyCode: 229 }); // Safari
  await expect(name).toHaveValue("Testing");
  await name.press("Escape");
  await expect(name).toHaveCount(0);
});

test("the reason a list was not added goes away when it is dismissed or the board reopens", async ({ page }) => {
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());
  const board = `/api/v1${new URL(page.url()).pathname}`;
  const add = page.getByRole("button", { name: "Add a list" });
  await hydrated(add);

  for (const button of ["Dismiss", "Reopen board"]) {
    await add.click();
    await page.getByLabel("List name").fill("Testing");
    expect((await page.request.patch(board, { data: { closed: true } })).ok()).toBe(true);
    await page.getByRole("button", { name: "Add list" }).click();
    await expect(formError(page)).toContainText("This board is closed");
    await page.getByRole("button", { name: button }).click();
    await expect(formError(page)).toHaveCount(0);
    if (button === "Dismiss") {
      await expect(page.getByRole("group", { name: "Lists" })).toBeFocused();
      await page.getByRole("button", { name: "Reopen board" }).click();
    }
    await expect(add).toBeVisible();
  }
});

test("a list that goes away does not scroll the board to the open form for a new one", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());
  const { columns } = await (await page.request.get(`/api/v1${new URL(page.url()).pathname}`)).json();
  await page.getByRole("button", { name: "Add a list" }).click();
  await expect(page.getByLabel("List name")).toBeInViewport();
  await page.getByRole("group", { name: "Lists" }).evaluate((strip) => strip.scrollTo({ left: 0, behavior: "instant" }));

  // Someone else archives a list, and another change shows that.
  expect((await page.request.patch(`/api/v1/columns/${columns[0].id}`, { data: { archived: true } })).ok()).toBe(true);
  await page.getByRole("button", { name: "Star" }).click();
  await expect(listNames(page)).toHaveText(["In Progress", "Review", "Done"]);
  await expect(page.getByRole("region", { name: "In Progress" })).toBeInViewport({ ratio: 0.9 });
});

test("a list that was added without an answer shows on the board", async ({ page, context }) => {
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());
  const add = page.getByRole("button", { name: "Add a list" });
  await hydrated(add);
  await add.click();
  const name = page.getByLabel("List name");
  await name.fill("Testing");
  // Without a connection there is nothing to show, and the name stays.
  await context.setOffline(true);
  await name.press("Enter");
  await expect(formError(page)).toContainText("Something went wrong");
  await context.setOffline(false);
  await expect(name).toHaveValue("Testing");

  await page.route("**/api/v1/boards/*/columns", async (route) => {
    await route.fetch();
    await route.abort();
  });
  await name.press("Enter");
  await expect(formError(page)).toContainText("may have been saved");
  await expect(listNames(page)).toHaveText(["To Do", "In Progress", "Review", "Done", "Testing"]);
});
