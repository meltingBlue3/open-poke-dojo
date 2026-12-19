import type { AcquisitionPermission, SlotReview, PairIssue, SupplyPath } from "./types.js";

const fields = new Set<string>([
  "id",
  "from",
  "to",
  "fromRevision",
  "toRevision",
  "fromDefinitionRevision",
  "toDefinitionRevision",
  "via",
  "node",
  "rewriter",
  "rewriterRevision",
  "rewriterDefinitionRevision",
  "status",
] satisfies (keyof AcquisitionPermission)[]);
const routes = new Set<AcquisitionPermission["via"]>([
  "evolution",
  "grant",
  "own_hand",
  "rival_hand",
  "rival_discard",
  "rewrite",
  "borrow_rewritten",
]);

function key(from: string, to: string, via: string, rewriter?: string, node?: string) {
  return JSON.stringify([from, to, via, rewriter ?? null, node ?? null]);
}

/** A permission can only authorize one acquisition site at pinned revisions.
 * A stale edge cannot silently substitute for an unreviewed path. */
export function indexPermissions(
  list: AcquisitionPermission[],
  sources: ReadonlyMap<string, SlotReview>,
  spend: () => void,
  deny: (issue: PairIssue) => void,
) {
  const table = new Map<string, AcquisitionPermission>();
  const ids = new Set<string>();
  for (const p of list) {
    spend();
    const tuple = key(p.from, p.to, p.via, p.rewriter, p.node);
    const loan = ["own_hand", "rival_hand", "rival_discard", "borrow_rewritten"].includes(p.via);
    if (!p.id || ids.has(p.id) || table.has(tuple)) {
      deny({ id: p.id, reason: "ambiguous_permission", paths: [] });
      continue;
    }
    if (
      !sources.has(p.from) ||
      !sources.has(p.to) ||
      !routes.has(p.via) ||
      !["verified", "unproven", "restricted"].includes(p.status) ||
      (p.rewriter !== undefined && !sources.has(p.rewriter)) ||
      (p.via === "borrow_rewritten") !== !!p.rewriter ||
      loan !== !!p.node ||
      Object.keys(p).some((k) => !fields.has(k))
    ) {
      deny({ id: p.id, reason: "unknown_permission", paths: [] });
      continue;
    }
    ids.add(p.id);
    table.set(tuple, p);
  }
  return function resolve(
    caller: SupplyPath,
    slot: SlotReview,
    definitionRevision: string,
    via: AcquisitionPermission["via"],
    node?: string,
    rewriter?: SupplyPath,
  ) {
    const p = table.get(key(caller.source, slot.source, via, rewriter?.source, node));
    if (
      p &&
      p.fromDefinitionRevision === caller.definitionRevision &&
      p.toDefinitionRevision === definitionRevision &&
      p.rewriterDefinitionRevision === rewriter?.definitionRevision &&
      p.fromRevision === caller.slotRevision &&
      p.toRevision === slot.revision &&
      p.rewriterRevision === rewriter?.slotRevision
    )
      return p;
    return undefined;
  };
}
export type PermissionLookup = ReturnType<typeof indexPermissions>;
