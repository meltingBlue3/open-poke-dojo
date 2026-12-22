import { useEffect, useRef, useState } from "react";
import type { SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";

const SEALED_SIMULTANEOUS_WINDOWS = new Set(["S0", "S4"]);

function resolveTickingSeat(envelope: BattleViewEnvelope): SeatId | null {
  const { view, prompt, observerRole } = envelope;
  if (view.result || view.window === "ended") return null;

  // Preserve sealed-choice confidentiality during simultaneous setup prompts (S0 RPS, S4 placement):
  // never tick the opponent's clock independently; only tick self if self still holds an open prompt.
  if (SEALED_SIMULTANEOUS_WINDOWS.has(view.window)) {
    if (observerRole.role === "player" && prompt && prompt.seat === observerRole.seat) {
      return observerRole.seat;
    }
    return null;
  }

  if (prompt) return prompt.seat;
  if (view.current && !view.waiting) return view.current;
  if (view.waiting && observerRole.role === "player") {
    return observerRole.seat === "A" ? "B" : "A";
  }
  return view.current;
}

export interface BattleTimerDisplay {
  A: number;
  B: number;
  tickingSeat: SeatId | null;
}

/**
 * Smoothly interpolates server-authoritative timers using monotonic performance.now()
 * anchored to the latest BattleViewEnvelope snapshot, resyncing on every view update
 * while preserving sealed-choice confidentiality.
 */
export function useBattleTimers(
  envelope: BattleViewEnvelope | null,
  ended: boolean,
  paused: boolean,
): BattleTimerDisplay | null {
  const baseA = envelope?.timers?.A;
  const baseB = envelope?.timers?.B;
  const hasTimers = baseA !== undefined && baseB !== undefined;

  const anchorRef = useRef<{ A: number; B: number; atMs: number }>({
    A: baseA ?? 0,
    B: baseB ?? 0,
    atMs: typeof performance !== "undefined" ? performance.now() : 0,
  });

  const initialTickingSeat =
    hasTimers && envelope && !ended && !paused ? resolveTickingSeat(envelope) : null;

  const [display, setDisplay] = useState<BattleTimerDisplay | null>(
    hasTimers ? { A: baseA, B: baseB, tickingSeat: initialTickingSeat } : null,
  );

  const obsVersion = envelope?.observerVersion ?? -1;
  const windowName = envelope?.view.window ?? "";
  const currentSeat = envelope?.view.current ?? "";
  const waiting = envelope?.view.waiting ?? false;
  const promptGen = envelope?.prompt?.generation ?? -1;

  useEffect(() => {
    if (!hasTimers || !envelope) {
      setDisplay(null);
      return;
    }
    const now = typeof performance !== "undefined" ? performance.now() : 0;
    anchorRef.current = { A: baseA, B: baseB, atMs: now };
    const tickingSeat = ended || paused ? null : resolveTickingSeat(envelope);
    setDisplay({ A: baseA, B: baseB, tickingSeat });

    if (!tickingSeat) return;

    const interval = window.setInterval(() => {
      const elapsedSec = Math.floor((performance.now() - anchorRef.current.atMs) / 1000);
      if (elapsedSec <= 0) return;
      const nextA =
        tickingSeat === "A" ? Math.max(0, anchorRef.current.A - elapsedSec) : anchorRef.current.A;
      const nextB =
        tickingSeat === "B" ? Math.max(0, anchorRef.current.B - elapsedSec) : anchorRef.current.B;
      setDisplay((prev) =>
        prev && prev.A === nextA && prev.B === nextB && prev.tickingSeat === tickingSeat
          ? prev
          : { A: nextA, B: nextB, tickingSeat },
      );
    }, 500);

    return () => window.clearInterval(interval);
  }, [
    hasTimers,
    baseA,
    baseB,
    obsVersion,
    windowName,
    currentSeat,
    waiting,
    promptGen,
    ended,
    paused,
    envelope,
  ]);

  return display;
}

export function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
