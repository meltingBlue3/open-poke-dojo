import { canLeaveDiscard } from "../modifiers/protection.js";
import { actionLocked, handAllowed, evolutionPermission } from "../behaviors/active.js";
import { getCardScript, manualEffect } from "../behaviors/registry.js";
import { readView } from "../behaviors/view.js";
import type { CardInstanceId } from "../domain/identity.js";
import {
  canPay,
  meetsRequirements,
  behaviorAvailable,
  meetsDeckRequirements,
} from "./deck-requirements.js";
import {
  canEffectAttachEnergy,
  fieldCards,
  discardBenchMatch,
  benchMatches,
  matchesFilter,
  recoverMatch,
} from "../choices/filters.js";
import type { EffectNode } from "../resolution/frame.js";
import {
  queryEffectiveBenchLimit,
  queryEffectiveAbilities,
  queryEffectiveEnergyUnits,
  values as modifierValues,
  tools as attachedTools,
  queryEffectiveToolLimit,
  canAttachEnergy,
  queryAttackRestrictions,
  attachmentUnits,
  effectiveTools,
} from "../modifiers/index.js";
import { abilityAvailable } from "../usage/index.js";
import { lostOnLastOpponentTurn } from "../domain/expr.js";
import {
  costFree,
  scriptParams,
  other,
  canBenchBasic,
  type CardDefinition,
  type SeatId,
} from "../domain/content.js";
import { canonical, type Action, type Position, type InPlayEntityRecord } from "../state/model.js";
import { top as topCard, board, definition, ref, pokemon, retreatCost } from "../state/queries.js";
import { handPlayLocked, moves, rewritten } from "../modifiers/rules.js";
import { collectScriptMainActions } from "../behaviors/actions.js";
import { trainerLocked } from "../modifiers/rules.js";
function abilityCard(e: InPlayEntityRecord, attachment?: number) {
  return e.attachments[attachment ?? -1]?.card ?? topCard(e);
}
function actionContext(s: Position, seat: SeatId, actions: Action[]) {
  const p = s.players[seat];
  return {
    s,
    seat,
    actions,
    p,
    active: p.active!,
    hosts: board(p),
    room: p.bench.length < queryEffectiveBenchLimit(s, seat),
  };
}
type Query = ReturnType<typeof actionContext>;
function stadiumAndAssembly({ s, seat, actions, p, room }: Query) {
  if (s.stadium && !p.stadiumUsed) {
    const d = definition(s, s.stadium.card);
    if (
      d.category === "trainer" &&
      d.subtype === "stadium" &&
      d.effect.length &&
      canPay(s, seat, d.effect, p.hand.length) &&
      meetsRequirements(s, seat, d, p.hand.length, s.stadium.card)
    )
      actions.push({ kind: "use_stadium" });
  }
  const groups = new Map<string, number[][]>();
  p.discard.forEach((id, i) => {
    const d = definition(s, id);
    if (
      !room ||
      d.category !== "pokemon" ||
      !d.vunionGroup ||
      !d.vunionPart ||
      p.vunionAssembled.includes(d.vunionGroup)
    )
      return;
    const parts = groups.get(d.vunionGroup) ?? [[], [], [], []];
    parts[d.vunionPart - 1]!.push(i);
    groups.set(d.vunionGroup, parts);
  });
  for (const [group, slots] of groups) {
    let sets: number[][] = [[]];
    for (const slot of slots) sets = sets.flatMap((set) => slot.map((i) => [...set, i]));
    for (const parts of sets) actions.push({ kind: "assemble", group, parts });
  }
}
function abilityActions({ s, seat, actions, p, hosts }: Query) {
  hosts.forEach((e, target) => {
    if (
      definition(s, e.layers[0]!.card).asPokemon &&
      e.layers.length === 1 &&
      (target || p.bench.length)
    )
      actions.push({ kind: "discard_self", target });
    for (const a of queryEffectiveAbilities(s, e)) {
      if (!abilityAvailable(p, e.id, a)) continue;
      const manual = a.activation?.trigger === "manual";
      if (manual && !manualAbilityAvailable(s, seat, e, target, a)) continue;
      if (manual || manualEffect(s, seat, e, a, abilityCard(e, a.attachment))?.length)
        actions.push({
          kind: "ability",
          target,
          slot: a.id,
          ...(a.attachment === undefined ? {} : { attachment: a.attachment }),
        });
    }
  });
}

