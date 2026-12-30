import { type Locator, type Page, expect, test } from "@playwright/test";
import { createBoard, uniqueName } from "./board-steps";
import { hydrated, logInAs } from "./pages";
import { createMember } from "./users";

const homeLink = (page: Page) => page.getByRole("banner").locator("a[href='/']");
const home = (page: Page) => page.getByRole("heading", { level: 1, name: "Welcome" });
const pageData = /[?&]_rsc=/;
const cardsApi = /\/api\/v1\/.*cards$/;

/** What a proxy answers while the app restarts. A link then loads a whole new page. */
async function restartApp(page: Page) {
  await page.route(pageData, (route) =>
    route.fulfill({ status: 502, contentType: "text/html", body: "Bad gateway" }),
  );
}

/** Opens a form of a new board and types in it. */
async function halfTyped(page: Page) {
  const open = "Add a card to Review";
  const user = await createMember("team_lead");
  await logInAs(page, user);
  await createBoard(page, uniqueName());
  await page.getByRole("button", { name: open, exact: true }).click();
  const form = page.getByRole("form", { name: open });
  const input = form.getByLabel("Card title");
  await input.fill("Half typed");
  return { user, board: page.url(), form, input };
}

test("a card: what was typed is back after a page load", async ({ page }) => {
  const { board, form, input } = await halfTyped(page);
  await restartApp(page);
  await homeLink(page).click();
  await expect(home(page)).toBeVisible();
  await page.unroute(pageData);
  await page.goto(board);
  await expect(input).toHaveValue("Half typed");
  await page.reload();
  await expect(input).toHaveValue("Half typed");

  await hydrated(input);
  await input.press("Enter");
  await expect(page.getByRole("main").getByText("Half typed").first()).toBeVisible();
  // The form stays open for the next one.
  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(form).toBeHidden();
  await page.reload();
  await hydrated(page.getByRole("button", { name: "Star this board" }));
  await expect(form).toBeHidden();
});

test("a half-typed card can still be added after another change loads the page", async ({ page }) => {
  const { input } = await halfTyped(page);
  await restartApp(page);
  const loaded = page.waitForEvent("load");
  const star = page.getByRole("button", { name: "Star this board" });
  await star.click();
  await loaded;
  await expect(star).toHaveAttribute("aria-pressed", "true");
  await expect(input).toHaveValue("Half typed");
  await page.unroute(pageData);
  await input.press("Enter");
  await expect(page.getByRole("listitem").filter({ hasText: "Half typed" })).toBeVisible();
});

test("logging out forgets what was typed", async ({ page }) => {
  const { user, board, form } = await halfTyped(page);
  await restartApp(page);
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.unroute(pageData);
  await logInAs(page, user);
  await page.goto(board);
  await hydrated(page.getByRole("button", { name: "Star this board" }));
  await expect(form).toBeHidden();
});

const kept = (page: Page) => page.evaluate(() => JSON.stringify(sessionStorage));

test("the next person in the same tab does not get what someone else typed", async ({ page }) => {
  const { board, form } = await halfTyped(page);
  await page.context().clearCookies();
  await page.goto(board);
  await expect(page).toHaveURL(/\/login/);
  await logInAs(page, await createMember("team_lead"));
  await page.goto(board);
  await hydrated(page.getByRole("button", { name: "Star this board" }));
  await expect(form).toBeHidden();
  expect(await kept(page)).not.toContain("Half typed");
});

test("what is typed while logging out is not kept", async ({ page }) => {
  const { input } = await halfTyped(page);
  let load = () => {};
  const held = new Promise<void>((resolve) => (load = resolve));
  await page.route(pageData, async (route) => {
    await held;
    await route.fulfill({ status: 502, contentType: "text/html", body: "Bad gateway" });
  });
  const leaving = page.waitForRequest(/\/login\?_rsc=/);
  await page.getByRole("button", { name: "Log out" }).click();
  await leaving;
  await input.fill("Typed later");
  load();
  await expect(page.getByLabel("Email")).toBeVisible();
  expect(await kept(page)).not.toContain("Typed later");
});

