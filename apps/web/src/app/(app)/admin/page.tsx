import { adminOverview, health, recentErrors } from "@apexlab/db";
import { formatBytes, formatRelativeTime } from "@apexlab/telemetry-core";
import { ShieldAlert } from "lucide-react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { EmptyState } from "@/components/ui/feedback";
import { Badge, StatusDot } from "@/components/ui/primitives";
import { DataTable, Panel, PanelBody, PanelHeader, Stat, Td, Th, Tr } from "@/components/ui/panel";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Admin" };
export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await requireUser();
  // The nav only shows this link to admins, but that is a UI convenience, not access
  // control — enforce it here too, same rule as every entitlement gate in this app.
  if (user.role !== "admin") notFound();

  const [overview, dbHealth, errors] = await Promise.all([
    adminOverview().catch(() => null),
    health().catch(() => null),
    recentErrors(30).catch(() => null),
  ]);
  const stats = overview?.[0] ?? null;

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <header className="pb-2">
        <p className="eyebrow">Admin</p>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-ink-50">
          Platform overview
        </h1>
      </header>

      <Panel>
        <PanelHeader
          eyebrow="Infrastructure"
          title="Database"
          action={
            dbHealth ? (
              <Badge tone={dbHealth.reachable ? "good" : "critical"}>
                <StatusDot state={dbHealth.reachable ? "online" : "offline"} />
                {dbHealth.reachable ? `${dbHealth.latencyMs} ms` : "unreachable"}
              </Badge>
            ) : null
          }
        />
        {dbHealth ? (
          <PanelBody className="text-sm text-ink-400">
            {dbHealth.reachable
              ? `${dbHealth.migrationsApplied} migrations applied.`
              : (dbHealth.error ?? "Could not connect.")}
          </PanelBody>
        ) : null}
      </Panel>

      {stats ? (
        <Panel>
          <PanelHeader eyebrow="Last 24h / 1h / month" title="Platform metrics" />
          <PanelBody className="grid grid-cols-2 gap-6 sm:grid-cols-4">
            <Stat label="Active users" value={stats.active_users} />
            <Stat label="New this week" value={stats.new_users_7d} />
            <Stat label="Live sessions" value={stats.live_sessions} tone="accent" />
            <Stat label="Devices online" value={stats.devices_online} />
            <Stat label="Laps (24h)" value={stats.laps_24h} />
            <Stat label="Packets (1h)" value={stats.packets_1h} />
            <Stat label="Paying subscriptions" value={stats.paying_subs} />
            <Stat label="Revenue (MTD)" value={`$${(Number(stats.revenue_mtd_minor) / 100).toFixed(2)}`} />
            <Stat label="Telemetry stored" value={formatBytes(Number(stats.telemetry_bytes))} />
            <Stat
              label="Errors (1h)"
              value={stats.errors_1h}
              tone={Number(stats.errors_1h) > 0 ? "accent" : "default"}
            />
          </PanelBody>
        </Panel>
      ) : (
        <Panel>
          <EmptyState title="No metrics available" body="This deployment has no database configured." />
        </Panel>
      )}

      <Panel>
        <PanelHeader
          eyebrow="Diagnostics"
          title="Recent errors"
          action={<ShieldAlert className="size-4 text-ink-600" />}
        />
        <PanelBody className="p-0">
          {!errors || errors.length === 0 ? (
            <EmptyState title="No errors logged" body="Nothing has called logError() recently. That's the good outcome." />
          ) : (
            <DataTable>
              <thead>
                <tr>
                  <Th>Level</Th>
                  <Th>Source</Th>
                  <Th>Message</Th>
                  <Th>When</Th>
                </tr>
              </thead>
              <tbody>
                {errors.map((e) => (
                  <Tr key={e.id}>
                    <Td>
                      <Badge tone={e.level === "fatal" ? "critical" : e.level === "error" ? "warn" : "neutral"}>
                        {e.level}
                      </Badge>
                    </Td>
                    <Td className="text-ink-400">{e.source}</Td>
                    <Td className="max-w-md truncate text-ink-200">{e.message}</Td>
                    <Td className="text-ink-500">{formatRelativeTime(e.created_at)}</Td>
                  </Tr>
                ))}
              </tbody>
            </DataTable>
          )}
        </PanelBody>
      </Panel>
    </div>
  );
}
