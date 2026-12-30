import { randomUUID } from "node:crypto";
import { type Page, expect, test } from "@playwright/test";
import { createBoard, uniqueName } from "./board-steps";
import { query } from "./db";
import { ADMIN } from "./env";
import { hydrated, logInAs, statusMessage } from "./pages";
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

/** A project for the client ABC. `admin` is logged in for it. */
async function newProject(admin: Page) {
  await logInAs(admin, ADMIN);
  const { teams } = await (await admin.request.get("/api/v1/teams")).json();
  const data = { name: `Shop ${randomUUID().slice(0, 8)}`, clientName: "ABC", teamId: teams[0].id };
  const answer = await admin.request.post("/api/v1/projects", { data });
  expect(answer.ok()).toBe(true);
  return (await answer.json()).project as { id: string; name: string };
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
  const title = page.getByRole("main").getByLabel("Card title");
  await hydrated(title);
  await title.fill("Renamed on its page");
  await title.press("Enter");
  await expect(statusMessage(page, "Card saved")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Renamed on its page" })).toBeVisible();

  const boardLink = page.getByRole("main").getByRole("link").first();
  await expect(boardLink).toHaveCSS("text-decoration-line", "underline");
  await boardLink.click();
  await expect(page).toHaveURL(board);
  await expect(cardLink(page, "Renamed on its page")).toBeVisible();
});

test("the title and the project of a card can be changed", async ({ page, browser }) => {
  const { board, card, cardUrl } = await boardWithCard(page, "Old title");
  const { name: project } = await newProject(await browser.newPage());

  await cardLink(page, "Old title").click();
  const title = popUp(page).getByLabel("Card title");
  await title.fill("   ");
  await popUp(page).getByRole("button", { name: "Save" }).click();
  await expect(popUp(page).getByRole("alert")).toHaveText("Enter a title");

  await title.fill("New title");
  await popUp(page).getByLabel("Project").selectOption({ label: `ABC · ${project}` });
  await popUp(page).getByRole("button", { name: "Save" }).click();
  await expect(popUp(page)).toHaveCount(0);
  await expect(page).toHaveURL(board);
  await expect(statusMessage(page, "Card saved")).toBeVisible();
  await expect(cardLink(page, "New title")).toBeVisible();

  const saved = await (await page.request.get(`/api/v1/cards/${card.id}`)).json();
  expect(saved.card.version).toBe(card.version + 1);
  await page.goto(cardUrl);
  await expect(page.getByLabel("Project").locator("option:checked")).toHaveText(`ABC · ${project}`);
});

test("when someone else changed the card, the form shows their change and keeps what was typed", async ({ page }) => {
  const { card } = await boardWithCard(page, "Before");
  await cardLink(page, "Before").click();
  const title = popUp(page).getByLabel("Card title");
  await title.fill("Mine");
  const theirs = { version: card.version, title: "Theirs" };
  expect((await page.request.patch(`/api/v1/cards/${card.id}`, { data: theirs })).ok()).toBe(true);

  await title.press("Enter");
  await expect(popUp(page).getByRole("alert")).toContainText("Someone else changed this card");
  await expect(popUp(page).getByRole("heading", { name: "Theirs" })).toBeVisible();
  await expect(title).toHaveValue("Mine");

  await title.press("Enter");
  await expect(popUp(page)).toHaveCount(0);
  await expect(cardLink(page, "Mine")).toBeVisible();
});

test("a save whose answer gets lost keeps the card open and says it may have been saved", async ({ page }) => {
  await boardWithCard(page, "Before");
  await cardLink(page, "Before").click();
  const title = popUp(page).getByLabel("Card title");
  await title.fill("After");
  await page.route("**/api/v1/cards/*", async (route) => {
    await route.fetch();
    await route.abort();
  });
  await title.press("Enter");
  await expect(popUp(page).getByRole("alert")).toContainText("This may have been saved");
  await expect(popUp(page).getByRole("heading", { name: "After" })).toBeVisible();
  await expect(title).toHaveValue("After");
});

