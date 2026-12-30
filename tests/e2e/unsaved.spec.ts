import { type Page, expect, test } from "@playwright/test";
import { createBoard, uniqueName } from "./board-steps";
import { logInAs } from "./pages";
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

/** Follows a link, and stays when the browser asks. */
async function stay(page: Page) {
  const asked = page.waitForEvent("dialog", { timeout: 10_000 });
  await homeLink(page).click();
  const question = await asked;
  expect(question.type()).toBe("beforeunload");
  await question.dismiss();
}

const forms = [
  { open: "Add a card to Review", form: "Add a card to Review", field: "Card title" },
  { open: "Add a list", form: "Add a list", field: "List name" },
  { open: "Settings for Review", form: "Settings for Review", field: "List name" },
  { open: "Board settings", form: "Board settings", field: "Board name" },
];

for (const { open, form, field } of forms) {
  test(`${open}: the browser asks before a page load drops what was typed`, async ({ page }) => {
    await logInAs(page, await createMember("team_lead"));
    await createBoard(page, uniqueName());
    const board = page.url();
    await page.getByRole("button", { name: open, exact: true }).click();
    const input = page.getByRole("form", { name: form }).getByLabel(field);
    await input.fill("Half typed");
    await restartApp(page);
    // The second time has to ask as well.
    for (let time = 0; time < 2; time++) {
      await stay(page);
      await expect(page).toHaveURL(board);
      await expect(input).toHaveValue("Half typed");
    }

    // The page still shows changes.
    await page.unroute(pageData);
    await input.press("Enter");
    await expect(page.getByText("Half typed").first()).toBeVisible();
    // Nothing is left to ask about.
    await restartApp(page);
    let questions = 0;
    page.on("dialog", (question) => {
      questions++;
      void question.accept();
    });
    await homeLink(page).click();
    await expect(home(page)).toBeVisible();
    expect(questions).toBe(0);
  });
}

test("leaving all the same loads the next page", async ({ page }) => {
  await logInAs(page, await createMember("team_lead"));
  await createBoard(page, uniqueName());
  await page.getByRole("button", { name: "Add a list", exact: true }).click();
  await page.getByRole("form", { name: "Add a list" }).getByLabel("List name").fill("Half typed");
  await restartApp(page);
  page.once("dialog", (question) => question.accept());
  await homeLink(page).click();
  await expect(home(page)).toBeVisible();
});
