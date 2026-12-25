import type { EffectNode, HandCost } from "../resolution/frame.js";

// Costs belong to the declaration, never to a branch entered after commitment.
export function isHandCost(node?: EffectNode): node is HandCost {
  return node?.kind === "pay_discard_cost" || node?.kind === "pay_lost_zone_cost";
}
export function costFree(node: EffectNode): boolean {
  switch (node.kind) {
    case "additional_discard":
    case "pay_lost_zone_cost":
    case "pay_discard_cost":
      return false;
    case "conditional":
      return [...node.then, ...(node.otherwise ?? [])].every(costFree);
    case "choose_order":
    case "choose_one":
      return node.branches.every((branch) => branch.every(costFree));
    case "bench_from_discard":
      return (node.onPlaced ?? []).every(costFree);
    case "random_branch":
      return [...node.heads, ...node.tails].every(costFree);
    default:
      return !("nodes" in node) || node.nodes.every(costFree);
  }
}
export function mandatoryCost(nodes: EffectNode[]) {
  let total = 0;
  for (const node of nodes) {
    if (!isHandCost(node)) break;
    total += node.count;
  }
  return total;
}
export function validCosts(nodes: EffectNode[]) {
  let leading = true;
  let unfiltered = false;
  let generalEnergy = false;
  const restricted = nodes.filter((n) => isHandCost(n) && (n.filter || n.predicate));
  // Arbitrary predicates may overlap other restricted payments: no independent choices are safe.
  if (restricted.length > 1 && restricted.some((n) => isHandCost(n) && n.predicate)) return false;
  return nodes.every((n) => {
    if (n.kind === "additional_discard")
      return nodes.length === 1 && n.unpaid.every(costFree) && n.paid.every(costFree);
    if (isHandCost(n)) {
      // Pay restricted costs first so a preceding free choice cannot strand a later payment.
      if ((n.filter || n.predicate) && unfiltered) return false;
      if (n.filter && n.predicate) return false;
      if (n.filter === "fire_energy" && generalEnergy) return false;
      if (n.filter === "energy") generalEnergy = true;
      if (!n.filter && !n.predicate) unfiltered = true;
      return leading && Number.isSafeInteger(n.count) && n.count > 0;
    }
    leading = false;
    return costFree(n);
  });
}
