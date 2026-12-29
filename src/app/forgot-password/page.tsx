"use client";

import Link from "next/link";
import { useState } from "react";
import { AuthCard, ErrorText, Field, SubmitButton, linkClass } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { authError, forgotPasswordError } from "@/lib/auth-messages";

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const email = String(new FormData(event.currentTarget).get("email"));
    const failed = await authError(authClient.requestPasswordReset({ email, redirectTo: "/reset-password" }));
    setPending(false);
    // The server answers alike whether or not the email has an account.
    if (failed) setError(forgotPasswordError(failed));
    else setSent(true);
  }

  return (
    <AuthCard title="Reset your password">
      {sent ? (
        <p role="status">If that email has an account, we&apos;ve sent a reset link. It expires in 1 hour.</p>
      ) : (
        <form method="post" onSubmit={onSubmit} className="space-y-4">
          <Field label="Email" name="email" type="email" autoComplete="email" required />
          <ErrorText>{error}</ErrorText>
          <SubmitButton pending={pending}>Send reset link</SubmitButton>
        </form>
      )}
      <p className="text-sm">
        <Link href="/login" className={linkClass}>
          Back to log in
        </Link>
      </p>
    </AuthCard>
  );
}
