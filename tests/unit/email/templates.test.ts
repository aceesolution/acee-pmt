import { describe, expect, it } from "vitest";
import { inviteEmail, resetPasswordEmail } from "@/server/email/templates";

describe("inviteEmail", () => {
  it("includes the link in text and html, addressed to the invitee", () => {
    const msg = inviteEmail({ to: "a@x.com", inviterName: "Sita", url: "http://app/invite/abc" });
    expect(msg.to).toBe("a@x.com");
    expect(msg.kind).toBe("invite");
    expect(msg.subject).toContain("Team Board");
    expect(msg.text).toContain("http://app/invite/abc");
    expect(msg.html).toContain('href="http://app/invite/abc"');
  });

  it("escapes HTML in the inviter's name", () => {
    const msg = inviteEmail({ to: "a@x.com", inviterName: "<b>Bob</b>", url: "http://app/i/1" });
    expect(msg.html).not.toContain("<b>Bob</b>");
    expect(msg.html).toContain("&lt;b&gt;Bob&lt;/b&gt;");
  });
});

describe("resetPasswordEmail", () => {
  it("includes the link and says it expires in 1 hour", () => {
    const msg = resetPasswordEmail({ to: "a@x.com", name: "Ram", url: "http://app/reset?token=t" });
    expect(msg.kind).toBe("reset");
    expect(msg.text).toContain("http://app/reset?token=t");
    expect(msg.text).toContain("1 hour");
  });

  it("escapes HTML in the name", () => {
    const msg = resetPasswordEmail({ to: "a@x.com", name: "<b>Bob</b>", url: "http://app/reset?token=t" });
    expect(msg.html).not.toContain("<b>Bob</b>");
    expect(msg.html).toContain("&lt;b&gt;Bob&lt;/b&gt;");
  });
});
