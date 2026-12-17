export interface DamageInput {
  base: number;
  attacker?: number;
  weakness?: number;
  resistance?: number;
  defender?: number;
  bench?: boolean;
  prevented?: boolean;
}
export function calculateDamage(input: DamageInput) {
  const { base, attacker = 0, weakness, resistance, defender = 0, bench, prevented } = input;
  const D1 = Math.max(0, base);
  const D2 = D1 ? Math.max(0, D1 + attacker) : null;
  const D3 = D2 && !bench && weakness !== undefined ? D2 * weakness : null;
  const D4 = D2 && !bench && resistance !== undefined ? Math.max(0, (D3 ?? D2) - resistance) : null;
  const before = D4 ?? D3 ?? D2;
  const D5 = before ? Math.max(0, before + defender) : null;
  const D6 = prevented ? 0 : (D5 ?? 0);
  return { input: { ...input }, D1, D2, D3, D4, D5, D6 };
}
export type DamageCalculationTrace = ReturnType<typeof calculateDamage>;