test("leaving a card while it is being saved stays on the board, which tells how it ended", async ({ page }) => {
  const { board, card } = await boardWithCard(page, "Before");
  let answer = () => {};
  await page.route("**/api/v1/cards/*", async (route) => {
    await new Promise<void>((resolve) => (answer = resolve));
    await route.continue();
  });
  const saveAndLeave = async (title: string) => {
    await page.getByRole("listitem").getByRole("link").click();
    await popUp(page).getByLabel("Card title").fill(title);
    const sent = page.waitForRequest("**/api/v1/cards/*");
    await popUp(page).getByLabel("Card title").press("Enter");
    await sent;
    await page.goBack();
    await expect(popUp(page)).toHaveCount(0);
  };

  await saveAndLeave("After");
  answer();
  await expect(cardLink(page, "After")).toBeVisible();
  // Long enough for a second step back.
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(board);

  await saveAndLeave("Too late");
  const theirs = { version: card.version + 1, title: "Theirs" };
  expect((await page.request.patch(`/api/v1/cards/${card.id}`, { data: theirs })).ok()).toBe(true);
  // Behind another open card nobody would hear it, so it is added once that is closed.
  await cardLink(page, "After").click();
  await expect(popUp(page)).toBeVisible();
  const refused = page.waitForResponse((response) => response.status() === 409);
  answer();
  await refused;
  await expect(popUp(page).getByRole("heading", { name: "Theirs" })).toBeVisible();
  const failed = page.getByRole("alert").filter({ hasText: "“After”: Someone else changed this card" });
  await expect(failed).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(popUp(page)).toHaveCount(0);
  await expect(failed).toBeVisible();
  await failed.getByRole("button", { name: "Dismiss" }).click();
  await expect(failed).toHaveCount(0);
});

test("a change that arrives while typing is not overwritten without a word", async ({ page }) => {
  const { card } = await boardWithCard(page, "Before");
  let answer = () => {};
  await page.route("**/api/v1/columns/*/cards", async (route) => {
    await new Promise<void>((resolve) => (answer = resolve));
    await route.continue();
  });
  // Its answer refreshes the board, and the open card with it.
  await page.getByRole("button", { name: "Add a card to Review", exact: true }).click();
  const sent = page.waitForRequest("**/api/v1/columns/*/cards");
  await page.getByRole("form", { name: "Add a card to Review" }).getByLabel("Card title").fill("Another");
  await page.keyboard.press("Enter");
  await sent;
  await cardLink(page, "Before").click();
  const title = popUp(page).getByLabel("Card title");
  await title.fill("Mine");
  const theirs = { version: card.version, title: "Theirs" };
  expect((await page.request.patch(`/api/v1/cards/${card.id}`, { data: theirs })).ok()).toBe(true);
  answer();
  await expect(popUp(page).getByRole("heading", { name: "Theirs" })).toBeVisible();

  await title.press("Enter");
  await expect(popUp(page).getByRole("alert")).toContainText("Someone else changed this card");
  await expect(popUp(page).getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "false");
  await title.press("Enter");
  await expect(cardLink(page, "Mine")).toBeVisible();
});

