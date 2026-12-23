import {
  movableBasicEnergy,
  benchMatches,
  returnEligible,
  additionalDiscardChoices,
  evolutionFromDeckEligible,
  recoverMatch,
  discardBenchMatch,
  fieldCards,
  canEffectAttachEnergy,
  matchesFilter,
} from "../choices/filters.js";
import { effectPrompt, targetPrompt, validEffectChoice } from "../choices/effect.js";
import type { CardInstanceId } from "../domain/identity.js";
import type { EffectNode } from "../resolution/frame.js";
import {
  queryEffectiveAbilities,
  queryEffectiveEnergyUnits,
  queryEffectiveBenchLimit,
  queryEffectiveToolLimit,
  queryAttackRestrictions,
  effectiveTools,
  attachmentUnits,
  canAttachEnergy,
  tools,
  values,
} from "../modifiers/index.js";
import { available } from "../usage/index.js";
import {
  costFree,
  isHandCost,
  mandatoryCost,
  other,
  canBenchBasic,
  type CardDefinition,
  type SeatId,
} from "../domain/content.js";
import {
  canonical,
  type Action,
  type MatchState,
  type Decision,
  type PlayerPrompt,
} from "../state/model.js";
import {
  board,
  boardTraitCount,
  basics,
  definition,
  pokemon,
  ref,
  remainingPrizes,
  retreatCost,
  top,
} from "../state/queries.js";
import {
  executingAttack,
  copyableAttacks,
  benchRecipients,
  handPlayLocked,
  moves,
  field,
  has,
  embrace,
  rewritten,
  options,
} from "../modifiers/rules.js";
import { trainerLocked } from "../modifiers/rules.js";
// A confirmed knockout is already in the event log. A checkup belongs to neither turn.
function lostOnLastOpponentTurn(s: MatchState, seat: SeatId) {
  const opponent = other(seat);
  const start = s.events.findLastIndex(
    (e) => e.type === "window" && e.window === "T0" && e.turn === s.turn - 1 && e.seat === opponent,
  );
  if (start < 0) return false;
  for (let i = start + 1; i < s.events.length; i++) {
    const e = s.events[i]!;
    if (e.type === "window" && (e.window === "Z" || e.window === "T0")) break;
    if (e.type === "knockout" && e.seat === seat && e.origin !== "checkup") return true;
  }
  return false;
}
export function legalActions(s: MatchState, seat: SeatId): Action[] {
  if (
    s.pendingOverflows.length ||
    s.next.type !== "action" ||
    s.next.seat !== seat ||
    s.window !== "M"
  )
    return [];
  const p = s.players[seat],
    active = p.active!,
    actions: Action[] = [{ kind: "pass" }];
  const room = p.bench.length < queryEffectiveBenchLimit(s, seat);
  const hosts = board(p);
  const opponent = s.players[other(seat)];
  function canPay(nodes: EffectNode[], remaining: number, excluded?: string) {
    if (mandatoryCost(nodes) > remaining) return false;
    return (["energy", "fire_energy", "item"] as const).every((filter) => {
      const due = nodes.reduce(
        (total, n) =>
          total +
          (isHandCost(n) &&
          (n.filter === filter || (filter === "energy" && n.filter === "fire_energy"))
            ? n.count
            : 0),
        0,
      );
      return (
        !due ||
        p.hand.filter(
          (card) =>
            card !== excluded &&
            matchesFilter(definition(s, card), filter, s.config.rules.toolsAreItems),
        ).length >= due
      );
    });
  }
  function meetsRequirements(
    d: Extract<CardDefinition, { category: "trainer" }>,
    remaining: number,
    source?: CardInstanceId,
  ) {
    if (d.requiresMoreRemainingPrizes && remainingPrizes(p) <= remainingPrizes(opponent))
      return false;
    if (p.lostZone.length < (d.minLostZone ?? 0)) return false;
    if (d.firstTurnOnly && p.personalTurns !== 1) return false;
    if (d.maxOpponentPrizes !== undefined && remainingPrizes(opponent) > d.maxOpponentPrizes)
      return false;
    const additional = d.effect[0]?.kind === "additional_discard" ? d.effect[0] : undefined;
    if (additional && !additionalDiscardChoices(s, seat, additional, remaining, source).length)
      return false;
    const first = additional ? additional.unpaid[0] : d.effect.find(costFree);
    if (
      first?.kind === "return_hand_card" &&
      p.hand.filter((id) => id !== source && matchesFilter(definition(s, id), first.filter))
        .length < first.count
    )
      return false;
    if (
      first?.kind === "evolve_from_deck" &&
      !hosts.some((host) => evolutionFromDeckEligible(s, seat, host, first))
    )
      return false;
    if (
      first?.kind === "attach_deck_energy" &&
      first.hostTrait &&
      !board(p).some((e) => pokemon(s, e).ruleTags?.includes(first.hostTrait!))
    )
      return false;
    if (first?.kind === "attach_effect_energy" && !canEffectAttachEnergy(s, seat, first, source))
      return false;
    if (first?.kind === "move_basic_energy" && !movableBasicEnergy(s, seat, first.attribute).length)
      return false;
    if (
      first?.kind === "switch_active" &&
      first.benchTraits &&
      !s.players[first.side === "self" ? seat : other(seat)].bench.some((host) =>
        benchMatches(s, host, first),
      )
    )
      return false;
    if (
      first?.kind === "return_pokemon" &&
      !hosts.some((host) => returnEligible(s, host, first.excludeVAndGX))
    )
      return false;
    if (
      first?.kind === "choose_one" &&
      first.branches.every((branch) => {
        const recover = branch[0];
        return (
          recover?.kind === "recover_discard" &&
          !p.discard.some((card) => recoverMatch(s, card, recover, source))
        );
      })
    )
      return false;
    if (first?.kind === "exchange_prize" && !remainingPrizes(p)) return false;
    if (
      first?.kind === "switch_active" &&
      first.basicOnly &&
      (!pokemon(s, active).basic || !p.bench.length)
    )
      return false;
    if (first?.kind === "remove_field_card" && !fieldCards(s, first).length) return false;
    if (
      !room &&
      d.effect.some(
        (n) =>
          n.kind === "search_deck" && (n.filter === "bench_basic" || n.filter === "bench_named"),
      )
    )
      return false;
    return !!{
      deck: p.deck.length,
      hand_or_deck: p.deck.length || remaining,
      deck_or_stadium: p.deck.length || s.stadium,
      either_hand: remaining || opponent.hand.length,
      bench: p.bench.length,
      opponent_bench: opponent.bench.length,
      either_bench: p.bench.length || opponent.bench.length,
      none: true,
    }[d.requires];
  }
  if (s.stadium && !p.stadiumUsed) {
    const d = definition(s, s.stadium.card);
    if (
      d.category === "trainer" &&
      d.subtype === "stadium" &&
      d.effect.length &&
      canPay(d.effect, p.hand.length) &&
      meetsRequirements(d, p.hand.length)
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
  hosts.forEach((e, target) => {
    if (
      definition(s, e.layers[0]!.card).asPokemon &&
      e.layers.length === 1 &&
      (target || p.bench.length)
    )
      actions.push({ kind: "discard_self", target });
    for (const a of queryEffectiveAbilities(s, e)) {
      if (!available(p, a.powerKind)) continue;
      if (a.quota === "entity" && p.entityAbilityUsed.includes(e.id + "/" + a.id)) continue;
      if (typeof a.quota === "object" && p.namedAbilityUsed.includes(a.quota.group)) continue;
      const spec = a.activation;
      if (spec?.trigger === "manual") {
        if (!canPay(spec.effect, p.hand.length)) continue;
        if (spec.position && spec.position !== (target === 0 ? "active" : "bench")) continue;
        const first = spec.effect[0];
        if (
          first?.kind === "move_basic_energy" &&
          !movableBasicEnergy(s, seat, first.attribute).length
        )
          continue;
        if (
          first?.kind === "attach_effect_energy" &&
          !canEffectAttachEnergy(s, seat, first, top(e))
        )
          continue;
        if (first?.kind === "remove_field_card" && !fieldCards(s, first).length) continue;
        if (first?.kind === "swap_hand_deck_top" && (!p.hand.length || !p.deck.length)) continue;
        if (
          first?.kind === "bench_from_discard" &&
          (!room || !p.discard.some((id) => discardBenchMatch(definition(s, id), first)))
        )
          continue;
        if (first?.kind === "switch_active" && first.side === "opponent" && !opponent.bench.length)
          continue;
        const energy = spec.requiresEnergy;
        if (
          energy !== undefined &&
          !queryEffectiveEnergyUnits(s, e).some((units) => units.includes(energy))
        )
          continue;
        if (
          spec.effect.some(
            (n) =>
              n.kind === "draw_cards" &&
              typeof n.count === "object" &&
              (("untilHand" in n.count && p.hand.length >= n.count.untilHand) ||
                ("untilOwnTrait" in n.count &&
                  p.hand.length >= boardTraitCount(s, seat, n.count.untilOwnTrait))),
          )
        )
          continue;
        if (spec.afterOpponentKnockout && !lostOnLastOpponentTurn(s, seat)) continue;
        if (
          spec.effect.some((n) => n.kind === "move_counters") &&
          !hosts.some((e) => e.damageCounters > 0)
        )
          continue;
        if (
          !p.deck.length &&
          first?.kind !== "attach_effect_energy" &&
          spec.effect.some(
            (n) =>
              n.kind === "look_top" || n.kind === "draw_cards" || n.kind === "attach_deck_energy",
          )
        )
          continue;
      }
      if (
        spec?.trigger === "manual" ||
        (a.mechanic === "heal" && e.damageCounters) ||
        (a.mechanic === "search" && p.deck.length)
      )
        actions.push({
          kind: "ability",
          target,
          slot: a.id,
          ...(a.attachment === undefined ? {} : { attachment: a.attachment }),
        });
    }
  });
  const toolBlocked = has(s, s.players[other(seat)].active, "block_items_and_tools");
  const itemBlocked = toolBlocked || values(s, seat, "cannot_play_item", active).length > 0;
  p.hand.forEach((id, i) => {
    if (handPlayLocked(s)) return;
    const card = ref(s, seat, i);
    const d = rewritten(s, seat, definition(s, id));
    if (d.category === "trainer" && handPlayLocked(s, true)) return;
    if (itemBlocked && matchesFilter(d, "item", s.config.rules.toolsAreItems)) return;
    if (d.setup === "optional" || d.setup === "ban") return;
    if (d.asPokemon || canBenchBasic(d)) {
      if (room) actions.push({ kind: "play", card });
      return;
    }
    if (
      toolBlocked &&
      (d.asAttachment === "pokemon_tool" ||
        (d.category === "trainer" && d.subtype === "pokemon_tool"))
    )
      return;
    if (d.asAttachment || (d.category === "trainer" && d.subtype === "pokemon_tool")) {
      hosts.forEach((e, target) => {
        if (d.hostName && pokemon(s, e).name !== d.hostName) return;
        if (d.asAttachment !== "special_energy" && tools(e).length >= queryEffectiveToolLimit(s, e))
          return;
        actions.push({ kind: d.asAttachment ? "role" : "tool", card, target });
      });
    }
    if (d.category === "trainer" && d.subtype === "stadium") {
      if (
        !queryEffectiveAbilities(s, s.players[other(seat)].active!).some(
          (a) => a.mechanic === "stadium_lock",
        ) &&
        !p.stadiumPlayed &&
        !values(s, seat, "cannot_play_stadium", active).length &&
        (!s.stadium || definition(s, s.stadium.card).name !== d.name)
      )
        actions.push({ kind: "stadium", card });
      return;
    }
    if (d.candy) return;
    if (d.category === "trainer") {
      if (
        d.subtype !== "item" &&
        (d.subtype !== "supporter" ||
          p.supporterUsed ||
          (s.turn === 1 && !s.config.rules.firstTurn?.supporter))
      )
        return;
      const sources = d.pairPlayCount ?? 1,
        remaining = p.hand.length - sources;
      // Paired checks need an explicit ruling on the number of checks and disposal.
      if (
        !opponent.hand.length &&
        d.effect.some((n) => n.kind === "borrow" && n.from === "rival_hand")
      )
        return;
      if ((s.config.rules.trainerCheck || trainerLocked(s)) && sources > 1) return;
      if (!meetsRequirements(d, remaining, id)) return;
      if (!canPay(d.effect, remaining, id)) return;
      const first = d.effect.find(costFree);
      if (first?.kind === "recover_discard" && !p.discard.some((id) => recoverMatch(s, id, first)))
        return;
      if (first?.kind === "bench_from_discard") {
        const target = first.side === "opponent" ? other(seat) : seat;
        const player = s.players[target];
        if (
          player.bench.length >= queryEffectiveBenchLimit(s, target) ||
          !player.discard.some((id) => discardBenchMatch(definition(s, id), first))
        )
          return;
      }
      if (sources === 1) actions.push({ kind: "trainer", cards: [card] });
      else
        p.hand.forEach((x, j) => {
          if (j > i && definition(s, x).gameplayId === d.gameplayId)
            actions.push({ kind: "trainer", cards: [card, ref(s, seat, j)] });
        });
    } else if (d.category === "pokemon") {
      if (p.personalTurns > 1)
        hosts.forEach((e, target) => {
          if (
            e.evolutionEligibleTurn >= s.turn ||
            e.enteredPlayTurn === s.turn ||
            e.lastEvolvedTurn === s.turn
          )
            return;
          const name = pokemon(s, e).name;
          if (d.evolvesFrom === name) actions.push({ kind: "evolve", card, target });
          if (
            !handPlayLocked(s, true) &&
            !itemBlocked &&
            d.stage === "stage2" &&
            d.skipFrom === name &&
            pokemon(s, e).basic
          )
            p.hand.forEach((x, j) => {
              if (definition(s, x).candy)
                actions.push({ kind: "evolve", card, target, candy: ref(s, seat, j) });
            });
        });
    } else if (!p.attached)
      board(p).forEach((host, target) => {
        if (canAttachEnergy(s, host, d, "hand")) actions.push({ kind: "attach", card, target });
      });
  });
  actions.push(...embrace(s, seat));
  if (!handPlayLocked(s) && !p.attached && field(s, seat, "harmony")) {
    const cards = p.hand.flatMap((id, i) =>
      definition(s, id).category === "energy" ? [{ ref: ref(s, seat, i), id }] : [],
    );
    for (const [i, card] of cards.entries())
      for (const [target, host] of hosts.entries()) {
        if (!canAttachEnergy(s, host, definition(s, card.id), "hand")) continue;
        actions.push({ kind: "attach_batch", cards: [card.ref], target });
        for (const b of cards.slice(i + 1)) {
          if (!canAttachEnergy(s, host, definition(s, b.id), "hand")) continue;
          const cost = [card, b].filter(
            (x) => definition(s, x.id).energyProfile?.text === "aurora",
          ).length;
          if (p.hand.length >= 2 + cost)
            actions.push({ kind: "attach_batch", cards: [card.ref, b.ref], target });
        }
      }
  }
  const lock = queryAttackRestrictions(s, active),
    condition = active.conditions.exclusive;
  const immobilized =
    condition?.kind === "sleep" ||
    condition?.kind === "paralysis" ||
    active.statuses.some((x) => x === "sleep" || x === "paralysis");
  if (!immobilized) {
    for (const attack of moves(s)) actions.push({ kind: "attack", attack });
  } else if (
    !effectiveTools(s, active).some((a) => definition(s, a.card).retreatWhileImmobilized)
  ) {
    return actions;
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
  return actions;
}
export function promptFor(s: MatchState, seat: SeatId, kind: Decision["kind"]): PlayerPrompt {
  const p = s.players[seat],
    base = { seat, kind, generation: s.observerPromptSeq[seat], max: 1 };
  switch (kind) {
    case "rps":
      return { ...base, options: ["rock", "paper", "scissors"] };
    case "resolve": {
      const task = s.progress.task!;
      const choices = { ...base, reason: task.kind, options: options(s, task) };
      if (task.kind !== "copy_bench_attack") return choices;
      const move = executingAttack(s, task.move)?.declared;
      return {
        ...choices,
        attackNames: move
          ? copyableAttacks(s, move).map((a) =>
              ("备战 " + (a.index + 1) + " · " + a.name + " · " + a.body.name).slice(0, 160),
            )
          : [],
      };
    }
    case "overflow": {
      const t = s.pendingOverflows[0]!;
      return {
        ...base,
        overflow: t.host
          ? { kind: "tools", target: board(p).findIndex((e) => e.id === t.host) }
          : { kind: "bench" },
        options: [...t.options],
        max: t.excess,
        exact: t.excess,
        min: t.excess,
      };
    }
    default: {
      if (kind === "select_target" && s.progress.task?.kind === "damage_target") {
        const prompt = targetPrompt(s, seat, base.generation, other(seat), "damage_target");
        const task = s.progress.task;
        const move = executingAttack(s, task.move)?.body;
        const benchOnly = move?.benchDamage || move?.damageTarget === "opponent_bench";
        prompt.options = prompt.options.filter(
          (_, i) =>
            (!benchOnly ||
              (i > 0 && (!move?.benchDamageTraits || benchRecipients(s, move).includes(i)))) &&
            !task.chosen?.includes(i),
        );
        return prompt;
      }
      const prompt = effectPrompt(s);
      if (!prompt) throw Error("missing effect prompt");
      return prompt;
    }
    case "placement":
      return {
        ...base,
        options: basics(s, seat),
        benchOptions: basics(s, seat, true),
        canDecline: !basics(s, seat, false, true).length,
        max: 5,
      };
    case "supplement":
      return { ...base, options: basics(s, seat, true), max: 5 - p.bench.length };
    case "order":
      return { ...base, options: ["first", "second"] };
    case "bonus":
      return { ...base, options: [], max: p.mulliganBonusMax };
    case "promote":
      return { ...base, options: p.bench.map((_, i) => i) };
    case "prize": {
      const exact = s.pendingPrizes.filter((x) => x.seat === seat).length;
      return {
        ...base,
        min: exact,
        max: exact,
        exact,
        uniqueEntities: true,
        options: p.prizes.filter((x) => x.card).map((x) => x.slot),
      };
    }
  }
}
export function allowed(p: PlayerPrompt, d: Decision) {
  if (!d || p.kind !== d.kind) return false;
  switch (d.kind) {
    case "rps":
      return p.options.includes(d.sign);
    case "resolve":
      return Number.isInteger(d.index) && d.index >= 0 && d.index < p.options.length;
    case "overflow":
      return (
        Array.isArray(d.indices) &&
        d.indices.length === p.exact &&
        new Set(d.indices).size === d.indices.length &&
        d.indices.every((i) => p.options.includes(i))
      );
    default:
      return validEffectChoice(p, d);
    case "placement":
    case "supplement": {
      if (!Array.isArray(d.bench) || d.bench.length > p.max) return false;
      if (d.kind === "placement" && d.active === "" && p.canDecline) return !d.bench.length;
      if (p.benchOptions && !d.bench.every((x) => p.benchOptions!.includes(x))) return false;
      const cards = d.kind === "placement" ? [d.active, ...d.bench] : d.bench;
      return new Set(cards).size === cards.length && cards.every((x) => p.options.includes(x));
    }
    case "order":
      return p.options.includes(d.choice);
    case "bonus":
      return Number.isInteger(d.count) && d.count >= 0 && d.count <= p.max;
    case "promote":
      return p.options.includes(d.bench);
    case "prize": {
      if ("slots" in d && "slot" in d) return false;
      const slots = "slots" in d ? d.slots : [d.slot];
      return (
        Array.isArray(slots) &&
        slots.length === p.exact &&
        new Set(slots).size === slots.length &&
        [...slots].every((x) => p.options.includes(x))
      );
    }
  }
}
export const isLegal = (s: MatchState, seat: SeatId, a: Action) =>
  legalActions(s, seat).some((x) => canonical(x) === canonical(a));
