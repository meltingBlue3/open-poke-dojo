import type { EnergyAttributeCode as Energy } from "../domain/identity.js";
/** A waived slot has index -1. The mandatory prefix must use real units. */
export function matchEnergy(
  cost: readonly Energy[],
  units: readonly (readonly Energy[])[],
  free = 0,
  mandatory = 0,
): number[] | null {
  if (cost.length > units.length + free) return null;
  const used: number[] = [];
  function visit(i: number): boolean {
    if (i === cost.length) return true;
    for (const [index, options] of units.entries()) {
      if (
        !options.length ||
        used.includes(index) ||
        (cost[i] !== 11 && !options.includes(cost[i]!))
      )
        continue;
      used.push(index);
      if (visit(i + 1)) return true;
      used.pop();
    }
    if (free > 0 && i >= mandatory) {
      free--;
      used.push(-1);
      if (visit(i + 1)) return true;
      used.pop();
      free++;
    }
    return false;
  }
  return visit(0) ? used : null;
}
