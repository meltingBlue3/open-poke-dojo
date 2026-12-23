import {
  attacks,
  attachmentUnits,
  canAttachEnergy,
  queryEffectiveBenchLimit,
} from "../modifiers/index.js";
import { canBenchBasic, hasRuleBox, isBasic, other, type SeatId } from "../domain/content.js";
import type { MatchState, PlayerPrompt, Decision } from "../state/model.js";
import type { Side } from "../resolution/frame.js";
import {
  movableBasicEnergy,
  returnEligible,
  benchMatches,
  additionalDiscardChoices,
  evolutionFromDeckEligible,
  recoverMatch,
  discardBenchMatch,
  effectEnergyHosts,
  effectEnergyMatch,
  opponentEnergyIndices,
  energyAttribute,
  fieldCards,
  matchesFilter,
} from "./filters.js";
import { fitsCardSelection } from "./selection.js";
import { board, definition, evolvesFrom, handRefs, pokemon, top } from "../state/queries.js";
export const owner = (seat: SeatId, side: Side) => (side === "self" ? seat : other(seat));
export function targetPrompt(
  s: MatchState,
  seat: SeatId,
  generation: number,
  targetSeat: SeatId,
  reason: string,
  damagedOnly = false,
): PlayerPrompt {
  return {
    seat,
    generation,
    kind: "select_target",
    max: 1,
    reason,
    targetSeat,
    options: board(s.players[targetSeat]).flatMap((e, i) =>
      damagedOnly && !e.damageCounters ? [] : [seat + "-" + generation + "-" + i],
    ),
  };
}
export function effectPrompt(s: MatchState, issuing = false): PlayerPrompt | null {
  const f = s.stack.at(-1)!,
    n = f.nodes[f.stepIndex]!,
    seat = f.controller,
    p = s.players[seat];
  const actor =
    n.kind === "discard_bench_to"
      ? owner(seat, n.side)
      : n.kind === "switch_active"
        ? owner(seat, n.chooser ?? "self")
        : seat;
  const generation = s.observerPromptSeq[actor] + Number(issuing);
  const base = { generation, seat: actor, max: 1 };
  const indices = (length: number) => Array.from({ length }, (_, i) => i);
  switch (n.kind) {
    case "heal_bench": {
      const count = Math.min(p.bench.length, n.count);
      if (!count) return null;
      const candidates = p.bench.map((host, i) => ({
        searchRef: ["bench", seat, generation, i].join("-"),
        print: s.instances[top(host)]!.printId,
        owner: seat,
        host: i + 1,
      }));
      return {
        ...base,
        kind: "select_cards",
        zone: "bench",
        filterDesc: "heal_bench",
        candidates,
        options: candidates.map((x) => x.searchRef),
        min: count,
        exact: count,
        max: count,
      };
    }
    case "discard_prize_attach_energy": {
      if (f.burstPrize) {
        const card = definition(s, f.burstPrize);
        const prompt = targetPrompt(s, seat, generation, seat, "burst_energy_target");
        prompt.options = prompt.options.filter((_, i) =>
          canAttachEnergy(s, board(p)[i]!, card, "discard"),
        );
        return prompt.options.length ? prompt : null;
      }
      const options = p.prizes.filter((x) => x.card).map((x) => x.slot);
      return options.length
        ? { ...base, kind: "choose_option", reason: "discard_prize", options }
        : null;
    }
    case "select_attack_resource": {
      if (n.mode === "reveal_prize") {
        const options = p.prizes.filter((x) => x.card && !x.faceUp).map((x) => x.slot);
        return options.length ? { ...base, kind: "choose_option", reason: n.mode, options } : null;
      }
      const hand = n.mode === "discard_hand_energy";
      const candidates = hand
        ? p.hand.flatMap((id, i) => {
            const card = definition(s, id);
            return card.category === "energy" && card.provides?.includes(n.attribute)
              ? [{ searchRef: handRefs(s, seat)[i]!, print: s.instances[id]!.printId }]
              : [];
          })
        : board(p).flatMap((host, i) =>
            host.attachments.flatMap((a, j) =>
              attachmentUnits(s, host, a).some((u) => u.includes(n.attribute))
                ? [
                    {
                      searchRef: ["attached", seat, generation, i, j].join("-"),
                      print: s.instances[a.card]!.printId,
                      owner: seat,
                      host: i,
                    },
                  ]
                : [],
            ),
          );
      if (!candidates.length) return null;
      return {
        ...base,
        kind: "select_cards",
        zone: hand ? "hand" : "attachment",
        filterDesc: n.mode,
        candidates,
        options: candidates.map((c) => c.searchRef),
        min: 0,
        max: candidates.length,
        allowZero: true,
      };
    }
    case "discard_bench_to": {
      const bench = s.players[actor].bench;
      const count = bench.length - n.remaining;
      if (count <= 0) return null;
      const refs = bench.map((_, i) => ["bench", actor, generation, i].join("-"));
      return {
        ...base,
        kind: "select_cards",
        zone: "bench",
        filterDesc: "discard_bench",
        min: count,
        max: count,
        exact: count,
        options: refs,
      };
    }
    case "move_basic_energy": {
      const eligible = movableBasicEnergy(s, seat, n.attribute);
      if (!eligible.length) return null;
      if (f.movingEnergy) {
        const source = eligible.find((e) => e.card === f.movingEnergy);
        if (!source) return null;
        const prompt = targetPrompt(s, seat, generation, seat, "energy_move_target");
        return { ...prompt, options: prompt.options.filter((_, i) => i !== source.host) };
      }
      const candidates = eligible.map((a, i) => ({
        searchRef: ["move-energy", seat, generation, i].join("-"),
        print: s.instances[a.card]!.printId,
        owner: seat,
        host: a.host,
      }));
      return {
        ...base,
        kind: "select_cards",
        zone: "attachment",
        filterDesc: n.kind,
        exact: 1,
        min: 1,
        max: 1,
        candidates,
        options: candidates.map((c) => c.searchRef),
      };
    }
    case "lock_attack": {
      const active = s.players[other(seat)].active;
      const attackNames = active ? attacks(s, active).map((a) => a.name) : [];
      return attackNames.length
        ? {
            ...base,
            kind: "choose_option",
            reason: n.kind,
            attackNames,
            options: indices(attackNames.length),
          }
        : null;
    }
    case "discard_opponent_energy": {
      if (n.count === "all") return null;
      const host = s.players[other(seat)].active;
      const indices = opponentEnergyIndices(s, seat, n);
      if (!host || !indices.length) return null;
      const candidates = indices.map((i) => ({
        searchRef: ["attachment", seat, generation, i].join("-"),
        print: s.instances[host.attachments[i]!.card]!.printId,
        owner: other(seat),
        host: 0,
      }));
      const count = Math.min(n.count ?? 1, candidates.length);
      return {
        ...base,
        kind: "select_cards",
        zone: "attachment",
        filterDesc: n.kind,
        min: count,
        max: count,
        exact: count,
        candidates,
        options: candidates.map((c) => c.searchRef),
      };
    }
    case "attach_effect_energy": {
      const hosts = effectEnergyHosts(s, seat, n, f.sourceCards[0], f.iterationTarget);
      const accepts = (i: number, card: (typeof p.hand)[number]) =>
        hosts.includes(i) && canAttachEnergy(s, board(p)[i]!, definition(s, card), n.zone);
      if (f.pendingEnergy) {
        const prompt = targetPrompt(s, seat, generation, seat, "attach_energy");
        const { cards, next } = f.pendingEnergy;
        prompt.options = prompt.options.filter((_, i) =>
          (n.sameHost ? cards.slice(next) : [cards[next]!]).every((card) => accepts(i, card)),
        );
        return prompt;
      }
      const pool = p[n.zone];
      const candidates = pool.map((id, i) => ({
        searchRef:
          n.zone === "hand" ? handRefs(s, seat)[i]! : ["discard", seat, generation, i].join("-"),
        print: s.instances[id]!.printId,
      }));
      const options = candidates.flatMap(({ searchRef }, i) =>
        effectEnergyMatch(definition(s, pool[i]!), n) &&
        hosts.some((host) => accepts(host, pool[i]!))
          ? [searchRef]
          : [],
      );
      if (!options.length) return null;
      let max = Math.min(n.max, options.length);
      let min = Math.min(max, n.min ?? (n.optional ? 0 : max));
      let requiredCardGroup: PlayerPrompt["requiredCardGroup"];
      // A simultaneous revival can attach up to the printed cap to each of
      // two newcomers. Preserve every globally feasible allocation, including
      // splitting scarce Energy across both, without allowing avoidable misses.
      if (n.target === "iteration" && f.remainingIterationTargets?.length) {
        const next = f.remainingIterationTargets[0]!;
        const laterHosts = effectEnergyHosts(s, seat, n, f.sourceCards[0], next);
        const later = candidates.flatMap(({ searchRef }, i) =>
          effectEnergyMatch(definition(s, pool[i]!), n) &&
          laterHosts.some((host) =>
            canAttachEnergy(s, board(p)[host]!, definition(s, pool[i]!), n.zone),
          )
            ? [searchRef]
            : [],
        );
        const onlyHere = options.filter((ref) => !later.includes(ref));
        // Maximum bipartite assignment with at most two fixed hosts. Besides
        // the shared cap there are per-host and union capacity bounds.
        const best = Math.min(
          n.max * 2,
          new Set([...options, ...later]).size,
          n.max + options.length,
          n.max + later.length,
        );
        min = Math.max(0, best - Math.min(n.max, later.length));
        max = Math.min(max, best);
        // A first-host exclusive card cannot be left for the second candidate.
        const needExclusive = Math.max(0, best - later.length);
        if (needExclusive) requiredCardGroup = { options: onlyHere, min: needExclusive };
      }
      return {
        ...base,
        kind: "select_cards",
        zone: n.zone,
        filterDesc: n.kind,
        ...(n.target === "iteration" && hosts[0] !== undefined
          ? { targetBench: hosts[0] - 1 }
          : {}),
        ...(requiredCardGroup ? { requiredCardGroup } : {}),
        min,
        max,
        ...(min === 0 ? { allowZero: true } : min === max ? { exact: max } : {}),
        candidates,
        options,
        uniqueEntities: true,
      };
    }
    case "discard_energy_units": {
      const host = p.active;
      if (!host) return null;
      const candidates = host.attachments.flatMap((a, i) => {
        const units = attachmentUnits(s, host, a).length;
        return units
          ? [
              {
                searchRef: ["attachment", seat, generation, i].join("-"),
                print: s.instances[a.card]!.printId,
                units,
              },
            ]
          : [];
      });
      if (!candidates.length) return null;
      const requiredUnits = Math.min(
        n.count,
        candidates.reduce((sum, c) => sum + c.units, 0),
      );
      const sorted = candidates.map((c) => c.units).sort((a, b) => b - a);
      let min = 0,
        sum = 0;
      while (sum < requiredUnits) sum += sorted[min++]!;
      return {
        ...base,
        kind: "select_cards",
        zone: "attachment",
        filterDesc: n.kind,
        requiredUnits,
        min,
        max: Math.min(candidates.length, requiredUnits),
        candidates,
        options: candidates.map((c) => c.searchRef),
      };
    }
    case "additional_discard": {
      const options = additionalDiscardChoices(s, seat, n, p.hand.length, f.sourceCards[0]);
      return options.includes(1)
        ? { ...base, kind: "choose_option", reason: "additional_discard_cost", options }
        : null;
    }
    case "return_hand_card": {
      const options = handRefs(s, seat).filter((_, i) =>
        matchesFilter(definition(s, p.hand[i]!), n.filter),
      );
      return options.length >= n.count
        ? {
            ...base,
            kind: "select_cards",
            zone: "hand",
            filterDesc: "return_pokemon_cost",
            options,
            min: n.count,
            max: n.count,
            exact: n.count,
          }
        : null;
    }
    case "discard_hand_cards":
    case "swap_hand_deck_top": {
      if (!p.hand.length || (n.kind === "swap_hand_deck_top" && !p.deck.length)) return null;
      const count = "count" in n ? Math.min(n.count, p.hand.length) : 1;
      return {
        ...base,
        kind: "select_cards",
        zone: "hand",
        filterDesc: n.kind,
        min: count,
        max: count,
        exact: count,
        options: handRefs(s, seat),
        uniqueEntities: true,
      };
    }
    case "exchange_prize": {
      // Occupied Prize slots are face down. A taken slot stays empty through every shuffle.
      const cards = p.prizes.flatMap((slot) => (slot.card ? [slot.card] : []));
      if (!cards.length) return null;
      const candidates = cards.map((card, i) => ({
        searchRef: ["prizes", seat, generation, i].join("-"),
        print: s.instances[card]!.printId,
      }));
      const options = candidates.flatMap(({ searchRef }, i) =>
        isBasic(definition(s, cards[i]!)) ? [searchRef] : [],
      );
      return {
        ...base,
        kind: "select_cards",
        zone: "prizes",
        filterDesc: "exchange_prize",
        min: 0,
        allowZero: true,
        uniqueEntities: true,
        options,
        candidates,
      };
    }
    case "remove_field_card": {
      if (!n.targets.includes("pokemon_tool") && !n.max) return null;
      const candidates = fieldCards(s, n).map(({ card, ...location }, i) => ({
        searchRef: ["field", seat, generation, i].join("-"),
        print: s.instances[card]!.printId,
        ...location,
      }));
      return candidates.length
        ? {
            ...base,
            kind: "select_cards",
            zone: "field",
            filterDesc: "field_" + n.destination,
            min: 1,
            ...(n.max ? { max: Math.min(n.max, candidates.length) } : { exact: 1 }),
            candidates,
            options: candidates.map((c) => c.searchRef),
          }
        : null;
    }
    case "bench_opponent_hand_basics":
    case "inspect_discard_opponent_supporters": {
      const rival = other(seat),
        player = s.players[rival];
      const room = queryEffectiveBenchLimit(s, rival) - player.bench.length;
      if (!player.hand.length || (n.kind === "bench_opponent_hand_basics" && room <= 0))
        return null;
      // Issue one-generation references to the controller, never the opponent’s ordinary hand refs.
      const candidates = player.hand.map((card, i) => ({
        searchRef: ["inspect", seat, generation, i].join("-"),
        print: s.instances[card]!.printId,
      }));
      const options =
        n.kind === "bench_opponent_hand_basics"
          ? candidates.flatMap((c, i) =>
              canBenchBasic(definition(s, player.hand[i]!)) ? [c.searchRef] : [],
            )
          : [];
      return {
        ...base,
        kind: "select_cards",
        zone: "hand",
        targetSeat: rival,
        filterDesc: n.kind,
        min: 0,
        max: Math.min(Math.max(0, room), options.length),
        allowZero: true,
        uniqueEntities: true,
        candidates,
        options,
      };
    }
    case "shuffle_opponent_hand_cards": {
      const hand = s.players[other(seat)].hand;
      if (!hand.length) return null;
      const count = Math.min(n.count, hand.length);
      const selected = f.inspectedCards;
      if (!selected)
        return {
          ...base,
          kind: "choose_option",
          reason: "blind_hand",
          options: indices(hand.length).filter((i) => !f.blindSelected?.includes(i)),
        };
      const refs = Array.from(
        { length: selected.length },
        (_, i) => "blind-" + seat + "-" + generation + "-" + i,
      );
      return {
        ...base,
        kind: "select_cards",
        zone: "hand",
        filterDesc: "inspect_opponent",
        min: count,
        max: count,
        exact: count,
        uniqueEntities: true,
        options: refs,
        candidates: selected.map((id, i) => ({
          searchRef: refs[i]!,
          print: s.instances[id]!.printId,
        })),
      };
    }
    case "shuffle_opponent_hand_card": {
      const hand = s.players[other(seat)].hand;
      if (!hand.length) return null;
      if (!f.inspected)
        return {
          ...base,
          kind: "choose_option",
          reason: "blind_hand",
          options: indices(hand.length),
        };
      const searchRef = "inspect-" + seat + "-" + generation;
      return {
        ...base,
        kind: "select_cards",
        zone: "hand",
        filterDesc: "inspect_opponent",
        min: 1,
        exact: 1,
        options: [searchRef],
        candidates: [{ searchRef, print: s.instances[f.inspected]!.printId }],
      };
    }
    case "attach_deck_energy": {
      const hosts = board(p);
      const matchesHost = (i: number) =>
        (!f.iterationTarget || f.iterationTarget === hosts[i]!.id) &&
        (!n.toSource || top(hosts[i]!) === f.sourceCards[0]) &&
        (!n.namePrefix || definition(s, top(hosts[i]!)).name.startsWith(n.namePrefix)) &&
        (!n.hostTrait || pokemon(s, hosts[i]!).ruleTags?.includes(n.hostTrait));
      const accepts = (i: number, card: (typeof p.deck)[number]) =>
        matchesHost(i) && canAttachEnergy(s, hosts[i]!, definition(s, card), "deck");
      if (f.pendingEnergy) {
        const prompt = targetPrompt(s, seat, generation, seat, "attach_energy");
        const { cards, next } = f.pendingEnergy;
        prompt.options = prompt.options.filter(
          (_, i) =>
            (n.sameHost ? cards.slice(next) : [cards[next]!]).every((card) => accepts(i, card)) &&
            (!n.distinctTargets ||
              !hosts[i]!.attachments.some((attachment) =>
                cards.slice(0, next).includes(attachment.card),
              )),
        );
        return prompt;
      }
      const pool = n.lookTop ? p.deck.slice(0, n.lookTop) : p.deck;
      const attributes = pool.map((id) => energyAttribute(definition(s, id), n));
      const candidates = pool.map((id, i) => ({
        searchRef: ["deck", seat, generation, p.deckEpoch, i].join("-"),
        print: s.instances[id]!.printId,
        ...(n.distinctAttributes && attributes[i] !== undefined
          ? { bucket: "energy_" + attributes[i] }
          : {}),
      }));
      const options = candidates.flatMap(({ searchRef }, i) =>
        attributes[i] !== undefined && hosts.some((_, j) => accepts(j, pool[i]!))
          ? [searchRef]
          : [],
      );
      return {
        ...base,
        kind: "select_cards",
        zone: "deck",
        filterDesc: n.lookTop
          ? "attach_top_energy"
          : n.distinctAttributes
            ? "attach_distinct_energy"
            : n.specialOnly
              ? "attach_special_energy"
              : n.anyEnergy
                ? "attach_any_energy"
                : "attach_deck_energy",
        max: Math.min(
          n.max,
          options.length,
          n.distinctAttributes ? new Set(attributes.filter(Boolean)).size : n.max,
          n.distinctTargets ? hosts.filter((_, i) => matchesHost(i)).length : n.max,
        ),
        min: 0,
        allowZero: true,
        uniqueEntities: true,
        candidates,
        options,
      };
    }
    case "evolve_from_deck": {
      if (!f.evolution) {
        const prompt = targetPrompt(s, seat, generation, seat, "evolve_from_deck_target");
        prompt.options = prompt.options.filter((_, i) =>
          evolutionFromDeckEligible(s, seat, board(p)[i]!, n),
        );
        return prompt.options.length ? prompt : null;
      }
      const host = board(p).find((e) => e.id === f.evolution!.targets[0])!;
      const candidates = p.deck.map((card, i) => ({
        searchRef: ["deck", seat, generation, p.deckEpoch, i].join("-"),
        print: s.instances[card]!.printId,
      }));
      const options = candidates
        .filter(
          (_, i) =>
            evolvesFrom(s, host, p.deck[i]!) &&
            definition(s, p.deck[i]!).ruleTags?.includes(n.trait),
        )
        .map((c) => c.searchRef);
      return {
        ...base,
        kind: "select_cards",
        zone: "deck",
        candidates,
        options,
        min: 0,
        max: Math.min(1, options.length),
        allowZero: true,
        filterDesc: "evolve_from_deck",
      };
    }
    case "evolve_bench": {
      const plan = f.evolution;
      if (!p.bench.length || !p.deck.length) return null;
      const zone = plan ? "deck" : "bench";
      const targetBench = plan
        ? p.bench.findIndex((e) => e.id === plan.targets[plan.choices.length])
        : undefined;
      const pool = plan ? p.deck : p.bench.map(top);
      const candidates = pool.map((id, i) => ({
        searchRef: [zone, seat, generation, p.deckEpoch, i].join("-"),
        print: s.instances[id]!.printId,
      }));
      const options = candidates.flatMap(({ searchRef }, i) => {
        if (!plan) return [searchRef];
        const id = pool[i]!;
        return !plan.choices.includes(id) && evolvesFrom(s, p.bench[targetBench!]!, id)
          ? [searchRef]
          : [];
      });
      return {
        ...base,
        kind: "select_cards",
        zone,
        candidates,
        options,
        filterDesc: plan ? "evolve_from_deck" : "evolve_bench",
        ...(targetBench === undefined ? {} : { targetBench }),
        min: plan ? 0 : 1,
        max: plan ? Math.min(1, options.length) : Math.min(n.max, pool.length),
        allowZero: !!plan,
        uniqueEntities: true,
      };
    }
    case "pay_discard_cost":
    case "pay_lost_zone_cost":
    case "look_top":
    case "select_cards":
    case "recover_discard":
    case "bench_from_discard":
    case "search_deck": {
      const zone =
        n.kind === "select_cards"
          ? n.zone
          : (
              {
                search_deck: "deck",
                look_top: "deck",
                pay_discard_cost: "hand",
                pay_lost_zone_cost: "hand",
                recover_discard: "discard",
                bench_from_discard: "discard",
              } as const
            )[n.kind];
      const targetSeat =
        n.kind === "bench_from_discard" && n.side === "opponent" ? other(seat) : seat;
      const player = s.players[targetSeat];
      const pool =
        n.kind === "look_top"
          ? p.deck.slice(0, n.count)
          : zone === "bench"
            ? p.bench.map(top)
            : player[zone];
      const filter = n.kind === "search_deck" ? n.filter : undefined;
      const refs =
        zone === "hand"
          ? handRefs(s, seat)
          : pool.map((_, i) => [zone, seat, generation, p.deckEpoch, i].join("-"));
      const buckets = n.kind === "search_deck" ? n.buckets : undefined;
      const limits = n.kind === "recover_discard" ? n.buckets : undefined;
      const grouped = buckets ?? limits?.map((b) => b.filter);
      const distinct = filter === "distinct_pokemon_types";
      const groups = distinct
        ? pool.map((id) => {
            const card = definition(s, id);
            return card.category === "pokemon" ? "pokemon_type_" + card.attribute : undefined;
          })
        : grouped &&
          pool.map((id) =>
            grouped.find((b) => matchesFilter(definition(s, id), b, s.config.rules.toolsAreItems)),
          );
      const options = refs.filter((_, i) => {
        const id = pool[i]!;
        if (n.kind === "look_top" && n.filter)
          return matchesFilter(definition(s, id), n.filter, s.config.rules.toolsAreItems);
        if (n.kind === "pay_discard_cost" || n.kind === "pay_lost_zone_cost")
          return (
            !f.sourceCards.includes(id) &&
            (!n.filter || matchesFilter(definition(s, id), n.filter, s.config.rules.toolsAreItems))
          );
        if (n.kind === "bench_from_discard") {
          return discardBenchMatch(definition(s, id), n);
        }
        if (n.kind === "recover_discard")
          return recoverMatch(
            s,
            id,
            n,
            f.sourceCards[0],
            f.locals.flatMap((x) => x.paidCards ?? []),
          );
        if (groups) return groups[i] !== undefined;
        if (n.kind !== "search_deck" || !n.filter) return true;
        const card = definition(s, id);
        if (n.filter === "bench_named")
          return card.category === "pokemon" && card.stage !== "vunion" && card.name === n.name;
        if (n.filter === "basic_pokemon_or_energy")
          return card.category === "pokemon"
            ? isBasic(card) && card.attribute === n.attribute
            : card.category === "energy" && card.basic && !!card.provides?.includes(n.attribute);
        if (
          n.filter === "pokemon" &&
          n.maxHp !== undefined &&
          (card.category !== "pokemon" || card.hp > n.maxHp)
        )
          return false;
        if (n.filter === "bench_basic")
          return (
            card.category === "pokemon" &&
            canBenchBasic(card) &&
            (!n.noRuleBox || !hasRuleBox(card)) &&
            (n.maxHp === undefined || card.hp <= n.maxHp)
          );
        return (
          (!n.namePrefix || card.name.startsWith(n.namePrefix)) &&
          matchesFilter(card, n.filter, s.config.rules.toolsAreItems)
        );
      });
      if ((n.kind === "select_cards" || n.kind === "recover_discard") && !options.length)
        return null;
      let min: number, max: number;
      switch (n.kind) {
        case "look_top":
          if (!pool.length) return null;
          max = Math.min(n.pickCount ?? 1, pool.length);
          min = n.filter ? 0 : max;
          break;
        case "pay_discard_cost":
        case "pay_lost_zone_cost":
          min = max = n.count;
          break;
        case "select_cards":
          min = Math.min(n.min, pool.length);
          max = Math.min(n.max, pool.length);
          break;
        case "bench_from_discard":
          min = 1;
          max = Math.min(
            n.max,
            options.length,
            queryEffectiveBenchLimit(s, targetSeat) - player.bench.length,
          );
          if (max < 1) return null;
          if (n.exact) min = max;
          break;
        case "recover_discard":
          min = 1;
          max = n.buckets
            ? n.buckets.reduce(
                (total, b) => total + Math.min(b.max, groups!.filter((g) => g === b.filter).length),
                0,
              )
            : Math.min(n.max, options.length);
          if (n.exact) min = max;
          break;
        case "search_deck":
          max = n.buckets
            ? new Set(groups!.filter(Boolean)).size
            : Math.min(
                n.secondPlayersFirstTurnMax && s.first !== seat && p.personalTurns === 1
                  ? n.secondPlayersFirstTurnMax
                  : n.max,
                pool.length,
              );
          if (distinct) max = Math.min(max, new Set(groups!.filter(Boolean)).size);
          if (n.filter === "bench_basic" || n.filter === "bench_named")
            max = Math.min(
              max,
              options.length,
              Math.max(0, queryEffectiveBenchLimit(s, seat) - p.bench.length),
            );
          min = n.filter || n.buckets ? 0 : n.upTo ? Math.min(1, max) : max;
          break;
      }
      return {
        ...base,
        kind: "select_cards",
        zone,
        ...(targetSeat !== seat ? { targetSeat } : {}),
        filterDesc:
          n.kind === "pay_lost_zone_cost"
            ? "lost_cost"
            : n.kind === "pay_discard_cost" && n.filter
              ? n.filter === "item"
                ? "item_cost"
                : n.filter === "fire_energy"
                  ? "fire_energy_cost"
                  : "energy_cost"
              : n.kind === "look_top"
                ? n.filter
                  ? "look_" + n.filter
                  : n.remainderDestination === "lost_zone"
                    ? "look_lost"
                    : n.remainderDestination === "discard"
                      ? "look_discard"
                      : "look_top"
                : (filter ?? (buckets ? "one_per_category" : "any")),
        min,
        max,
        ...(min === max ? { exact: min } : {}),
        allowZero: min === 0,
        uniqueEntities: true,
        options,
        ...(zone === "deck" || n.kind === "recover_discard" || n.kind === "bench_from_discard"
          ? {
              candidates: pool.map((id, i) => ({
                searchRef: refs[i]!,
                print: s.instances[id]!.printId,
                ...(groups?.[i] ? { bucket: groups[i] } : {}),
                ...(groups?.[i] && limits
                  ? { bucketLimit: limits.find((b) => b.filter === groups[i])!.max }
                  : {}),
              })),
            }
          : {}),
      };
    }
    case "move_counters_from_each":
      return board(p).some((e) => e.damageCounters)
        ? targetPrompt(s, seat, generation, other(seat), "counter_target_all")
        : null;
    case "move_counters": {
      if (!f.transfer) {
        const prompt = targetPrompt(s, seat, generation, seat, "counter_source", true);
        return prompt.options.length ? prompt : null;
      }
      if (!f.transfer.to) return targetPrompt(s, seat, generation, other(seat), "counter_target");
      const e = board(p).find((host) => host.id === f.transfer?.from)!;
      return {
        ...base,
        kind: "choose_option",
        reason: "counter_count",
        options: indices(Math.min(n.max, e.damageCounters)).map((i) => i + 1),
      };
    }
    case "select_target":
    case "return_pokemon":
    case "switch_active": {
      const side = n.kind === "return_pokemon" ? seat : owner(seat, n.side),
        player = s.players[side];
      if (
        n.kind === "switch_active" &&
        n.basicOnly &&
        (!player.active || !pokemon(s, player.active).basic)
      )
        return null;
      const zone =
        n.kind === "switch_active" ? "bench" : n.kind === "return_pokemon" ? "board" : n.zone;
      const options = board(player).flatMap((host, i) =>
        (zone === "board" || (zone === "active") === (i === 0)) &&
        (n.kind !== "return_pokemon" || returnEligible(s, host, n.excludeVAndGX)) &&
        (n.kind !== "switch_active" || benchMatches(s, host, n))
          ? [actor + "-" + generation + "-" + i]
          : [],
      );
      return options.length
        ? {
            ...base,
            kind: "select_target",
            ...(n.kind === "select_target" ? { targetSeat: side } : {}),
            options,
          }
        : null;
    }
    case "allocate_damage_counters": {
      const opponent = s.players[other(seat)];
      const options = (n.zone === "board" ? board(opponent) : opponent.bench).map(
        (_, i) => actor + "-" + generation + "-" + (i + Number(n.zone !== "board")),
      );
      if (!options.length) return null;
      const total = Math.min(n.total, options.length * (n.perTarget ?? n.total));
      return {
        ...base,
        kind: "allocate_counters",
        total,
        max: total,
        options,
        ...(n.perTarget ? { maxPerTarget: n.perTarget } : {}),
        ...(n.fixedPerTarget && n.perTarget ? { fixedPerTarget: n.perTarget } : {}),
        ...(n.optional ? { allowZero: true } : {}),
      };
    }
    case "optional":
      if (
        n.nodes[0]?.kind === "bench_opponent_hand_basics" &&
        (!s.players[other(seat)].hand.length ||
          s.players[other(seat)].bench.length >= queryEffectiveBenchLimit(s, other(seat)))
      )
        return null;
      if (n.usageGroup) {
        if (p.namedAbilityUsed.includes(n.usageGroup)) return null;
        const first = n.nodes[0];
        if (
          first?.kind === "draw_cards" &&
          (!p.deck.length ||
            (typeof first.count === "object" &&
              "untilHand" in first.count &&
              p.hand.length >= first.count.untilHand))
        )
          return null;
        if (first?.kind === "discard_hand" && !p.hand.length && !p.deck.length) return null;
        return {
          ...base,
          kind: "choose_option",
          options: [0, 1],
          reason: "optional_named_ability",
        };
      }
      if (
        n.nodes.length === 1 &&
        n.nodes[0]?.kind === "remove_field_card" &&
        !fieldCards(s, n.nodes[0]).length
      )
        return null;
      return {
        ...base,
        kind: "choose_option",
        options: [0, 1],
        ...(n.nodes.some((x) => x.kind === "bench_opponent_hand_basics")
          ? { reason: "optional_inspect_bench" }
          : n.nodes.some((x) => x.kind === "attach_deck_energy")
            ? { reason: "optional_energy" }
            : n.nodes.some(
                  (x) =>
                    x.kind === "remove_field_card" &&
                    x.targets.length === 1 &&
                    x.targets[0] === "stadium",
                )
              ? { reason: "optional_stadium_discard" }
              : n.nodes.some((x) => x.kind === "search_deck")
                ? { reason: "optional_search" }
                : n.nodes.some((x) => x.kind === "shuffle_source")
                  ? { reason: "optional_shuffle_source" }
                  : {}),
      };
    case "choose_one":
      return {
        ...base,
        kind: "choose_option",
        ...(n.branches[0]?.[0]?.kind === "recover_discard" &&
        n.branches[1]?.[0]?.kind === "recover_discard" &&
        n.branches[0][0].destination === "hand" &&
        n.branches[1][0].destination === "deck"
          ? { reason: "recover_hand_or_deck" }
          : {}),
        options: indices(n.branches.length),
      };
    case "choose_order":
      return {
        ...base,
        kind: "choose_order",
        max: n.branches.length,
        options: indices(n.branches.length),
      };
    default:
      return null;
  }
}
export function validEffectChoice(p: PlayerPrompt, d: Decision) {
  switch (d.kind) {
    case "select_cards":
      return Array.isArray(d.cards) && fitsCardSelection(p, d.cards);
    case "choose_order": {
      const xs = d.order;
      return (
        Array.isArray(xs) &&
        xs.length >= (p.min ?? p.max) &&
        xs.length <= p.max &&
        new Set(xs).size === xs.length &&
        [...xs].every((x) => p.options.includes(x))
      );
    }
    case "allocate_counters": {
      if (
        !Array.isArray(d.allocations) ||
        d.allocations.length !== p.options.length ||
        !Array.from(d.allocations).every(
          (x) =>
            Number.isSafeInteger(x) &&
            x >= 0 &&
            x <= (p.maxPerTarget ?? p.max) &&
            (!p.fixedPerTarget || x === 0 || x === p.fixedPerTarget),
        )
      )
        return false;
      const total = d.allocations.reduce((a, b) => a + b, 0);
      return p.allowZero ? total <= p.total! : total === p.total;
    }
    case "select_target":
      return p.options.includes(d.target);
    case "choose_option":
      return p.options.includes(d.option);
    default:
      return false;
  }
}
