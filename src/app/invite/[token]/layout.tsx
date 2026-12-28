import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Create your account · Team Board",
  robots: { index: false },
  // The address holds a secret.
  referrer: "no-referrer",
};

export default function Layout({ children }: LayoutProps<"/invite/[token]">) {
  return children;
}
