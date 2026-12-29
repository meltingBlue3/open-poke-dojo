import { collectActiveScripts, evolutionPermission } from "../../behaviors/active.js";
import { readView } from "../../behaviors/view.js";
import { checkTarget, cureStaticConditions } from "./protection.js";
import { canBenchBasic, type SeatId } from "../../domain/content.js";
import type { CardInstanceId, FormId } from "../../domain/identity.js";
import type { EffectNode } from "../../resolution/frame.js";
import { definition, board, top, handRefs, evolvesFrom } from "../../state/queries.js";
import { ensureResolved } from "../../modifiers/rules.js";
import type { Task } from "../../resolution/progress.js";
import type { InPlayEntityRecord } from "../../state/model.js";
import * as modifiers from "../../modifiers/index.js";
import { meetsDeckRequirements } from "../../legality/deck-requirements.js";
import { newEntity, activate, clear, formOrder, exchangeTop } from "./position.js";
import { type EngineTx, effectSeat, emit, pushFrame, ask } from "./core.js";
import { entityCards, moveCards, takeForPlay, shuffleDeck } from "./movement.js";
import { detach } from "./attachments.js";
import { trigger } from "./reactions.js";

export { activate, placeOnBench, promote, clearConditions, swap } from "./position.js";

export function place(tx: EngineTx, seat: SeatId, bench: string[], active?: string) {
  const s = tx.s,
    p = s.players[seat],
    refs = handRefs(s, seat),
    hand = p.hand;
  const selected = active ? [active, ...bench] : bench;
  takeForPlay(
    tx,
    seat,
    "hand",
    selected.map((ref) => hand[refs.indexOf(ref)]!),
  );
  const entity = (ref: string): InPlayEntityRecord => {
    const card = hand[refs.indexOf(ref)]!;
    if (s.window === "M") emit(tx, { type: "handPlayed", seat, card });
    emit(tx, { type: "play", seat, card });
    return newEntity(s, card, [card], "form:" + card + ":" + s.commitVersion);
  };
  if (active) {
    p.active = entity(active);
    const cards = p.deck.slice(0, s.config.rules.prizeCount);
    moveCards(tx, { seat, from: "deck", to: "prizes", cards });
    emit(tx, { type: "prizesPlaced", seat, cards });
  }
  const placed = bench.map(entity);
  p.bench.push(...placed);
  // Setup and moves from the deck, prizes or discard are not hand plays in M.
  if (s.window === "M" && !active) {
    for (const host of placed) {
      const effects = modifiers.queryEffectiveAbilities(s, host).flatMap((a): EffectNode[] => {
        if (a.activation?.trigger !== "hand_to_bench") return [];
        if (typeof a.quota !== "object") return a.activation.effect;
        const option = a.activation.effect[0];
        if (option?.kind !== "optional" || p.namedAbilityUsed.includes(a.quota.group)) return [];
        return [{ ...option, usageGroup: a.quota.group }];
      });
      for (const { source, script } of collectActiveScripts(s, "didEnterPlay"))
        if (source.host === host) effects.push(...(script.didEnterPlay!(readView(source)) ?? []));
      if (effects.length) pushFrame(tx, effects, [top(host)], "M");
    }
  }
}