type Ability = ReturnType<typeof queryEffectiveAbilities>[number];
function manualAbilityAvailable(
  s: Position,
  seat: SeatId,
  e: InPlayEntityRecord,
  target: number,
  a: Ability,
) {
  const spec = a.activation!;
  if (spec.trigger !== "manual") return false;
  const p = s.players[seat],
    energy = spec.requiresEnergy;
  return (
    canPay(s, seat, spec.effect, p.hand.length) &&
    (!spec.position || spec.position === (target === 0 ? "active" : "bench")) &&
    behaviorAvailable(s, seat, spec.effect[0], abilityCard(e, a.attachment)) &&
    manualTargetAvailable(s, seat, e, spec.effect[0]) &&
    (energy === undefined ||
      queryEffectiveEnergyUnits(s, e).some((units) => units.includes(energy))) &&
    meetsDeckRequirements(s, seat, spec.effect) &&
    (!spec.afterOpponentKnockout || lostOnLastOpponentTurn(s, seat)) &&
    (!spec.effect.some((n) => n.kind === "move_counters") ||
      board(p).some((e) => e.damageCounters > 0))
  );
}
function manualTargetAvailable(
  s: Position,
  seat: SeatId,
  e: InPlayEntityRecord,
  first: EffectNode | undefined,
) {
  const p = s.players[seat];
  switch (first?.kind) {
    case "recover_discard":
      return p.discard.some((id) => recoverMatch(s, id, first, topCard(e)));
    case "attach_effect_energy":
      return canEffectAttachEnergy(s, seat, first, topCard(e));
    case "remove_field_card":
      return fieldCards(s, first, seat).length > 0;
    case "bench_from_discard":
      return (
        p.bench.length < queryEffectiveBenchLimit(s, seat) &&
        p.discard.some(
          (id) =>
            canLeaveDiscard(s, id, "play", "ability") &&
            discardBenchMatch(definition(s, id), first),
        )
      );
    default: {
      const n =
        first?.kind === "random_branch" && first.heads.length === 1 && !first.tails.length
          ? first.heads[0]
          : first;
      return (
        n?.kind !== "switch_active" ||
        n.side !== "opponent" ||
        s.players[other(seat)].bench.some((host) => benchMatches(s, host, n))
      );
    }
  }
}
function handActions(ctx: Query) {
  const { s, seat, actions, p, hosts, room, active } = ctx;
  const toolBlocked = actionLocked(s, seat, "tool");
  const itemBlocked =
    actionLocked(s, seat, "item") || modifierValues(s, seat, "cannot_play_item", active).length > 0;
  if (handPlayLocked(s)) return;
  p.hand.forEach((id, i) => {
    if (!handAllowed(s, seat, id)) return;
    const card = ref(s, seat, i);
    const d = rewritten(s, seat, definition(s, id));
    if (d.category === "trainer" && handPlayLocked(s, true)) return;
    if (itemBlocked && matchesFilter(d, "item", s.config.rules.toolsAreItems)) return;
    if (d.setup === "optional" || d.setup === "ban") return;
    if (d.asPokemon || canBenchBasic(d)) {
      if (room && !actionLocked(s, seat, "basic")) actions.push({ kind: "play", card });
      return;
    }
    const tool = d.category === "trainer" && d.subtype === "pokemon_tool";
    if (toolBlocked && (d.asAttachment === "pokemon_tool" || tool)) return;
    if (d.asAttachment || tool) {
      hosts.forEach((e, target) => {
        if (d.hostName && pokemon(s, e).name !== d.hostName) return;
        if (
          d.asAttachment !== "special_energy" &&
          attachedTools(e).length >= queryEffectiveToolLimit(s, e)
        )
          return;
        actions.push({ kind: d.asAttachment ? "role" : "tool", card, target });
      });
    }
    if (d.category === "trainer" && d.subtype === "stadium") return stadiumAction(ctx, d, card);
    ordinaryHandActions(ctx, d, i, card, itemBlocked);
  });
}

