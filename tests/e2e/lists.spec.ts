import { type Page, expect, test } from "@playwright/test";
import { createBoard, uniqueName } from "./board-steps";
import { formError, hydrated, logInAs } from "./pages";
import { createMember } from "./users";

const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const settingsOf = (page: Page, name: string) => page.getByRole("button", { name: `Settings for ${name}`, exact: true });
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

test("a lead adds, renames, marks as Done and archives a list", async ({ page }) => {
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

  await settingsOf(page, "Testing").click();
  const form = page.getByRole("form", { name: "Settings for Testing" });
  await expect(form.getByLabel("List name")).toBeFocused();
  await form.getByLabel("List name").fill("Shipped");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(settingsOf(page, "Shipped")).toBeFocused();

  await settingsOf(page, "Shipped").click();
  await page.getByRole("button", { name: "Make this the Done list" }).click();
  await expect(region(page, "Shipped").getByText("Done list")).toBeVisible();
  await expect(region(page, "Done").getByText("Done list")).toHaveCount(0);
  await expect(settingsOf(page, "Shipped")).toBeFocused();

  // The Done list says why it cannot be archived; the old one can be.
  await settingsOf(page, "Shipped").click();
  await expect(page.getByRole("button", { name: "Archive list" })).toHaveCount(0);
  await page.getByRole("button", { name: "Cancel" }).click();
  await settingsOf(page, "Done").click();
  await page.getByRole("button", { name: "Archive list" }).click();
  await expect(listNames(page)).toHaveText(["To Do", "In Progress", "Review", "Shipped"]);
  await expect(page.getByRole("group", { name: "Lists" })).toBeFocused();
});

test("a list over its limit says so, and a list with cards is not archived", async ({ page }) => {
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());
  await addCards(page, "To Do", 2);
  const list = region(page, "To Do");
  const settings = settingsOf(page, "To Do");
  const limit = list.getByLabel("Card limit");
  const warning = list.getByText("Over the limit of 1");

  await page.setViewportSize({ width: 375, height: 667 });
  await hydrated(settings);
  await settings.click();
  // The settings take the place of the cards, so that all of them fit on a phone.
  await expect(list.getByRole("button", { name: "Archive list" })).toBeInViewport({ ratio: 1 });
  await limit.fill("2");
  await list.getByRole("button", { name: "Save" }).click();
  await expect(list.getByText("2 / 2")).toBeVisible();
  await expect(list.getByText(/Over the limit/)).toHaveCount(0);

  await settings.click();
  await expect(limit).toHaveValue("2");
  // Not a whole number from 1: nothing is sent, and the limit stays.
  await limit.fill("0");
  await list.getByRole("button", { name: "Archive list" }).click();
  await expect(limit).toBeFocused();
  await limit.fill("1");
  await list.getByRole("button", { name: "Archive list" }).click();
  await expect(formError(page)).toContainText("still has cards");
  await list.getByRole("button", { name: "Save" }).click();
  await expect(warning).toBeVisible();

  await settings.click();
  await limit.fill("");
  await list.getByRole("button", { name: "Save" }).click();
  await expect(warning).toHaveCount(0);
});

test("a member can collapse a list, which is remembered, but not change it", async ({ page, browser }) => {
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
  await expect(page.getByRole("button", { name: /^Settings for/ })).toHaveCount(0);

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

test("settings of a list that someone just archived, or on a closed board, say why they failed", async ({ page }) => {
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());
  const board = `/api/v1${new URL(page.url()).pathname}`;
  const { columns } = await (await page.request.get(board)).json();
  const change = async (path: string, data: object) =>
    expect((await page.request.patch(path, { data })).ok()).toBe(true);

  await hydrated(settingsOf(page, "Review"));
  await settingsOf(page, "Review").click();
  const review = columns.find((column: { name: string }) => column.name === "Review");
  await change(`/api/v1/columns/${review.id}`, { archived: true });
  await page.getByRole("button", { name: "Make this the Done list" }).click();
  await expect(listNames(page)).toHaveText(["To Do", "In Progress", "Done"]);
  await expect(formError(page)).toContainText("archived");
  await expect(page.locator(":focus")).toContainText("archived");

  await settingsOf(page, "To Do").click();
  await expect(formError(page)).toHaveCount(0);
  await page.getByLabel("List name").fill("Next");
  await change(board, { closed: true });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByLabel("List name")).toHaveCount(0);
  await expect(formError(page)).toContainText("This board is closed");
  await expect(page.locator(":focus")).toContainText("This board is closed");
});

