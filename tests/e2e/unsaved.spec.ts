import { type Page, expect, test } from "@playwright/test";
import { createBoard, uniqueName } from "./board-steps";
import { hydrated, logInAs } from "./pages";
import { createMember } from "./users";

const homeLink = (page: Page) => page.getByRole("banner").locator("a[href='/']");
const home = (page: Page) => page.getByRole("heading", { level: 1, name: "Welcome" });
const pageData = /[?&]_rsc=/;

/** What a proxy answers while the app restarts. A link then loads a whole new page. */
async function restartApp(page: Page) {
  await page.route(pageData, (route) =>
    route.fulfill({ status: 502, contentType: "text/html", body: "Bad gateway" }),
  );
}

const forms = [
  { open: "Add a card to Review", field: "Card title" },
  { open: "Add a list", field: "List name" },
  { open: "Settings for Review", field: "List name" },
  { open: "Board settings", field: "Board name" },
];

/** Opens a form of a new board and types in it. */
async function halfTyped(page: Page, { open, field }: (typeof forms)[number]) {
  const user = await createMember("team_lead");
  await logInAs(page, user);
  await createBoard(page, uniqueName());
  await page.getByRole("button", { name: open, exact: true }).click();
  const form = page.getByRole("form", { name: open });
  const input = form.getByLabel(field);
  await input.fill("Half typed");
  return { user, board: page.url(), form, input };
}

for (const kind of forms) {
  test(`${kind.open}: what was typed is back after a page load`, async ({ page }) => {
    const { board, form, input } = await halfTyped(page, kind);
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
    // The forms that add something stay open for the next one.
    if (kind.open.startsWith("Add")) await form.getByRole("button", { name: "Cancel" }).click();
    await expect(form).toBeHidden();
    await page.reload();
    await hydrated(page.getByRole("button", { name: "Star this board" }));
    await expect(form).toBeHidden();
  });
}

for (const kind of forms.slice(2)) {
  test(`${kind.open}: the form stays closed when saving loads the page`, async ({ page }) => {
    const { form, input } = await halfTyped(page, kind);
    await restartApp(page);
    const loaded = page.waitForEvent("load");
    await input.press("Enter");
    await loaded;
    await hydrated(page.getByRole("button", { name: "Star this board" }));
    await expect(page.getByRole("heading", { name: "Half typed" })).toBeVisible();
    await expect(form).toBeHidden();
  });
}

