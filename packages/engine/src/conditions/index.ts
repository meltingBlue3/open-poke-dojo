import type { SeatId } from "../domain/content.js";
type Base = { id: string; source: string };
export interface Conditions {
  poison: (Base & { counters: number }) | null;
  burn: (Base & { counters: number }) | null;
  exclusive:
    | (Base &
        (
          | { kind: "sleep"; coinsRequired: number; headsRequired: number }
          | { kind: "paralysis"; appliedTurnOfSeat: SeatId; appliedPersonalTurn: number }
          | { kind: "confusion"; selfDamageCounters: number }
        ))
    | null;
}
export const healthy = (): Conditions => ({ poison: null, burn: null, exclusive: null });
export const CONDITION_KINDS = Object.freeze([
  "sleep",
  "burn",
  "paralysis",
  "confusion",
  "poison",
] as const);
export type ConditionSpec = {
  kind: (typeof CONDITION_KINDS)[number];
  counters?: number;
  coinsRequired?: number;
  headsRequired?: number;
};
export function applyCondition(
  c: Conditions,
  spec: ConditionSpec,
  base: Base,
  seat: SeatId,
  turn: number,
): Conditions {
  const { kind } = spec;
  if (kind === "burn" || kind === "poison")
    return { ...c, [kind]: { ...base, counters: spec.counters ?? (kind === "burn" ? 2 : 1) } };
  return {
    ...c,
    exclusive: {
      ...base,
      ...(kind === "sleep"
        ? { kind, coinsRequired: spec.coinsRequired ?? 1, headsRequired: spec.headsRequired ?? 1 }
        : kind === "confusion"
          ? { kind, selfDamageCounters: spec.counters ?? 3 }
          : { kind, appliedTurnOfSeat: seat, appliedPersonalTurn: turn }),
    },
  };
}
