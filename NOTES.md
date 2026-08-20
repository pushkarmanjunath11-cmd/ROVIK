# Session notes

Working log for the autonomous pass through the roadmap in CLAUDE.md. Entries are added as
phases complete or get parked. Not a substitute for CLAUDE.md — this is the "what happened
and why" log.

## Environment quirks

- **`next build` EPERM on Windows.** `apps/web/next.config.ts` sets `output: "standalone"`
  (required for the Docker image in P12). Next's standalone output copies traced
  dependencies into `.next/standalone` using filesystem symlinks. Non-admin Windows
  accounts without Developer Mode enabled (`HKLM\...\AppModelUnlock`) lack
  `SeCreateSymbolicLinkPrivilege`, so the copy step throws `EPERM: operation not permitted,
  symlink`. This happens **after** compile, typecheck and all pages generate successfully —
  it is not a code defect. Enabling Developer Mode requires an HKLM registry change, which
  is a system-settings edit outside what an assistant should do unprompted. Two ways to
  actually get a standalone build locally: enable Developer Mode by hand
  (Settings → Privacy & security → For developers), or run the terminal elevated. Neither
  is needed for CI or the Docker build — Linux containers create symlinks natively as root.
  Treat `next build` as green when compile + typecheck + page generation succeed, even if
  the trace-copy tail errors on this machine.
