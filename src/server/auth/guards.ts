import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getSessionUser, type SessionUser } from "./session";

// Read once per render, however many layouts and pages ask.
const currentUser = cache(async () => getSessionUser(await headers()));

/**
 * Every signed-in page calls this, or `requireAdmin`, before it reads anything. A layout's check is
 * not enough: layouts are not re-run on navigation, and a layout's redirect does not stop the page.
 */
export async function requireUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  return user;
}
