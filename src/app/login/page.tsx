import { connection } from "next/server";
import { LoginForm } from "./login-form";

export default async function LoginPage() {
  // Rendered per request, as the form reads the address. A prerendered page would be empty until its scripts load.
  await connection();
  return <LoginForm />;
}
