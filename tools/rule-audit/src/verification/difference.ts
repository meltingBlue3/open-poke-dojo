import { isDeepStrictEqual as equal } from "node:util";

export function difference(path: string, a: unknown, b: unknown): string | null {
  if (equal(a, b)) return null;
  if (
    a &&
    b &&
    typeof a === "object" &&
    typeof b === "object" &&
    Array.isArray(a) === Array.isArray(b)
  ) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const diff = difference(path + "." + key, Reflect.get(a, key), Reflect.get(b, key));
      if (diff) return diff;
    }
  }
  return path;
}
