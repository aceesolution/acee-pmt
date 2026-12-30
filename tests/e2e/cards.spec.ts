import { type Page, expect, test } from "@playwright/test";
import { createBoard, uniqueName } from "./board-steps";
import { formError, hydrated, logInAs } from "./pages";
import { createMember } from "./users";

const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const addTo = (page: Page, list: string) => page.getByRole("button", { name: `Add a card to ${list}`, exact: true });
const titleIn = (page: Page, list: string) =>
  page.getByRole("form", { name: `Add a card to ${list}`, exact: true }).getByLabel("Card title");

/** A new board of a new team lead, open in `page`. */
async function newBoard(page: Page) {
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());
  await hydrated(addTo(page, "To Do"));
}

test("cards are added one after another at the end of a list", async ({ page }) => {
  await newBoard(page);
  await addTo(page, "To Do").click();
  const title = titleIn(page, "To Do");
  await expect(title).toBeFocused();
  for (const name of ["First", "Second"]) {
    await title.fill(name);
    await title.press("Enter");
    await expect(region(page, "To Do").getByRole("listitem").last()).toHaveText(name);
    // Stays open for the next card.
    await expect(title).toHaveValue("");
    await expect(title).toBeFocused();
  }
  await expect(region(page, "To Do").getByRole("listitem")).toHaveText(["First", "Second"]);
  await title.press("Escape");
  await expect(addTo(page, "To Do")).toBeFocused();
});

test("the front desk can add a card to any board", async ({ page, browser }) => {
  await newBoard(page);
  const frontDesk = await browser.newPage();
  await logInAs(frontDesk, await createMember("front_desk"));
  await frontDesk.goto(page.url());
  await hydrated(addTo(frontDesk, "Review"));
  await addTo(frontDesk, "Review").click();
  await titleIn(frontDesk, "Review").fill("Client cannot log in");
  await titleIn(frontDesk, "Review").press("Enter");
  await expect(region(frontDesk, "Review").getByRole("listitem")).toHaveText(["Client cannot log in"]);
});

test("a lost answer keeps the title and shows whether the card was saved", async ({ page }) => {
  await newBoard(page);
  await addTo(page, "To Do").click();
  await page.route("**/api/v1/columns/*/cards", async (route) => {
    await route.fetch();
    await route.abort();
  });
  const title = titleIn(page, "To Do");
  await title.fill("Only once");
  await title.press("Enter");
  await expect(region(page, "To Do").getByRole("alert")).toContainText("may have been saved");
  await expect(region(page, "To Do").getByRole("listitem")).toHaveText(["Only once"]);
  await expect(title).toHaveValue("Only once");
});

test("the warning about lost answers stays until a card is added, and the board catches up", async ({ page }) => {
  await newBoard(page);
  const toDo = region(page, "To Do");
  const title = titleIn(page, "To Do");
  const send = async (text: string) => {
    await title.fill(text);
    await expect(toDo.locator("[type=submit]")).toHaveAttribute("aria-disabled", "false");
    await title.press("Enter");
  };
  const cards = "**/api/v1/columns/*/cards";
  const boardData = /\/api\/v1\/boards\/[^/]+$/;
  await page.route(cards, async (route) => {
    await route.fetch();
    await route.abort();
  });
  await page.route(boardData, (route) => route.abort());
  await addTo(page, "To Do").click();
  await send("Buy milk");
  await expect(toDo.getByRole("alert")).toHaveText(/^“Buy milk” may have been saved, but the board cannot be reached/);
  await send("Call Bob");
  await expect(toDo.getByRole("alert")).toHaveText(/^“Buy milk”, “Call Bob” may have been saved, but/);
  await expect(toDo.getByRole("listitem")).toHaveCount(0);

  await page.unroute(boardData);
  const check = "“Buy milk”, “Call Bob” may have been saved. Check the board before you try again.";
  await expect(toDo.getByRole("alert")).toHaveText(check, { timeout: 15_000 });
  await expect(toDo.getByRole("listitem")).toHaveText(["Buy milk", "Call Bob"]);

  // A refusal says nothing about the earlier tries.
  await page.unroute(cards);
  await send("   ");
  await expect(toDo.getByRole("alert")).toHaveText(`${check} Enter a title`);
  await send("Something else");
  await expect(toDo.getByRole("listitem")).toHaveCount(3);
  await expect(toDo.getByRole("alert")).toHaveCount(0);
});

