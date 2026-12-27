import type { SeatId } from "../../domain/content.js";
import type { CardInstanceId, InPlayEntityId, FormId } from "../../domain/identity.js";
import type { Position, InPlayEntityRecord } from "../../state/model.js";
import { top } from "../../state/queries.js";
import { ensureResolved } from "../../modifiers/rules.js";
import type { EffectSource } from "../../modifiers/protection.js";
import { checkTarget } from "./protection.js";
import { healthy } from "../../conditions/index.js";
import { type EngineTx, emit } from "./core.js";

export function countersOn(tx: EngineTx, seat: SeatId, e: InPlayEntityRecord, count: number) {
  e.damageCounters += count;
  emit(tx, { type: "damageCountersPlaced", seat, target: e.id, count });
}

export function formOrder(s: Position) {
  return s.progress.formSeq === undefined ? {} : { transitionSeq: ++s.progress.formSeq };
}

export function newEntity(
  s: Position,
  card: CardInstanceId,
  cards = [card],
  formId = "form:" + card,
): InPlayEntityRecord {
  return {
    id: ("entity:" + card + ":" + s.commitVersion) as InPlayEntityId,
    layers: [{ id: formId as FormId, card, cards, role: "pokemon" }],
    attachments: [],
    conditions: healthy(),
    damageCounters: 0,
    enteredPlayTurn: s.turn,
    evolutionEligibleTurn: s.turn,
    movedToActiveTurn: null,
    lastEvolvedTurn: null,
    formGeneration: 1,
    ...formOrder(s),
  };
}

export function swap(
  tx: EngineTx,
  seat: SeatId,
  index: number,
  target: "active" | "bench",
  options: { source?: EffectSource; controller?: SeatId; healOutgoing?: number } = {},
) {
  const { healOutgoing, ...cause } = options;
  const s = tx.s,
    p = s.players[seat],
    active = p.active!,
    bench = p.bench[index]!,
    e = target === "active" ? active : bench;
  if (checkTarget(tx, e, { ...cause, switching: true })) return false;
  clear(tx, active);
  p.bench[index] = active;
  p.active = bench;
  activate(tx, seat, true);
  ensureResolved(s);
  emit(tx, { type: "switched", seat });
  if (healOutgoing) active.damageCounters = Math.max(0, active.damageCounters - healOutgoing / 10);
  return true;
}

export function activate(tx: EngineTx, seat: SeatId, moved = false) {
  if (moved) {
    const s = tx.s,
      host = s.players[seat].active!;
    host.movedToActiveTurn = s.turn;
    if (
      seat === s.current &&
      s.turn &&
      !(["K", "H"].includes(s.window) && s.checkpointOrigin === "checkup") &&
      s.window !== "Z" &&
      s.window !== "C" &&
      s.behaviors?.hooks.includes("didMoveToActive")
    ) {
      const fact = {
        type: "moved_active",
        originZone: "bench",
        targetSlot: "active",
        entityId: host.id,
        formId: host.layers.at(-1)!.id,
        card: top(host),
      } as const;
      s.triggers.push(fact);
      emit(tx, fact);
    }
  }
  tx.s.progress.activeSince[seat] = ++tx.s.transitionSeq;
  emit(tx, { type: "activation", seat });
}

export function promote(tx: EngineTx, seat: SeatId, i: number) {
  const p = tx.s.players[seat];
  p.active = p.bench.splice(i, 1)[0]!;
  activate(tx, seat, true);
  ensureResolved(tx.s);
  emit(tx, { type: "promote", seat, card: top(p.active) });
}

export function placeOnBench(tx: EngineTx, seat: SeatId, card: CardInstanceId) {
  const s = tx.s;
  s.players[seat].bench.push(newEntity(s, card));
  emit(tx, { type: "play", seat, card });
}

export function clear(tx: EngineTx, e: InPlayEntityRecord) {
  for (const key of ["survival", "protection"] as const)
    if (tx.s.progress.locks[key]?.target === e.id) delete tx.s.progress.locks[key];
  clearConditions(e);
  tx.s.modifiers = tx.s.modifiers.filter(
    (m) =>
      !(
        (m.attackApplied || m.kind === "attack_coin_flip") &&
        m.scope === "entity" &&
        (m.target ?? m.sourceEntityId) === e.id
      ),
  );
}

export function clearConditions(e: InPlayEntityRecord) {
  e.conditions = healthy();
}
