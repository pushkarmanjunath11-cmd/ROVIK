import { Cable, CreditCard, User } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";
import type * as React from "react";

import { Badge } from "@/components/ui/primitives";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requireUser();

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <header className="pb-2">
        <p className="eyebrow">Settings</p>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-ink-50">Account</h1>
      </header>

      <Panel>
        <PanelHeader eyebrow="Signed in as" title={user.profile?.display_name ?? "Driver"} />
        <PanelBody className="space-y-2 text-sm">
          <Row label="Email" value={user.email} />
          <Row label="Username" value={user.profile?.username ? `@${user.profile.username}` : "—"} />
          <Row
            label="Plan"
            value={
              <Badge tone="accent">
                {(user.entitlements?.planId ?? "free").replace(/^\w/, (c) => c.toUpperCase())}
              </Badge>
            }
          />
        </PanelBody>
      </Panel>

      <nav className="grid gap-3">
        <SettingsLink href="/settings/devices" icon={Cable} label="Devices" description="Pair and manage your telemetry bridges." />
        <SettingsLink href="/settings/billing" icon={CreditCard} label="Subscription" description="Plan, billing history and payment method." />
        {user.profile?.username ? (
          <SettingsLink
            href={`/drivers/${user.profile.username}`}
            icon={User}
            label="Public profile"
            description="What other drivers see — only your laps marked public appear there."
          />
        ) : null}
      </nav>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-ink-500">{label}</span>
      <span className="text-ink-200">{value}</span>
    </div>
  );
}

function SettingsLink({
  href,
  icon: Icon,
  label,
  description,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  description: string;
}) {
  return (
    <Link
      href={href}
      className="flex items-center gap-4 rounded-lg border border-[var(--hairline)] bg-graphite-900/60 p-4 transition-colors hover:border-[var(--hairline-strong)] hover:bg-graphite-850"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-graphite-800 text-ink-400">
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-ink-100">{label}</span>
        <span className="block text-xs text-ink-500">{description}</span>
      </span>
    </Link>
  );
}
