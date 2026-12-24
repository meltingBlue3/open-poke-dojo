import { z } from "zod";

function plain(v: object): boolean {
  const prototype = Object.getPrototypeOf(v);
  return Array.isArray(v)
    ? prototype === Array.prototype
    : prototype === null || prototype === Object.prototype;
}
function validKey(key: PropertyKey, index: number, array: boolean) {
  return (
    typeof key === "string" &&
    (array ? key === String(index) : !(key in Object.prototype) && key !== "prototype")
  );
}

/** Check size and object nesting before recursive Zod parsing, including for direct JS callers.
 * Arrays do not increase AST depth. A separate container limit bounds malformed nested arrays. */
function fits(root: unknown, depth: number, budget: number): boolean {
  const pending: [unknown, number, number][] = [[root, 0, 0]];
  while (pending.length) {
    const [v, d, containers] = pending.pop()!;
    if (v === null || typeof v !== "object") continue;
    const array = Array.isArray(v);
    const level = d + Number(!array);
    if (level > depth || containers > 3 * depth || (array && v.length > budget)) return false;
    if (!plain(v)) return false;
    const keys = Reflect.ownKeys(v);
    if (array && keys.length !== v.length + 1) return false;
    if ((budget -= keys.length) < 0) return false;
    for (const [index, key] of keys.entries()) {
      if (array && key === "length") continue;
      if (!validKey(key, index, array)) return false;
      const prop = Object.getOwnPropertyDescriptor(v, key)!;
      if (!prop.enumerable || !("value" in prop)) return false;
      pending.push([prop.value, level, containers + 1]);
    }
  }
  return true;
}
export function boundedTree<T>(schema: z.ZodType<T>, depth: number, budget: number): z.ZodType<T> {
  return z.custom<T>((v) => fits(v, depth, budget), "Invalid or oversized rule tree").pipe(schema);
}
