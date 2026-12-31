import { expect, test } from "@playwright/test";
import { ADMIN, TEAM_NAME, e2eEnv } from "./env";
import { waitForLink } from "./mailpit";
import { formError, hydrated, logIn, logInAs, statusMessage, welcome } from "./pages";
import { createMember, newPerson } from "./users";

const WRONG_LOGIN = "Email or password is incorrect.";

test("wrong password shows an error", async ({ page }) => {
  await logIn(page, ADMIN.email, "not-the-password");
  await expect(formError(page)).toHaveText(WRONG_LOGIN);
});

test("logged-out visitors are sent to the login page", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});

test.describe("before the scripts load", () => {
  test.use({ javaScriptEnabled: false });

  test("the login page works and keeps the password out of the address", async ({ page }) => {
    await page.goto("/login?reset=1");
    await expect(page.getByRole("heading", { name: "Log in to Team Board" })).toBeVisible();
    await expect(page.getByText("Password changed. Log in with your new password.")).toBeVisible();
    await page.getByLabel("Email").fill(ADMIN.email);
    await page.getByLabel("Password").fill("typed-too-early");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByLabel("Password")).toHaveValue("");
    expect(page.url()).not.toContain("typed-too-early");
  });

  test("the reset page works and keeps the password out of the address", async ({ page }) => {
    await page.goto("/reset-password?token=unused");
    await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
    await page.getByLabel("New password").fill("typed-too-early");
    await page.getByLabel("Confirm password").fill("typed-too-early");
    await page.getByRole("button", { name: "Save password" }).click();
    await expect(page.getByLabel("New password")).toHaveValue("");
    expect(page.url()).not.toContain("typed-too-early");
  });
});

test("a signed-in page renews the session", async ({ page }) => {
  await logInAs(page, ADMIN);
  await Promise.all([page.waitForRequest("**/api/auth/get-session", { timeout: 15_000 }), page.reload()]);
});

test("using a page that stays in front renews the session again", async ({ page }) => {
  await page.clock.install();
  const renewed = () => page.waitForResponse("**/api/auth/get-session", { timeout: 15_000 });
  await Promise.all([renewed(), logInAs(page, ADMIN)]);

  await page.clock.fastForward("06:00");
  await Promise.all([renewed(), page.keyboard.press("Shift")]);
  await page.clock.fastForward("06:00");
  await Promise.all([renewed(), page.mouse.click(5, 5)]);
});

test("a used invite link says what to do next", async ({ page }) => {
  await page.goto("/invite/not-a-real-token");
  const create = page.getByRole("button", { name: "Create account" });
  await hydrated(create);
  await page.getByLabel("Your name").fill("Sita");
  await page.getByLabel("Password", { exact: true }).fill("a-strong-password");
  await page.getByLabel("Confirm password").fill("a-strong-password");
  await create.click();
  await expect(formError(page)).toHaveText(
    "This invite link is invalid or has expired. Ask an admin for a new invite.",
  );
});

test("admin invites a member, who accepts and lands on home", async ({ page, browser }) => {
  const person = newPerson();

  await logInAs(page, ADMIN);
  await page.goto("/admin/users");
  const form = page.getByRole("form", { name: "Invite someone" });
  await hydrated(form);
  await form.getByLabel("Email").fill(person.email);
  await form.getByLabel("Role").selectOption("member");
  await form.getByLabel("Team").selectOption({ label: TEAM_NAME });
  await form.getByRole("button", { name: "Send invite" }).click();
  await expect(statusMessage(page, `Invite sent to ${person.email}`)).toBeVisible();

  const link = await waitForLink(person.email, new RegExp(`${e2eEnv.APP_URL}/invite/[A-Za-z0-9_-]+`));

  const inviteeContext = await browser.newContext();
  const invitee = await inviteeContext.newPage();
  await invitee.goto(link);
  const create = invitee.getByRole("button", { name: "Create account" });
  await hydrated(create);
  await invitee.getByLabel("Your name").fill(person.name);
  await invitee.getByLabel("Password", { exact: true }).fill(person.password);
  await invitee.getByLabel("Confirm password").fill(person.password);
  await create.click();

  await expect(welcome(invitee, person.name)).toBeVisible();
  await expect(invitee.getByText(`Member · ${TEAM_NAME}`)).toBeVisible();
  await inviteeContext.close();
});

