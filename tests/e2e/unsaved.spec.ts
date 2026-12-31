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
  await halfTyped(page);
  const load = Promise.withResolvers<void>();
  await page.route(/\/login$/, async (route) => {
    await load.promise;
    await route.continue();
  });
  // Playwright waits for a page that is loading, so this types from inside the page that is being left.
  const typed = page.evaluate(async () => {
    const field = () => document.querySelector<HTMLInputElement>("form[aria-label='Add a card to Review'] input");
    const until = async (done: () => boolean) => {
      while (!done()) await new Promise((resolve) => setTimeout(resolve, 20));
    };
    await until(() => !field());
    document.querySelector<HTMLButtonElement>("button[aria-label='Add a card to Review']")!.click();
    await until(() => !!field());
    field()!.focus();
    document.execCommand("insertText", false, "Typed later");
    return field()!.value;
  });
  await page.getByRole("button", { name: "Log out" }).click();
  expect(await typed).toBe("Typed later");
  load.resolve();
  await expect(page.getByLabel("Email")).toBeVisible();
  expect(await kept(page)).not.toContain("Typed later");
});

test("a link that is used while offline waits, and what is typed stays on screen", async ({ page, context }) => {
  const { board, input } = await halfTyped(page);
  const offline = page.getByRole("status").filter({ hasText: "You are offline" });
  await context.setOffline(true);
  await homeLink(page).click();
  await expect(offline).toBeVisible();
  await expect(input).toHaveValue("Half typed");
  await expect(page).toHaveURL(board);
  await context.setOffline(false);
  await expect(page).not.toHaveURL(board);
  await expect(offline).toBeHidden();
});

test("a card: says that it may have been saved when the page loads before the answer", async ({ page }) => {
  const { form, input } = await halfTyped(page);
  const saved = Promise.withResolvers<void>();
  await page.route(cardsApi, async (route) => {
    await route.fetch();
    saved.resolve(); // The answer never arrives.
  });
  await input.press("Enter");
  await saved.promise;
  await page.reload();
  await expect(input).toHaveValue("Half typed");
  await expect(form.getByRole("alert")).toContainText("If you do not see that on the board");
  await page.reload();
  await input.fill("Another one");
  await expect(form.getByRole("alert")).toHaveText(
    "“Half typed” may have been saved. Check the board before you try again.",
  );
});

/** The server saves the card, but nobody hears about it. */
async function loseAnswer(page: Page, then: () => Promise<unknown>) {
  await page.route(cardsApi, async (route) => {
    await route.fetch();
    await then();
    await route.abort();
  });
}

test("a card that may have been saved says so without a connection, and after a reload", async ({ page }) => {
  const { form, input } = await halfTyped(page);
  const boardData = /\/api\/v1\/boards\/[^/]+$/;
  await loseAnswer(page, () => page.route(boardData, (route) => route.abort()));
  await input.press("Enter");
  await expect(form.getByRole("alert")).toContainText("may have been saved");
  await page.reload();
  await expect(input).toHaveValue("Half typed");
  await expect(form.getByRole("alert")).toHaveText(
    "“Half typed” may have been saved. Check the board before you try again.",
  );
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
  const { form, input } = await halfTyped(page);
  await loseAnswer(page, async () => {});
  await input.press("Enter");
  await expect(form.getByRole("alert")).toContainText("may have been saved");
  await expect(form.locator("[type=submit]")).toHaveAttribute("aria-disabled", "false");
  const error = { code: "VALIDATION_FAILED", message: "Refused for a test.", details: {} };
  await page.route(cardsApi, (route) => route.fulfill({ status: 422, json: { error } }));
  await input.fill("Half typed "); // The same card for the server.
  await input.press("Enter");
  await expect(form.getByRole("alert")).toContainText(/may have been saved.*Refused for a test/);
});

