import type { DamageFloatBadge } from "../../../components/battle/BattleFieldCard";
import { actionSourceSlots } from "../../../components/battle/battleTypes";
import type { Motion } from "./motion";
import {
  damageOf,
  relative,
  type Live,
  type Location,
  type Side,
  type Slot,
  type Transition,
} from "./transition";

const ARRIVAL = 340;

function beforeEntityAt(side: Side, slot: number): Live | null {
  if (slot < 0) return null;
  const entity = slot === 0 ? side.before.active : side.before.bench[slot - 1];
  return entity && !("faceDown" in entity) ? entity : null;
}

function counterSources(tx: Transition, motion: Motion, moves: number): Slot[] {
  const controller =
    tx.previous.prompt?.seat ??
    tx.previous.view.prompt?.seat ??
    tx.previous.view.current ??
    tx.seat;
  const user = relative(controller, tx.seat);
  if (moves) {
    const healed = tx.sides.flatMap((side) =>
      side.field.filter(({ at }) => motion.floats[at]?.heal).map(({ at }) => at),
    );
    if (healed.length === moves || healed.length === 1) return healed;
    const source = tx.previous.view.promptMeta?.transferFrom;
    if (source === undefined) return [];
    const controllerSide = tx.sides.find((s) => s.seat === controller);
    const entity = controllerSide ? beforeEntityAt(controllerSide, source) : null;
    return entity && damageOf(entity) > 0 ? [`${user}:${source}`] : [];
  }
  const action = tx.command;
  const slot =
    action?.kind === "ability"
      ? action.target
      : action?.kind === "card_action"
        ? actionSourceSlots([action])[0]
        : undefined;
  return [`${user}:${slot ?? 0}`];
}

export function isCheckup(tx: Transition, old: Location) {
  const before = tx.previous.view;
  const after = tx.envelope.view;
  const checking = before.window === "C" || after.window === "C" || before.turn !== after.turn;
  return checking && old.entity.statuses.some((s) => s === "poison" || s === "burn");
}

type Recipient = { at: Slot; old: Location; badge: DamageFloatBadge; removed?: boolean };

function recipients(tx: Transition, side: Side, motion: Motion, total: number) {
  const hits: Recipient[] = [];
  for (const { at, from, entity } of side.field) {
    const badge = motion.floats[at];
    if (!from || !badge || badge.heal || badge.delay) continue;
    const change = damageOf(entity) - damageOf(from.entity);
    if (change <= 0 || change > total) continue;
    total -= change;
    hits.push({ at, old: from, badge });
  }
  // The projection omits the target of a counter event. Attribute a remainder
  // only if a single disappearing card can account for the lethal counters.
  const candidates = side.removed.filter(
    ({ at, entity }) => !motion.departingFloats[at] && entity.hp > 0 && entity.hp <= total,
  );
  if (candidates.length === 1) {
    const old = candidates[0]!;
    const badge: DamageFloatBadge = { text: `-${total}`, key: `${tx.seqKey}-counter-${old.at}` };
    motion.departingFloats[old.at] = badge;
    hits.push({ at: old.at, old, badge, removed: true });
  }
  return hits;
}

export function counterMotion(tx: Transition, motion: Motion) {
  for (const side of tx.sides) {
    let total = 0;
    let moves = 0;
    for (const event of tx.events) {
      if (event.seat !== side.seat) continue;
      if (event.type === "damageCountersMoved") moves++;
      if (event.type === "damageCountersMoved" || event.type === "damageCountersPlaced")
        total += event.count * 10;
    }
    if (!total) continue;
    const sources = counterSources(tx, motion, moves);
    const hits = recipients(tx, side, motion, total);
    for (const { at, old, badge, removed } of hits) {
      if (!moves && isCheckup(tx, old)) continue;
      if (hits.length > 1 && sources.length > 1) continue;
      for (const from of sources) {
        if (at === from) continue;
        motion.flights.push({
          kind: "counter",
          owner: side.owner,
          from,
          to: at,
          ...(removed && { previousTarget: true }),
        });
        badge.shake = false;
        badge.delay = ARRIVAL;
      }
    }
  }
}
