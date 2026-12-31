import type { Motion } from "./motion";
import type { Owner, Side, Transition } from "./transition";

export type HandGain = { print: string; index: number };

const HAND_SLOT_PATTERN = /^(self|opp):hand(\d+)$/;

export function subtractPrints(source: readonly string[], remove: readonly string[]) {
  const pool = [...remove];
  return source.filter((print) => {
    const idx = pool.indexOf(print);
    if (idx < 0) return true;
    pool.splice(idx, 1);
    return false;
  });
}

// References rotate together after a shuffle or hand mutation. Compare visible multiplicities
// instead of treating every rotated reference as another draw.
export function handGains({ before, after, owner }: Side, removedPrints: readonly string[] = []) {
  if (owner !== "self" || !before.hand || !after.hand) return [];
  const previous = subtractPrints(
    before.hand.map((c) => c.print),
    removedPrints,
  );
  return after.hand.flatMap(({ print }, index) => {
    const old = previous.indexOf(print);
    if (old < 0) return [{ print, index }];
    previous.splice(old, 1);
    return [];
  });
}

export function claimedHandSlots(motion: Motion, owner: Owner) {
  const claimed = new Set<number>();
  for (const flight of motion.flights) {
    if (flight.owner !== owner) continue;
    const match = HAND_SLOT_PATTERN.exec(flight.to);
    if (match && match[1] === owner) claimed.add(Number(match[2]));
  }
  return claimed;
}

export function claimHandGain(
  gains: readonly HandGain[],
  claimed: Set<number>,
  print?: string,
): HandGain | undefined {
  const match = gains.find(
    (gain) => !claimed.has(gain.index) && (print === undefined || gain.print === print),
  );
  if (!match) return undefined;
  claimed.add(match.index);
  return match;
}

export function nonHandDiscardPool(tx: Transition, side: Side, spentPrints: readonly string[]) {
  const pool: string[] = [];
  for (const { entity } of side.removed) {
    pool.push(...entity.forms.flat(), ...entity.attachments);
  }
  for (const { from, entity } of side.field) {
    if (!from) continue;
    pool.push(...subtractPrints(from.entity.attachments, entity.attachments));
  }
  const oldStadium = tx.previous.view.stadium;
  const nextStadium = tx.envelope.view.stadium;
  if (
    oldStadium?.owner === side.seat &&
    (oldStadium.print !== nextStadium?.print || oldStadium.owner !== nextStadium?.owner)
  ) {
    pool.push(oldStadium.print);
  }
  const prevStaged = tx.previous.view.staging
    .filter((item) => item.seat === side.seat)
    .map((item) => item.print);
  const nextStaged = tx.envelope.view.staging
    .filter((item) => item.seat === side.seat)
    .map((item) => item.print);
  pool.push(...subtractPrints(prevStaged, nextStaged));
  // A trainer played and disposed in the same step is already accounted for by spent.
  pool.push(...subtractPrints(spentPrints, nextStaged));
  return pool;
}

export function reserveGainPrints(
  gains: readonly HandGain[],
  reservedPrints: readonly string[],
  minRemaining: number,
) {
  if (!reservedPrints.length || gains.length <= minRemaining) return gains;
  const pool = [...reservedPrints];
  return gains.filter((gain) => {
    const hit = pool.indexOf(gain.print);
    if (hit < 0) return true;
    pool.splice(hit, 1);
    return false;
  });
}
