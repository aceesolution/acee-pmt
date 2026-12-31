import { randomUUID } from "node:crypto";
import { type Page, expect, test } from "@playwright/test";
import { createBoard, uniqueName } from "./board-steps";
import { query } from "./db";
import { hydrated, logInAs } from "./pages";
import { createMember } from "./users";

const cardLink = (page: Page, title: string) => page.getByRole("listitem").getByRole("link", { name: title, exact: true });
const popUp = (page: Page) => page.getByRole("dialog");
const apiPath = (page: Page) => `/api/v1${new URL(page.url()).pathname}`;

/** A new board with one card in To Do, open in `page` for a new member of its team. */
async function boardWithCard(page: Page, title: string) {
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());
  const board = page.url();
  const { columns } = await (await page.request.get(apiPath(page))).json();
  const answer = await page.request.post(`/api/v1/columns/${columns[0].id}/cards`, { data: { title } });
  expect(answer.ok()).toBe(true);
  const { card } = await answer.json();
  await page.reload();
  await hydrated(cardLink(page, title));
  return { board, card, cardUrl: `${board}/cards/${card.id}` };
}

test("a card opens over its board, and closing it goes back to the same place", async ({ page }) => {
  const { board, cardUrl } = await boardWithCard(page, "Fix the login");
  const boardTitle = await page.title();
  await page.getByRole("button", { name: "Add a card to Review", exact: true }).click();
  const draft = page.getByRole("form", { name: "Add a card to Review" }).getByLabel("Card title");
  await draft.fill("Half typed");

  await cardLink(page, "Fix the login").click();
  await expect(popUp(page).getByRole("heading", { name: "Fix the login" })).toBeVisible();
  await expect(popUp(page)).toContainText("To Do");
  await expect(page).toHaveURL(cardUrl);
  await expect(page).toHaveTitle("Fix the login · Team Board");

  await page.keyboard.press("Escape");
  await expect(popUp(page)).toHaveCount(0);
  await expect(page).toHaveURL(board);
  await expect(page).toHaveTitle(boardTitle);
  await expect(cardLink(page, "Fix the login")).toBeFocused();
  await expect(draft).toHaveValue("Half typed");

  await page.goForward();
  await popUp(page).getByRole("button", { name: "Close" }).click();
  await expect(popUp(page)).toHaveCount(0);
  await expect(page).toHaveURL(board);
});

test("a card tapped without a connection opens once it is back, and the board stays", async ({ page, context }) => {
  const { board } = await boardWithCard(page, "Fix the login");
  await page.getByRole("button", { name: "Add a card to Review", exact: true }).click();
  const draft = page.getByRole("form", { name: "Add a card to Review" }).getByLabel("Card title");
  await draft.fill("Half typed");
  const offline = page.getByRole("status").filter({ hasText: "You are offline" });

  await context.setOffline(true);
  await cardLink(page, "Fix the login").click();
  await expect(offline).toBeVisible();
  await expect(draft).toHaveValue("Half typed");
  await expect(page).toHaveURL(board);

  await context.setOffline(false);
  await expect(popUp(page).getByRole("heading", { name: "Fix the login" })).toBeVisible();
  await expect(offline).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(draft).toHaveValue("Half typed");
});

test("the address of a card opens it as a page, with a way to its board", async ({ page }) => {
  const { board, cardUrl } = await boardWithCard(page, "Shared by link");
  await page.goto(cardUrl);
  await expect(page.getByRole("heading", { level: 1, name: "Shared by link" })).toBeVisible();
  await expect(page).toHaveTitle("Shared by link · Team Board");
  await expect(popUp(page)).toHaveCount(0);

  const boardLink = page.getByRole("main").getByRole("link").first();
  await expect(boardLink).toHaveCSS("text-decoration-line", "underline");
  await boardLink.click();
  await expect(page).toHaveURL(board);
  await expect(cardLink(page, "Shared by link")).toBeVisible();
});

