import type { PlayerPrompt } from "../state/model.js";

// This check only needs the chooser's projected prompt. A partial pick may still
// need more cards, but must never exceed a bucket or include a redundant payment.
export function fitsCardSelection(p: PlayerPrompt, refs: readonly string[], partial = false) {
  if (
    p.kind !== "select_cards" ||
    refs.length > p.max ||
    (!partial && refs.length < (p.min ?? p.max)) ||
    new Set(refs).size !== refs.length ||
    ![...refs].every((ref) => p.options.includes(ref))
  )
    return false;
  if (!fitsEnergyAllocation(p, refs, partial)) return false;
  return fitsSelectionConstraints(p, refs, partial);
}

function fitsSelectionConstraints(p: PlayerPrompt, refs: readonly string[], partial: boolean) {
  const chosen = refs.map((ref) => p.candidates?.find((c) => c.searchRef === ref));
  const used = new Map<string, number>();
  for (const c of chosen) {
    if (!c?.bucket) continue;
    const count = (used.get(c.bucket) ?? 0) + 1;
    if (count > (c.bucketLimit ?? 1)) return false;
    used.set(c.bucket, count);
  }
  if (p.requiredCardGroup) {
    const group = p.requiredCardGroup;
    const selected = refs.filter((ref) => group.options.includes(ref)).length;
    if (selected + (partial ? p.max - refs.length : 0) < group.min) return false;
  }
  const required = p.requiredUnits;
  if (required === undefined) return true;
  const units = chosen.map((c) => c?.units ?? 0);
  const total = units.reduce((sum, n) => sum + n, 0);
  return (partial || total >= required) && units.every((n) => n > 0 && total - n < required);
}

type Graph = readonly (readonly number[])[];
type Mode = "same" | "distinct";

// Augmenting paths preserve the ability to assign a card even if an earlier
// provisional choice must move. Host slots are public board indices.
function matching(graph: Graph) {
  const used = new Map<number, number>();
  function augment(card: number, seen: Set<number>): boolean {
    for (const host of graph[card]!) {
      if (seen.has(host)) continue;
      seen.add(host);
      const previous = used.get(host);
      if (previous === undefined || augment(previous, seen)) {
        used.set(host, card);
        return true;
      }
    }
    return false;
  }
  graph.forEach((_, card) => augment(card, new Set()));
  return used.size;
}

export function feasibleEnergy(graph: Graph, mode: Mode) {
  return mode === "same"
    ? !graph.length || graph[0]!.some((host) => graph.every((row) => row.includes(host)))
    : matching(graph) === graph.length;
}

export function energyTargets(graph: Graph, mode?: Mode) {
  return (graph[0] ?? []).filter((host) =>
    mode === "same"
      ? graph.every((row) => row.includes(host))
      : !mode ||
        feasibleEnergy(
          graph.slice(1).map((row) => row.filter((i) => i !== host)),
          mode,
        ),
  );
}

export function allocationLimit(graph: Graph, mode: Mode | undefined, buckets: readonly string[]) {
  const groups = new Map<string, number[]>();
  graph.forEach((row, i) => groups.set(buckets[i]!, [...(groups.get(buckets[i]!) ?? []), ...row]));
  const grouped = [...groups.values()].filter((row) => row.length);
  if (!mode) return grouped.length;
  if (mode === "distinct") return matching(grouped);
  const hosts = [...new Set(grouped.flat())];
  return Math.max(0, ...hosts.map((host) => grouped.filter((row) => row.includes(host)).length));
}

export function energyAllocation(
  mode: Mode,
  refs: readonly string[],
  graph: Graph,
): NonNullable<PlayerPrompt["energyAllocation"]> {
  return { mode, hosts: refs.map((ref, i) => ({ ref, slots: [...graph[i]!] })) };
}

export function fitsEnergyAllocation(p: PlayerPrompt, refs: readonly string[], partial: boolean) {
  const a = p.energyAllocation;
  if (!a) return true;
  const graph = refs.map((ref) => a.hosts.find((row) => row.ref === ref)?.slots ?? []);
  if (!feasibleEnergy(graph, a.mode)) return false;
  if (!partial || refs.length >= (p.min ?? p.max) || a.mode !== "same" || !refs.length) return true;
  // Same-host partial selections must still admit the required number of cards.
  return energyTargets(graph, a.mode).some(
    (host) => a.hosts.filter((row) => row.slots.includes(host)).length >= (p.min ?? p.max),
  );
}
