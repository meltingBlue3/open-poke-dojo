import type { EnergyAttributeCode as Energy } from "../domain/identity.js";
export function matchEnergy(
  cost: readonly Energy[],
  units: readonly (readonly Energy[])[],
): number[] | null {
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
    return false;
  }
  return visit(0) ? used : null;
}
