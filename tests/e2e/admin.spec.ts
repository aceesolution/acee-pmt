import { type Page, expect, test } from "@playwright/test";
import { ADMIN, TEAM_NAME } from "./env";
import { hydrated, logInAs, statusMessage } from "./pages";
import { createMember, newPerson } from "./users";

const uniqueName = (prefix: string) => newPerson().name.replace("Member", prefix);

/** Opens an admin page as the admin and waits until its buttons work. */
async function openAdmin(page: Page, path: "teams" | "projects" | "users", button: string) {
  await logInAs(page, ADMIN);
  await page.goto(`/admin/${path}`);
  await hydrated(page.getByRole("button", { name: button }));
}

/** Makes every change to a user fail, as when the server cannot be reached. */
const failUserChanges = (page: Page) => page.route("**/api/v1/users/*", (route) => route.abort());

test("a team rename that failed leaves no error behind", async ({ page }) => {
  const name = uniqueName("Team");
  await openAdmin(page, "teams", "Create team");
  await page.getByLabel("New team name").fill(name);
  const create = page.getByRole("button", { name: "Create team" });
  await create.click();
  await expect(statusMessage(page, `Team ${name} created`)).toBeVisible();
  await expect(create).toBeFocused();

  const row = page.getByRole("listitem").filter({ hasText: name });
  await row.getByRole("button", { name: `Rename ${name}` }).click();
  const input = page.getByLabel(`New name for ${name}`);
  const editing = page.getByRole("listitem").filter({ has: input });
  await input.fill("   ");
  await editing.getByRole("button", { name: "Save" }).click();
  await expect(editing.getByRole("alert")).toHaveText("Enter a name");

  await input.fill(name);
  await editing.getByRole("button", { name: "Save" }).click();
  await expect(input).toHaveCount(0);
  await expect(row).toBeVisible();
  await expect(row.getByRole("alert")).toHaveCount(0);
});

test("a project form says which field is wrong and keeps the focus", async ({ page }) => {
  const name = uniqueName("Project");
  await openAdmin(page, "projects", "Create project");
  const form = page.getByRole("form", { name: "Create project" });
  const create = form.getByRole("button", { name: "Create project" });
  const client = form.getByLabel("Client");
  await form.getByLabel("Project name").fill(name);
  await client.fill("   ");
  await form.getByLabel("Team").selectOption({ label: TEAM_NAME });
  await create.click();
  await expect(client).toHaveAccessibleDescription("Enter a name");
  await expect(client).toHaveAttribute("aria-invalid", "true");
  await expect(form.getByLabel("Project name")).not.toHaveAttribute("aria-invalid");
  await expect(form.getByRole("alert")).toHaveCount(1);
  await expect(create).toBeFocused();

  await client.fill("Acme");
  await create.click();
  await expect(statusMessage(page, `Project ${name} created`)).toBeVisible();
  await expect(create).toBeFocused();

  await page.getByRole("button", { name: `Edit ${name}` }).click();
  const edit = page.getByRole("form", { name: `Edit ${name}` });
  await edit.getByLabel("Client").fill("   ");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit.getByLabel("Client")).toHaveAccessibleDescription("Enter a name");
  await edit.getByLabel("Client").fill("Acme");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);

  await page.getByRole("button", { name: `Archive ${name}` }).click();
  await expect(statusMessage(page, `${name} archived`)).toBeVisible();
  const restore = page.getByRole("button", { name: `Restore ${name}` });
  await expect(restore).toBeFocused();
  await restore.click();
  await expect(statusMessage(page, `${name} restored`)).toBeVisible();
  await expect(page.getByRole("button", { name: `Archive ${name}` })).toBeFocused();
});

test("an invite is revoked once, and the focus moves to the list's heading", async ({ page }) => {
  const { email } = newPerson();
  await openAdmin(page, "users", "Send invite");
  const form = page.getByRole("form", { name: "Invite someone" });
  await form.getByLabel("Email").fill(email);
  await form.getByLabel("Team").selectOption({ label: TEAM_NAME });
  const send = form.getByRole("button", { name: "Send invite" });
  await send.click();
  await expect(statusMessage(page, `Invite sent to ${email}`)).toBeVisible();
  await expect(send).toBeFocused();

  // The refreshed page is held back, so that the second click comes between the API's answer and the new list.
  await page.route("**/admin/users*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  let sent = 0;
  page.on("request", (request) => (sent += request.method() === "DELETE" ? 1 : 0));
  const revoke = page.getByRole("button", { name: `Revoke invite for ${email}` });
  const answered = page.waitForResponse((response) => response.request().method() === "DELETE");
  await revoke.click();
  await answered;
  await revoke.dispatchEvent("click");
  await expect(statusMessage(page, `Invite for ${email} revoked`)).toBeVisible();
  await expect(revoke).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Pending invites" })).toBeFocused();
  expect(sent).toBe(1);
});

test("a save with nothing changed clears the error of the failed one", async ({ page }) => {
  const person = await createMember();
  await openAdmin(page, "users", "Send invite");
  await failUserChanges(page);
  await page.getByRole("button", { name: `Edit ${person.name}` }).click();
  const edit = page.getByRole("form", { name: `Edit ${person.name}` });
  await edit.getByLabel("Role").selectOption("team_lead");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit.getByRole("alert")).toBeVisible();

  await edit.getByLabel("Role").selectOption("member");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
});

test("a confirmation keeps the focus on failure and announces success once it is closed", async ({ page }) => {
  const person = await createMember();
  await openAdmin(page, "users", "Send invite");
  await failUserChanges(page);
  await page.getByRole("button", { name: `Deactivate ${person.name}` }).click();
  const dialog = page.getByRole("dialog", { name: `Deactivate ${person.name}?` });
  const confirm = dialog.getByRole("button", { name: "Deactivate", exact: true });
  await confirm.click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(confirm).toBeFocused();
  await page.unrouteAll();

  // A modal hides the rest of the page from screen readers, so a message added before it has closed is lost.
  const closedFirst = page.evaluate(
    (message) =>
      new Promise<boolean>((resolve) => {
        let closed = false;
        const observer = new MutationObserver(() => {
          if (document.body.textContent.includes(message)) {
            observer.disconnect();
            resolve(closed);
          }
          closed = !document.querySelector("dialog[open]");
        });
        observer.observe(document.body, { subtree: true, childList: true, characterData: true });
      }),
    `${person.name} deactivated`,
  );
  await confirm.click();
  await expect(statusMessage(page, `${person.name} deactivated`)).toBeVisible();
  expect(await closedFirst).toBe(true);
  await expect(page.getByRole("button", { name: `Reactivate ${person.name}` })).toBeFocused();
});
