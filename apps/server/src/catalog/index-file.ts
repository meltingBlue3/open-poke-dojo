import { isCardPrintId } from "@open-poke-dojo/cards/print-id";
import { createHash } from "node:crypto";
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import type { CatalogPrintSummary } from "@open-poke-dojo/protocol";
import { z } from "zod";

const MAX_BYTES = 32 * 1024 * 1024;
const text = z
  .string()
  .min(1)
  .max(256)
  .refine((v) => v.trim() === v && v.isWellFormed());
const summary = z.strictObject({
  printId: z.string().refine(isCardPrintId),
  name: text,
  category: z.enum(["pokemon", "trainer", "energy", "unknown"]),
  attribute: z.number().int().min(1).max(11).nullable(),
  setCode: text.nullable(),
  collectorNumber: text.nullable(),
  mark: text.nullable(),
});
export interface CatalogIndexInput {
  readonly revision: string;
  readonly prints: readonly CatalogPrintSummary[];
}
export function parseBrowseIndex(bytes: Uint8Array): CatalogIndexInput {
  if (bytes.byteLength > MAX_BYTES) throw Error("BROWSE_INDEX_LIMIT");
  const input: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw Error("INVALID_BROWSE_INDEX");
  const obj = input as Record<string, unknown>;
  if (
    Object.keys(obj).length !== 3 ||
    obj.schemaVersion !== 2 ||
    typeof obj.sourceSnapshotId !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u.test(obj.sourceSnapshotId) ||
    !Array.isArray(obj.prints) ||
    !obj.prints.length ||
    obj.prints.length > 100_000
  )
    throw Error("INVALID_BROWSE_INDEX");
  const prints: CatalogPrintSummary[] = [];
  const seen = new Set<string>();
  for (const value of obj.prints) {
    const row = summary.parse(value);
    if (seen.has(row.printId)) throw Error("DUPLICATE_BROWSE_PRINT");
    seen.add(row.printId);
    prints.push(Object.freeze(row));
  }
  return Object.freeze({
    revision: createHash("sha256").update(bytes).digest("hex"),
    prints: Object.freeze(prints),
  });
}
/** Bound allocation before reading (the optional projection is immutable and deployed offline). */
export function readBrowseIndexBytes(file: string) {
  const fd = openSync(file, "r");
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size <= 0 || st.size > MAX_BYTES) throw Error("BROWSE_INDEX_LIMIT");
    const bytes = Buffer.alloc(st.size);
    for (let pos = 0; pos < bytes.length;) {
      const n = readSync(fd, bytes, pos, bytes.length - pos, pos);
      if (!n) throw Error("TRUNCATED_BROWSE_INDEX");
      pos += n;
    }
    if (fstatSync(fd).size !== bytes.length) throw Error("CHANGED_BROWSE_INDEX");
    return bytes;
  } finally {
    closeSync(fd);
  }
}