test("a password reset by email replaces the old password", async ({ page }) => {
  const person = await createMember();
  const newPassword = "another-strong-password";

  await page.goto("/login");
  await page.getByRole("link", { name: "Forgot password?" }).click();
  const send = page.getByRole("button", { name: "Send reset link" });
  await hydrated(send);
  await page.getByLabel("Email").fill(person.email);
  await send.click();
  await expect(statusMessage(page, "we've sent a reset link")).toBeVisible();

  await page.goto(await waitForLink(person.email, new RegExp(`${e2eEnv.APP_URL}/api/auth/reset-password/\\S+`)));
  const save = page.getByRole("button", { name: "Save password" });
  await hydrated(save);
  await page.getByLabel("New password").fill(newPassword);
  await page.getByLabel("Confirm password").fill(newPassword);
  await save.click();
  await expect(page).toHaveURL(/\/login\?reset=1$/);

  await logIn(page, person.email, person.password);
  await expect(formError(page)).toHaveText(WRONG_LOGIN);
  await logInAs(page, { ...person, password: newPassword });
});

test("a member sees no admin links and is sent home from an admin page", async ({ page }) => {
  const person = await createMember();
  await logInAs(page, person);
  const adminNav = page.getByRole("navigation", { name: "Admin" });
  await expect(adminNav).toHaveCount(0);

  await page.goto("/admin/users");
  await expect(page).toHaveURL(`${e2eEnv.APP_URL}/`);
  await expect(welcome(page, person.name)).toBeVisible();
  await expect(adminNav).toHaveCount(0);
});

test("deactivating a member ends their session and blocks logging in", async ({ page, browser }) => {
  const person = await createMember();
  const memberContext = await browser.newContext();
  const member = await memberContext.newPage();
  await logInAs(member, person);

  await logInAs(page, ADMIN);
  await expect(page.getByRole("navigation", { name: "Admin" })).toBeVisible();
  await page.goto("/admin/users");
  const deactivate = page.getByRole("button", { name: `Deactivate ${person.name}` });
  await hydrated(deactivate);
  await deactivate.click();
  const dialog = page.getByRole("dialog", { name: `Deactivate ${person.name}?` });
  await dialog.getByRole("button", { name: "Deactivate", exact: true }).click();
  await expect(statusMessage(page, `${person.name} deactivated`)).toBeVisible();

  await member.reload();
  await expect(member).toHaveURL(/\/login$/);
  await logIn(member, person.email, person.password);
  await expect(formError(member)).toHaveText(WRONG_LOGIN);
  await memberContext.close();
});

test("after logging out, home leads to the login page", async ({ page }) => {
  const person = await createMember();
  await logInAs(page, person);

  const logOut = page.getByRole("button", { name: "Log out" });
  await hydrated(logOut);
  await logOut.click();
  await expect(page).toHaveURL(/\/login$/);

  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});

test("a page is gone after its login ended, also when the connection is lost right then", async ({ page, context }) => {
  const person = await createMember("team_lead");
  const name = page.getByRole("banner").getByText(person.name);
  /** The server answers, and nothing gets through after that. */
  const lastAnswer = (url: string, status?: number) =>
    page.route(url, async (route) => {
      const response = await route.fetch();
      await context.setOffline(true);
      await route.fulfill({ response, status, ...(status && { json: { error: { code: "UNAUTHENTICATED", message: "" } } }) });
    });

  await logInAs(page, person);
  const logOut = page.getByRole("button", { name: "Log out" });
  await hydrated(logOut);
  await lastAnswer("**/api/auth/sign-out");
  await logOut.click();
  await expect(name).toHaveCount(0);

  await context.setOffline(false);
  await logInAs(page, person);
  const create = page.getByRole("button", { name: "Create board" });
  await hydrated(create);
  await create.click();
  await page.getByLabel("Board name").fill("Not saved");
  await lastAnswer("**/api/v1/boards", 401);
  await page.getByLabel("Board name").press("Enter");
  await expect(name).toHaveCount(0);
});

test("a link on the login page that is used while offline says why it waits", async ({ page, context }) => {
  await page.goto("/login");
  const forgot = page.getByRole("link", { name: "Forgot password?" });
  await hydrated(forgot);
  await context.setOffline(true);
  await forgot.click();
  await expect(page.getByRole("status").filter({ hasText: "You are offline" })).toBeVisible();
  await context.setOffline(false);
  await expect(page).toHaveURL(/\/forgot-password$/);
});