export function evolveChain(tx: EngineTx, e: InPlayEntityRecord, cards: readonly CardInstanceId[]) {
  const { s } = tx,
    seat = effectSeat(tx),
    p = s.players[seat];
  if (!board(p).includes(e) || cards.length > 2 || checkTarget(tx, e)) return false;
  let previous = definition(s, top(e));
  if (previous.category !== "pokemon" || !previous.basic) return false;
  for (const [i, card] of cards.entries()) {
    if (!p.deck.includes(card)) return false;
    const next = definition(s, card),
      permission = i ? undefined : evolutionPermission(s, e, next, "deck");
    if (
      next.category !== "pokemon" ||
      next.stage !== (i ? "stage2" : "stage1") ||
      (permission ? !permission.line || !permission.timing : next.evolvesFrom !== previous.name)
    )
      return false;
    previous = next;
  }
  takeForPlay(tx, seat, "deck", cards);
  for (const card of cards) evolve(tx, e, card, "deck");
  shuffleDeck(tx, seat);
  return true;
}
export function replaceInPlace(
  tx: EngineTx,
  e: InPlayEntityRecord,
  card: CardInstanceId,
  from: "deck" | "hand" | "discard",
  mode: "fresh" | "retain" | "exchange_top",
) {
  const { s } = tx,
    seat = effectSeat(tx),
    p = s.players[seat],
    index = p.bench.indexOf(e);
  if (!board(p).includes(e) || !p[from].includes(card) || checkTarget(tx, e)) return false;
  if (mode === "exchange_top") return from === "deck" && exchangeTop(tx, seat, e, card);
  if (!canBenchBasic(definition(s, card))) return false;
  takeForPlay(tx, seat, from, [card]);
  const next = newEntity(s, card);
  if (mode === "retain") {
    next.damageCounters = e.damageCounters;
    next.attachments = e.attachments.map((a) => ({ ...a, host: next.id }));
    for (const m of s.modifiers) {
      if (m.sourceEntityId !== e.id || !next.attachments.some((a) => a.card === m.sourceCardId))
        continue;
      if (m.duration !== "while_in_play" && m.duration !== "while_active") continue;
      m.sourceEntityId = next.id;
      if (m.target === e.id) m.target = next.id;
    }
    takeForPlay(
      tx,
      seat,
      { attachments: e },
      next.attachments.map((a) => a.card),
    );
  }
  leavePlay(tx, seat, e);
  if (index < 0) {
    p.active = next;
    activate(tx, seat);
  } else p.bench.splice(index, 0, next);
  emit(tx, { type: "play", seat, card });
  ensureResolved(s);
  if (from === "deck") shuffleDeck(tx, seat);
  return true;
}
export function evolveFromDeck(tx: EngineTx, e: InPlayEntityRecord, card: CardInstanceId) {
  const seat = effectSeat(tx);
  if (!board(tx.s.players[seat]).includes(e) || !evolvesFrom(tx.s, e, card) || checkTarget(tx, e))
    return false;
  takeForPlay(tx, seat, "deck", [card]);
  evolve(tx, e, card, "deck");
  return true;
}