test("an answer lost again while the board is being loaded again is told, and the board still catches up", async ({ page }) => {
  await newBoard(page);
  const alert = region(page, "To Do").getByRole("alert");
  const title = titleIn(page, "To Do");
  const boardData = /\/api\/v1\/boards\/[^/]+$/;
  let answer = Promise.withResolvers<void>();
  answer.resolve();
  await page.route("**/api/v1/columns/*/cards", async (route) => {
    await route.fetch();
    await answer.promise;
    await route.abort();
  });
  await page.route(boardData, (route) => route.abort());
  await addTo(page, "To Do").click();
  await title.fill("Buy milk");
  await title.press("Enter");
  await expect(alert).toContainText("cannot be reached now");

  const load = Promise.withResolvers<void>();
  await page.route(/_rsc=/, async (route) => {
    await load.promise;
    await route.continue();
  });
  const loading = page.waitForRequest(/_rsc=/);
  await page.unroute(boardData);
  await loading;
  await page.route(boardData, (route) => route.abort());
  answer = Promise.withResolvers<void>();
  await title.press("Enter");
  // Gone and back, or nobody would notice that it happened twice.
  await expect(alert).toHaveCount(0);
  answer.resolve();
  await expect(alert).toContainText("cannot be reached now");
  load.resolve();
  await page.unroute(boardData);
  await expect(alert).toContainText("Check the board", { timeout: 15_000 });
  await expect(region(page, "To Do").getByRole("listitem")).toHaveText(["Buy milk", "Buy milk"]);
});

test("a list that goes away after a lost answer says so too, and a long title stays in the box", async ({ page }) => {
  await newBoard(page);
  const long = `https://example.test/${"x".repeat(120)}`;
  await page.route("**/api/v1/columns/*/cards", (route) => route.abort());
  await addTo(page, "To Do").click();
  await titleIn(page, "To Do").fill(long);
  await titleIn(page, "To Do").press("Enter");
  const alert = region(page, "To Do").getByRole("alert");
  await expect(alert).toContainText("may have been saved");
  expect(await alert.evaluate((box) => box.scrollWidth - box.clientWidth)).toBe(0);

  const board = `/api/v1${new URL(page.url()).pathname}`;
  expect((await page.request.patch(board, { data: { closed: true } })).ok()).toBe(true);
  await titleIn(page, "To Do").fill("");
  await page.getByRole("button", { name: "Star this board" }).click();
  await expect(formError(page)).toHaveText(/may have been saved.*You can no longer add cards to To Do/);
});

test("a closed board has no way to add a card", async ({ page }) => {
  await newBoard(page);
  const response = await page.request.patch(`/api/v1${new URL(page.url()).pathname}`, { data: { closed: true } });
  expect(response.ok()).toBe(true);
  await page.reload();
  await expect(page.getByText("This board is closed")).toBeVisible();
  await expect(addTo(page, "To Do")).toHaveCount(0);
});

test("a refused title stays in the form, with what is wrong with it", async ({ page }) => {
  await newBoard(page);
  await addTo(page, "To Do").click();
  const title = titleIn(page, "To Do");
  await title.fill("   ");
  await title.press("Enter");
  await expect(region(page, "To Do").getByRole("alert")).toHaveText("Enter a title");
  await title.fill("x".repeat(201));
  await title.press("Enter");
  await expect(region(page, "To Do").getByRole("alert")).toContainText("200 characters or fewer");
  await expect(title).toHaveValue("x".repeat(201));
});

test("a new card is scrolled into view, and a typed title survives collapsing the list", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await newBoard(page);
  const { columns } = await (await page.request.get(`/api/v1${new URL(page.url()).pathname}`)).json();
  for (let n = 1; n <= 40; n++) {
    const data = { title: `Card ${n}` };
    expect((await page.request.post(`/api/v1/columns/${columns[0].id}/cards`, { data })).ok()).toBe(true);
  }
  await page.reload();
  await hydrated(addTo(page, "To Do"));
  // The cards give up the space, not the button or the form.
  await expect(addTo(page, "To Do")).toBeInViewport({ ratio: 0.95 });
  await addTo(page, "To Do").click();
  const title = titleIn(page, "To Do");
  await expect(title).toBeInViewport({ ratio: 0.95 });
  await expect(page.getByRole("button", { name: "Cancel" })).toBeInViewport({ ratio: 0.95 });
  await title.fill("Newest");
  await title.press("Enter");
  await expect(region(page, "To Do").getByText("Newest")).toBeInViewport({ ratio: 0.9 });
  await expect(title).toBeInViewport();

  await title.fill("Half typed");
  const collapse = page.getByRole("button", { name: "Cards in To Do" });
  await collapse.click();
  await expect(title).toBeHidden();
  await collapse.click();
  await expect(title).toHaveValue("Half typed");
});

test("adding a card to a list that someone just archived says why it failed", async ({ page }) => {
  await newBoard(page);
  await addTo(page, "Review").click();
  const { columns } = await (await page.request.get(`/api/v1${new URL(page.url()).pathname}`)).json();
  const { id } = columns.find((column: { name: string }) => column.name === "Review");
  expect((await page.request.patch(`/api/v1/columns/${id}`, { data: { archived: true } })).ok()).toBe(true);
  await titleIn(page, "Review").fill("Too late");
  await titleIn(page, "Review").press("Enter");
  await expect(region(page, "Review")).toHaveCount(0);
  await expect(formError(page)).toContainText("archived");
  await expect(formError(page)).toBeInViewport();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(formError(page)).toHaveCount(0);
});

