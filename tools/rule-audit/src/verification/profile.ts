import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual as equal } from "node:util";
import {
  canonicalBytes,
  type ParsedCandidate,
  type Plan,
  type Ledger,
  type SourcePrint,
} from "@open-poke-dojo/cards";
import type { AdmissionCatalog, SlotReview } from "@open-poke-dojo/rules";
import { ENGINE_VERSION, type GameplayCardId, type CardDefinitionId } from "@open-poke-dojo/engine";

export const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const archive = {
  "10-verification-examples.md": "278cc9fd680da437ed64585812e6cebbe67898f14ed61540cb5c53639a275f74",
  "12-definition-examples.md": "5ab0137f7cf5047a30119b3b3a620c1b7c7fbc1ce976bf1cbe9438942dc34520",
  "12-source-identity.md": "5a963be87aa0fb2c3a587070a0c7df01dad1b708a810225a2023e90e48ff10c5",
  "data/09-rule-coverage.json": "7044bba6c6b43eac88ab58217231d89223619cf41204148c04445ad0f8a9c7ef",
};
const cases = [
  ["CP19", "insufficient", "none"],
  ["CP20", "resume", "paid-search"],
  ["CP21", "take-none", "paid-search"],
  ["CP21", "take-one", "paid-search"],
  ["CP22", "hidden-pair", "paid-search"],
  ["CP23", "external-check", "none"],
  ["CP24", "six-turns", "none"],
] as const;
export type Branch = (typeof cases)[number][1];
export function resolveCase(c: Plan["cases"][number]): Branch | undefined {
  const entry = cases.find(([id, branch]) => id === c.caseId && branch === c.branch);
  if (!entry) return;
  const [caseId, branch, restorePoint] = entry;
  const match = caseId === "CP24";
  const expected = {
    caseId,
    branch,
    restorePoint,
    scope: "solo_mirror",
    expectedRevision: "spec10.v1",
    expectedRef: "10-verification-examples#" + (match ? "match" : "ball"),
    expectedSha256: archive["10-verification-examples.md"],
    assertions: ["facts", "permissions", "state", "visibility"],
    observers: ["A", "B", "public_replay", "spectator"],
    environment: "isolated",
    randomInput: "test-tape",
    blockedPrints: match ? [1, 209] : [881],
  };
  return equal(expected, c) ? branch : undefined;
}

export interface ConfirmedSource {
  region: string;
  language: string;
  prints: SourcePrint[];
  origin: Ledger["origin"];
  confirmation: Ledger["confirmation"];
}
const reviewed: [number, string, string, string, SlotReview["kind"], string[]][] = [
  [1, "1:B:1", "B01", "provide", "energy", []],
  [209, "209:D:1", "D0033", "bite", "attack", ["damage"]],
  [
    881,
    "881:T:1",
    "T0297.2",
    "search",
    "trainer",
    ["item", "pay_discard_cost", "search_deck", "shuffle_deck", "dispose_in_use"],
  ],
];

