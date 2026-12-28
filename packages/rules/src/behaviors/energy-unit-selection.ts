import {
  attachmentUnits,
  type CardInstanceId,
  type ResolutionFrame,
  type ScriptState,
  type SeatId,
} from "@open-poke-dojo/engine";
export function activeEnergyPool(s: ScriptState, seat: SeatId) {
  const host = s.players[seat].active;
  if (!host) return [];
  return host.attachments.flatMap((a) => {
    const units = attachmentUnits(s, host, a).length;
    return units ? [{ card: a.card, units }] : [];
  });
}
type EnergyPool = ReturnType<typeof activeEnergyPool>;
export const sumUnits = (pool: EnergyPool) => pool.reduce((n, item) => n + item.units, 0);
export function chosenCards(frame: Readonly<ResolutionFrame>): CardInstanceId[] {
  const data = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
  return Array.isArray(data?.cards) ? (data.cards as CardInstanceId[]) : [];
}
export function reachableExact(pool: EnergyPool, cards: CardInstanceId[], required: number) {
  const picked = pool.filter((a) => cards.includes(a.card));
  const used = sumUnits(picked);
  const rest = pool.filter((a) => !cards.includes(a.card));
  for (const m of new Set(pool.map((a) => a.units))) {
    if (picked.some((a) => a.units < m) || used >= required + m) continue;
    let sums = new Set([used]);
    for (const a of rest.filter((a) => a.units >= m)) {
      const next = [...sums].map((n) => n + a.units).filter((n) => n < required + m);
      sums = new Set([...sums, ...next]);
    }
    if ([...sums].some((n) => n >= required)) return true;
  }
  return false;
}
