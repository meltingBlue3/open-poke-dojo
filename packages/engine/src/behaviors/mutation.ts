import * as operations from "../effects/operations.js";
import { clone } from "../state/model.js";
import { board, definition } from "../state/board.js";
import type { CardAction } from "../domain/card-action.js";
import type { SeatId } from "../domain/content.js";
import { type EngineTx, effectSeat, emit } from "../effects/l0/core.js";
import { checkTarget } from "../effects/l0/protection.js";
import { canAttachEnergy, handAttachmentCost } from "../modifiers/active.js";
import type { EntityTarget, RuleOps, ZoneMove } from "./ops.js";
import { sourceForAction } from "./actions.js";
import { readView } from "./view.js";
import { planAttackDamage } from "../damage/scripts.js";
import { executingAttack } from "../modifiers/rules.js";

const { attachmentOps, boardOps, prizeOps, combatOps, flowOps, zonesOps } = operations;
function amount(count: number) {
  if (!Number.isSafeInteger(count) || count < 0) throw Error("invalid operation count");
  return count;
}
function move(tx: EngineTx, spec: ZoneMove) {
  const { from, seat, to, cards, reveal } = spec;
  if (
    (typeof from === "object" && !("prize" in from)) ||
    !["deck", "prize", "hand", "discard", "lost_zone"].includes(to)
  )
    throw Error("invalid zone");
  if (typeof from === "object" && to === "discard")
    emit(tx, { type: "prizeDiscarded", seat, slot: from.prize, card: cards[0]! });
  const move = { from, seat, cards: [...cards], ...(reveal ? { reveal } : {}) };
  if (to === "deck") zonesOps.moveCards(tx, { ...move, to, position: spec.position });
  else if (to === "prize") zonesOps.moveCards(tx, { ...move, to, slot: spec.slot });
  else if ("cost" in spec && spec.cost) zonesOps.moveCards(tx, { ...move, to, cause: "cost" });
  else zonesOps.moveCards(tx, { ...move, to });
  if (to !== "deck") return cards.length;
  const { position } = spec;
  if (from === "hand" && cards.length && position !== "shuffle") {
    if (reveal === "public") emit(tx, { type: "handCardsReturned", seat, cards: [...cards] });
    else if (position === "bottom") emit(tx, { type: "handCardBottom", seat });
    else if (position === "top") emit(tx, { type: "handCardTop", seat });
    else emit(tx, { type: "handCardInserted", seat });
  }
  if (from === "deck" && position === "top") emit(tx, { type: "deckTopReordered", seat });
  return cards.length;
}
type Current = () => EngineTx;
function zoneCommands(use: Current): RuleOps["zones"] {
  return {
    discardBlindHandCard: (index) => zonesOps.discardBlindHandCard(use(), index),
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
    evolveChain: (target, cards) => boardOps.evolveChain(use(), host(target), cards),
    replaceInPlace: (target, card, from, mode) =>
      boardOps.replaceInPlace(use(), host(target), card, from, mode),
    switchActive(bench, affected) {
      const tx = use(),
        p = tx.s.players[bench.seat],
        index = p.bench.indexOf(host(bench));
      if (!p.active || index < 0) throw Error("invalid switch target");
      return boardOps.swap(tx, bench.seat, index, affected);
    },
    knockOut: (target) => combatOps.markKnockout(use(), host(target)),
    dealAttackDamage(target, amount) {
      const tx = use(),
        { s } = tx,
        { strike } = s.progress;
      if (s.window !== "A5" || !strike) throw Error("attack damage requires A5");
      if (!Number.isSafeInteger(amount) || amount <= 0 || amount % 10)
        throw Error("invalid attack damage");
      const user = s.players[s.current].active;
      if (user?.id !== strike.user) return 0;
      const move = executingAttack(s, strike.attack)?.body;
      if (!move) throw Error("missing executing attack");
      const ctx = { user, defender: host(target), move };
      const plan = planAttackDamage(s, target.seat, ctx, amount);
      combatOps.damage(tx, [plan]);
      return plan.trace.D6;
    },
    discardStadium() {
      const tx = use(),
        stadium = tx.s.stadium;
      if (!stadium) return false;
      boardOps.removeFieldCard(tx, stadium, "discard");
      return true;
    },
    devolve: (target, dest) => boardOps.devolve(use(), host(target), dest),
    heal(target, count) {
      if (count !== undefined && amount(count) % 10 !== 0) throw Error("invalid healing");
      return combatOps.heal(use(), count, host(target));
    },
    detach(target, card, dest) {
      const e = host(target),
        index = e.attachments.findIndex((a) => a.card === card);
      return attachmentOps.detachForEffect(use(), e, index, dest);
    },
    attach(target, card, from) {
      const tx = use(),
        e = host(target),
        d = definition(tx.s, card);
      if (
        target.seat !== effectSeat(tx) ||
        (from === "hand" && handAttachmentCost(tx.s, e, d) > 0) ||
        !canAttachEnergy(tx.s, e, d, typeof from === "object" ? "discard" : from) ||
        checkTarget(tx, e)
      )
        return 0;
      attachmentOps.attachEffectEnergy(tx, card, board(tx.s.players[target.seat]).indexOf(e), from);
      return 1;
    },
    returnGroupsToDeckBottom(seat, ids) {
      const tx = use();
      const hosts = [...new Set(ids)].map((id) => host({ seat, id }));
      const returning = hosts.filter((e) => !checkTarget(tx, e));
      for (const e of returning) boardOps.leavePlay(tx, seat, e, "deck_bottom");
      return returning.length;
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
      const host = target ?? frame.iterationTarget;
      flowOps.pushFrame(tx, nodes, [...frame.sourceCards], "parent", host, rest && [...rest]);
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
  const { host, ability, card, params } = source;
  if (host && ability) flowOps.recordAbilityUse(tx, host, ability, card, ability.attachment);
  if (script.executeMainAction) {
    const v = readView({ source, action });
    return withRuleOps(
      { ...tx, directSource: ability ? "ability" : "trainer" },
      (ops, duringHook) =>
        script.executeMainAction!(
          { ...v.source, ops, afterEffect: () => duringHook(afterEffect) },
          v.action,
        ),
    );
  }
  if (!script.effectExecute || action.targets?.length) return false;
  flowOps.pushFrame(
    tx,
    [{ kind: "behavior", id: script.id, ...(params && { params }) }],
    [card],
    "M",
  );
  afterEffect();
  return true;
}
