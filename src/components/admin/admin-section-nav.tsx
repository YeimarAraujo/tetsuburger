"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ADMIN_SECTIONS, type AdminSectionKey } from "@/config/admin-nav";
import { cn } from "@/lib/utils";

export function AdminSectionNav({ section }: { section: AdminSectionKey }) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Secciones"
      className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-2xl border bg-muted/70 p-1"
    >
      {ADMIN_SECTIONS[section].map((item, index) => {
        const active = pathname === item.href;

        return (
          <Link
            key={`${section}-${index}`}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "shrink-0 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-offset-[-3px]",
              active
                ? "bg-background text-foreground shadow-sm ring-1 ring-foreground/5"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
