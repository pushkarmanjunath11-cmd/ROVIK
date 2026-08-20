import { isDatabaseConfigured, listDevices, liveSessionFor } from "@apexlab/db";
import { redirect } from "next/navigation";

import { AppShell, type ShellDeviceState } from "@/components/app/AppShell";
import { getCurrentUser } from "@/lib/auth/session";

/** Devices that have not been heard from in this long are shown as offline. */
const ONLINE_WINDOW_MS = 90_000;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  if (!isDatabaseConfigured()) redirect("/setup");
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const [devices, live] = await Promise.all([
    listDevices(user.id).catch(() => []),
    liveSessionFor(user.id).catch(() => null),
  ]);

  const now = Date.now();
  const onlineDevice = devices.find(
    (d) => d.last_seen_at && now - new Date(d.last_seen_at).getTime() < ONLINE_WINDOW_MS,
  );

  const device: ShellDeviceState = {
    online: !!onlineDevice,
    name: onlineDevice?.name ?? null,
    liveSessionId: live?.id ?? null,
  };

  return (
    <AppShell
      user={{
        displayName: user.profile?.display_name ?? "Driver",
        username: user.profile?.username ?? "driver",
        email: user.email,
        avatarUrl: user.profile?.avatar_url ?? null,
        planName: planLabel(user.entitlements?.planId),
        isAdmin: user.role === "admin",
      }}
      device={device}
    >
      {children}
    </AppShell>
  );
}

function planLabel(planId: string | undefined): string {
  if (!planId) return "Free plan";
  return `${planId.charAt(0).toUpperCase()}${planId.slice(1)} plan`;
}
