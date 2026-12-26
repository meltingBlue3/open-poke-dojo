import {
  type EngineTx,
  attachmentOps,
  boardOps,
  prizeOps,
  combatOps,
  flowOps,
  zonesOps,
} from "../effects/operations.js";
import { clone } from "../state/model.js";
import { board } from "../state/board.js";
import type { CardAction } from "../domain/card-action.js";
import type { SeatId } from "../domain/content.js";
import { effectSeat, emit } from "../effects/l0/core.js";
import { checkTarget } from "../effects/l0/protection.js";
import { definition } from "../state/board.js";
import { canAttachEnergy, handAttachmentCost } from "../modifiers/active.js";
import type { EntityTarget, RuleOps, ZoneMove } from "./ops.js";
import { sourceForAction } from "./actions.js";
import { readView } from "./view.js";

function amount(count: number) {
  if (!Number.isSafeInteger(count) || count < 0) throw Error("invalid operation count");
  return count;
}
function move(tx: EngineTx, spec: ZoneMove) {
  const { from, seat, to, cards, reveal } = spec;
  const position = "position" in spec ? spec.position : undefined;
  if (typeof from === "object" && !("prize" in from)) throw Error("invalid zone");
  const move = { from, seat, cards: [...cards], ...(reveal ? { reveal } : {}) };
  if (typeof from === "object" && to === "discard")
    emit(tx, { type: "prizeDiscarded", seat, slot: from.prize, card: cards[0]! });
  if (to === "deck")
    zonesOps.moveCards(tx, { ...move, to, ...(position !== undefined ? { position } : {}) });
  else if (to === "prize") zonesOps.moveCards(tx, { ...move, to, slot: spec.slot });
  else if (to === "hand" || to === "discard" || to === "lost_zone")
    zonesOps.moveCards(tx, {
      ...move,
      to,
      ...("cost" in spec && spec.cost ? { cause: "cost" as const } : {}),
    });
  else throw Error("invalid zone");
  recordMove(tx, spec);
  return cards.length;
}
function recordMove(tx: EngineTx, spec: ZoneMove) {
  const { from, seat, to, cards, reveal } = spec;
  const position = "position" in spec ? spec.position : undefined;
  if (from === "hand" && to === "deck" && cards.length && reveal === "public")
    emit(tx, { type: "handCardsReturned", seat, cards: [...cards] });
  else if (from === "hand" && cards.length && to === "deck" && position === "bottom")
    emit(tx, { type: "handCardBottom", seat });
  if (from === "deck" && position === "top") emit(tx, { type: "deckTopReordered", seat });
}
type Current = () => EngineTx;
function zoneCommands(use: Current): RuleOps["zones"] {
  return {
    revealPrize: (slot) => prizeOps.flipPrize(use(), slot, true),
    holdPrizes: (restore) => zonesOps.holdPrizes(use(), restore),
    move: (spec) => move(use(), spec),
    draw(seat, count) {
      const tx = use();
      const n = Math.min(amount(count), tx.s.players[seat].deck.length);
      zonesOps.draw(tx, seat, "effect", n);
      return n;
    },
    inspect(seat, zone, count) {
      const tx = use();
      const cards = tx.s.players[seat][zone].slice(
        0,
        count === undefined ? undefined : amount(count),
      );
      emit(tx, { type: "cardsInspected", seat: effectSeat(tx), cards });
    },
    exchange(seat, a, b) {
      const tx = use();
      if ("prize" in a && b === "deck_top") return zonesOps.swapPrizeWithDeckTop(tx, seat, a.prize);
      if (effectSeat(tx) !== seat) throw Error("invalid exchange seat");
      if ("hand" in a && b === "deck_top") return zonesOps.swapHandDeckTop(tx, a.hand);
      if ("prize" in a && b !== "deck_top") {
        if ("staged" in b) return prizeOps.exchangeStaged(tx, a.prize, b.staged);
        return prizeOps.swapPrizes(tx, a.prize, b.prize);
      }
      throw Error("unsupported exchange");
    },
  };
}
function boardCommands(use: Current): RuleOps["board"] {
  function host({ seat, id }: EntityTarget) {
    const e = board(use().s.players[seat]).find((entity) => entity.id === id);
    if (!e) throw Error("missing behavior target");
    return e;
  }
  return {
    benchFromZone(seat, from, cards) {
      zonesOps.benchFromZone(use(), seat, from, [...cards]);
      return cards.length;
    },
    evolveFromDeck: (target, card) => boardOps.evolveFromDeck(use(), host(target), card),
    switchActive(bench, affected) {
      const tx = use(),
        p = tx.s.players[bench.seat],
        index = p.bench.indexOf(host(bench));
      if (!p.active || index < 0) throw Error("invalid switch target");
      return boardOps.swap(tx, bench.seat, index, affected);
    },
    knockOut: (target) => combatOps.markKnockout(use(), host(target)),
    devolve: (target, dest) => boardOps.devolve(use(), host(target), dest),
    heal(target, count) {
      if (count !== undefined && amount(count) % 10 !== 0) throw Error("invalid healing");
      return combatOps.heal(use(), count, host(target));
    },
    detach(target, card, dest) {
      const e = host(target);
      return attachmentOps.detachForEffect(
        use(),
        e,
        e.attachments.findIndex((a) => a.card === card),
        dest === "lost_zone",
      );
    },
    attach(target, card, from) {
      const tx = use(),
        e = host(target);
      if (
        target.seat !== effectSeat(tx) ||
        (from === "hand" && handAttachmentCost(tx.s, e, definition(tx.s, card)) > 0) ||
        !canAttachEnergy(
          tx.s,
          e,
          definition(tx.s, card),
          typeof from === "object" ? "discard" : from,
        ) ||
        checkTarget(tx, e)
      )
        return 0;
      attachmentOps.attachEffectEnergy(tx, card, board(tx.s.players[target.seat]).indexOf(e), from);
      return 1;
    },
    leavePlay: (target, dest, keep) =>
      boardOps.removeEntity(use(), target.seat, host(target), dest, keep),
    dealEffectCounters: (target, n) =>
      combatOps.placeCounters(use(), target.seat, host(target), amount(n)),
    moveCounters: (from, to, n) =>
      combatOps.transferCounters(use(), host(from), host(to), amount(n)),
    transfer: (from, to, card) => attachmentOps.transfer(use(), host(from), host(to), card),
    clearConditions(target, only) {
      const e = host(target);
      if (checkTarget(use(), e)) return;
      if (only === "poison") e.conditions.poison = null;
      else boardOps.clearConditions(e);
    },
    applyCondition: (seat, spec) => combatOps.condition(use(), seat, clone(spec)),
  };
}

