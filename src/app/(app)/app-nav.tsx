"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Wordmark } from "@/components/ui";

const adminLinks = [
  { href: "/admin/users", label: "Users" },
  { href: "/admin/teams", label: "Teams" },
  { href: "/admin/projects", label: "Projects" },
];

const linkBase =
  "flex min-h-11 items-center border-bs-2 border-be-2 border-transparent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink aria-[current=page]:border-be-accent";

export function AppNav({ isAdmin }: { isAdmin: boolean }) {
  const pathname = usePathname();
  const current = (href: string) => (pathname === href ? "page" : undefined);

  return (
    <>
      <Link href="/" aria-current={current("/")} className={`${linkBase} shrink-0`}>
        <Wordmark />
      </Link>
      {isAdmin && (
        // On its own row on a phone.
        <nav aria-label="Admin" className="order-last flex basis-full gap-5 text-sm font-semibold sm:order-none sm:basis-auto">
          {adminLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={current(link.href)}
              className={`${linkBase} text-muted hover:text-ink active:text-ink aria-[current=page]:text-ink`}
            >
              {link.label}
            </Link>
          ))}
        </nav>
      )}
    </>
  );
}
