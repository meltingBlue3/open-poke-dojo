import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { packageBodySchema, readContentJson } from "@open-poke-dojo/cards";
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
        facts: part("eligibility", "facts.json") as unknown[],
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
