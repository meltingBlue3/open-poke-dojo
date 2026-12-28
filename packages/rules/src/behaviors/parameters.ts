import { Energy, type ScriptParams } from "@open-poke-dojo/engine";

type Check = (value: unknown) => boolean;

/** Each authored invocation is checked, including nested and inactive branches. */
export function parameters(shape: Record<string, Check>) {
  return (params?: ScriptParams) =>
    Object.keys(params ?? {}).every((key) => Object.hasOwn(shape, key)) &&
    Object.entries(shape).every(([key, check]) => check(params?.[key]));
}
export function integer(low: number, high: number): Check {
  return (n) => typeof n === "number" && Number.isInteger(n) && n >= low && n <= high;
}
export function multipleOfTen(low: number, high: number): Check {
  return (n) => integer(low, high)(n) && (n as number) % 10 === 0;
}
export const attribute: Check = (n) => Object.values(Energy).some((code) => code === n);
export const side: Check = (value) => value === "self" || value === "opponent";
