import {
  type EngineTx,
  attachmentOps,
  boardOps,
  combatOps,
  flowOps,
  zonesOps,
} from "../effects/operations.js";
import { clone, type Action } from "../state/model.js";
import { board } from "../state/board.js";
import type { AbilitySlotDefinition, SeatId } from "../domain/content.js";
import type { InPlayEntityId } from "../domain/identity.js";
import type { BehaviorMutation } from "./types.js";
import { enabledBehaviors } from "./registry.js";
import { readView } from "./view.js";

/** Restrict both the runtime object and its TypeScript surface. Do not return engine-owned objects. */
export function withBehaviorMutation<T>(
  tx: EngineTx,
  run: (view: BehaviorMutation, duringHook: (fn: () => void) => void) => T,
): T {
  let open = true;
  function use(): EngineTx {
    if (!open) throw Error("expired behavior mutation");
    return tx;
  }
  function host(seat: SeatId, id: InPlayEntityId) {
    const e = board(use().s.players[seat]).find((entity) => entity.id === id);
    if (!e) throw Error("missing behavior target");
    return e;
  }
  const view: BehaviorMutation = {
    discardTop: (...args) => zonesOps.discardTop(use(), ...args),
    inspectRivalHand: (...args) => zonesOps.inspectRivalHand(use(), ...args),
    healEntity: (seat, id, amount) => combatOps.heal(use(), amount, host(seat, id)),
    detachAttachment: (seat, id, index, lost) =>
      attachmentOps.detachForEffect(use(), host(seat, id), index, lost),
    removeEntity: (seat, id, destination) =>
      boardOps.removeEntity(use(), seat, host(seat, id), destination),
    putHandCardBottom: (...args) => zonesOps.putHandCardBottom(use(), ...args),
    swapPrizeWithDeckTop: (...args) => zonesOps.swapPrizeWithDeckTop(use(), ...args),
    draw: (...args) => zonesOps.draw(use(), ...args),
    discard: (...args) => zonesOps.discard(use(), ...args),
    attach: (...args) => attachmentOps.attach(use(), ...args),
    attachmentEffect: (node) => attachmentOps.attachmentEffect(use(), node),
    pause: (task) => flowOps.pause(use(), clone(task)),
    complete: (result) => flowOps.complete(use(), clone(result)),
    pushFrame: (nodes, sources, ret, target, remaining) =>
      flowOps.pushFrame(use(), nodes, [...sources], ret, target, remaining && [...remaining]),
    flip: (purpose) => flowOps.flip(use(), purpose),
    countersOn: (seat, id, count) => combatOps.placeCounters(use(), seat, host(seat, id), count),
    setStepState: (data) => flowOps.setBehaviorStepState(use(), data),
  };
  try {
    return run(Object.freeze(view), (fn) => {
      use();
      fn();
    });
  } finally {
    open = false;
  }
}

export function executeBehaviorMainAction(
  tx: EngineTx,
  seat: SeatId,
  action: Action,
  abilities: readonly AbilitySlotDefinition[],
  afterEffect: () => void,
) {
  const v = readView({ s: tx.s, action });
  return enabledBehaviors(tx.s, abilities).some((b) => {
    if (!b.executeMainAction) return false;
    return withBehaviorMutation(tx, (mut, duringHook) =>
      b.executeMainAction!(
        { m: mut, s: v.s, seat, afterEffect: () => duringHook(afterEffect) },
        v.action,
      ),
    );
  });
}
