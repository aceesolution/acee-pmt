import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Log in · Team Board",
  robots: { index: false },
};

export default function Layout({ children }: LayoutProps<"/login">) {
  return children;
}
