import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Reset your password · Team Board",
  robots: { index: false },
};

export default function Layout({ children }: LayoutProps<"/forgot-password">) {
  return children;
}
