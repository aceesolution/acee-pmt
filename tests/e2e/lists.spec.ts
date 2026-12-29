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

/** Someone else changes a list: the page does not show it yet. */
async function changeList(page: Page, name: string, data: object) {
  const { columns } = await (await page.request.get(`/api/v1${new URL(page.url()).pathname}`)).json();
  const { id } = columns.find((column: { name: string }) => column.name === name);
  expect((await page.request.patch(`/api/v1/columns/${id}`, { data })).ok()).toBe(true);
}

/** A new board of a new team lead, with the settings of one of its lists open. */
async function openSettings(page: Page, list: string, cards = 0) {
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());
  if (cards > 0) await addCards(page, list, cards);
  await hydrated(settingsOf(page, list));
  await settingsOf(page, list).click();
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

test("settings of a list that someone just archived, or on a closed board, say why they failed", async ({ page }) => {
  await openSettings(page, "Review");
  const board = `/api/v1${new URL(page.url()).pathname}`;
  await changeList(page, "Review", { archived: true });
  await page.getByRole("button", { name: "Make this the Done list" }).click();
  await expect(listNames(page)).toHaveText(["To Do", "In Progress", "Done"]);
  await expect(formError(page)).toContainText("archived");
  await expect(page.locator(":focus")).toContainText("archived");

  await settingsOf(page, "To Do").click();
  await expect(formError(page)).toHaveCount(0);
  await page.getByLabel("List name").fill("Next");
  expect((await page.request.patch(board, { data: { closed: true } })).ok()).toBe(true);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByLabel("List name")).toHaveCount(0);
  await expect(formError(page)).toContainText("This board is closed");
  await expect(page.locator(":focus")).toContainText("This board is closed");
});

test("making a list the Done list keeps what was typed when saving it fails", async ({ page }) => {
  await openSettings(page, "Review");
  const name = page.getByLabel("List name");
  await name.fill("Shipped");

  await page.route("**/api/v1/columns/*/make-done", (route) => route.abort());
  await page.getByRole("button", { name: "Make this the Done list" }).click();
  await expect(formError(page)).toBeVisible();
  await page.reload();
  await expect(listNames(page)).toHaveText(["To Do", "In Progress", "Review", "Done"]);
  await page.unroute("**/api/v1/columns/*/make-done");

  // Only the Done list changes. The new name is still unsaved, and the form stays to show that.
  await hydrated(settingsOf(page, "Review"));
  await settingsOf(page, "Review").click();
  await name.fill("Shipped");
  await page.getByRole("button", { name: "Make this the Done list" }).press("Enter");
  await expect(region(page, "Review").getByText("Done list", { exact: true })).toBeVisible();
  await expect(name).toHaveValue("Shipped");
  await expect(name).toBeFocused();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(listNames(page)).toHaveText(["To Do", "In Progress", "Shipped", "Done"]);
});

test("a list does not collapse while its settings are open", async ({ page }) => {
  await openSettings(page, "Review");
  await page.getByLabel("List name").fill("Checking");
  const toggle = page.getByRole("button", { name: "Cards in Review" });
  await expect(toggle).toHaveAttribute("aria-disabled", "true");
  await toggle.click({ force: true });
  // Opening another list's settings would throw it away too.
  await expect(settingsOf(page, "To Do")).toHaveAttribute("aria-disabled", "true");
  await settingsOf(page, "To Do").click({ force: true });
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
  await openSettings(page, "Review", 1);
  await page.getByRole("button", { name: "Archive list" }).click();
  await expect(formError(page)).toContainText("still has cards");
  await page.getByRole("button", { name: "Board settings" }).click();
  await page.getByRole("button", { name: "Close board" }).click();
  await expect(page.getByLabel("Card limit")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reopen board" })).toBeFocused();
  // It was about the settings that are gone now, not about closing the board.
  await expect(formError(page)).toHaveCount(0);
});

for (const focused of ["Star this board", "Lists", "List name"]) 
  test(`saving a list that someone just archived says where it went, from ${focused}`, async ({ page }) => {
  await openSettings(page, "Review");
  await page.getByLabel("List name").fill("Checking");
  await changeList(page, "Review", { archived: true });
  // On a phone the reason is off the screen at first. Safari focuses the lists, not the clicked button.
  await page.setViewportSize({ width: 375, height: 667 });
  await page.route("**/api/v1/columns/*", async (route) => {
    // Another change shows that the list is gone before this one is answered.
    await page.getByRole("button", { name: "Star" }).click();
    await expect(listNames(page)).toHaveText(["To Do", "In Progress", "Done"]);
    const lists = page.getByRole("group", { name: "Lists" });
    if (focused === "Lists") await lists.focus();
    if (focused === "List name") await page.getByRole("button", { name: "Add a list" }).click();
    await lists.evaluate((strip) => strip.scrollTo({ left: strip.scrollWidth, behavior: "instant" }));
    await route.continue();
  });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(listNames(page)).toHaveText(["To Do", "In Progress", "Done"]);
  await expect(formError(page)).toHaveText("Your change was saved, but this list is archived now.");
  await expect(formError(page)).toBeInViewport();
  if (focused === "Lists") await expect(page.locator(":focus")).toContainText("archived");
});

test("archiving a list does not scroll away to the open form for a new one", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openSettings(page, "To Do");
  await page.getByRole("button", { name: "Add a list" }).click();
  await page.getByRole("button", { name: "Archive list" }).click();
  await expect(listNames(page)).toHaveText(["In Progress", "Review", "Done"]);
  await expect(region(page, "In Progress")).toBeInViewport({ ratio: 0.9 });
});