test("a list cannot be collapsed while its card is being sent, so a failure is seen", async ({ page }) => {
  await newBoard(page);
  await addTo(page, "To Do").click();
  let fail = () => {};
  const held = new Promise<void>((resolve) => (fail = resolve));
  await page.route("**/api/v1/columns/*/cards", async (route) => {
    await held;
    await route.abort();
  });
  await titleIn(page, "To Do").fill("Not saved");
  await titleIn(page, "To Do").press("Enter");
  const collapse = page.getByRole("button", { name: "Cards in To Do" });
  await expect(collapse).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: "Settings for To Do" })).toHaveAttribute("aria-disabled", "true");
  await collapse.click({ force: true });
  // What is collapsed in another tab does not hide what someone is typing here.
  const otherTab = await page.context().newPage();
  await otherTab.goto(page.url());
  await hydrated(addTo(otherTab, "To Do"));
  await otherTab.getByRole("button", { name: "Cards in To Do" }).click();
  await expect(addTo(otherTab, "To Do")).toBeHidden();
  fail();
  await expect(region(page, "To Do").getByRole("alert")).toBeVisible();
  await expect(titleIn(page, "To Do")).toHaveValue("Not saved");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(addTo(page, "To Do")).toBeFocused();
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
});

test("adding a card to one list keeps the warning of another", async ({ page }) => {
  await newBoard(page);
  await addTo(page, "To Do").click();
  await page.route("**/api/v1/columns/*/cards", (route) => route.abort(), { times: 1 });
  await titleIn(page, "To Do").fill("Maybe saved");
  await titleIn(page, "To Do").press("Enter");
  await expect(region(page, "To Do").getByRole("alert")).toContainText("may have been saved");
  await addTo(page, "Review").click();
  const submit = region(page, "Review").getByRole("button", { name: "Add card", exact: true });
  await expect(submit).toHaveAttribute("aria-disabled", "false");
  await titleIn(page, "Review").fill("Another");
  await titleIn(page, "Review").press("Enter");
  await expect(region(page, "Review").getByRole("listitem")).toHaveText(["Another"]);
  await expect(region(page, "To Do").getByRole("alert")).toContainText("may have been saved");
});

test("a title typed in a list that goes away is shown, and gets the focus", async ({ page }) => {
  await newBoard(page);
  const { columns } = await (await page.request.get(`/api/v1${new URL(page.url()).pathname}`)).json();
  const { id } = columns.find((column: { name: string }) => column.name === "Review");
  await addTo(page, "Review").click();
  // Refused for another reason first, which must not be given as the reason later.
  await titleIn(page, "Review").fill("x".repeat(201));
  await titleIn(page, "Review").press("Enter");
  await expect(region(page, "Review").getByRole("alert")).toContainText("200 characters");
  let send = () => {};
  const held = new Promise<void>((resolve) => (send = resolve));
  await page.route("**/api/v1/columns/*/cards", async (route) => {
    await held;
    await route.continue();
  });
  await addTo(page, "To Do").click();
  await titleIn(page, "To Do").fill("Refreshes the page");
  await titleIn(page, "To Do").press("Enter");
  await titleIn(page, "Review").fill("A long title");
  expect((await page.request.patch(`/api/v1/columns/${id}`, { data: { archived: true } })).ok()).toBe(true);
  send();
  await expect(region(page, "Review")).toHaveCount(0);
  await expect(formError(page)).toHaveText("You can no longer add cards to Review.");
  await expect(page.getByText("Card title: A long title")).toBeInViewport();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Dismiss" })).toBeFocused();
});

test("a card refused by a closed board can be sent once the board is open again", async ({ page }) => {
  await newBoard(page);
  const board = `/api/v1${new URL(page.url()).pathname}`;
  const star = page.getByRole("button", { name: "Star this board" });
  await addTo(page, "To Do").click();
  await titleIn(page, "To Do").fill("Later");
  expect((await page.request.patch(board, { data: { closed: true } })).ok()).toBe(true);
  await titleIn(page, "To Do").press("Enter");
  await expect(formError(page)).toBeVisible();
  await expect(page.getByText("Card title: Later")).toBeVisible();
  expect((await page.request.patch(board, { data: { closed: false } })).ok()).toBe(true);
  await star.click();
  await expect(titleIn(page, "To Do")).toHaveValue("Later");
  await expect(formError(page)).toHaveCount(0);
  await expect(star).toBeFocused();
  await titleIn(page, "To Do").press("Enter");
  await expect(region(page, "To Do").getByRole("listitem")).toHaveText(["Later"]);
});
