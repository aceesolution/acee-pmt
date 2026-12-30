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
  await restartApp(page);
  await page.context().clearCookies();
  await input.press("Enter");
  await expect(page).toHaveURL(/\/login/);
  await page.unroute(pageData);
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
