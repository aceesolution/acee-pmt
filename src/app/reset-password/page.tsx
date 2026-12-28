"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AuthCard, ErrorText, Field, SubmitButton, linkClass } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { authError, resetFailure } from "@/lib/auth-messages";
import { MIN_PASSWORD_LENGTH, type PasswordProblem, passwordProblem } from "@/lib/password-policy";

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetForm />
    </Suspense>
  );
}

function ResetForm() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token");
  const [deadLink, setDeadLink] = useState(!token || params.has("error"));
  const [problem, setProblem] = useState<PasswordProblem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password"));
    const found = passwordProblem(password, String(form.get("confirm")));
    setProblem(found);
    setError(null);
    if (found) return;
    setPending(true);
    const failed = await authError(authClient.resetPassword({ newPassword: password, token: token ?? "" }));
    if (!failed) {
      router.push("/login?reset=1");
      return;
    }
    setPending(false);
    const failure = resetFailure(failed);
    if (failure.kind === "link") setDeadLink(true);
    else if (failure.kind === "password") setProblem({ field: "password", message: failure.message });
    else setError(failure.message);
  }

  if (deadLink) {
    return (
      <AuthCard title="Reset your password">
        <ErrorText>This reset link is invalid or has expired.</ErrorText>
        <p className="text-sm">
          <Link href="/forgot-password" className={linkClass}>
            Request a new link
          </Link>
        </p>
      </AuthCard>
    );
  }

  const errorFor = (field: PasswordProblem["field"]) => (problem?.field === field ? problem.message : undefined);

  return (
    <AuthCard title="Choose a new password">
      <form method="post" onSubmit={onSubmit} className="space-y-4">
        <Field
          label="New password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
          error={errorFor("password")}
        />
        <Field
          label="Confirm password"
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
          error={errorFor("confirm")}
        />
        <ErrorText>{error}</ErrorText>
        <SubmitButton pending={pending}>Save password</SubmitButton>
      </form>
    </AuthCard>
  );
}
