import { sha256 } from "./hash.js";
import { confirmedRecords, type SourcePin } from "./source.js";
import {
  AuthoringSchema,
  FixtureSchema,
  LedgerSchema,
  canonicalBytes,
  caseKey,
  compareId,
  deriveExecution,
  describeCandidate,
  parseCandidate,
  readContentJson,
  type Authoring,
  type CandidateFiles,
  type Ledger,
  type SourcePrint,
} from "@open-poke-dojo/cards";

export { sha256 };
export { inspectSource, type SourcePin } from "./source.js";

type Fixture = { kind: "fixture"; bytes: Uint8Array };

function fixtureLedger(input: Authoring, bytes: Uint8Array): Ledger {
  const fixture = FixtureSchema.parse(readContentJson(bytes, "authoring"));
  if (
    input.identity.purpose !== "validation_only" ||
    input.scope.region !== fixture.region ||
    input.scope.language !== fixture.language
  )
    throw Error("Fixture scope or purpose mismatch");
  fixture.prints.sort((a, b) => a.printId - b.printId);
  const { matrixSha256, examplesSha256, catalogNamespace } = fixture;
  const origin = {
    kind: "fixture" as const,
    fixtureSha256: sha256(canonicalBytes(fixture)),
    matrixSha256,
    examplesSha256,
    catalogNamespace,
  };
  return pairEntries(input, fixture.prints, { origin, confirmation: null });
}

function pairEntries(
  input: Authoring,
  prints: SourcePrint[],
  evidence: Pick<Ledger, "origin" | "confirmation">,
): Ledger {
  const index = new Map(prints.map((p) => [p.printId, p]));
  if (index.size !== prints.length || input.entries.length !== prints.length)
    throw Error("Duplicate or missing print");
  const records = input.entries.map((entry) => {
    const source = index.get(entry.printId);
    if (!source) throw Error("No source for " + entry.printId);
    return { source, entry };
  });
  return LedgerSchema.parse({ schemaVersion: "ledger.v1", ...evidence, records });
}

function normalize(bytes: Uint8Array) {
  const input = AuthoringSchema.parse(readContentJson(bytes, "authoring"));
  input.scope.modes.sort();
  input.entries.sort((a, b) => a.printId - b.printId);
  for (const e of input.entries) e.caseIds.sort();
  input.plan.cases.sort((a, b) => compareId(caseKey(a), caseKey(b)));
  for (const c of input.plan.cases) {
    c.observers.sort();
    c.assertions.sort();
    c.blockedPrints.sort((a, b) => a - b);
  }
  return input;
}

function confirmedLedger(input: Authoring, pin: SourcePin) {
  if (input.identity.purpose !== "formal")
    throw Error("Expected formal purpose for a pinned confirmation");
  const { prints, origin, confirmation, region, language } = confirmedRecords(
    pin,
    input.entries.map((e) => e.printId),
  );
  if (input.scope.region !== region || input.scope.language !== language)
    throw Error("Source scope mismatch");
  return pairEntries(input, prints, { origin, confirmation });
}
export function freezeCandidate(request: {
  authoring: Uint8Array;
  source: Fixture | SourcePin;
}): CandidateFiles {
  const input = normalize(request.authoring);
  const ledger =
    request.source.kind === "fixture"
      ? fixtureLedger(input, request.source.bytes)
      : confirmedLedger(input, request.source);
  const { identity, scope, plan } = input;
  const execution = deriveExecution(ledger, scope, plan, sha256);
  const candidate = describeCandidate(identity, ledger, execution, plan, sha256);
  const files = {
    "candidate.json": canonicalBytes(candidate),
    "ledger/index.json": canonicalBytes(ledger),
    "execution/content.json": canonicalBytes(execution),
    "execution/plan.json": canonicalBytes(plan),
  };
  // A failed reverse read never yields a partial candidate.
  parseCandidate(files, sha256);
  return files;
}

export { stageRelease } from "./release/index.js";
export { signRelease } from "./release/request.js";
