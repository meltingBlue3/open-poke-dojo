import type { MatchHotState, SeatId } from "@open-poke-dojo/engine";
export interface TimerConfig {
  initialTimerSec?: number;
  tickIntervalMs?: number;
}
export function acting({ next }: MatchHotState): SeatId[] {
  if (next.type === "action") return [next.seat];
  if (next.type === "decision")
    return next.group.prompts.filter((p) => !next.group.sealed[p.seat]).map((p) => p.seat);
  return [];
}
export class Clock {
  private since = performance.now();
  private ms: Record<SeatId, number>;
  constructor(t: { A: number; B: number }) {
    this.ms = { A: t.A * 1000, B: t.B * 1000 };
  }
  get seconds() {
    return { A: Math.ceil(this.ms.A / 1000), B: Math.ceil(this.ms.B / 1000) };
  }
  charge(s: MatchHotState) {
    const now = performance.now(),
      elapsed = now - this.since;
    this.since = now;
    const seats = acting(s);
    for (const seat of seats) this.ms[seat] = Math.max(0, this.ms[seat] - elapsed);
    return seats.filter((a) => !this.ms[a]);
  }
  resume() {
    this.since = performance.now();
  }
}