/** Sends the form, and leaves the board before the answer. */
async function sendAndLeave(page: Page, input: Locator, refusal?: string) {
  const held = Promise.withResolvers<void>();
  let requests = 0;
  await page.route(cardsApi, async (route) => {
    const response = await route.fetch();
    requests += 1;
    await held.promise;
    const error = { code: "VALIDATION_FAILED", message: refusal, details: {} };
    await route.fulfill(refusal ? { status: 422, json: { error } } : { response });
  });
  await input.press("Enter");
  await expect.poll(() => requests).toBe(1);
  await homeLink(page).click();
  await expect(home(page)).toBeVisible();
  return { answer: held.resolve, requests: () => requests };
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
  const load = Promise.withResolvers<void>();
  await page.route(pageData, async (route) => {
    await load.promise;
    await route.continue();
  });
  answer();
  await expect(input).toHaveValue("");
  await expect(form.locator("[type=submit]")).toHaveAttribute("aria-disabled", "true");
  load.resolve();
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

for (const opens of ["another page", "the board again"]) {
  test(`a refusal that arrives just while ${opens} opens is shown`, async ({ page }) => {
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
      // React creates the elements of the next page before it shows them. The long wait makes it
      // pause there, so that the answer is handled between the two pages.
      const create = Document.prototype.createElement;
      Document.prototype.createElement = function (this: Document, tag: string) {
        if (tag === document.documentElement.dataset.answerAt) {
          delete document.documentElement.dataset.answerAt;
          answer();
          for (const start = performance.now(); performance.now() - start < 50; );
        }
        return create.call(this, tag);
      } as typeof create;
    });
    const { board, form, input } = await halfTyped(page);
    const answerAt = (tag: string) => page.evaluate((at) => (document.documentElement.dataset.answerAt = at), tag);
    await input.press("Enter");
    if (opens === "another page") await answerAt("h1");
    await homeLink(page).click();
    await expect(home(page)).toBeVisible();
    if (opens === "the board again") await answerAt("form");
    await page.getByRole("main").locator(`a[href="${new URL(board).pathname}"]`).first().click();
    await expect(input).toHaveValue("Half typed");
    await expect(form.getByText("Not this time")).toBeVisible();
    await expect(form.locator("[type=submit]")).toHaveAttribute("aria-disabled", "false");
  });
}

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

test("a tab that was left open goes to the login page after logging out in another tab", async ({ page, context }) => {
  await halfTyped(page);
  // A form that was sent before the scripts loaded. Loading that page again would send it again.
  await page.evaluate(() => {
    const form = document.body.appendChild(document.createElement("form"));
    form.method = "post";
    form.submit();
  });
  await expect(page.getByLabel("Card title")).toHaveValue("Half typed");
  const sent: string[] = [];
  page.on("request", (request) => void (request.isNavigationRequest() && sent.push(request.method())));
  const other = await context.newPage();
  await other.goto("/");
  await other.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login/);
  expect(sent).not.toContain("POST");
});

test("a card sent from the page of the last person is not added under the next one", async ({ page, context }) => {
  const { user, board, form, input } = await halfTyped(page);
  await context.clearCookies();
  const other = await context.newPage();
  const next = await createMember("team_lead");
  await logInAs(other, next);
  await input.press("Enter");
  await expect(page.getByRole("banner")).toContainText(next.name);
  await expect(page.getByRole("banner")).not.toContainText(user.name);
  await expect(form).toBeHidden();
  const alert = page.getByRole("alert").filter({ hasText: "Someone else has logged in, so this was not saved." });
  await expect(alert).toBeVisible();
  expect(await kept(page)).not.toContain("Half typed");
  // A link that is followed right now can load a whole new page.
  await page.reload();
  await alert.getByRole("button", { name: "Dismiss" }).click();
  await page.reload();
  await hydrated(page.getByRole("button", { name: "Log out" }));
  await expect(alert).toBeHidden();
  await other.goto(board);
  await expect(other.getByRole("button", { name: "Star this board" })).toBeVisible();
  await expect(other.getByRole("listitem").filter({ hasText: "Half typed" })).toBeHidden();
});

test("the message about a refused change is gone after a logout", async ({ page, context }) => {
  const { input } = await halfTyped(page);
  const next = await createMember("team_lead");
  await context.clearCookies();
  await logInAs(await context.newPage(), next);
  await input.press("Enter");
  const alert = page.getByRole("alert").filter({ hasText: "Someone else has logged in" });
  await expect(alert).toBeVisible();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await logInAs(page, next);
  await hydrated(page.getByRole("button", { name: "Log out" }));
  await page.waitForTimeout(500); // It would be shown a moment after the page.
  await expect(alert).toBeHidden();
});

test("a login page that was open during a logout in another tab does not load the app twice", async ({ page, context }) => {
  const user = await createMember("member");
  await page.goto("/login");
  await hydrated(page.getByRole("button", { name: "Log in" }));
  const other = await context.newPage();
  await logInAs(other, user);
  await other.getByRole("button", { name: "Log out" }).click();
  await expect(other).toHaveURL(/\/login/);
  let loads = 0;
  page.on("request", (request) => void (request.isNavigationRequest() && loads++));
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await hydrated(page.getByRole("button", { name: "Log out" }));
  await page.waitForTimeout(500);
  expect(loads).toBe(0);
});