test("a half-typed card can still be added after another change loads the page", async ({ page }) => {
  const { input } = await halfTyped(page, forms[0]);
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

test("a card is still there after the login ended", async ({ page }) => {
  const { user, board, input } = await halfTyped(page, forms[0]);
  await page.context().clearCookies();
  await input.press("Enter");
  await expect(page).toHaveURL(/\/login/);
  await logInAs(page, user);
  await page.goto(board);
  await expect(input).toHaveValue("Half typed");
});

test("logging out forgets what was typed", async ({ page }) => {
  const { user, board, form } = await halfTyped(page, forms[0]);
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
  const { board, form } = await halfTyped(page, forms[0]);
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
  const { input } = await halfTyped(page, forms[0]);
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

test("list settings that could not come back do not turn up later", async ({ page }) => {
  const { board, form, input } = await halfTyped(page, forms[2]);
  const change = await page.request.patch(`/api/v1${new URL(board).pathname}`, { data: { closed: true } });
  expect(change.ok()).toBe(true);
  await page.reload();
  const reopen = page.getByRole("button", { name: "Reopen board" });
  await hydrated(reopen);
  await expect(form).toBeHidden();
  await reopen.click();
  await page.getByRole("button", { name: forms[2].open, exact: true }).click();
  await expect(input).toHaveValue("Review");
});

for (const kind of forms.slice(0, 2)) {
  test(`${kind.open}: says that it may have been saved when the page loads before the answer`, async ({ page }) => {
    const { form, input } = await halfTyped(page, kind);
    let saved = () => {};
    const done = new Promise<void>((resolve) => (saved = resolve));
    await page.route(/\/api\/v1\/.*(cards|columns)$/, async (route) => {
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
}

test("a limit that was not really changed follows someone else's change through a page load", async ({ page }) => {
  const { board, form } = await halfTyped(page, forms[2]);
  const { columns } = await (await page.request.get(`/api/v1${new URL(board).pathname}`)).json();
  const { id } = columns.find((column: { name: string }) => column.name === "Review");
  const setLimit = async (wipLimit: number) => {
    expect((await page.request.patch(`/api/v1/columns/${id}`, { data: { wipLimit } })).ok()).toBe(true);
    await page.reload();
  };
  const limit = form.getByLabel("Card limit");
  await setLimit(5);
  await expect(limit).toHaveValue("5");
  await limit.fill("05");
  await setLimit(8);
  await expect(limit).toHaveValue("8");
});

test("a new list that may have been saved still says so when the board loads as a whole page", async ({ page }) => {
  const { form, input } = await halfTyped(page, forms[1]);
  await page.route(/\/api\/v1\/.*columns$/, async (route) => {
    await route.fetch();
    await route.abort();
  });
  await restartApp(page);
  const loaded = page.waitForEvent("load");
  await input.press("Enter");
  await loaded;
  await expect(input).toHaveValue("Half typed");
  await expect(form.getByRole("alert")).toContainText("may have been saved");
});

test("a half-typed card is still there after a visit to another page", async ({ page }) => {
  const { input } = await halfTyped(page, forms[0]);
  await homeLink(page).click();
  await expect(home(page)).toBeVisible();
  await page.goBack();
  await expect(input).toHaveValue("Half typed");
});

/** The server saves the card, but nobody hears about it. */
async function loseAnswer(page: Page, then: () => Promise<unknown>) {
  await page.route(/\/api\/v1\/.*cards$/, async (route) => {
    await route.fetch();
    await then();
    await route.abort();
  });
}

test("a card that may have been saved says so after a reload, whatever it said before", async ({ page }) => {
  const { form, input } = await halfTyped(page, forms[0]);
  const boardData = /\/api\/v1\/boards\/[^/]+$/;
  await loseAnswer(page, () => page.route(boardData, (route) => route.abort()));
  await input.press("Enter");
  await expect(form.getByRole("alert")).toContainText("Something went wrong");
  await page.reload();
  await expect(input).toHaveValue("Half typed");
  await expect(form.getByRole("alert")).toContainText("may have been saved");
});

test("a card that may have been saved says so after the login ended", async ({ page }) => {
  const { user, board, form, input } = await halfTyped(page, forms[0]);
  await loseAnswer(page, () => page.context().clearCookies());
  await input.press("Enter");
  await expect(page).toHaveURL(/\/login/);
  await logInAs(page, user);
  await page.goto(board);
  await expect(input).toHaveValue("Half typed");
  await expect(form.getByRole("alert")).toContainText("may have been saved");
});

test("board settings that were saved after all follow the next change through a page load", async ({ page }) => {
  const { board, input } = await halfTyped(page, forms[3]);
  const rename = async (name: string) => {
    expect((await page.request.patch(`/api/v1${new URL(board).pathname}`, { data: { name } })).ok()).toBe(true);
    await page.reload();
  };
  await rename("Half typed");
  await expect(input).toHaveValue("Half typed");
  await rename("Someone else's name");
  await expect(input).toHaveValue("Someone else's name");
});

for (const kind of forms.slice(0, 2)) {
  test(`${kind.open}: what was added while leaving the board does not come back`, async ({ page }) => {
    const { input } = await halfTyped(page, kind);
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route(/\/api\/v1\/.*(cards|columns)$/, async (route) => {
      const response = await route.fetch();
      await held;
      await route.fulfill({ response });
    });
    await input.press("Enter");
    await homeLink(page).click();
    await expect(home(page)).toBeVisible();
    const answered = page.waitForResponse(/\/api\/v1\/.*(cards|columns)$/);
    answer();
    await answered;
    await expect.poll(() => kept(page)).not.toContain("Half typed");
    await page.goBack();
    await expect(input).toHaveValue("");
  });
}

for (const kind of forms.slice(1)) {
  test(`${kind.open}: a form that comes back does not take the focus`, async ({ page }) => {
    const { input } = await halfTyped(page, kind);
    await page.reload();
    await hydrated(input);
    await expect(input).toHaveValue("Half typed");
    await expect(input).not.toBeFocused();
    await expect(input.locator("xpath=ancestor::form")).toBeVisible();
    expect(await page.getByRole("group", { name: "Lists" }).evaluate((lists) => lists.scrollLeft)).toBe(0);
  });
}

for (const how of ["logging out", "a login that ended"]) {
  test(`the next person does not get what was typed in another tab, after ${how}`, async ({ page, context }) => {
    const { board, form } = await halfTyped(page, forms[0]);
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

test("a mistyped limit does not come back as no limit", async ({ page }) => {
  const { form } = await halfTyped(page, forms[2]);
  const limit = form.getByLabel("Card limit");
  await limit.fill("5");
  await limit.press("e");
  await page.reload();
  await expect(limit).toHaveValue("5");
});
