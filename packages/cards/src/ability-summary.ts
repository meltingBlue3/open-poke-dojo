/** Frozen packs store built-in abilities as rules; plugin abilities carry explicit IDs. */
export function summaryBehavior(a: { script?: string }) {
  const behavior = a.script;
  return behavior === undefined ? {} : { behavior };
}
