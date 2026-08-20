/**
 * Game adapter registry.
 *
 * Adding a title is: implement `GameAdapter`, call `registerAdapter`. Nothing else in
 * the platform changes — ingest, storage, analysis and UI are all game-agnostic.
 */

import type { GameAdapter, GameId } from "./types";

const adapters = new Map<GameId, GameAdapter>();

export function registerAdapter(adapter: GameAdapter): void {
  adapters.set(adapter.id, adapter);
}

export function getAdapter(id: GameId): GameAdapter | null {
  return adapters.get(id) ?? null;
}

export function listAdapters(): GameAdapter[] {
  return [...adapters.values()];
}

/**
 * Identify which adapter owns a datagram. Adapters must not throw on arbitrary bytes;
 * a malformed packet from the open internet must simply not match.
 */
export function detectAdapter(buf: Uint8Array): GameAdapter | null {
  for (const a of adapters.values()) {
    try {
      if (a.accepts(buf)) return a;
    } catch {
      // A throwing `accepts` is an adapter bug, but it must never take ingest down.
    }
  }
  return null;
}

export function resetRegistry(): void {
  adapters.clear();
}
