import type { EffectNode } from "@open-poke-dojo/engine";

type Child = [label: string, nodes: EffectNode[]];
function children(n: EffectNode): Child[] {
  switch (n.kind) {
    case "conditional":
      return [
        ["then", n.then],
        ["otherwise", n.otherwise ?? []],
      ];
    case "random_branch":
      return [
        ["heads", n.heads],
        ["tails", n.tails],
      ];
    case "choose_order":
    case "choose_one":
      return n.branches.map((nodes, i) => ["branches." + i, nodes]);
    case "sequence":
    case "batch":
    case "optional":
    case "for_each":
    case "repeat":
    case "dependent":
      return [["nodes", n.nodes]];
    default:
      return [];
  }
}

/** Preserve the branch and the precise text read by each invocation. */
export function* walk(
  nodes: EffectNode[],
  prefix = "",
): Generator<{ effect: EffectNode; node: string }> {
  for (const [i, effect] of nodes.entries()) {
    const node = prefix + i;
    yield { effect, node };
    for (const [label, list] of children(effect)) yield* walk(list, node + "." + label + ".");
  }
}

const known = new Set<EffectNode["kind"]>([
  "force_tails",
  "discard_energy",
  "prize_swap",
  "reset_prizes",
  "restore_prizes",
  "transfer_energy",
  "return_opponent",
  "rps",
  "borrow",
  "end_requirement",
  "coins",
  "designate",
  "trainer_lock",
  "gx_survival",
  "clear_poison",
  "pause",
  "return_bench",
  "modifier",
  "condition",
  "devolve",
  "extra_turn",
  "heal_all",
  "attach_discard",
  "detach",
  "sequence",
  "batch",
  "conditional",
  "optional",
  "choose_one",
  "choose_order",
  "repeat",
  "for_each",
  "random_branch",
  "dependent",
  "pay_discard_cost",
  "draw_cards",
  "search_deck",
  "shuffle_deck",
  "discard_hand",
  "switch_active",
  "allocate_damage_counters",
  "dispose_in_use",
  "select_cards",
  "select_target",
  "reveal_shuffle",
  "place_counter",
]);

// Bound the expanded work as well as the source tree before calling the
// engine, which recursively inspects costs. Inspect even optional branches.
const maxWork = 4096;
export function finiteEffects(lists: EffectNode[][]) {
  let remaining = maxWork;
  function valid(nodes: EffectNode[], depth: number, weight: number): boolean {
    if (depth > 64 || !Array.isArray(nodes) || nodes.length * weight > remaining) return false;
    for (const n of nodes) {
      remaining -= weight;
      if (remaining < 0 || !n || !known.has(n.kind)) return false;
      if (n.kind === "borrow" && !["own_hand", "rival_hand", "rival_discard"].includes(n.from))
        return false;
      if (
        n.kind === "repeat" &&
        (!Number.isSafeInteger(n.count) || n.count <= 0 || n.count > maxWork)
      )
        return false;
      // The interpreter materializes one sequence per iteration, even for
      // an empty body. Branch entries are also visited on every invocation.
      const times = n.kind === "repeat" ? n.count : n.kind === "for_each" ? 60 : 1;
      const childWeight = weight * times;
      if (n.kind === "repeat" || n.kind === "for_each") remaining -= childWeight;
      if (n.kind === "choose_one" || n.kind === "choose_order") {
        if (!Array.isArray(n.branches) || !n.branches.length) return false;
        remaining -= n.branches.length * weight;
      }
      if (n.kind === "coins" || n.kind === "random_branch") {
        // The attack window may offer a reroll. Reserve both rounds before
        // the engine allocates a single record, including implicit flips.
        const flips = n.kind === "coins" ? n.count : 1;
        if (!Number.isSafeInteger(flips) || flips < 1) return false;
        remaining -= weight * flips * 2;
      }
      if (remaining < 0) return false;
      const nested = children(n);
      for (const key of ["then", "otherwise", "heads", "tails", "branches", "nodes"])
        if (key in n && !nested.some((child) => child && child[0].split(".")[0] === key))
          return false;
      for (const child of nested) {
        if (!child || !valid(child[1], depth + 1, childWeight)) return false;
      }
    }
    return true;
  }
  return lists.every((list) => valid(list, 0, 1));
}