function ordinaryHandActions(
  ctx: Query,
  d: CardDefinition,
  i: number,
  card: string,
  itemBlocked: boolean,
) {
  const { s, actions, p, hosts } = ctx;
  if (d.candy) return;
  if (d.category === "trainer") trainerActions(ctx, d, i);
  else if (d.category === "pokemon") evolveActions(ctx, d, card, itemBlocked);
  else if (!p.attached)
    hosts.forEach((host, target) => {
      if (canAttachEnergy(s, host, d, "hand")) actions.push({ kind: "attach", card, target });
    });
}
type Trainer = Extract<CardDefinition, { category: "trainer" }>;
function stadiumAction({ s, seat, actions, p, active }: Query, d: Trainer, card: string) {
  if (
    !actionLocked(s, seat, "stadium") &&
    !p.stadiumPlayed &&
    !modifierValues(s, seat, "cannot_play_stadium", active).length &&
    (!s.stadium || definition(s, s.stadium.card).name !== d.name)
  )
    actions.push({ kind: "stadium", card });
}
function firstTurnSupporter(s: Position, seat: SeatId, card: CardInstanceId, d: Trainer) {
  if (s.turn !== 1 || s.config.rules.firstTurn?.supporter) return true;
  const hook = d.script && getCardScript(d.script, s.behaviors).allowFirstTurnSupporter;
  const params = scriptParams(d.script);
  return !!(hook && hook(readView({ s, seat, card, params, zone: "hand" as const })));
}
function trainerActions({ s, seat, actions, p }: Query, d: Trainer, i: number) {
  const id = p.hand[i]!,
    card = ref(s, seat, i);
  if (
    d.subtype !== "item" &&
    (d.subtype !== "supporter" ||
      actionLocked(s, seat, "supporter") ||
      p.supporterUsed ||
      !firstTurnSupporter(s, seat, id, d))
  )
    return;
  const sources = d.pairPlayCount ?? 1,
    remaining = p.hand.length - sources;
  // Paired checks need an explicit ruling on the number of checks and disposal.
  if ((s.config.rules.trainerCheck || trainerLocked(s)) && sources > 1) return;
  if (!meetsRequirements(s, seat, d, remaining, id)) return;
  if (!canPay(s, seat, d.effect, remaining, id)) return;
  if (!trainerHandTargets(s, seat, d)) return;
  if (sources === 1) actions.push({ kind: "trainer", cards: [card] });
  else
    p.hand.forEach((x, j) => {
      if (
        j > i &&
        definition(s, x).gameplayId === d.gameplayId &&
        handAllowed(s, seat, x) &&
        canPay(s, seat, d.effect, remaining, id, x)
      )
        actions.push({ kind: "trainer", cards: [card, ref(s, seat, j)] });
    });
}
function trainerHandTargets(s: Position, seat: SeatId, d: Trainer) {
  const first = d.effect.find(costFree),
    p = s.players[seat];
  if (first?.kind === "recover_discard" && !p.discard.some((id) => recoverMatch(s, id, first)))
    return false;
  if (first?.kind === "bench_from_discard") {
    const target = first.side === "opponent" ? other(seat) : seat;
    if (
      s.players[target].bench.length >= queryEffectiveBenchLimit(s, target) ||
      !s.players[target].discard.some(
        (id) =>
          canLeaveDiscard(s, id, "play", "trainer") && discardBenchMatch(definition(s, id), first),
      )
    )
      return false;
  }
  return true;
}
function evolveActions(
  { s, seat, actions, p, hosts }: Query,
  d: Extract<CardDefinition, { category: "pokemon" }>,
  card: string,
  itemBlocked: boolean,
) {
  hosts.forEach((e, target) => {
    const { timing, line } = evolutionPermission(s, e, d, "hand");
    if (!timing) return;
    const name = pokemon(s, e).name;
    if (line) actions.push({ kind: "evolve", card, target });
    if (
      !handPlayLocked(s, true) &&
      !itemBlocked &&
      d.stage === "stage2" &&
      d.skipFrom === name &&
      pokemon(s, e).basic
    )
      p.hand.forEach((x, j) => {
        if (definition(s, x).candy && handAllowed(s, seat, x))
          actions.push({ kind: "evolve", card, target, candy: ref(s, seat, j) });
      });
  });
}
function attackAndRetreat({ s, seat, actions, p, active }: Query) {
  actions.push(...collectScriptMainActions(s, seat));
  const lock = queryAttackRestrictions(s, active),
    condition = active.conditions.exclusive;
  const immobilized = condition?.kind === "sleep" || condition?.kind === "paralysis";
  if (!immobilized) {
    for (const attack of moves(s)) actions.push({ kind: "attack", attack });
  } else if (
    !effectiveTools(s, active).some((a) => definition(s, a.card).retreatWhileImmobilized)
  ) {
    return;
  }
  if (!pokemon(s, active).cannotRetreat && !lock.cannotRetreat && !p.retreated && p.bench.length) {
    const cost = retreatCost(s, active);
    function choose(start: number, discard: number[]) {
      const units = discard.map((i) => attachmentUnits(s, active, active.attachments[i]!).length);
      const total = units.reduce((a, b) => a + b, 0);
      if (total >= cost) {
        if (units.some((n) => total - n >= cost)) return;
        p.bench.forEach((_, bench) => actions.push({ kind: "retreat", bench, discard }));
        return;
      }
      for (let i = start; i < active.attachments.length; i++)
        if (attachmentUnits(s, active, active.attachments[i]!).length)
          choose(i + 1, [...discard, i]);
    }
    choose(0, []);
  }
}
export function legalActions(
  s: Position,
  seat: SeatId,
  behaviors?: Position["behaviors"],
): Action[] {
  if (behaviors) s = { ...s, behaviors };
  if (
    s.pendingOverflows.length ||
    s.next.type !== "action" ||
    s.next.seat !== seat ||
    s.window !== "M"
  )
    return [];
  const actions: Action[] = [{ kind: "pass" }];
  const ctx = actionContext(s, seat, actions);
  stadiumAndAssembly(ctx);
  abilityActions(ctx);
  handActions(ctx);
  attackAndRetreat(ctx);
  return actions;
}
export { promptFor, allowed } from "../choices/effect.js";
export const isLegal = (s: Position, seat: SeatId, a: Action) =>
  legalActions(s, seat).some((x) => canonical(x) === canonical(a));
