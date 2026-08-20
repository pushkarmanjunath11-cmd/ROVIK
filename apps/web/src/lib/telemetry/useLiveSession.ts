"use client";

/**
 * Client-side consumer for `/api/v1/live/:sessionId/stream`.
 *
 * SSE, not a WebSocket — the browser only ever consumes (ARCHITECTURE §3.3), and
 * `EventSource` reconnects on its own after a drop, which is most of why the connection
 * state below is "connecting" again rather than "closed": the browser is already retrying.
 *
 * Frame history is kept in a ref, not React state — the stream can carry ~15 updates a
 * second and no chart needs a React re-render for every one of them. The numeric readouts
 * do re-render per frame (a handful of text nodes at 15 Hz is nothing); the trace canvas
 * reads the ref directly, keyed off `version` so it redraws without the array itself
 * flowing through React.
 */

import * as React from "react";

import type { LiveFramePayload } from "@apexlab/telemetry-core";

export type LiveConnectionState = "connecting" | "open" | "reconnecting" | "closed";

export interface LiveSessionMeta {
  sessionId: string;
  trackId: string | null;
  gameId: string;
  kind: string;
  bestLapMs: number | null;
  lapCount: number;
  startedAt: number;
}

export interface LiveHistorySample {
  t: number;
  distance: number | null;
  speed: number | null;
  throttle: number | null;
  brake: number | null;
}

const HISTORY_LENGTH = 600; // 40s at the stream's ~15 Hz emit rate

export interface UseLiveSessionResult {
  connection: LiveConnectionState;
  session: LiveSessionMeta | null;
  frame: LiveFramePayload | null;
  /** Frames received since the connection opened, for the packets/latency readout. */
  frameCount: number;
  lastFrameAt: number | null;
  historyRef: React.RefObject<LiveHistorySample[]>;
  /** Bumped on every frame; a trace canvas depends on this to know when to redraw. */
  historyVersion: number;
}

export function useLiveSession(sessionId: string | null): UseLiveSessionResult {
  const [connection, setConnection] = React.useState<LiveConnectionState>("connecting");
  const [session, setSession] = React.useState<LiveSessionMeta | null>(null);
  const [frame, setFrame] = React.useState<LiveFramePayload | null>(null);
  const [frameCount, setFrameCount] = React.useState(0);
  const [lastFrameAt, setLastFrameAt] = React.useState<number | null>(null);
  const [historyVersion, setHistoryVersion] = React.useState(0);
  const historyRef = React.useRef<LiveHistorySample[]>([]);
  const openedOnceRef = React.useRef(false);

  React.useEffect(() => {
    if (!sessionId) return;
    setConnection("connecting");
    setSession(null);
    setFrame(null);
    setFrameCount(0);
    historyRef.current = [];
    openedOnceRef.current = false;

    const source = new EventSource(`/api/v1/live/${sessionId}/stream`);

    source.addEventListener("open", () => {
      setConnection("open");
      openedOnceRef.current = true;
    });

    source.addEventListener("error", () => {
      // A source that has never opened and is failing means the session is not there —
      // EventSource will keep retrying forever otherwise, which would spin quietly.
      if (!openedOnceRef.current && source.readyState === EventSource.CONNECTING) return;
      setConnection(source.readyState === EventSource.CLOSED ? "closed" : "reconnecting");
    });

    source.addEventListener("session", (e: MessageEvent<string>) => {
      const data = JSON.parse(e.data) as LiveSessionMeta;
      setSession(data);
    });

    source.addEventListener("frame", (e: MessageEvent<string>) => {
      const data = JSON.parse(e.data) as LiveFramePayload;
      setFrame(data);
      setFrameCount((n) => n + 1);
      setLastFrameAt(Date.now());

      const history = historyRef.current;
      history.push({
        t: data.currentLapMs ?? data.t,
        distance: data.distance,
        speed: data.speed,
        throttle: data.throttle,
        brake: data.brake,
      });
      if (history.length > HISTORY_LENGTH) history.shift();
      setHistoryVersion((v) => v + 1);
    });

    return () => {
      source.close();
    };
  }, [sessionId]);

  return { connection, session, frame, frameCount, lastFrameAt, historyRef, historyVersion };
}
