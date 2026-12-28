import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Choose a new password · Team Board",
  robots: { index: false },
  // The address holds a secret.
  referrer: "no-referrer",
};

export default function Layout({ children }: LayoutProps<"/reset-password">) {
  return children;
}
