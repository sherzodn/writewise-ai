"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui";

const LINKS = [
  { href: "/", label: "Today" },
  { href: "/diagnostic", label: "Diagnostic" },
  { href: "/practice", label: "Practice" },
  { href: "/vocabulary", label: "Vocabulary" },
  { href: "/collocations", label: "Collocations" },
  { href: "/gym", label: "Sentence Gym" },
  { href: "/paragraphs", label: "Paragraph Lab" },
  { href: "/phrases", label: "Phrases" },
  { href: "/writing", label: "Writing" },
  { href: "/mock", label: "Mock exam" },
  { href: "/progress", label: "Progress" },
  { href: "/mistakes", label: "Mistake Bank" },
  { href: "/settings", label: "Settings" },
];

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="mx-auto max-w-5xl overflow-x-auto px-2">
      <ul className="flex gap-1 whitespace-nowrap">
        {LINKS.map((l) => {
          const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
          return (
            <li key={l.href}>
              <Link
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-block border-b-2 px-3 py-2 text-sm",
                  active ? "border-brand-600 font-medium text-brand-900" : "border-transparent text-slate-600 hover:text-slate-900",
                )}
              >
                {l.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
