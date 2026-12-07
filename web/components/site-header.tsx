"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { setTheme } from "../lib/settings.ts";
import { useInBrowser, useSettings } from "./hooks.ts";

const NAV: { href: string; label: string; under: string[] }[] = [
  { href: "/", label: "Home", under: [] },
  { href: "/round", label: "Round", under: ["/round"] },
  { href: "/history", label: "History", under: ["/history", "/report"] },
  { href: "/progress", label: "Progress", under: ["/progress"] },
  { href: "/settings", label: "Settings", under: ["/settings"] },
];

export function ThemeButton({ quiet = true }: { quiet?: boolean }) {
  const { theme } = useSettings();
  const inBrowser = useInBrowser();
  const next = theme === "dark" ? "light" : "dark";
  return (
    // Before hydration the stored theme is not known, so the label waits for it and the button holds its place.
    <button className={quiet ? "btn btn--quiet" : "btn"} type="button" onClick={() => setTheme(next)} disabled={!inBrowser}>
      {`Switch to ${next}`}
    </button>
  );
}

export function SiteHeader() {
  const path = usePathname();
  const current = (item: (typeof NAV)[number]) => (item.href === "/" ? path === "/" : item.under.some((prefix) => path.startsWith(prefix)));
  return (
    <header className="row">
      <div className="gutter" />
      <div className="body flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-rule">
        <Link href="/" className="brand">
          Sparq
        </Link>
        <nav aria-label="Main" className="order-3 flex w-full flex-wrap gap-1 wide:order-none wide:w-auto">
          {NAV.map((item) => (
            <Link key={item.href} href={item.href} className="navlink" aria-current={current(item) ? "page" : undefined}>
              {item.label}
            </Link>
          ))}
        </nav>
        <ThemeButton />
      </div>
    </header>
  );
}