test("the old list name can be saved again after an answer got lost", async ({ page }) => {
  await openSettings(page, "Review");
  const name = page.getByLabel("List name");
  await page.route("**/api/v1/columns/*", async (route) => {
    await route.fetch();
    await route.abort();
  });
  await name.fill("Checking");
  await name.press("Enter");
  await expect(formError(page)).toContainText("may have been saved");
  await page.unroute("**/api/v1/columns/*");
  // The change was saved after all, and the board shows it.
  await expect(settingsOf(page, "Checking")).toBeVisible();
  // So it is not a change any more, and someone else's new name replaces it. Nor is a space at the end.
  await changeList(page, "Checking", { name: "QA" });
  await page.getByRole("button", { name: "Star" }).click();
  await expect(name).toHaveValue("QA");
  await name.fill("QA ");
  await changeList(page, "QA", { name: "Testing" });
  await page.getByRole("button", { name: "Star" }).click();
  await expect(name).toHaveValue("Testing");

  await name.fill("Review");
  await name.press("Enter");
  await expect(settingsOf(page, "Review")).toBeFocused();
  await expect(listNames(page)).toHaveText(["To Do", "In Progress", "Review", "Done"]);
});

test("closing the settings of a list that another tab collapsed keeps the focus on the list", async ({ page }) => {
  await openSettings(page, "Review");
  const other = await page.context().newPage();
  await other.goto(page.url());
  const collapse = other.getByRole("button", { name: "Cards in Review" });
  await hydrated(collapse);
  await collapse.click();
  await expect(collapse).toHaveAttribute("aria-expanded", "false");
  await other.close();

  await page.getByLabel("List name").press("Escape");
  await expect(settingsOf(page, "Review")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cards in Review" })).toBeFocused();
});

test("Escape that only cancels a suggestion while typing keeps list settings open", async ({ page }) => {
  await openSettings(page, "Review");
  const name = page.getByLabel("List name");
  await name.fill("Checking");
  await name.dispatchEvent("keydown", { key: "Escape", keyCode: 229 });
  await expect(name).toHaveValue("Checking");
  await name.press("Escape");
  await expect(name).toHaveCount(0);
});

test("while list settings are being saved they are locked, and another form can be used", async ({ page }) => {
  await openSettings(page, "Review");
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/v1/columns/*", async (route) => {
    await held;
    await route.continue();
  });
  await page.getByLabel("Card limit").fill("5");
  await page.getByLabel("Card limit").press("Enter");
  await expect(page.getByLabel("List name")).not.toBeEditable();
  await expect(page.getByLabel("Card limit")).not.toBeEditable();
  await page.getByRole("button", { name: "Add a list" }).click();
  const name = page.getByRole("form", { name: "Add a list" }).getByLabel("List name");
  await name.fill("Testing");
  answer();
  await expect(region(page, "Review").getByText("0 / 5")).toBeVisible();
  await expect(page.getByLabel("Card limit")).toHaveCount(0);
  await expect(name).toBeFocused();
});

test("a name that was refused and put back does not undo someone else's new name", async ({ page }) => {
  await openSettings(page, "Review", 1);
  const name = page.getByLabel("List name");
  await name.fill("Checking");
  await page.getByRole("button", { name: "Archive list" }).click();
  await expect(formError(page)).toContainText("still has cards");

  await changeList(page, "Review", { name: "QA" });
  await name.fill("Review");
  await page.getByLabel("Card limit").fill("5");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(region(page, "QA").getByText("1 / 5")).toBeVisible();
});

test("open list settings follow someone else's change to a field that was not touched", async ({ page }) => {
  await openSettings(page, "To Do");
  await page.getByLabel("List name").fill("Next");
  await changeList(page, "To Do", { wipLimit: 7 });
  await page.getByRole("button", { name: "Make this the Done list" }).click();
  await expect(page.getByLabel("Card limit")).toHaveValue("7");
  await expect(page.getByLabel("List name")).toHaveValue("Next");
  // Another way to write the same number is not a change, whether the page shows the new one yet or not.
  await page.getByLabel("Card limit").fill("07");
  await changeList(page, "To Do", { wipLimit: 8 });
  await page.getByRole("button", { name: "Star" }).click();
  await expect(page.getByLabel("Card limit")).toHaveValue("8");
  await page.getByLabel("Card limit").fill("08");
  await changeList(page, "To Do", { wipLimit: 9 });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(region(page, "Next").getByText("0 / 9")).toBeVisible();
  await settingsOf(page, "Next").click();
  await page.getByLabel("Card limit").fill("");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(region(page, "Next").getByText("0 / 9")).toHaveCount(0);
});

test("what was typed in list forms stays when the connection is down", async ({ page, context }) => {
  await openSettings(page, "Review");
  await page.getByLabel("Card limit").fill("5");
  await page.getByRole("button", { name: "Add a list" }).click();
  const add = page.getByRole("form", { name: "Add a list" });
  await add.getByLabel("List name").fill("Testing");
  await context.setOffline(true);
  await add.getByLabel("List name").press("Enter");
  await page.getByLabel("Card limit").press("Enter");
  await expect(formError(page)).toHaveCount(2);
  await context.setOffline(false);
  await page.getByLabel("Card limit").press("Enter");
  await expect(region(page, "Review").getByText("0 / 5")).toBeVisible();
  await expect(add.getByLabel("List name")).toHaveValue("Testing");
});
