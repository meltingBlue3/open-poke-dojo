import { z } from "zod";
// Strip explicit undefined keys from strict objects with only optional fields.
export function definedFields<T extends object>(fields: T) {
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}
export const n = z.number().int().nonnegative().safe(),
  seat = z.enum(["A", "B"]),
  sign = z.enum(["rock", "paper", "scissors"]),
  winner = z.enum(["A", "B", "draw"]);
export const object = z.strictObject;
export const action = <K extends string, S extends z.ZodRawShape>(kind: K, shape: S) =>
  object({ kind: z.literal(kind), ...shape });
export const bool = z.boolean();
