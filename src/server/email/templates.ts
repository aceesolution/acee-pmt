export type EmailKind = "reset" | "invite";
export type EmailMessage = { kind: EmailKind; to: string; subject: string; text: string; html: string };

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function layout(bodyHtml: string): string {
  return `<!doctype html><html><body style="font-family:system-ui,sans-serif;line-height:1.5;color:#111">${bodyHtml}</body></html>`;
}

export function inviteEmail(input: { to: string; inviterName: string; url: string }): EmailMessage {
  const inviter = escapeHtml(input.inviterName);
  const url = escapeHtml(input.url);
  return {
    kind: "invite",
    to: input.to,
    subject: "You're invited to Team Board",
    text: `${input.inviterName} invited you to Team Board.\n\nCreate your account: ${input.url}\n\nThis link expires in 7 days.`,
    html: layout(
      `<p>${inviter} invited you to Team Board.</p><p><a href="${url}">Create your account</a></p><p>This link expires in 7 days.</p>`,
    ),
  };
}

export function resetPasswordEmail(input: { to: string; name: string; url: string }): EmailMessage {
  const name = escapeHtml(input.name);
  const url = escapeHtml(input.url);
  return {
    kind: "reset",
    to: input.to,
    subject: "Reset your Team Board password",
    text: `Hi ${input.name},\n\nReset your password: ${input.url}\n\nThis link expires in 1 hour. If you didn't ask for this, ignore this email.`,
    html: layout(
      `<p>Hi ${name},</p><p><a href="${url}">Reset your password</a></p><p>This link expires in 1 hour. If you didn't ask for this, ignore this email.</p>`,
    ),
  };
}
