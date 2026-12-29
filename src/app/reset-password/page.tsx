import { connection } from "next/server";
import { ResetForm } from "./reset-form";

export default async function ResetPasswordPage() {
  // Rendered per request, as the form reads the address. A prerendered page would be empty until its scripts load.
  await connection();
  return <ResetForm />;
}
