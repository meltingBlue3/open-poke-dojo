import { parseArgs } from "node:util";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { playPair } from "./play.js";
import { buildPackage, readPackage, readContentJson } from "@open-poke-dojo/cards";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { inspectSource } from "./source.js";
import { listWishLabEras, eraToFormatInfo } from "./eras.js";
import { sha256 } from "./hash.js";
import { deriveMembership } from "./membership.js";

function authoringInput(input: string) {
  const read = (path: string) => readContentJson(readFileSync(path), "authoring");
  if (!statSync(input).isDirectory()) return read(input);
  const decks = read(join(input, "decks.json"));
  if (
    !decks ||
    typeof decks !== "object" ||
    Array.isArray(decks) ||
    ["cards", "prints", "revisions"].some((k) => Object.hasOwn(decks, k))
  )
    throw Error("decks.json cannot declare prints or revisions; put registry records in cards/");
  const dir = join(input, "cards");
  const prints: unknown[] = [],
    revisions: unknown[] = [];
  const files = readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isFile() && f.name.endsWith(".json"))
    .map((f) => f.name)
    .sort();
  for (const file of files) {
    const shard = read(join(dir, file));
    if (
      !shard ||
      typeof shard !== "object" ||
      Array.isArray(shard) ||
      !("prints" in shard) ||
      !Array.isArray(shard.prints) ||
      !("revisions" in shard) ||
      !Array.isArray(shard.revisions) ||
      Object.keys(shard).length !== 2
    )
      throw Error("Expected prints and revisions in " + file);
    for (const p of shard.prints) prints.push(p);
    for (const r of shard.revisions) revisions.push(r);
  }
  return { ...decks, prints, revisions };
}

function verify(encoded: Uint8Array) {
  const pkg = readPackage(encoded, sha256);
  const blockedPairs: string[] = [];
  for (const format of pkg.formats) {
    const p = pkg.profiles[format]!;
    const audit = auditContentBundle(
      p.content,
      p.catalog,
      pkg.presets.filter((d) => d.format === format),
      p.rules,
    );
    if (!audit.ok) throw Error(format + ": " + audit.errors.join("\n"));
    blockedPairs.push(...audit.blockedPairs);
  }
  return { pkg, blockedPairs };
}
function encodeDerived(derived: ReturnType<typeof deriveMembership>) {
  for (const f of derived.body.formats)
    if (!f.playablePrintIds.length)
      throw Error("EMPTY_PLAYABLE_PROFILE: " + f.id + "; inspect card-content membership");
  return buildPackage(derived.body, sha256);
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
      format: string,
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

  if (operation === "membership") {
    allow("input", "prints", "format");
    const ids = values.prints?.split(",").map((v) => (/^[1-9]\d*$/u.test(v) ? Number(v) : NaN));
    if (ids && (new Set(ids).size !== ids.length || ids.some((id) => !Number.isSafeInteger(id))))
      throw Error("Expected unique positive --prints");
    const derived = deriveMembership(authoringInput(required("input")), {
      ...(values.format !== undefined ? { format: required("format") } : {}),
      ...(ids ? { printIds: new Set(ids) } : {}),
    });
    // A trace is useful even when no profile can be emitted. Do not represent
    // the eligibility/readiness intersection as a verified package in that case.
    try {
      const { pkg, blockedPairs } = verify(encodeDerived(derived));
      return {
        schemaVersion: 1,
        packageStatus: "verified",
        packageSha256: pkg.sha256,
        blockedPairs,
        ...derived.report,
      };
    } catch (error) {
      return {
        schemaVersion: 1,
        packageStatus: "blocked",
        packageError: error instanceof Error ? error.message : "Invalid package",
        ...derived.report,
      };
    }
  }
  if (operation === "build") allow("input", "out");
  else if (operation === "check") allow("input");
  else if (operation === "play") allow("input", "a", "b", "seed");
  else throw Error("Expected build, membership, check, play, inspect-source or list-eras");
  const input = required("input");
  const derived =
    operation === "build" ? deriveMembership(authoringInput(input), false) : undefined;
  const encoded = derived ? encodeDerived(derived) : readFileSync(input);
  const { pkg, blockedPairs } = verify(encoded);
  const identity = { version: pkg.version, sha256: pkg.sha256 };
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
    ...(blockedPairs.length ? { blockedPairs } : {}),
  };
}
try {
  console.log(JSON.stringify(run()));
} catch (error) {
  console.error(error instanceof Error ? error.message : "Invalid input");
  process.exitCode = 1;
}
