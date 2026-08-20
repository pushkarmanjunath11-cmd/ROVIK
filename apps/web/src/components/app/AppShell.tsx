"use client";

/**
 * Authenticated application shell.
 *
 * A fixed rail on desktop and a bottom bar on mobile — not the same navigation shrunk,
 * because a telemetry platform on a phone is used for different things (checking a live
 * session, glancing at a lap) than on a 1440px workstation.
 */

import {
  Activity,
  BarChart3,
  Cable,
  Brain,
  GitCompareArrows,
  Home,
  LogOut,
  Settings,
  Shield,
  Trophy,
  Users,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as React from "react";

import { Wordmark } from "@/components/ui/logo";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/overlay";
import { Badge, StatusDot } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export interface ShellUser {
  displayName: string;
  username: string;
  email: string;
  avatarUrl: string | null;
  planName: string;
  isAdmin: boolean;
}

export interface ShellDeviceState {
  online: boolean;
  name: string | null;
  liveSessionId: string | null;
}

const PRIMARY = [
  { href: "/dashboard", label: "Dashboard", icon: Home },
  { href: "/laps", label: "Laps", icon: BarChart3 },
  { href: "/compare", label: "Compare", icon: GitCompareArrows },
  { href: "/coach", label: "Race engineer", icon: Brain },
  { href: "/live", label: "Live", icon: Activity },
  { href: "/leaderboards", label: "Leaderboards", icon: Trophy },
  { href: "/leagues", label: "Leagues", icon: Users },
  { href: "/garage", label: "Garage", icon: Wrench },
];

const MOBILE = [
  { href: "/dashboard", label: "Home", icon: Home },
  { href: "/laps", label: "Laps", icon: BarChart3 },
  { href: "/live", label: "Live", icon: Activity },
  { href: "/settings/devices", label: "Devices", icon: Cable },
];

export function AppShell({
  user,
  device,
  children,
}: {
  user: ShellUser;
  device: ShellDeviceState;
  children: React.ReactNode;
}) {
  const pathname = usePathname();

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[240px_1fr]">
      {/* --------------------------------------------------------- rail -- */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-[var(--hairline)] bg-graphite-900 lg:flex">
        <div className="px-5 py-5">
          <Link href="/dashboard" aria-label="APEXLAB dashboard">
            <Wordmark size="sm" />
          </Link>
        </div>

        <nav className="flex-1 space-y-0.5 px-3">
          {PRIMARY.map((item) => (
            <NavLink key={item.href} {...item} active={isActive(pathname, item.href)} />
          ))}
          <div className="!mt-6 space-y-0.5 border-t border-[var(--hairline)] pt-4">
            <NavLink
              href="/settings/devices"
              label="Devices"
              icon={Cable}
              active={isActive(pathname, "/settings/devices")}
              trailing={
                <span className="flex items-center gap-1.5">
                  <StatusDot state={device.online ? "online" : "offline"} />
                </span>
              }
            />
            <NavLink
              href="/settings"
              label="Settings"
              icon={Settings}
              active={pathname === "/settings"}
            />
            {user.isAdmin ? (
              <NavLink
                href="/admin"
                label="Admin"
                icon={Shield}
                active={isActive(pathname, "/admin")}
              />
            ) : null}
          </div>
        </nav>

        <div className="border-t border-[var(--hairline)] p-3">
          <DropdownMenu>
            <DropdownMenuTrigger className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-graphite-850">
              <Avatar user={user} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-ink-100">{user.displayName}</span>
                <span className="block truncate text-[0.6875rem] text-ink-600">
                  {user.planName}
                </span>
              </span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top">
              <DropdownMenuLabel>{user.email}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href={`/drivers/${user.username}`}>Public profile</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/settings">Account settings</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/settings/billing">Subscription</Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <form action="/api/v1/auth/logout" method="post" className="w-full">
                  <button type="submit" className="flex w-full items-center gap-2 text-left">
                    <LogOut className="size-3.5" /> Sign out
                  </button>
                </form>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </aside>

      {/* ------------------------------------------------------- content -- */}
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-[var(--hairline)] bg-graphite-950/85 px-4 backdrop-blur-xl lg:px-6">
          <Link href="/dashboard" className="lg:hidden" aria-label="APEXLAB dashboard">
            <Wordmark size="sm" />
          </Link>

          <div className="ml-auto flex items-center gap-3">
            {device.liveSessionId ? (
              <Link href="/live">
                <Badge tone="live">
                  <StatusDot state="live" /> Live session
                </Badge>
              </Link>
            ) : (
              <Link href="/settings/devices" className="hidden sm:block">
                <Badge tone={device.online ? "good" : "neutral"}>
                  <StatusDot state={device.online ? "online" : "offline"} />
                  {device.online ? (device.name ?? "Device online") : "No device connected"}
                </Badge>
              </Link>
            )}
          </div>
        </header>

        <main id="main" className="flex-1 px-4 pb-24 pt-6 lg:px-6 lg:pb-10">
          {children}
        </main>
      </div>

      {/* -------------------------------------------------------- mobile -- */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--hairline)] bg-graphite-950/95 backdrop-blur-xl lg:hidden">
        <ul className="grid grid-cols-4">
          {MOBILE.map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className={cn(
                    "flex flex-col items-center gap-1 py-2.5 text-[0.625rem]",
                    active ? "text-amber-400" : "text-ink-500",
                  )}
                >
                  <Icon className="size-5" />
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

function NavLink({
  href,
  label,
  icon: Icon,
  active,
  trailing,
}: {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  active: boolean;
  trailing?: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
        active
          ? "bg-graphite-800 text-ink-50"
          : "text-ink-400 hover:bg-graphite-850 hover:text-ink-100",
      )}
    >
      <Icon className={cn("size-4", active ? "text-amber-500" : "text-ink-600")} />
      <span className="flex-1">{label}</span>
      {trailing}
    </Link>
  );
}

function Avatar({ user }: { user: ShellUser }) {
  if (user.avatarUrl) {
    return (
      // A driver-supplied avatar URL isn't a static local asset next/image can optimise
      // for, and this is a small fixed-size thumbnail — not worth the extra config.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={user.avatarUrl}
        alt=""
        className="size-8 shrink-0 rounded-full object-cover"
      />
    );
  }
  const initials = user.displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-graphite-750 text-xs font-medium text-ink-300">
      {initials || "D"}
    </span>
  );
}

function isActive(pathname: string, href: string): boolean {
  if (href === "/dashboard") return pathname === "/dashboard";
  return pathname === href || pathname.startsWith(`${href}/`);
}
