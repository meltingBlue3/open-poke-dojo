import { checkTarget } from "./protection.js";
import { other, type SeatId } from "../../domain/content.js";
import type { CardInstanceId, FormId } from "../../domain/identity.js";
import type { EffectNode } from "../../resolution/frame.js";
import { definition, board, top, handRefs } from "../../state/queries.js";
import { field, ensureResolved, has } from "../../modifiers/rules.js";
import type { Task } from "../../resolution/progress.js";
import type { InPlayEntityRecord } from "../../state/model.js";
import {
  queryEffectiveAbilities,
  live,
  suppressed,
  canAttachEnergy,
  overflows,
} from "../../modifiers/index.js";
import { meetsDeckRequirements } from "../../legality/deck-requirements.js";
import { newEntity, activate, clear } from "./position.js";
import { type EngineTx, effectSeat, emit, pushFrame, ask } from "./core.js";
import { entityCards, moveCards, takeForPlay } from "./movement.js";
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
      const effects = queryEffectiveAbilities(s, host).flatMap((a): EffectNode[] => {
        if (a.activation?.trigger !== "hand_to_bench") return [];
        if (typeof a.quota !== "object") return a.activation.effect;
        const option = a.activation.effect[0];
        if (option?.kind !== "optional" || p.namedAbilityUsed.includes(a.quota.group)) return [];
        return [{ ...option, usageGroup: a.quota.group }];
      });
      if (effects.length) pushFrame(tx, effects, [top(host)], "M");
    }
  }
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
  const sac = field(s, other(seat), "poison_sac");
  if (sac) e.conditions.poison = before.poison;
  if (e === p.active) activate(tx, seat);
  e.formGeneration++;
  e.lastEvolvedTurn = e.evolutionEligibleTurn = s.turn;
  e.layers.push({
    id: ("form:" + card + ":" + s.commitVersion) as FormId,
    card,
    cards: [card],
    role: "pokemon",
  });
  ensureResolved(s);
  s.stats.evolutions++;
  trigger(tx, e, card, "evolved", from);
  if (from === "hand") {
    const effects = queryEffectiveAbilities(s, e).flatMap((a) =>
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
  if (sac && before.poison && p.active === e && has(s, e, "gas"))
    pushFrame(tx, [{ kind: "optional", nodes: [{ kind: "clear_poison" }] }], [card], "M");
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
  if (field(s, other(s.instances[top(e)]!.owner), "poison_sac")) e.conditions.poison = poison;
  return true;
}

export function selectEvolution(
  tx: EngineTx,
  cards: CardInstanceId[],
  kind: "evolve_bench" | "evolve_from_deck",
) {
  const s = tx.s,
    p = s.players[effectSeat(tx)],
    f = s.stack.at(-1)!;
  if (!f.stepState && kind === "evolve_bench") {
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
  moveCards(tx, {
    seat,
    from: { attachments: active },
    to: "discard",
    cards: discard,
    cause: "cost",
  });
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
  destination: "discard" | "hand" | "deck" | "lost_zone",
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
  destination: "discard" | "hand" | "deck" | "lost_zone" | "knockout" = "discard",
  keepAttachments = false,
) {
  // Replacements use the current role. Lost City only applies to form layers.
  if (destination !== "deck" && !(destination === "hand" && keepAttachments)) {
    const attachments = e.attachments.map((a) => a.card);
    moveCards(tx, { seat, from: { attachments: e }, to: "discard", cards: attachments });
  }
  const cards = entityCards(e);
  const from = { entity: e };
  if (destination === "deck") moveCards(tx, { seat, from, cards, to: "deck", position: "shuffle" });
  else if (destination === "knockout")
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
  s.modifiers = s.modifiers.filter((m) => live(s, m));
}

export function capacity(tx: EngineTx) {
  const s = tx.s;
  // An energy with an attachment restriction must be discarded as soon as
  // its current host is ineligible and its special text is effective.
  for (const p of Object.values(s.players))
    for (const e of board(p)) {
      for (let i = e.attachments.length - 1; i >= 0; i--) {
        const a = e.attachments[i]!;
        if (
          a.role === "special_energy" &&
          !suppressed(s, e) &&
          definition(s, a.card).energyProfile?.hostTrait &&
          !canAttachEnergy(s, e, definition(s, a.card))
        )
          detach(tx, e, i);
      }
    }
  ensureResolved(s);
  s.modifiers = s.modifiers.filter((m) => live(s, m));
  s.pendingOverflows = overflows(s);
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

export function returnBench(tx: EngineTx) {
  const seat = effectSeat(tx),
    entity = tx.s.players[seat].bench[0];
  if (entity) moveCards(tx, { seat, from: { entity }, to: "hand", cards: entityCards(entity) });
}

export function returnOpponent(tx: EngineTx) {
  const seat = other(effectSeat(tx)),
    entity = tx.s.players[seat].active!;
  const denied = checkTarget(tx, entity);
  if (denied) return denied;
  moveCards(tx, { seat, from: { entity }, to: "hand", cards: entityCards(entity) });
}

export function returnSourceWithAttachments(tx: EngineTx) {
  const seat = effectSeat(tx),
    e = tx.s.players[seat].active;
  if (!e) return 0;
  const attachments = e.attachments.map((a) => a.card);
  moveCards(tx, { seat, from: { attachments: e }, to: "hand", cards: attachments });
  leavePlay(tx, seat, e, "hand");
  return 1;
}

export function interrupt(tx: EngineTx, task: Task) {
  if (!capacity(tx)) return false;
  tx.s.progress.interrupted = task;
  return true;
}
