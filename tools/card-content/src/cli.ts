import { parseArgs } from "node:util";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { playPair } from "./play.js";
import { buildPackage, readPackage, readContentJson, packageRules } from "@open-poke-dojo/cards";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { inspectSource } from "./source.js";
import { listWishLabEras, eraToFormatInfo } from "./eras.js";
import { sha256 } from "./hash.js";

function authoringInput(input: string) {
  const read = (path: string) => readContentJson(readFileSync(path), "authoring");
  if (!statSync(input).isDirectory()) return read(input);
  const decks = read(join(input, "decks.json"));
  if (!decks || typeof decks !== "object" || Array.isArray(decks) || Object.hasOwn(decks, "cards"))
    throw Error("decks.json must contain package metadata and presets only");
  const dir = join(input, "cards");
  const cards = readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isFile() && f.name.endsWith(".json"))
    .map((f) => f.name)
    .sort()
    .map((name) => read(join(dir, name)));
  return { ...decks, cards };
}

const [operation, ...args] = process.argv.slice(2);
function run() {
  const string = { type: "string" } as const;
  const { values, tokens } = parseArgs({
    args,
    tokens: true,
    options: {
      input: string,
      out: string,
      source: string,
      era: string,
      store: string,
      "confirmed-batch": string,
      "manifest-sha256": string,
      prints: string,
      a: string,
      b: string,
      seed: string,
    },
  });
  type Key = keyof typeof values;
  function required(k: Key) {
    const value = values[k];
    if (!value?.trim()) throw Error("Missing --" + k);
    return value;
  }
  function allow(...keys: Key[]) {
    if (
      tokens.length !== Object.keys(values).length ||
      Object.keys(values).some((k) => !keys.includes(k as Key))
    )
      throw Error("Duplicate or unexpected option");
  }
  const locators = ["store", "confirmed-batch", "manifest-sha256"] as const;
  function pin() {
    return {
      kind: "confirmed" as const,
      store: required("store"),
      confirmedBatchId: required("confirmed-batch"),
      expectedManifestSha256: required("manifest-sha256"),
    };
  }
  if (operation === "list-eras") {
    allow("source", "era");
    const eras = listWishLabEras(required("source"));
    const filter = values.era?.trim();
    const matched = filter
      ? eras.filter((e) => e.identifier === filter || e.commodityCodes.includes(filter))
      : eras;
    if (filter && !matched.length) throw Error("Unknown era: " + filter);
    return {
      schemaVersion: 1,
      operation,
      count: matched.length,
      eras: matched.map((era) => ({ ...era, suggestedFormat: eraToFormatInfo(era) })),
    };
  }
  if (operation === "inspect-source") {
    allow(...locators, "prints");
    const ids = required("prints")
      .split(",")
      .map((n) => (/^[1-9]\d*$/u.test(n) ? Number(n) : NaN));
    return { schemaVersion: 1, operation, ...inspectSource(pin(), ids) };
  }

  if (operation === "build") allow("input", "out");
  else if (operation === "check") allow("input");
  else if (operation === "play") allow("input", "a", "b", "seed");
  else throw Error("Expected build, check, play, inspect-source or list-eras");
  const input = required("input");
  const encoded =
    operation === "build" ? buildPackage(authoringInput(input), sha256) : readFileSync(input);
  const pkg = readPackage(encoded, sha256);
  const audit = auditContentBundle(pkg.content, pkg.catalog, pkg.presets, packageRules);
  if (!audit.ok) throw Error(audit.errors.join("\n"));
  const identity = { version: pkg.content.version, sha256: pkg.sha256 };
  if (operation === "play") {
    const seed = values.seed ?? "42";
    if (!/^(0|[1-9]\d*)$/u.test(seed) || Number(seed) > 0xffff_ffff)
      throw Error("Expected --seed in 0..4294967295");
    return { ...identity, ...playPair(pkg, Number(seed), values.a, values.b) };
  }
  if (operation === "build") {
    const out = required("out");
    try {
      writeFileSync(out, encoded, { flag: "wx" });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      if (!readFileSync(out).equals(encoded))
        throw Error("Output already exists with different bytes. Use a new version and path.");
    }
  }
  return {
    ...identity,
    ...(audit.blockedPairs.length ? { blockedPairs: audit.blockedPairs } : {}),
  };
}
try {
  console.log(JSON.stringify(run()));
} catch (error) {
  console.error(error instanceof Error ? error.message : "Invalid input");
  process.exitCode = 1;
}