test("a card whose answer got lost before someone else logged in may have been saved", async ({ page, context }) => {
  const { input } = await halfTyped(page);
  const next = await createMember("team_lead");
  await loseAnswer(page, async () => {
    await context.clearCookies();
    await logInAs(await context.newPage(), next);
  });
  await input.press("Enter");
  await expect(page.getByRole("banner")).toContainText(next.name);
  const alert = page.getByRole("alert").filter({ hasText: "Someone else has logged in" });
  await expect(alert).toContainText("may have been saved");
  await expect(alert).not.toContainText("not saved");
});

test("a page that was still loading during a logout in another tab loads again, once", async ({ page }) => {
  await logInAs(page, await createMember("member"));
  // Before the scripts of the page. The value stays the same when it loads again.
  await page.addInitScript(() => {
    if (!localStorage.getItem("logged-out")) localStorage.setItem("logged-out", String(Date.now()));
  });
  let loads = 0;
  page.on("request", (request) => void (request.isNavigationRequest() && loads++));
  await page.goto("/");
  await expect.poll(() => loads).toBe(2);
  await hydrated(page.getByRole("button", { name: "Log out" }));
  expect(loads).toBe(2);
});

test("a tab that was left open can still be used when the same person logs in again", async ({ page, context }) => {
  const { user, input } = await halfTyped(page);
  await context.clearCookies();
  await logInAs(await context.newPage(), user);
  await input.press("Enter");
  await expect(page.getByRole("listitem").filter({ hasText: "Half typed" })).toBeVisible();
});

test("the next person does not get the text through links in a tab that was left open", async ({ page, context }) => {
  const { board, form } = await halfTyped(page);
  await context.clearCookies();
  const next = await createMember("team_lead");
  await logInAs(await context.newPage(), next);
  await homeLink(page).click();
  await expect(page.getByRole("banner")).toContainText(next.name);
  await page.getByRole("main").locator(`a[href="${new URL(board).pathname}"]`).first().click();
  await expect(page.getByRole("button", { name: "Star this board" })).toBeVisible();
  await expect(form).toBeHidden();
  expect(await kept(page)).not.toContain("Half typed");
});

test("a link in a tab that was left open shows the next person, whose changes are saved", async ({ page, context }) => {
  await logInAs(page, await createMember("admin"));
  await context.clearCookies();
  const next = await createMember("admin");
  await logInAs(await context.newPage(), next);
  await page.getByRole("banner").getByRole("link", { name: "Teams" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Teams" })).toBeVisible();
  await expect(page.getByRole("banner")).toContainText(next.name);
  const name = page.getByLabel("Team name");
  await hydrated(name);
  const team = uniqueName();
  await name.fill(team);
  await name.press("Enter");
  await expect(page.getByRole("main").getByText(team).first()).toBeVisible();
});

test("a board opened from the page of the last person shows the next one", async ({ page, context }) => {
  const { board } = await halfTyped(page);
  await homeLink(page).click();
  await expect(home(page)).toBeVisible();
  await context.clearCookies();
  const next = await createMember("team_lead");
  await logInAs(await context.newPage(), next);
  await page.getByRole("main").locator(`a[href="${new URL(board).pathname}"]`).first().click();
  await expect(page.getByRole("button", { name: "Star this board" })).toBeVisible();
  await expect(page.getByRole("banner")).toContainText(next.name);
});

/**
 * Someone logs out in another tab while the browser keeps this page asleep, so it hears nothing.
 * A later page of this tab did, before the Back button brought this one back.
 */
const logOutUnheard = (page: Page) =>
  page.evaluate(() => [localStorage, sessionStorage].forEach((store) => store.setItem("logged-out", "while asleep")));

for (const wakes of ["pageshow", "visibilitychange"]) {
  test(`a page that wakes up after a logout loads again without what was typed (${wakes})`, async ({ page }) => {
    const { form } = await halfTyped(page);
    await logOutUnheard(page);
    const loaded = page.waitForEvent("load");
    await page.evaluate((type) => document.dispatchEvent(new Event(type, { bubbles: true })), wakes);
    await loaded;
    await hydrated(page.getByRole("button", { name: "Star this board" }));
    await expect(form).toBeHidden();
    expect(await kept(page)).not.toContain("Half typed");
  });
}

for (const key of ["x", "Enter"]) {
  test(`a page that missed a logout closes the form and sends nothing (${key})`, async ({ page }) => {
    const { form, input } = await halfTyped(page);
    await logOutUnheard(page);
    let sent = false;
    await page.route(cardsApi, (route) => ((sent = true), route.abort()));
    await input.press(key);
    await expect(form).toBeHidden();
    expect(sent).toBe(false);
  });
}

test("a form works after a logout when the storage of the tab is full", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("logged-out", "earlier");
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (...entry) {
      if (this === sessionStorage) throw new Error("full");
      save.apply(this, entry);
    };
  });
  const { input } = await halfTyped(page);
  await expect(input).toHaveValue("Half typed");
});
