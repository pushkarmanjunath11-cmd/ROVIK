"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { Button } from "@/components/ui/primitives";
import { Wordmark } from "@/components/ui/logo";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "#how", label: "How it works" },
  { href: "#analysis", label: "Analysis" },
  { href: "#engineer", label: "Race engineer" },
  { href: "#compete", label: "Compete" },
  { href: "#pricing", label: "Pricing" },
];

export function MarketingNav() {
  const [open, setOpen] = React.useState(false);
  const [scrolled, setScrolled] = React.useState(false);

  React.useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={cn(
        "sticky top-0 z-40 transition-colors duration-300",
        scrolled
          ? "border-b border-[var(--hairline)] bg-graphite-950/85 backdrop-blur-xl"
          : "border-b border-transparent",
      )}
    >
      <nav className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-6 px-5 lg:px-8">
        <Link href="/" aria-label="APEXLAB home">
          <Wordmark />
        </Link>

        <div className="hidden items-center gap-7 lg:flex">
          {NAV.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="text-sm text-ink-400 transition-colors hover:text-ink-50"
            >
              {item.label}
            </a>
          ))}
        </div>

        <div className="hidden items-center gap-2 lg:flex">
          <Button asChild variant="ghost" size="sm">
            <Link href="/demo">Explore the platform</Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href="/login">Sign in</Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/signup">Start analysing</Link>
          </Button>
        </div>

        <button
          type="button"
          className="rounded-md p-2 text-ink-400 lg:hidden"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label="Toggle navigation"
        >
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </nav>

      {open ? (
        <div className="border-t border-[var(--hairline)] bg-graphite-950 px-5 py-4 lg:hidden">
          <div className="flex flex-col gap-1">
            {NAV.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className="rounded-md px-2 py-2.5 text-sm text-ink-300 hover:bg-graphite-850"
              >
                {item.label}
              </a>
            ))}
          </div>
          <div className="mt-3 flex flex-col gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/demo">Explore the platform</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/signup">Start analysing</Link>
            </Button>
          </div>
        </div>
      ) : null}
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="border-t border-[var(--hairline)] bg-graphite-950">
      <div className="mx-auto max-w-7xl px-5 py-14 lg:px-8">
        <div className="grid gap-10 md:grid-cols-[1.4fr_repeat(3,1fr)]">
          <div>
            <Wordmark />
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-ink-500">
              Telemetry analytics for drivers who want to find every tenth.
            </p>
          </div>
          <FooterColumn
            title="Product"
            links={[
              { href: "/demo", label: "Demo mode" },
              { href: "#analysis", label: "Lap analysis" },
              { href: "#engineer", label: "Race engineer" },
              { href: "#pricing", label: "Pricing" },
            ]}
          />
          <FooterColumn
            title="Platform"
            links={[
              { href: "/docs/bridge", label: "Telemetry bridge" },
              { href: "/docs/api", label: "API" },
              { href: "/leaderboards", label: "Leaderboards" },
              { href: "/status", label: "Status" },
            ]}
          />
          <FooterColumn
            title="Company"
            links={[
              { href: "/legal/privacy", label: "Privacy" },
              { href: "/legal/terms", label: "Terms" },
              { href: "/legal/data", label: "Your data" },
            ]}
          />
        </div>
        <div className="mt-12 flex flex-col gap-3 border-t border-[var(--hairline)] pt-6 text-xs text-ink-600 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} APEXLAB. All rights reserved.</p>
          <p className="max-w-xl text-pretty">
            APEXLAB is an independent analytics platform. It is not affiliated with, endorsed
            by, or connected to Formula 1, the FIA, any Formula 1 team, or any game publisher.
            Circuit and team names are used descriptively.
          </p>
        </div>
      </div>
    </footer>
  );
}

function FooterColumn({
  title,
  links,
}: {
  title: string;
  links: { href: string; label: string }[];
}) {
  return (
    <div>
      <p className="eyebrow mb-3">{title}</p>
      <ul className="space-y-2">
        {links.map((l) => (
          <li key={l.href + l.label}>
            <Link href={l.href} className="text-sm text-ink-400 transition-colors hover:text-ink-50">
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
