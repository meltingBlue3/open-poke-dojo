export type Seed = [number, number, number, number];
export type RandomSource =
  | { version: "xoshiro128ss-v1"; seed: Seed }
  | { version: "scripted-tape-v1"; tape: (boolean | number[])[] };
export interface RandomConsumptionRecord {
  purpose: string;
  start: number;
  end: number;
  result: boolean | number[];
}
export interface RandomCursor {
  cursor: number;
  requests: number;
  seed?: Seed;
}
export const initialRandom = (): RandomCursor => ({ cursor: 0, requests: 0 });
const rot = (x: number, k: number) => ((x << k) | (x >>> (32 - k))) >>> 0;
export function xoshiro128ss([a, b, c, d]: Seed) {
  const value = Math.imul(rot(Math.imul(b, 5), 7), 9) >>> 0;
  const t = b << 9;
  c ^= a;
  d ^= b;
  b ^= c;
  a ^= d;
  c ^= t;
  d = rot(d, 11);
  return { value, seed: [a >>> 0, b >>> 0, c >>> 0, d] as Seed };
}
// A tape item represents one whole request. Production cursors count raw words, including rejections.
export function consume(
  source: RandomSource,
  random: RandomCursor,
  purpose: string,
  size?: number,
) {
  let { cursor } = random;
  const next: RandomCursor = { cursor, requests: random.requests + 1 };
  let result: boolean | number[];
  if (source.version === "scripted-tape-v1") {
    const item = source.tape[cursor++];
    if (
      size === undefined
        ? typeof item !== "boolean"
        : !Array.isArray(item) ||
          item.length !== size ||
          new Set(item).size !== size ||
          item.some((i) => !Number.isInteger(i) || i < 0 || i >= size)
    )
      throw Error("invalid tape");
    result = item!;
  } else if (source.version === "xoshiro128ss-v1") {
    let seed = random.seed ?? source.seed;
    if (seed.length !== 4 || seed.every((x) => x === 0) || seed.some((x) => x !== x >>> 0))
      throw Error("invalid seed");
    function below(n: number) {
      for (;;) {
        const next = xoshiro128ss(seed);
        seed = next.seed;
        cursor++;
        if (next.value < Math.floor(2 ** 32 / n) * n) return next.value % n;
      }
    }
    if (size === undefined) result = below(2) === 1;
    else {
      result = Array.from({ length: size }, (_, i) => i);
      for (let i = size - 1; i > 0; i--) {
        const j = below(i + 1);
        [result[i], result[j]] = [result[j]!, result[i]!];
      }
    }
    next.seed = seed;
  } else throw Error("unsupported RNG version");
  const record = { purpose, start: random.cursor, end: cursor, result };
  next.cursor = cursor;
  return { next, record };
}
export const coin = (source: RandomSource, purpose: string, at = initialRandom()) =>
  consume(source, at, purpose);
export const shuffle = (
  source: RandomSource,
  purpose: string,
  size: number,
  at = initialRandom(),
) => consume(source, at, purpose, size);

// SplitMix32 expands a numeric seed into four successive xoshiro words.
export function splitMixSeed(seed: number, stream = 0): Seed {
  let x = (seed ^ Math.imul(stream, 0x85ebca6b)) >>> 0;
  function word() {
    x = (x + 0x9e3779b9) >>> 0;
    let z = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    return (z ^ (z >>> 15)) >>> 0;
  }
  return [word(), word(), word(), word()];
}
