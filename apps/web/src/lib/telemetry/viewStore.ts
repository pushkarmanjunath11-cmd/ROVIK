"use client";

/**
 * Shared cursor and viewport for a telemetry viewer.
 *
 * The synchronised cursor is the single most-used interaction in the product — moving it
 * must update the track map, every channel panel and every numeric readout in the same
 * frame. Routing that through React state would re-render several thousand nodes per
 * mouse move.
 *
 * Instead the state lives here, canvases subscribe directly and redraw imperatively, and
 * only the small numeric readouts use `useSyncExternalStore`. React never sees the cursor
 * move at 120 Hz.
 */

export interface Viewport {
  /** Visible distance window, in metres. */
  startM: number;
  endM: number;
}

export interface ViewSnapshot {
  cursorM: number | null;
  hovering: boolean;
  viewport: Viewport;
  lengthM: number;
}

type Listener = () => void;

export class TelemetryViewStore {
  private listeners = new Set<Listener>();
  private snapshot: ViewSnapshot;

  constructor(lengthM: number) {
    this.snapshot = {
      cursorM: null,
      hovering: false,
      viewport: { startM: 0, endM: lengthM },
      lengthM,
    };
  }

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): ViewSnapshot => this.snapshot;

  private emit(): void {
    for (const l of this.listeners) l();
  }

  setLength(lengthM: number): void {
    if (this.snapshot.lengthM === lengthM) return;
    this.snapshot = {
      ...this.snapshot,
      lengthM,
      viewport: { startM: 0, endM: lengthM },
    };
    this.emit();
  }

  setCursor(cursorM: number | null, hovering = cursorM !== null): void {
    if (this.snapshot.cursorM === cursorM && this.snapshot.hovering === hovering) return;
    this.snapshot = { ...this.snapshot, cursorM, hovering };
    this.emit();
  }

  setViewport(next: Viewport): void {
    const min = 40; // never zoom past 40 m of track
    let { startM, endM } = next;
    if (endM - startM < min) {
      const mid = (startM + endM) / 2;
      startM = mid - min / 2;
      endM = mid + min / 2;
    }
    startM = Math.max(0, startM);
    endM = Math.min(this.snapshot.lengthM, endM);
    if (endM <= startM) return;
    this.snapshot = { ...this.snapshot, viewport: { startM, endM } };
    this.emit();
  }

  zoomAt(anchorM: number, factor: number): void {
    const { startM, endM } = this.snapshot.viewport;
    const span = endM - startM;
    const nextSpan = span * factor;
    const ratio = (anchorM - startM) / span;
    this.setViewport({
      startM: anchorM - nextSpan * ratio,
      endM: anchorM + nextSpan * (1 - ratio),
    });
  }

  panBy(deltaM: number): void {
    const { startM, endM } = this.snapshot.viewport;
    const span = endM - startM;
    let s = startM + deltaM;
    if (s < 0) s = 0;
    if (s + span > this.snapshot.lengthM) s = this.snapshot.lengthM - span;
    this.setViewport({ startM: s, endM: s + span });
  }

  reset(): void {
    this.setViewport({ startM: 0, endM: this.snapshot.lengthM });
  }
}
