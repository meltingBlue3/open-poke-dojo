import { closeSync, fstatSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { contentLimits, packageBodySchema, readContentJson } from "@open-poke-dojo/cards";
import { z } from "zod";
/** Cap allocation before reading a shard (or generated lock). Reject
 * unexpected file types, truncation and growth during the bounded read. */
export function readBoundedFile(path: string, maxBytes: number): Buffer {
  if (!statSync(path).isFile()) throw Error("INVALID_CONTENT: regular file required");
  const fd = openSync(path, "r");
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw Error("INVALID_CONTENT: regular file required");
    if (stat.size > maxBytes) throw Error("RESOURCE_LIMIT");
    const bytes = Buffer.allocUnsafe(stat.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const n = readSync(fd, bytes, length, bytes.length - length, null);
      if (!n) break;
      length += n;
    }
    if (length !== stat.size) throw Error("INVALID_CONTENT: file changed during read");
    return bytes.subarray(0, length);
  } finally {
    closeSync(fd);
  }
}

export const read = (path: string) =>
  readContentJson(readBoundedFile(path, contentLimits.bytes), "authoring");
export const lockPath = (input: string) =>
  statSync(input).isDirectory() ? join(input, "authoring.lock.json") : input + ".lock.json";
const release = packageBodySchema.pick({ version: true });
const card = z.strictObject({ prints: z.unknown().array(), revisions: z.unknown().array() });
export function authoringInput(input: string) {
  if (!statSync(input).isDirectory()) return read(input);
  const part = (...path: string[]) => read(join(input, ...path));
  const shards = (dir: string) =>
    readdirSync(join(input, dir), { withFileTypes: true })
      .filter((f) => f.isFile() && f.name.endsWith(".json"))
      .map((f) => f.name)
      .sort()
      .map((name) => part(dir, name));
  const registry = shards("cards").map((x) => card.parse(x));
  return {
    ...release.parse(part("release.json")),
    formats: shards("formats"),
    presets: shards("presets"),
    reviewedDefinitions: part("reviewed-definitions.json"),
    eligibility: {
      policies: part("eligibility", "policies.json"),
      facts: part("eligibility", "facts.json"),
    },
    prints: registry.flatMap((c) => c.prints),
    revisions: registry.flatMap((c) => c.revisions),
  };
}
