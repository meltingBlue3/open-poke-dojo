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