/** Restricted to one synchronous invocation, including functions retained after a failure. */
export function withRuleOps<T>(
  tx: EngineTx,
  run: (ops: RuleOps, duringHook: (fn: () => void) => void) => T,
): T {
  let open = true;
  function use() {
    if (!open) throw Error("expired rule operations");
    return tx;
  }
  const modifiers: RuleOps["modifiers"] = {
    add: (spec) => flowOps.modify(use(), { ...clone(spec), kind: "modifier" }),
    lock: (kind) => flowOps.lock(use(), kind),
  };
  const flow: RuleOps["flow"] = {
    queueExtraTurn: () => flowOps.queueExtra(use()),
    requireEnd: (required) => flowOps.requireEnd(use(), required),
    request(task) {
      flowOps.request(use(), clone(task));
      return "yield";
    },
    pause: (task) => flowOps.pause(use(), clone(task)),
    complete: (result) => flowOps.complete(use(), clone(result)),
    setStepState: (data) => flowOps.setBehaviorStepState(use(), data),
    flipCoin: (purpose) => flowOps.flip(use(), purpose),
    shuffle: (seat, zone) =>
      zone === "prizes" ? prizeOps.shufflePrizes(use(), seat) : zonesOps.shuffleDeck(use(), seat),
    pushSubFrame(nodes, target, remaining) {
      const frame = use().s.stack.at(-1)!;
      const rest = remaining ?? frame.remainingIterationTargets;
      flowOps.pushFrame(
        tx,
        nodes,
        [...frame.sourceCards],
        "parent",
        target ?? frame.iterationTarget,
        rest && [...rest],
      );
    },
  };
  const ops = Object.freeze({
    zones: Object.freeze(zoneCommands(use)),
    board: Object.freeze(boardCommands(use)),
    modifiers: Object.freeze(modifiers),
    flow: Object.freeze(flow),
  });
  try {
    return run(ops, (fn) => {
      use();
      fn();
    });
  } finally {
    open = false;
  }
}

export function executeScriptMainAction(
  tx: EngineTx,
  seat: SeatId,
  action: CardAction,
  afterEffect: () => void,
) {
  const entry = sourceForAction(tx.s, seat, action);
  if (!entry) return false;
  const { script, source } = entry;
  if (source.host && source.ability)
    flowOps.recordAbilityUse(
      tx,
      source.host,
      source.ability,
      source.card,
      source.ability.attachment,
    );
  if (script.executeMainAction) {
    const v = readView({ source, action });
    return withRuleOps(tx, (ops, duringHook) =>
      script.executeMainAction!(
        { ...v.source, ops, afterEffect: () => duringHook(afterEffect) },
        v.action,
      ),
    );
  }
  if (!script.effectExecute || action.targets?.length) return false;
  flowOps.pushFrame(tx, [{ kind: "behavior", id: script.id }], [source.card], "M");
  afterEffect();
  return true;
}