test("making a list the Done list keeps what was typed when saving it fails", async ({ page }) => {
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());
  await hydrated(settingsOf(page, "Review"));
  await settingsOf(page, "Review").click();
  const name = page.getByLabel("List name");
  await name.fill("Shipped");

  await page.route("**/api/v1/columns/*/make-done", (route) => route.abort());
  await page.getByRole("button", { name: "Make this the Done list" }).click();
  await expect(formError(page)).toBeVisible();
  await page.reload();
  await expect(listNames(page)).toHaveText(["To Do", "In Progress", "Review", "Done"]);
  await page.unroute("**/api/v1/columns/*/make-done");

  await hydrated(settingsOf(page, "Review"));
  await settingsOf(page, "Review").click();
  await name.fill("Shipped");
  await page.route("**/api/v1/columns/*", (route) => route.abort());
  await page.getByRole("button", { name: "Make this the Done list" }).click();
  await expect(formError(page)).toBeVisible();
  await expect(region(page, "Review").getByText("Done list", { exact: true })).toBeVisible();
  await expect(name).toHaveValue("Shipped");
  await page.unroute("**/api/v1/columns/*");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(listNames(page)).toHaveText(["To Do", "In Progress", "Shipped", "Done"]);
});

test("a list does not collapse while its settings are open", async ({ page }) => {
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());
  await hydrated(settingsOf(page, "Review"));
  await settingsOf(page, "Review").click();
  await page.getByLabel("List name").fill("Checking");
  const toggle = page.getByRole("button", { name: "Cards in Review" });
  await expect(toggle).toHaveAttribute("aria-disabled", "true");
  await toggle.click({ force: true });
  await expect(page.getByLabel("List name")).toHaveValue("Checking");
});

test("the reason a list change failed goes away when it is dismissed or the board reopens", async ({ page }) => {
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());
  const board = `/api/v1${new URL(page.url()).pathname}`;
  await hydrated(settingsOf(page, "Review"));

  for (const button of ["Dismiss", "Reopen board"]) {
    await settingsOf(page, "Review").click();
    await page.getByLabel("List name").fill("Checking");
    expect((await page.request.patch(board, { data: { closed: true } })).ok()).toBe(true);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(formError(page)).toContainText("This board is closed");
    await page.getByRole("button", { name: button }).click();
    await expect(formError(page)).toHaveCount(0);
    if (button === "Dismiss") {
      await expect(page.getByRole("group", { name: "Lists" })).toBeFocused();
      await page.getByRole("button", { name: "Reopen board" }).click();
    }
    await expect(settingsOf(page, "Review")).toBeVisible();
  }
});

test("closing the board while a list's settings are open leaves the focus on Reopen board", async ({ page }) => {
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());
  await hydrated(settingsOf(page, "Review"));
  await settingsOf(page, "Review").click();
  await page.getByRole("button", { name: "Board settings" }).click();
  await page.getByRole("button", { name: "Close board" }).click();
  await expect(page.getByLabel("Card limit")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reopen board" })).toBeFocused();
});

test("saving a list that someone just archived says where it went", async ({ page }) => {
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());
  const { columns } = await (await page.request.get(`/api/v1${new URL(page.url()).pathname}`)).json();
  const review = columns.find((column: { name: string }) => column.name === "Review");
  await hydrated(settingsOf(page, "Review"));
  await settingsOf(page, "Review").click();
  await page.getByLabel("List name").fill("Checking");
  expect((await page.request.patch(`/api/v1/columns/${review.id}`, { data: { archived: true } })).ok()).toBe(true);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(listNames(page)).toHaveText(["To Do", "In Progress", "Done"]);
  await expect(formError(page)).toContainText("archived");
  await expect(page.locator(":focus")).toContainText("archived");
});
