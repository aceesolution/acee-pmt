"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { AuthCard, ErrorText, Field, SubmitButton, linkClass } from "@/components/ui";
import { api } from "@/lib/api-client";
import { authClient } from "@/lib/auth-client";
import { authError, inviteFailure } from "@/lib/auth-messages";
import { MIN_PASSWORD_LENGTH, passwordProblem } from "@/lib/password-policy";
import { noticeLogin } from "@/lib/typed";

type FieldError = { field: "name" | "password" | "confirm"; message: string };

// A no-break space, so that a narrow card does not split the name over two lines.
const TITLE = "Create your Team\u00a0Board account";

export default function AcceptInvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [deadLink, setDeadLink] = useState<string | null>(null);
  const [problem, setProblem] = useState<FieldError | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name"));
    const password = String(form.get("password"));
    const found = passwordProblem(password, String(form.get("confirm")));
    setProblem(found);
    setError(null);
    if (found) return;
    setPending(true);
    let email: string;
    try {
      const accepted = await api<{ user: { email: string } }>("/invites/accept", {
        method: "POST",
        body: { token, name, password },
      });
      email = accepted.user.email;
    } catch (err) {
      setPending(false);
      const failure = inviteFailure(err);
      if (failure.kind === "link") setDeadLink(failure.message);
      else if (failure.kind === "field") setProblem(failure);
      else setError(failure.message);
      return;
    }
    // The account exists now and the link is used up, so a failed sign-in goes to the login page.
    if (await authError(authClient.signIn.email({ email, password }))) {
      router.push("/login?created=1");
      return;
    }
    noticeLogin();
    router.push("/");
    router.refresh();
  }

  if (deadLink) {
    return (
      <AuthCard title={TITLE}>
        <ErrorText>{deadLink}</ErrorText>
        <p className="text-sm">
          <Link href="/login" className={linkClass}>
            Go to log in
          </Link>
        </p>
      </AuthCard>
    );
  }

  const errorFor = (field: FieldError["field"]) => (problem?.field === field ? problem.message : undefined);

  return (
    <AuthCard title={TITLE}>
      <form method="post" onSubmit={onSubmit} className="space-y-4">
        <Field label="Your name" name="name" autoComplete="name" required error={errorFor("name")} />
        <Field
          label="Password"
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
        <SubmitButton pending={pending}>Create account</SubmitButton>
      </form>
    </AuthCard>
  );
}