test("a card: says that it may have been saved when the page loads before the answer", async ({ page }) => {
  const { form, input } = await halfTyped(page);
  let saved = () => {};
  const done = new Promise<void>((resolve) => (saved = resolve));
  await page.route(cardsApi, async (route) => {
    await route.fetch();
    saved(); // The answer never arrives.
  });
  await input.press("Enter");
  await done;
  await page.reload();
  await expect(input).toHaveValue("Half typed");
  await expect(form.getByRole("alert")).toContainText("may have been saved");
  await input.fill("Another one");
  await expect(form.getByRole("alert")).toBeHidden();
});

/** The server saves the card, but nobody hears about it. */
async function loseAnswer(page: Page, then: () => Promise<unknown>) {
  await page.route(cardsApi, async (route) => {
    await route.fetch();
    await then();
    await route.abort();
  });
}

test("a card that may have been saved says so after a reload, whatever it said before", async ({ page }) => {
  const { form, input } = await halfTyped(page);
  const boardData = /\/api\/v1\/boards\/[^/]+$/;
  await loseAnswer(page, () => page.route(boardData, (route) => route.abort()));
  await input.press("Enter");
  await expect(form.getByRole("alert")).toContainText("Something went wrong");
  await page.reload();
  await expect(input).toHaveValue("Half typed");
  await expect(form.getByRole("alert")).toContainText("may have been saved");
});

test("a card that may have been saved says so after the login ended", async ({ page }) => {
  const { user, board, form, input } = await halfTyped(page);
  await loseAnswer(page, () => page.context().clearCookies());
  await input.press("Enter");
  await expect(page).toHaveURL(/\/login/);
  await logInAs(page, user);
  await page.goto(board);
  await expect(input).toHaveValue("Half typed");
  await expect(form.getByRole("alert")).toContainText("may have been saved");
});

test("a card that may have been saved still says so after a second try was refused", async ({ page }) => {
  const { user, board, form, input } = await halfTyped(page);
  await loseAnswer(page, async () => {});
  await input.press("Enter");
  await expect(form.getByRole("alert")).toContainText("may have been saved");
  await expect(form.locator("[type=submit]")).toHaveAttribute("aria-disabled", "false");
  await page.unroute(cardsApi);
  await page.context().clearCookies();
  await input.press("Enter");
  await expect(page).toHaveURL(/\/login/);
  await logInAs(page, user);
  await page.goto(board);
  await expect(form.getByRole("alert")).toContainText("may have been saved");
});

for (const how of ["logging out", "a login that ended"]) {
  test(`the next person does not get what was typed in another tab, after ${how}`, async ({ page, context }) => {
    const { board, form } = await halfTyped(page);
    const other = await context.newPage();
    await other.goto(board);
    if (how === "logging out") await other.getByRole("button", { name: "Log out" }).click();
    else await context.clearCookies();
    await logInAs(other, await createMember("team_lead"));
    await expect(form).toBeHidden();
    await page.goto(board);
    await hydrated(page.getByRole("button", { name: "Star this board" }));
    await expect(form).toBeHidden();
    expect(await kept(page)).not.toContain("Half typed");
  });
}

/** Sends the form, and leaves the board before the answer. */
async function sendAndLeave(page: Page, input: Locator, refusal?: string) {
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  let requests = 0;
  await page.route(cardsApi, async (route) => {
    const response = await route.fetch();
    requests += 1;
    await held;
    const error = { code: "VALIDATION_FAILED", message: refusal, details: {} };
    await route.fulfill(refusal ? { status: 422, json: { error } } : { response });
  });
  await input.press("Enter");
  await expect.poll(() => requests).toBe(1);
  await homeLink(page).click();
  await expect(home(page)).toBeVisible();
  return { answer, requests: () => requests };
}

async function sendAndReturn(page: Page, input: Locator, refusal?: string) {
  const sent = await sendAndLeave(page, input, refusal);
  await page.goBack();
  await expect(input).toHaveValue("Half typed");
  return sent;
}

test("a card: what was added while leaving the board does not come back", async ({ page }) => {
  const { input } = await halfTyped(page);
  const { answer } = await sendAndLeave(page, input);
  answer();
  await expect.poll(() => kept(page)).not.toContain("Half typed");
  await page.goBack();
  await expect(input).toHaveValue("");
});

