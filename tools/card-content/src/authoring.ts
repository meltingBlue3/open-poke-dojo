import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { contentLimits, packageBodySchema, readContentJson } from "@open-poke-dojo/cards";
import { z } from "zod";
import { expandAuthoringBundle } from "./authoring-expand.js";
export const read = (path: string) => readContentJson(readFileSync(path), "authoring");
export const lockPath = (input: string) =>
  statSync(input).isDirectory() ? join(input, "authoring.lock.json") : input + ".lock.json";
const release = packageBodySchema.pick({ version: true });
const card = z.strictObject({ prints: z.unknown().array(), revisions: z.unknown().array() });
const sourceRegistry = z.record(
  z.string().min(1),
  z.strictObject({
    uri: z.string().url(),
    revision: z.string().min(1),
    locator: z.string().min(1).optional(),
  }),
);
function readFacts(input: string): unknown[] {
  const single = join(input, "eligibility", "facts.json");
  const dir = join(input, "eligibility", "facts");
  if (!existsSync(dir)) return z.array(z.unknown()).parse(read(single));
  if (existsSync(single)) throw Error("AMBIGUOUS_FACTS: use facts.json or facts/");
  const files = readdirSync(dir).sort();
  const product = z.object({ facts: z.object({ product: z.string() }) });
  const decoder = new TextDecoder("utf-8", { fatal: true });
  return files.flatMap((file) => {
    const path = join(dir, file);
    if (!file.endsWith(".ndjson") || !statSync(path).isFile())
      throw Error("INVALID_FACT_FILE: " + file);
    const bytes = readFileSync(path);
    if (bytes.length > contentLimits.bytes) throw Error("RESOURCE_LIMIT");
    const lines = decoder.decode(bytes).split(/\r?\n/u);
    if (lines.at(-1) === "") lines.pop();
    return lines.map((line, i) => {
      const row = readContentJson(Buffer.from(line), "authoring");
      if (product.parse(row).facts.product + ".ndjson" !== file)
        throw Error(`FACT_PRODUCT: ${file}:${i + 1}`);
      return row;
    });
  });
}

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
  const sourcesFile = join(input, "eligibility", "sources.json");
  const sources = existsSync(sourcesFile) ? sourceRegistry.parse(read(sourcesFile)) : {};
  const expanded = expandAuthoringBundle(
    {
      prints: registry.flatMap((c) => c.prints),
      formats: shards("formats"),
      eligibility: {
        policies: part("eligibility", "policies.json") as unknown[],
        facts: readFacts(input),
      },
    },
    sources,
  );
  return {
    ...release.parse(part("release.json")),
    formats: expanded.formats,
    presets: shards("presets"),
    reviewedDefinitions: part("reviewed-definitions.json"),
    eligibility: expanded.eligibility,
    prints: expanded.prints,
    revisions: registry.flatMap((c) => c.revisions),
  };
}
