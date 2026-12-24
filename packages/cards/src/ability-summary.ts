/** Frozen packs store built-in abilities as rules; plugin abilities carry explicit IDs. */
export function summaryBehavior(a: { behavior?: string; rule?: string; mechanic?: string }) {
  const behavior =
    a.behavior ?? (a.rule === "embrace" || a.mechanic === "embrace" ? "embrace" : undefined);
  return behavior === undefined ? {} : { behavior };
}