// Compare the review independently of compiler-generated checksums. A new
// mapping, wording, scope, engine or expectation needs a new profile.
export function blocker(c: ParsedCandidate, source?: ConfirmedSource) {
  for (const [name, digest] of Object.entries(archive)) {
    try {
      if (
        sha(
          readFileSync(new URL("../../../../docs/specs/battle-rules/" + name, import.meta.url)),
        ) !== digest
      )
        return "archive:" + name;
    } catch {
      return "archive:" + name;
    }
  }
  const {
    ledger: { origin, confirmation, records },
    execution: e,
    plan,
  } = c;
  if (origin.kind === "fixture") {
    if (
      source ||
      origin.examplesSha256 !== archive["12-definition-examples.md"] ||
      origin.matrixSha256 !== archive["data/09-rule-coverage.json"] ||
      origin.catalogNamespace !== "fixture/starter"
    )
      return "source:fixture";
  } else if (
    !source ||
    !equal(source.origin, origin) ||
    !equal(source.confirmation, confirmation) ||
    source.region !== e.scope.region ||
    source.language !== e.scope.language ||
    !equal(
      source.prints,
      records.map((r) => r.source),
    )
  )
    return "source:confirmation";
  if (
    e.scope.rulingsDigest !== archive["12-definition-examples.md"] ||
    e.scope.legalityDigest !== archive["12-source-identity.md"] ||
    e.scope.language !== "zh-CN" ||
    e.scope.region !== "CN" ||
    e.scope.format !== "standard" ||
    !equal(e.scope.modes, ["solo_mirror"]) ||
    e.scope.effectiveFrom !== "2026-12-15T00:00:00.000Z" ||
    e.scope.effectiveUntil !== null ||
    e.scope.rulesetVersion !== "standard-stage3" ||
    e.compatibility.engineVersion !== ENGINE_VERSION
  )
    return "scope:starter";
  if (
    records.length !== reviewed.length ||
    cases.some(
      ([id, branch]) => !plan.cases.some((row) => row.caseId === id && row.branch === branch),
    )
  )
    return "coverage:starter";
  for (const [id, key, member, slot] of reviewed) {
    const r = records.find((r) => r.source.printId === id);
    if (
      !r ||
      r.source.slotKey !== key ||
      r.source.memberId !== member ||
      r.entry.slotId !== "slot." + slot ||
      r.entry.callSiteId !== "native." + slot ||
      r.entry.slotRevision !== "1" ||
      r.entry.definitionRevision !== "1" ||
      r.entry.reviewRef !== "12-definition-examples#" + (id === 881 ? "ball" : "eevee") ||
      r.entry.reviewSha256 !== archive["12-definition-examples.md"]
    )
      return "review:" + id;
  }
  // Includes all semantics, positions, group limits, identities and dependencies.
  // The confirmed variant has different approved punctuation and a distinct namespace.
  if (sha(canonicalBytes(semanticProfile(c))) !== profileDigest) return "profile:starter";
  if (
    origin.kind === "fixture" &&
    origin.fixtureSha256 !== "95e428c03041812112c425fc2a12ed70be9543fc3393d3b880a5aa27ca005c6d"
  )
    return "source:fixture";
  return undefined;
}
function semanticProfile(c: ParsedCandidate) {
  const { catalogNamespace: _namespace, scope: _scope, prints, ...execution } = c.execution;
  return { ...execution, prints: prints.map(({ publicText: _text, ...p }) => p) };
}
const profileDigest = "fe37a16ef85fc8c3170d82c91750d637ff8ad94204c38d188581253f6491696c";

export function catalog(c: ParsedCandidate): AdmissionCatalog {
  const { execution: e } = c;
  const out: AdmissionCatalog = {
    content: { version: c.header.candidateDigest, prints: {}, definitions: {} },
    rules: { ...e.rules, strictCombinationAdmission: true },
    scope: {
      ...e.scope,
      engineVersion: e.compatibility.engineVersion,
      catalogNamespace: e.catalogNamespace,
    },
    limits: Object.fromEntries(e.restrictions.map((x) => [x.restrictionGroupId, x.limit])),
    prints: {},
    permissions: [],
    decisions: {},
    exclusions: [],
  };
  for (const [id, source, , , kind, traits] of reviewed) {
    const p = e.prints.find((p) => p.printId === id)!;
    const d = e.definitions.find((d) => d.definitionId === p.definitionId)!;
    const gameplayId = d.gameplayId as GameplayCardId,
      definitionId = d.definitionId as CardDefinitionId;
    out.content.prints[id] = { printId: id, gameplayId, formats: [e.scope.format] };
    out.content.definitions[gameplayId] = { ...d.rule, gameplayId, definitionId, name: p.name };
    const { facts } = c.ledger.records.find((r) => r.source.printId === id)!.source;
    out.prints[id] = {
      printId: id,
      gameplayId,
      definitionId,
      revision: d.definitionRevision,
      groups: [p.restrictionGroupId],
      required: [source],
      attackSources: facts.kind === "basic_attack" ? { [source]: { codes: [...facts.cost] } } : {},
      slots: [
        { source, slotId: d.slotId, revision: d.slotRevision, kind, traits, status: "verified" },
      ],
    };
  }
  return out;
}
