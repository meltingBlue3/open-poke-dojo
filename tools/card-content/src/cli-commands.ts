import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type { CliArgs } from "./cli-args.js";
import { authoringInput } from "./authoring.js";
import { checkLock, refreshLock } from "./authoring-lock.js";
import { playPair } from "./play.js";
import { auditIndexedBody } from "./indexed-audit.js";
import { buildIndexedPackage } from "./indexed-build.js";
import { buildPackage, readPackage } from "@open-poke-dojo/cards";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { inspectSource } from "./source.js";
import { listWishLabEras, eraToFormatInfo } from "./eras.js";
import { sha256 } from "./hash.js";
import { deriveMembership } from "./membership.js";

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
function playableBody(derived: ReturnType<typeof deriveMembership>) {
  for (const f of derived.body.formats)
    if (!f.playablePrintIds.length)
      throw Error("EMPTY_PLAYABLE_PROFILE: " + f.id + "; inspect card-content membership");
  return derived.body;
}

const locators = ["store", "confirmed-batch", "manifest-sha256"] as const;
function pin({ required }: CliArgs) {
  return {
    kind: "confirmed" as const,
    store: required("store"),
    confirmedBatchId: required("confirmed-batch"),
    expectedManifestSha256: required("manifest-sha256"),
  };
}

function listEras({ allow, required, values }: CliArgs) {
  allow("source", "era");
  const eras = listWishLabEras(required("source"));
  const filter = values.era?.trim();
  const matched = filter
    ? eras.filter((e) => e.identifier === filter || e.commodityCodes.includes(filter))
    : eras;
  if (filter && !matched.length) throw Error("Unknown era: " + filter);
  return {
    schemaVersion: 1,
    operation: "list-eras",
    count: matched.length,
    eras: matched.map((era) => ({ ...era, suggestedFormat: eraToFormatInfo(era) })),
  };
}
function inspect(args: CliArgs) {
  const { allow, required } = args;
  allow(...locators, "prints");
  const ids = required("prints")
    .split(",")
    .map((n) => (/^[1-9]\d*$/u.test(n) ? Number(n) : NaN));
  return { schemaVersion: 1, operation: "inspect-source", ...inspectSource(pin(args), ids) };
}
function membership({ allow, required, values }: CliArgs) {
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
    const { sha256: packageSha256, blockedPairs } = auditIndexedBody(playableBody(derived));
    checkLock(required("input"), derived.lock);
    return {
      schemaVersion: 1,
      packageStatus: "verified",
      packageSha256,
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

function writeArtifact(out: string, encoded: Uint8Array) {
  mkdirSync(dirname(out), { recursive: true });
  try {
    writeFileSync(out, encoded, { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    if (!readFileSync(out).equals(encoded))
      throw Error("Output already exists with different bytes. Use a new version and path.");
  }
}

function authoring(
  operation: "build" | "check-source" | "refresh-lock" | "build-indexed",
  { allow, required, values }: CliArgs,
) {
  if (operation === "build" || operation === "build-indexed") allow("input", "out");
  else allow("input");
  const input = required("input");
  const derived = deriveMembership(authoringInput(input), false);
  if (operation !== "refresh-lock") checkLock(input, derived.lock);
  const body = playableBody(derived);
  if (operation === "build-indexed") {
    const out = required("out");
    mkdirSync(dirname(out), { recursive: true });
    return buildIndexedPackage(body, out);
  }
  if (operation === "build") {
    const encoded = buildPackage(body, sha256);
    const { pkg, blockedPairs } = verify(encoded);
    const useDefault = values.out === undefined;
    const out = useDefault ? join("artifacts", "packages", pkg.version + ".json") : required("out");
    writeArtifact(out, encoded);
    return {
      version: pkg.version,
      sha256: pkg.sha256,
      ...(blockedPairs.length ? { blockedPairs } : {}),
      ...(useDefault ? { out } : {}),
    };
  }
  // Re-run the semantic admission and offline rule audit without requiring
  // one v2 JSON envelope or retaining catalogs for all formats at once.
  const { version, sha256: digest, blockedPairs } = auditIndexedBody(body);
  if (operation === "refresh-lock")
    return { version, sha256: digest, lock: refreshLock(input, derived.lock) };
  return { version, sha256: digest, ...(blockedPairs.length ? { blockedPairs } : {}) };
}

function existing(operation: "check" | "play", { allow, required, values }: CliArgs) {
  if (operation === "check") allow("input");
  else allow("input", "a", "b", "seed");
  const { pkg, blockedPairs } = verify(readFileSync(required("input")));
  const identity = { version: pkg.version, sha256: pkg.sha256 };
  if (operation === "check")
    return { ...identity, ...(blockedPairs.length ? { blockedPairs } : {}) };
  const seed = values.seed ?? "42";
  if (!/^(0|[1-9]\d*)$/u.test(seed) || Number(seed) > 0xffff_ffff)
    throw Error("Expected --seed in 0..4294967295");
  return { ...identity, ...playPair(pkg, Number(seed), values.a, values.b) };
}

export function run(operation: string | undefined, args: CliArgs) {
  switch (operation) {
    case "list-eras":
      return listEras(args);
    case "inspect-source":
      return inspect(args);
    case "membership":
      return membership(args);
    case "build":
    case "build-indexed":
    case "check-source":
    case "refresh-lock":
      return authoring(operation, args);
    case "play":
    case "check":
      return existing(operation, args);
    default:
      throw Error(
        "Expected build, build-indexed, check-source, refresh-lock, membership, check, play, inspect-source or list-eras",
      );
  }
}