test("a project that was archived while the card was open stays chosen, but is refused", async ({ page, browser }) => {
  const { card } = await boardWithCard(page, "Before");
  const admin = await browser.newPage();
  const project = await newProject(admin);
  await cardLink(page, "Before").click();
  await popUp(page).getByLabel("Project").selectOption(project.id);
  const changes = [[`projects/${project.id}`, { archived: true }], [`cards/${card.id}`, { version: card.version, title: "Theirs" }]];
  for (const [path, data] of changes) expect((await admin.request.patch(`/api/v1/${path}`, { data })).ok()).toBe(true);

  await popUp(page).getByRole("button", { name: "Save" }).click();
  await expect(popUp(page).getByRole("alert")).toContainText("Someone else changed this card");
  const save = popUp(page).getByRole("button", { name: "Save" });
  await expect(save).toHaveAttribute("aria-disabled", "false");
  const chosen = popUp(page).getByLabel("Project").locator("option:checked");
  await expect(chosen).toHaveText("Archived project");
  await save.click();
  await expect(popUp(page).getByRole("alert")).toContainText("Choose a project that is not archived");
  await expect(save).toHaveAttribute("aria-disabled", "false");
  await popUp(page).getByLabel("Project").selectOption("No project");
  await expect(chosen).toHaveText("No project");
  await save.click();
  await expect(popUp(page)).toHaveCount(0);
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

test("a wrong card address says so", async ({ page }) => {
  const { card, board } = await boardWithCard(page, "Mine only");
  await page.goto("/");
  await createBoard(page, uniqueName());
  for (const address of [`${page.url()}/cards/${card.id}`, `${board}/cards/${randomUUID()}`, `${board}/cards/x`]) {
    await page.goto(address);
    await expect(page.getByRole("heading", { level: 1, name: "Card not found" })).toBeVisible();
  }
});

for (const refused of [false, true]) {
  test(`a save that is ${refused ? "refused" : "accepted"} while Back still loads the board`, async ({ page }) => {
    const { board, card } = await boardWithCard(page, "Before");
    const theirs = async (version: number, title: string) => {
      const answer = await page.request.patch(`/api/v1/cards/${card.id}`, { data: { version, title } });
      expect(answer.ok()).toBe(true);
    };
    await cardLink(page, "Before").click();
    const title = popUp(page).getByLabel("Card title");
    await title.fill("Mine");
    await theirs(card.version, "Theirs");
    await title.press("Enter");
    // The conflict loads the page again, so Back has to fetch the board and the pop-up stays until then.
    await expect(popUp(page).getByRole("heading", { name: "Theirs" })).toBeVisible();
    await expect(popUp(page).getByRole("button", { name: "Save" })).toHaveAttribute("aria-busy", "false");

    let answer = () => {};
    let load = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    const loaded = new Promise<void>((resolve) => (load = resolve));
    await page.route("**/api/v1/cards/*", async (route) => {
      await answered;
      await route.continue();
    });
    await page.route((url) => url.pathname === new URL(board).pathname, async (route) => {
      await loaded;
      await route.continue();
    });
    const sent = page.waitForRequest("**/api/v1/cards/*");
    await title.press("Enter");
    await sent;
    await page.goBack();
    await expect(popUp(page)).toBeVisible();
    if (refused) await theirs(card.version + 1, "Theirs again");
    const response = page.waitForResponse("**/api/v1/cards/*");
    answer();
    expect((await response).status()).toBe(refused ? 409 : 200);
    // Long enough for a second step back.
    await page.waitForTimeout(500);
    load();

    await expect(popUp(page)).toHaveCount(0);
    await expect(page).toHaveURL(board);
    await expect(cardLink(page, refused ? "Theirs again" : "Mine")).toBeVisible();
    const failed = page.getByRole("alert").filter({ hasText: "Someone else changed this card" });
    await expect(failed).toHaveCount(refused ? 1 : 0);
  });
}

test("what was typed stays readable when the card can no longer be changed", async ({ page }) => {
  const { card } = await boardWithCard(page, "Before");
  await cardLink(page, "Before").click();
  await popUp(page).getByLabel("Card title").fill("A long new title");
  const archive = { version: card.version, archived: true };
  expect((await page.request.patch(`/api/v1/cards/${card.id}`, { data: archive })).ok()).toBe(true);
  await popUp(page).getByLabel("Card title").press("Enter");
  await expect(popUp(page).getByRole("textbox")).toHaveCount(0);
  await expect(popUp(page)).toContainText("Someone else changed this card");
  await expect(popUp(page)).toContainText("Title not saved: A long new title");
});