test("the front desk, and anyone on a closed board, can read a card but not change it", async ({ page, browser }) => {
  const { board, cardUrl } = await boardWithCard(page, "Read me");
  const frontDesk = await browser.newPage();
  await logInAs(frontDesk, await createMember("front_desk"));
  await frontDesk.goto(board);
  await hydrated(cardLink(frontDesk, "Read me"));
  await cardLink(frontDesk, "Read me").click();
  await expect(popUp(frontDesk).getByRole("heading", { name: "Read me" })).toBeVisible();
  await expect(popUp(frontDesk)).toContainText("No project");
  await expect(popUp(frontDesk).getByRole("textbox")).toHaveCount(0);

  const closed = await page.request.patch(`/api/v1${new URL(board).pathname}`, { data: { closed: true } });
  expect(closed.ok()).toBe(true);
  await page.goto(cardUrl);
  await expect(page.getByRole("heading", { level: 1, name: "Read me" })).toBeVisible();
  await expect(page.getByText("This board is closed")).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
});

test("a card that cannot be read leaves the board as it was, and can be tried again", async ({ page }) => {
  const { board } = await boardWithCard(page, "Try me");
  await page.getByRole("button", { name: "Add a card to Review", exact: true }).click();
  const draft = page.getByRole("form", { name: "Add a card to Review" }).getByLabel("Card title");
  await draft.fill("Half typed");
  // Only the card reads the projects.
  await query("alter table projects rename to projects_away");
  try {
    await cardLink(page, "Try me").click();
    await expect(popUp(page).getByRole("heading", { name: "This card did not open" })).toBeVisible();
  } finally {
    await query("alter table projects_away rename to projects");
  }
  await popUp(page).getByRole("button", { name: "Try again" }).click();
  await expect(popUp(page).getByRole("heading", { name: "Try me" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(board);
  await expect(draft).toHaveValue("Half typed");
});

test("trying a card again while nothing can be read leaves the board as it was", async ({ page }) => {
  await boardWithCard(page, "Try me");
  await page.getByRole("button", { name: "Settings for Review", exact: true }).click();
  const name = page.getByRole("textbox", { name: "List name", includeHidden: true }).first();
  await name.fill("Half typed");
  await query("alter table boards rename to boards_away");
  try {
    await cardLink(page, "Try me").click();
    const tryAgain = popUp(page).getByRole("button", { name: "Try again" });
    const answer = page.waitForResponse((response) => response.url().includes("/api/v1/boards/"));
    await tryAgain.click();
    await (await answer).finished();
    await page.waitForTimeout(500); // The board would be gone a moment after the answer.
    await expect(name).toHaveValue("Half typed");
  } finally {
    await query("alter table boards_away rename to boards");
  }
  await popUp(page).getByRole("button", { name: "Try again" }).click();
  await expect(popUp(page).getByRole("heading", { name: "Try me" })).toBeVisible();
  await expect(name).toHaveValue("Half typed");
});

/** Opens a card over its board, with no copy of the board left, so that going back has to load it. */
async function openWithSlowBoard(page: Page) {
  const { board } = await boardWithCard(page, "Slow");
  await query("alter table projects rename to projects_away");
  try {
    await cardLink(page, "Slow").click();
    await expect(popUp(page).getByRole("heading", { name: "This card did not open" })).toBeVisible();
  } finally {
    await query("alter table projects_away rename to projects");
  }
  await popUp(page).getByRole("button", { name: "Try again" }).click();
  await expect(popUp(page).getByRole("heading", { name: "Slow" })).toBeVisible();
  let load = () => {};
  const held = new Promise<void>((resolve) => (load = resolve));
  await page.route(`${board}?*`, async (route) => {
    await held;
    await route.continue().catch(() => {});
  });
  return { board, load };
}

test("Escape after the browser's Back does not leave the board as well", async ({ page }) => {
  const { board, load } = await openWithSlowBoard(page);
  await page.evaluate(() => history.back());
  await expect(page).toHaveURL(board);
  await expect(popUp(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  load();
  await expect(popUp(page)).toHaveCount(0);
  await expect(page).toHaveURL(board);
});

test("a card can still be closed after going forward to it while the board loads", async ({ page }) => {
  const { board, load } = await openWithSlowBoard(page);
  const close = popUp(page).getByRole("button", { name: "Close" });
  await close.click();
  await expect(page).toHaveURL(board);
  await page.evaluate(() => history.forward());
  await expect(page).toHaveURL(/\/cards\//);
  load();
  await expect(popUp(page).getByRole("heading", { name: "Slow" })).toBeVisible();
  await close.click();
  await expect(popUp(page)).toHaveCount(0);
  await expect(page).toHaveURL(board);
});

test("the pop-up itself says that you are offline", async ({ page, context }) => {
  await boardWithCard(page, "Slow");
  await query("alter table projects rename to projects_away");
  try {
    await cardLink(page, "Slow").click();
    await expect(popUp(page).getByRole("heading", { name: "This card did not open" })).toBeVisible();
  } finally {
    await query("alter table projects_away rename to projects");
  }
  await context.setOffline(true);
  await popUp(page).getByRole("button", { name: "Try again" }).click();
  await expect(popUp(page).getByRole("status")).toContainText("You are offline");
  await context.setOffline(false);
  await expect(popUp(page).getByRole("heading", { name: "Slow" })).toBeVisible();
});

test("a half-typed card is still there after a card replaced the whole page", async ({ page }) => {
  const { board, cardUrl } = await boardWithCard(page, "Open me");
  await page.getByRole("button", { name: "Add a card to Review", exact: true }).click();
  const draft = page.getByRole("form", { name: "Add a card to Review" }).getByLabel("Card title");
  await draft.fill("Half typed");
  // What a proxy answers while the app restarts. Next.js then loads the address as a whole page.
  await page.route("**/cards/*", (route) =>
    route.request().isNavigationRequest() ? route.continue() : route.fulfill({ status: 502, body: "Bad gateway" }),
  );
  await cardLink(page, "Open me").click();
  await expect(page.getByRole("heading", { level: 1, name: "Open me" })).toBeVisible();
  await expect(page).toHaveURL(cardUrl);

  await page.getByRole("main").getByRole("link").first().click();
  await expect(page).toHaveURL(board);
  await expect(draft).toHaveValue("Half typed");
});

test("a pop-up that the browser closed itself can be used again after going forward", async ({ page }) => {
  const { board, load } = await openWithSlowBoard(page);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(board);
  // What a browser may do on a second Escape, although the page prevents it.
  await popUp(page).evaluate((dialog: HTMLDialogElement) => dialog.close());
  await expect(popUp(page)).toBeVisible();
  await page.evaluate(() => history.forward());
  await expect(page).toHaveURL(/\/cards\//);
  load();
  await expect(popUp(page).getByRole("heading", { name: "Slow" })).toBeVisible();
  await popUp(page).getByRole("button", { name: "Close" }).click();
  await expect(popUp(page)).toHaveCount(0);
  await expect(page).toHaveURL(board);
});

test("a card opens over a board whose address was typed in capitals", async ({ page }) => {
  const { board, cardUrl } = await boardWithCard(page, "Open me");
  const { origin, pathname } = new URL(board);
  const capitals = `${origin}/boards/${pathname.split("/")[2].toUpperCase()}`;
  await page.goto(`${capitals}${cardUrl.slice(board.length)}`);
  await expect(page).toHaveURL(cardUrl);
  await expect(page.getByRole("heading", { level: 1, name: "Open me" })).toBeVisible();
  await page.goto(capitals);
  await expect(page).toHaveURL(board);
  await hydrated(cardLink(page, "Open me"));
  await cardLink(page, "Open me").click();
  await expect(popUp(page).getByRole("heading", { name: "Open me" })).toBeVisible();
  await expect(page).toHaveURL(cardUrl);
  await expect(page.getByText("Board not found")).toHaveCount(0);
});

test("a wrong card address says so", async ({ page }) => {
  const { card, board } = await boardWithCard(page, "Mine only");
  await page.goto("/");
  await createBoard(page, uniqueName());
  for (const address of [`${page.url()}/cards/${card.id}`, `${board}/cards/${randomUUID()}`, `${board}/cards/x`, `${board}/cards/${card.id},`]) {
    await page.goto(address);
    await expect(page.getByRole("heading", { level: 1, name: "Card not found" })).toBeVisible();
  }
});
