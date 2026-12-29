import { type Page, expect, test } from "@playwright/test";
import { createBoard, uniqueName } from "./board-steps";
import { hydrated, logInAs } from "./pages";
import { createMember } from "./users";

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

test("a lead adds a list at the end", async ({ page }) => {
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
});

test("a member can collapse a list, which is remembered, but not add one", async ({ page, browser }) => {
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
