import { attacks, attachmentUnits, queryEffectiveBenchLimit } from "../modifiers/index.js";
import { canBenchBasic, hasRuleBox, isBasic, other, type SeatId } from "../domain/content.js";
import type { MatchState, PlayerPrompt, Decision } from "../state/model.js";
import type { Side } from "../resolution/frame.js";
import { energyAttribute, fieldCards, matchesAny, matchesFilter } from "./filters.js";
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
  const actor = n.kind === "switch_active" ? owner(seat, n.chooser ?? "self") : seat;
  const generation = s.observerPromptSeq[actor] + Number(issuing);
  const base = { generation, seat: actor, max: 1 };
  const indices = (length: number) => Array.from({ length }, (_, i) => i);
  switch (n.kind) {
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
      if (!n.targets.includes("pokemon_tool")) return null;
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
            exact: 1,
            candidates,
            options: candidates.map((c) => c.searchRef),
          }
        : null;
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
        !n.namePrefix || definition(s, top(hosts[i]!)).name.startsWith(n.namePrefix);
      if (f.pendingEnergy) {
        const prompt = targetPrompt(s, seat, generation, seat, "attach_energy");
        prompt.options = prompt.options.filter((_, i) => matchesHost(i));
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
      const options = hosts.some((_, i) => matchesHost(i))
        ? candidates.flatMap(({ searchRef }, i) => (attributes[i] === undefined ? [] : [searchRef]))
        : [];
      return {
        ...base,
        kind: "select_cards",
        zone: "deck",
        filterDesc: n.lookTop
          ? "attach_top_energy"
          : n.distinctAttributes
            ? "attach_distinct_energy"
            : "attach_deck_energy",
        max: Math.min(
          n.max,
          options.length,
          n.distinctAttributes ? new Set(attributes.filter(Boolean)).size : n.max,
        ),
        min: 0,
        allowZero: true,
        uniqueEntities: true,
        candidates,
        options,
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
      const groups =
        grouped && pool.map((id) => grouped.find((b) => matchesFilter(definition(s, id), b)));
      const options = refs.filter((_, i) => {
        const id = pool[i]!;
        if (n.kind === "look_top" && n.filter) return matchesFilter(definition(s, id), n.filter);
        if (n.kind === "pay_discard_cost" || n.kind === "pay_lost_zone_cost")
          return (
            !f.sourceCards.includes(id) && (!n.filter || matchesFilter(definition(s, id), n.filter))
          );
        if (n.kind === "bench_from_discard") {
          const card = definition(s, id);
          return canBenchBasic(card) && (!n.name || card.name === n.name);
        }
        if (groups) return groups[i] !== undefined;
        if (n.kind === "recover_discard")
          return !!n.filters && matchesAny(definition(s, id), n.filters);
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
          (!n.namePrefix || card.name.startsWith(n.namePrefix)) && matchesFilter(card, n.filter)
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
          break;
        case "recover_discard":
          min = 1;
          max = n.buckets
            ? n.buckets.reduce(
                (total, b) => total + Math.min(b.max, groups!.filter((g) => g === b.filter).length),
                0,
              )
            : Math.min(n.max, options.length);
          break;
        case "search_deck":
          max = n.buckets ? new Set(groups!.filter(Boolean)).size : Math.min(n.max, pool.length);
          if (n.filter === "bench_basic" || n.filter === "bench_named")
            max = Math.min(
              max,
              options.length,
              Math.max(0, queryEffectiveBenchLimit(s, seat) - p.bench.length),
            );
          min = n.filter || n.buckets ? 0 : max;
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
              ? "energy_cost"
              : n.kind === "look_top"
                ? n.filter
                  ? "look_" + n.filter
                  : n.remainderDestination === "lost_zone"
                    ? "look_lost"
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
      const options = board(player).flatMap((_, i) =>
        zone === "board" || (zone === "active") === (i === 0)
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
        ...(n.optional ? { allowZero: true } : {}),
      };
    }
    case "optional":
      return {
        ...base,
        kind: "choose_option",
        options: [0, 1],
        ...(n.nodes.some((x) => x.kind === "attach_deck_energy")
          ? { reason: "optional_energy" }
          : n.nodes.some((x) => x.kind === "search_deck")
            ? { reason: "optional_search" }
            : {}),
      };
    case "choose_one":
      return {
        ...base,
        kind: "choose_option",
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
          (x) => Number.isSafeInteger(x) && x >= 0 && x <= (p.maxPerTarget ?? p.max),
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