test("a card: cannot be sent twice by leaving the board and coming back", async ({ page }) => {
  const { form, input } = await halfTyped(page);
  const { answer, requests } = await sendAndReturn(page, input);
  await expect(form.locator("[type=submit]")).toHaveAttribute("aria-disabled", "true");
  await expect(form.getByRole("alert")).toBeHidden();
  await input.press("Enter");
  await input.press("Escape");
  answer();
  await expect(input).toHaveValue("");
  await expect(form.locator("[type=submit]")).toHaveAttribute("aria-disabled", "false");
  expect(requests()).toBe(1);
});

test("a card sent before a visit to another page keeps the form busy until the board shows it", async ({ page }) => {
  const { form, input } = await halfTyped(page);
  const { answer } = await sendAndReturn(page, input);
  let load = () => {};
  const held = new Promise<void>((resolve) => (load = resolve));
  await page.route(pageData, async (route) => {
    await held;
    await route.continue();
  });
  answer();
  await expect(input).toHaveValue("");
  await expect(form.locator("[type=submit]")).toHaveAttribute("aria-disabled", "true");
  load();
  await expect(page.getByRole("listitem").filter({ hasText: "Half typed" })).toBeVisible();
  await expect(form.locator("[type=submit]")).toHaveAttribute("aria-disabled", "false");
});

test("a card: a late refusal says why on the board that is open again", async ({ page }) => {
  const { form, input } = await halfTyped(page);
  const { answer } = await sendAndReturn(page, input, "Refused for a test");
  answer();
  await expect(form.getByRole("alert")).toHaveText("Refused for a test");
});

for (const where of ["the board", "another page"]) {
  test(`a card that was saved leaves no notice when the board is closed during a visit to ${where}`, async ({ page }) => {
    const { board, input } = await halfTyped(page);
    const { answer } = await (where === "the board" ? sendAndReturn : sendAndLeave)(page, input);
    const { pathname } = new URL(board);
    expect((await page.request.patch(`/api/v1${pathname}`, { data: { closed: true } })).ok()).toBe(true);
    if (where === "another page") await page.getByRole("main").locator(`a[href="${pathname}"]`).first().click();
    else await page.getByRole("button", { name: "Star this board" }).click();
    await expect(page.getByRole("button", { name: "Reopen board" })).toBeVisible();
    await expect(input).toBeHidden();
    await expect(page.getByText("You can no longer add cards")).toBeHidden();
    answer();
    await expect.poll(() => kept(page)).not.toContain("Half typed");
    await expect(page.getByText("You can no longer add cards")).toBeHidden();
  });
}

test("a refusal that arrives just while the board opens again is shown", async ({ page }) => {
  await page.addInitScript(() => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    const send = window.fetch;
    window.fetch = async (...request) => {
      if (!String(request[0]).endsWith("/cards")) return send(...request);
      await held;
      const error = { code: "FORBIDDEN", message: "Not this time", details: {} };
      return { ok: false, status: 403, json: async () => ({ error }) } as Response;
    };
    // The form looks here while it is being rendered. The long wait makes React pause after it, so
    // that the answer is handled before the form is on the page.
    const read = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
      if (key === "logged-out" && document.documentElement.dataset.answer === "now") {
        delete document.documentElement.dataset.answer;
        answer();
        for (const start = performance.now(); performance.now() - start < 50; );
      }
      return read.call(this, key);
    };
  });
  const { board, form, input } = await halfTyped(page);
  await input.press("Enter");
  await homeLink(page).click();
  await expect(home(page)).toBeVisible();
  await page.evaluate(() => (document.documentElement.dataset.answer = "now"));
  await page.getByRole("main").locator(`a[href="${new URL(board).pathname}"]`).first().click();
  await expect(input).toHaveValue("Half typed");
  await expect(form.getByText("Not this time")).toBeVisible();
  await expect(form.locator("[type=submit]")).toHaveAttribute("aria-disabled", "false");
});

for (const place of ["the login page", "another website"]) {
  test(`logging out also forgets what was typed in a tab that shows ${place}`, async ({ page, context }) => {
    const { user, board } = await halfTyped(page);
    await context.clearCookies();
    await page.goto(place === "the login page" ? board : "about:blank");
    const other = await context.newPage();
    await logInAs(other, user);
    await other.getByRole("button", { name: "Log out" }).click();
    await expect(other).toHaveURL(/\/login/);
    if (place === "another website") await page.goto("/login");
    await expect.poll(() => kept(page)).not.toContain("Half typed");
  });
}