export function evolve(
  tx: EngineTx,
  e: InPlayEntityRecord,
  card: CardInstanceId,
  from: "hand" | "deck",
) {
  const s = tx.s,
    seat = effectSeat(tx),
    p = s.players[seat];
  const retained = definition(s, card).preserveOnEvolution ?? [],
    before = e.conditions;
  clear(tx, e);
  if (retained.includes("poison")) e.conditions.poison = before.poison;
  if (retained.includes("burn")) e.conditions.burn = before.burn;
  if (before.exclusive && retained.includes(before.exclusive.kind))
    e.conditions.exclusive = before.exclusive;
  const retainedPoison = !!before.poison && preservePoison(tx, e);
  if (retainedPoison) e.conditions.poison = before.poison;
  if (e === p.active) activate(tx, seat);
  e.formGeneration++;
  Object.assign(e, formOrder(s));
  e.lastEvolvedTurn = e.evolutionEligibleTurn = s.turn;
  e.layers.push({
    id: ("form:" + card + ":" + s.commitVersion) as FormId,
    card,
    cards: [card],
    role: "pokemon",
  });
  ensureResolved(s);
  s.stats.evolutions++;
  trigger(tx, e, card, "evolved", from, "immediate", retainedPoison);
  if (from === "hand") {
    const effects = modifiers
      .queryEffectiveAbilities(s, e)
      .flatMap((a) =>
        a.activation?.trigger === "hand_evolution" &&
        meetsDeckRequirements(s, seat, a.activation.effect) &&
        (p.deck.length ||
          !a.activation.effect.some(
            (n) =>
              n.kind === "optional" &&
              n.nodes.some((x) => x.kind === "search_deck" || x.kind === "attach_deck_energy"),
          ))
          ? a.activation.effect
          : [],
      );
    if (effects.length) pushFrame(tx, effects, [card], "M");
  }
}
function preservePoison(tx: EngineTx, target: InPlayEntityRecord) {
  return collectActiveScripts(tx.s, "preservesPoison").some(({ source, script }) =>
    script.preservesPoison!(readView({ ...source, target })),
  );
}
export function devolve(
  tx: EngineTx,
  e: InPlayEntityRecord,
  to: "hand" | "discard" | "deck" = "hand",
) {
  if (e.layers.length < 2 || checkTarget(tx, e)) return false;
  const s = tx.s,
    layer = e.layers.at(-1)!,
    seat = s.instances[layer.card]!.owner,
    p = s.players[seat];
  moveCards(tx, { seat, from: { form: e }, to, cards: layer.cards });
  e.evolutionEligibleTurn = s.turn;
  e.formGeneration++;
  Object.assign(e, formOrder(s));
  e.layers.at(-1)!.id = ("form:" +
    top(e) +
    ":" +
    s.commitVersion +
    ":" +
    e.formGeneration) as FormId;
  if (e === p.active) activate(tx, s.instances[top(e)]!.owner);
  const poison = e.conditions.poison;
  clear(tx, e);
  ensureResolved(s);
  if (preservePoison(tx, e)) e.conditions.poison = poison;
  return true;
}

export function selectEvolution(tx: EngineTx, cards: CardInstanceId[], bench: boolean) {
  const s = tx.s,
    p = s.players[effectSeat(tx)],
    f = s.stack.at(-1)!;
  const kind = "evolve_from_deck";
  if (!f.stepState && bench) {
    f.stepState = {
      kind,
      targets: cards.map((id) => p.bench.find((e) => top(e) === id)!.id),
      choices: [],
    };
    return;
  }
  // Reserve each selection privately. A skipped search is a choice too.
  const plan = f.stepState;
  if (plan?.kind !== kind) throw Error("missing evolution plan");
  const { targets, choices } = plan;
  choices.push(cards[0] ?? null);
  if (choices.length < targets.length) return;
  const chosen = choices.filter((card) => card !== null);
  takeForPlay(tx, effectSeat(tx), "deck", chosen);
  for (const [i, card] of choices.entries()) {
    if (card)
      evolve(
        tx,
        board(p).find((e) => e.id === targets[i])!,
        card,
        "deck",
      );
  }
  delete f.stepState;
  return { selectedCards: chosen, selectedTargets: targets };
}

export function planEvolution(tx: EngineTx, index: number | number[]) {
  const s = tx.s,
    p = s.players[effectSeat(tx)],
    f = s.stack.at(-1)!;
  f.stepState = {
    kind: "evolve_from_deck",
    targets: (Array.isArray(index) ? index : [index]).map((i) => board(p)[i]!.id),
    choices: [],
  };
}

export function retreat(tx: EngineTx, bench: number, indices: number[]) {
  const s = tx.s,
    seat = s.current,
    p = s.players[seat],
    active = p.active!;
  const discard = indices.map((i) => active.attachments[i]!.card);
  const from = { attachments: active };
  moveCards(tx, { seat, from, to: "discard", cards: discard, cause: "cost" });
  clear(tx, active);
  p.retreated = true;
  p.active = p.bench[bench]!;
  activate(tx, seat, true);
  p.bench[bench] = active;
  ensureResolved(s);
  emit(tx, {
    type: "retreat",
    seat,
    discard: discard.filter((id) => p.discard.includes(id)),
  });
}

