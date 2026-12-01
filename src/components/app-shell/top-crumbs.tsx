"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavItem } from "@/lib/nav";

const SUB: Record<string, string> = {
  new: "New",
  quick: "Quick quote",
  edit: "Edit",
  compare: "Compare",
  holidays: "Holidays",
  playground: "Playground",
  release: "Release",
  return: "Return",
};

/** Where am I: section from the nav, then the sub-page. */
export function TopCrumbs({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  const section = items
    .filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
  if (!section) return null;
  const rest = pathname.slice(section.href.length).split("/").filter(Boolean);
  const sub = rest.length ? (SUB[rest[rest.length - 1]] ?? SUB[rest[0]] ?? "Details") : null;
  return (
    <nav aria-label="Breadcrumb" className="min-w-0 truncate text-sm">
      {sub ? (
        <>
          <Link href={section.href} className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
            {section.label}
          </Link>
          <span className="mx-1.5 text-muted-foreground" aria-hidden>
            /
          </span>
          <span className="font-semibold" aria-current="page">
            {sub}
          </span>
        </>
      ) : (
        <span className="font-semibold" aria-current="page">
          {section.label}
        </span>
      )}
    </nav>
  );
}
