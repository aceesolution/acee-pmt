"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AuthCard, ErrorText, Field, SubmitButton, linkClass } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { authError, loginError, loginNotice } from "@/lib/auth-messages";

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const notice = loginNotice(useSearchParams());
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    const failed = await authError(
      authClient.signIn.email({ email: String(form.get("email")), password: String(form.get("password")) }),
    );
    if (failed) {
      setPending(false);
      setError(loginError(failed));
      return;
    }
    // Still pending: this page is on its way out.
    router.push("/");
    router.refresh();
  }

  return (
    <AuthCard title="Log in to Team Board">
      {notice && <p className="rounded-lg bg-success-soft px-3 py-2 text-sm font-medium text-success">{notice}</p>}
      {/* method="post": a submit before the script loads must not put the password in the address. */}
      <form method="post" onSubmit={onSubmit} className="space-y-4">
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required />
        <ErrorText>{error}</ErrorText>
        <SubmitButton pending={pending}>Log in</SubmitButton>
      </form>
      <p className="text-sm">
        <Link href="/forgot-password" className={linkClass}>
          Forgot password?
        </Link>
      </p>
    </AuthCard>
  );
}
