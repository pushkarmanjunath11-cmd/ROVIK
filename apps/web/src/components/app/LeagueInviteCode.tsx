"use client";

import { Check, Copy } from "lucide-react";
import * as React from "react";

import { Button } from "@/components/ui/primitives";

export function InviteCodeCard({ inviteCode, isOwner }: { inviteCode: string; isOwner: boolean }) {
  const [copied, setCopied] = React.useState(false);

  return (
    <div className="flex items-center gap-3 rounded-lg border border-[var(--hairline-strong)] bg-graphite-900/60 px-4 py-2.5">
      <div>
        <p className="eyebrow">{isOwner ? "Invite code" : "This league's code"}</p>
        <p className="tnum font-mono text-lg font-semibold tracking-[0.2em] text-amber-300">
          {inviteCode}
        </p>
      </div>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          void navigator.clipboard.writeText(inviteCode);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}
