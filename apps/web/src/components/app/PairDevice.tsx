"use client";

/**
 * Device pairing.
 *
 * The code is generated server-side, shown once, and expires in ten minutes. It is
 * exchanged by the bridge for a device token — the user's password is never involved,
 * which is the whole point of the flow.
 */

import { Copy, Check, RefreshCw } from "lucide-react";
import * as React from "react";

import { ErrorState } from "@/components/ui/feedback";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Badge, Button, Kbd } from "@/components/ui/primitives";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";

interface PairingCode {
  code: string;
  expiresAt: string;
}

export function PairDeviceCard() {
  const [pairing, setPairing] = React.useState<PairingCode | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [remaining, setRemaining] = React.useState(0);

  React.useEffect(() => {
    if (!pairing) return;
    const tick = () => {
      const left = Math.max(0, new Date(pairing.expiresAt).getTime() - Date.now());
      setRemaining(left);
      if (left === 0) setPairing(null);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [pairing]);

  async function generate() {
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/devices/pair", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.message ?? "Could not create a pairing code.");
        return;
      }
      setPairing({ code: body.code, expiresAt: body.expiresAt });
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Panel>
      <PanelHeader
        eyebrow="Add a device"
        title="Connect a gaming device"
        action={
          <Button size="sm" onClick={generate} disabled={pending}>
            {pending ? "Generating…" : pairing ? <><RefreshCw className="size-3.5" /> New code</> : "Generate code"}
          </Button>
        }
      />
      <PanelBody className="space-y-5">
        {error ? (
          <ErrorState
            what="Pairing code could not be created"
            why={error}
            how="Wait a moment and try again. If it keeps happening, check the server logs or the /api/v1/health endpoint."
          />
        ) : null}

        {pairing ? (
          <div className="flex flex-wrap items-center gap-4 rounded-lg border border-amber-500/30 bg-amber-500/[0.06] p-5">
            <div>
              <p className="eyebrow">Pairing code</p>
              <p className="tnum mt-1 font-mono text-3xl font-semibold tracking-[0.28em] text-amber-300">
                {pairing.code}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void navigator.clipboard.writeText(pairing.code);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                {copied ? "Copied" : "Copy"}
              </Button>
              <Badge tone="neutral">
                expires in {Math.floor(remaining / 60000)}:
                {String(Math.floor((remaining % 60000) / 1000)).padStart(2, "0")}
              </Badge>
            </div>
          </div>
        ) : null}

        <Tabs defaultValue="pc">
          <TabsList>
            <TabsTrigger value="pc">Windows / macOS / Linux</TabsTrigger>
            <TabsTrigger value="playstation">PlayStation</TabsTrigger>
            <TabsTrigger value="xbox">Xbox</TabsTrigger>
          </TabsList>

          <TabsContent value="pc" className="mt-4 space-y-3 text-sm leading-relaxed text-ink-400">
            <ol className="list-decimal space-y-2 pl-5">
              <li>
                Install the bridge: <code className="rounded bg-graphite-800 px-1.5 py-0.5 font-mono text-xs text-amber-300">npx @apexlab/bridge</code>
              </li>
              <li>Generate a pairing code above and enter it when the bridge asks.</li>
              <li>
                In the game: <span className="text-ink-200">Settings → Telemetry Settings</span> →
                set <span className="text-ink-200">UDP Telemetry</span> to On,{" "}
                <span className="text-ink-200">IP Address</span> to{" "}
                <code className="rounded bg-graphite-800 px-1.5 py-0.5 font-mono text-xs">127.0.0.1</code>{" "}
                and <span className="text-ink-200">Port</span> to{" "}
                <code className="rounded bg-graphite-800 px-1.5 py-0.5 font-mono text-xs">20777</code>.
              </li>
              <li>Drive out of the pits. The device below turns green on the first packet.</li>
            </ol>
          </TabsContent>

          <TabsContent value="playstation" className="mt-4 space-y-3 text-sm leading-relaxed text-ink-400">
            <p>
              A PlayStation cannot run the bridge, so it sends its telemetry to a computer on
              the same network that can.
            </p>
            <ol className="list-decimal space-y-2 pl-5">
              <li>Run the bridge on a PC, Mac or Linux machine on the same network.</li>
              <li>Note that machine&apos;s local IP address — the bridge prints it on startup.</li>
              <li>
                On the PS5: <span className="text-ink-200">Settings → Telemetry Settings</span> →
                UDP Telemetry <span className="text-ink-200">On</span>, IP Address ={" "}
                <span className="text-ink-200">that machine&apos;s IP</span>, Port ={" "}
                <code className="rounded bg-graphite-800 px-1.5 py-0.5 font-mono text-xs">20777</code>,
                Format = <span className="text-ink-200">2025</span>.
              </li>
              <li>Both devices must be on the same subnet. Guest Wi-Fi networks usually block this.</li>
            </ol>
          </TabsContent>

          <TabsContent value="xbox" className="mt-4 space-y-3 text-sm leading-relaxed text-ink-400">
            <p>Identical to PlayStation — the console broadcasts, another machine receives.</p>
            <ol className="list-decimal space-y-2 pl-5">
              <li>Run the bridge on a machine on the same network.</li>
              <li>
                On the Xbox: <span className="text-ink-200">Settings → Telemetry Settings</span> →
                UDP Telemetry On, IP Address = that machine&apos;s IP, Port = 20777.
              </li>
              <li>
                If nothing arrives, allow inbound UDP on port 20777 through that machine&apos;s
                firewall — that is the single most common cause.
              </li>
            </ol>
          </TabsContent>
        </Tabs>

        <p className="text-xs text-ink-600">
          Tip: press <Kbd>Ctrl</Kbd>+<Kbd>C</Kbd> in the bridge terminal to stop it. Your token is
          rotated automatically every time it reconnects.
        </p>
      </PanelBody>
    </Panel>
  );
}
