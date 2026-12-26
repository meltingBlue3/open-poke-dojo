import type { EffectNode } from "@open-poke-dojo/engine";
// The JSON reader limits source size and nesting. A short legal tree can still
// expand into a very large number of interpreter frames or coin flips.
export function checkEffectWork(nodes: EffectNode[], singleItem = false) {
  let remaining = 4096;
  function spend(n: number) {
    remaining -= n;
    if (remaining < 0) throw Error("EFFECT_LIMIT");
  }

  function branches(n: EffectNode, weight: number) {
    switch (n.kind) {
      case "sequence": {
        if (!n.repeat && !n.forEach) return visit(n.nodes, weight);
        const copies = weight * (n.repeat ?? 60);
        spend(copies); // A sequence is materialized even for an empty body.
        visit(n.nodes, copies);
        return;
      }
      case "additional_discard":
        visit(n.unpaid, weight);
        visit(n.paid, weight);
        return;
      case "conditional":
        visit(n.then, weight);
        visit(n.otherwise ?? [], weight);
        return;
      case "choose":
        spend(n.branches.length * weight);
        for (const branch of n.branches) visit(branch, weight);
        return;
      case "random_branch":
        spend(2 * weight);
        visit(n.heads, weight);
        visit(n.tails, weight);
        return;

      default:
        if ("nodes" in n) visit(n.nodes, weight);
    }
  }
  function visit(list: EffectNode[], weight: number) {
    // Includes behavior nodes: every authored step consumes at least its execution weight.
    spend(list.length * weight);
    for (const n of list) inspect(n, list, weight);
  }
  function inspect(n: EffectNode, list: EffectNode[], weight: number) {
    switch (n.kind) {
      case "behavior":
        if (n.params?.consumeSource !== true) return;
        if (!singleItem || list !== nodes || n !== nodes.at(-1))
          throw Error("INVALID_RULE: source consumption requires an in-use item");
        spend(6 * weight);
        return;
      case "look_top":
        spend(n.count * weight);
        return;
      case "discard_attached_energy":
        if (typeof n.count === "number") spend(n.count * weight);
        return;
      case "attach_effect_energy":
        spend(n.max * weight);
        return;
      case "attach_deck_energy":
        spend((n.max + (n.lookTop ?? 0)) * weight);
        return;
      case "bench_from_discard":
        if (n.onPlaced) visit(n.onPlaced, weight * n.max);
        return;
      case "recover_discard":
        if (n.buckets) spend(n.buckets.reduce((sum, b) => sum + b.max, 0) * weight);
        return;
      case "move_counters":
        if (n.from === "each") spend(60 * weight);
        return;
      case "coins":
        spend(2 * n.count * weight); // Include a possible second round.
        return;

      default:
        branches(n, weight);
    }
  }
  visit(nodes, 1);
}