/** Effect targets are checked before any form or attachment leaves play. */
export function removeEntity(
  tx: EngineTx,
  seat: SeatId,
  e: InPlayEntityRecord,
  destination: "discard" | "hand" | "deck" | "deck_bottom" | "lost_zone",
  keepAttachments = false,
) {
  const denied = checkTarget(tx, e);
  if (denied) return denied;
  leavePlay(tx, seat, e, destination, keepAttachments);
  return { blocked: false };
}

/** Rule removals (knockout, overflowing Bench, costs) do not target a Pokémon with an effect. */
export function leavePlay(
  tx: EngineTx,
  seat: SeatId,
  e: InPlayEntityRecord,
  destination: "discard" | "hand" | "deck" | "deck_bottom" | "lost_zone" | "knockout" = "discard",
  keepAttachments = false,
) {
  // Replacements use the current role. Lost City only applies to form layers.
  const toDeck = destination === "deck" || destination === "deck_bottom";
  if (!toDeck && !(destination === "hand" && keepAttachments)) {
    const attachments = e.attachments.map((a) => a.card);
    moveCards(tx, { seat, from: { attachments: e }, to: "discard", cards: attachments });
  }
  const cards = entityCards(e);
  const from = { entity: e };
  if (toDeck) {
    const position = destination === "deck" ? "shuffle" : "bottom";
    moveCards(tx, { seat, from, cards, to: "deck", position });
  } else if (destination === "knockout")
    moveCards(tx, { seat, from, cards, to: "discard", cause: "knockout" });
  else moveCards(tx, { seat, from, cards, to: destination });
  if (destination === "hand") for (const card of cards) emit(tx, { type: "returned", seat, card });
  clear(tx, e);
}

export function removeFieldCard(
  tx: EngineTx,
  { owner, host, card }: { owner: SeatId; host?: number; card: CardInstanceId },
  destination: "discard" | "lost_zone",
) {
  const s = tx.s;
  if (host === undefined) {
    if (s.stadium?.card !== card) throw Error("stadium left play");
    s.overflowFirst = owner;
    moveCards(tx, { seat: owner, from: "stadium", to: destination, cards: [card] });
  } else {
    const entity = board(s.players[owner])[host]!;
    const index = entity.attachments.findIndex((a) => a.card === card && a.role === "pokemon_tool");
    if (index < 0) throw Error("tool left play");
    detach(tx, entity, index, destination === "lost_zone");
  }
  s.modifiers = s.modifiers.filter((m) => modifiers.live(s, m));
}

export function capacity(tx: EngineTx) {
  const s = tx.s;
  // An energy with an attachment restriction must be discarded as soon as
  // its current host is ineligible and its special text is effective.
  for (const p of Object.values(s.players))
    for (const e of board(p)) {
      for (let i = e.attachments.length - 1; i >= 0; i--) {
        const a = e.attachments[i]!;
        if (a.role !== "special_energy" || modifiers.suppressed(s, e)) continue;
        const def = definition(s, a.card);
        if (def.category === "energy" && !modifiers.canAttachEnergy(s, e, def)) detach(tx, e, i);
      }
      cureStaticConditions(s, e);
    }
  ensureResolved(s);
  s.modifiers = s.modifiers.filter((m) => modifiers.live(s, m));
  s.pendingOverflows = modifiers.overflows(s);
  const t = s.pendingOverflows[0];
  if (!t) {
    s.overflowFirst = null;
    return false;
  }
  ask(tx, "overflow", [t.seat]);
  return true;
}

export function shrink(tx: EngineTx, indices: number[]) {
  const s = tx.s,
    t = s.pendingOverflows[0]!,
    p = s.players[t.seat];
  const host = t.host && board(p).find((e) => e.id === t.host)!;
  for (const i of [...indices].sort((a, b) => b - a)) {
    if (t.host) detach(tx, host!, i);
    else leavePlay(tx, t.seat, p.bench[i]!);
  }
}

export function interrupt(tx: EngineTx, task: Task) {
  if (!capacity(tx)) return false;
  tx.s.progress.interrupted = task;
  return true;
}
