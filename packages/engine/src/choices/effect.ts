import { queryEffectiveBenchLimit } from "../modifiers/index.js";
import { canBenchBasic, other, type SeatId } from "../domain/content.js";
import type { MatchState, PlayerPrompt, Decision } from "../state/model.js";
import type { Side } from "../resolution/frame.js";
import { board, definition, handRefs, top } from "../state/queries.js";
export const owner = (seat: SeatId, side: Side) => (side === "self" ? seat : other(seat));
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
    case "pay_discard_cost":
    case "select_cards":
    case "search_deck": {
      const zone =
        n.kind === "search_deck" ? "deck" : n.kind === "pay_discard_cost" ? "hand" : n.zone;
      const pool = zone === "bench" ? p.bench.map(top) : p[zone];
      const filter = n.kind === "search_deck" ? n.filter : undefined;
      const refs =
        zone === "hand"
          ? handRefs(s, seat)
          : pool.map((_, i) => [zone, seat, generation, p.deckEpoch, i].join("-"));
      const options = refs.filter((_, i) =>
        n.kind === "pay_discard_cost"
          ? !f.sourceCards.includes(pool[i]!)
          : filter === "bench_basic"
            ? canBenchBasic(definition(s, pool[i]!))
            : !filter || definition(s, pool[i]!).category === filter,
      );
      const max =
        n.kind === "pay_discard_cost"
          ? n.count
          : filter === "bench_basic"
            ? Math.min(
                n.max,
                options.length,
                Math.max(0, queryEffectiveBenchLimit(s, seat) - p.bench.length),
              )
            : Math.min(n.max, pool.length);
      if (n.kind === "select_cards" && !pool.length) return null;
      const min = n.kind === "select_cards" ? Math.min(n.min, pool.length) : filter ? 0 : max;
      return {
        ...base,
        kind: "select_cards",
        zone,
        filterDesc: filter ?? "any",
        min,
        max,
        ...(min === max ? { exact: min } : {}),
        allowZero: min === 0,
        uniqueEntities: true,
        options,
        ...(zone === "deck"
          ? {
              candidates: pool.map((id, i) => ({
                searchRef: refs[i]!,
                print: s.instances[id]!.printId,
              })),
            }
          : {}),
      };
    }
    case "select_target":
    case "switch_active": {
      const side = owner(seat, n.side),
        player = s.players[side];
      const zone = n.kind === "switch_active" ? "bench" : n.zone;
      const options = board(player).flatMap((_, i) =>
        zone === "board" || (zone === "active") === (i === 0)
          ? [actor + "-" + generation + "-" + i]
          : [],
      );
      return options.length
        ? {
            ...base,
            kind: "select_target",
            options,
          }
        : null;
    }
    case "allocate_damage_counters": {
      const options = s.players[other(seat)].bench.map(
        (_, i) => actor + "-" + generation + "-" + (i + 1),
      );
      return options.length
        ? { ...base, kind: "allocate_counters", total: n.total, max: n.total, options }
        : null;
    }
    case "optional":
    case "choose_one":
      return {
        ...base,
        kind: "choose_option",
        options: indices(n.kind === "optional" ? 2 : n.branches.length),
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
    case "choose_order": {
      const xs = d.kind === "select_cards" ? d.cards : d.order;
      return (
        Array.isArray(xs) &&
        xs.length >= (p.min ?? p.max) &&
        xs.length <= p.max &&
        new Set<number | string>(xs).size === xs.length &&
        [...xs].every((x) => p.options.includes(x))
      );
    }
    case "allocate_counters":
      return (
        Array.isArray(d.allocations) &&
        d.allocations.length === p.options.length &&
        Array.from(d.allocations).every((x) => Number.isSafeInteger(x) && x >= 0) &&
        d.allocations.reduce((a, b) => a + b, 0) === p.total
      );
    case "select_target":
      return p.options.includes(d.target);
    case "choose_option":
      return p.options.includes(d.option);
    default:
      return false;
  }
}
