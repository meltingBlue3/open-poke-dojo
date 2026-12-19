import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { canonicalBytes, parseCandidate } from "@open-poke-dojo/cards";
import { freezeCandidate, sha256 } from "../src/index.js";

function inputs() {
  const load = (name: string) => readFileSync(new URL("../examples/" + name, import.meta.url));
  return {
    authoring: load("authoring.json"),
    source: { kind: "fixture" as const, bytes: load("source.json") },
  };
}
test("CP13 the shipped example matches the archived source, reviews, independent expectations and golden digest", () => {
  const archived = (name: string) =>
    readFileSync(new URL("../../../docs/specs/battle-rules/" + name, import.meta.url));
  const { candidate, ledger, plan } = parseCandidate(freezeCandidate(inputs()), sha256);
  const reviewed = archived("12-definition-examples.md");
  const expected = archived("10-verification-examples.md");
  expect(ledger.origin).toMatchObject({
    kind: "fixture",
    matrixSha256: sha256(archived("data/09-rule-coverage.json")),
    examplesSha256: sha256(reviewed),
  });
  expect(candidate.body.scope.rulingsDigest).toBe(sha256(reviewed));
  expect(candidate.body.scope.legalityDigest).toBe(sha256(archived("12-source-identity.md")));
  for (const { entry } of ledger.records) {
    expect(entry.reviewSha256).toBe(sha256(reviewed));
    expect(entry.reviewRef).toMatch(/^12-definition-examples#(eevee|ball)$/u);
    expect(reviewed.toString()).toContain('<a id="' + entry.reviewRef.split("#")[1] + '"></a>');
  }
  for (const c of plan.cases) {
    expect(c.expectedSha256).toBe(sha256(expected));
    expect(c.expectedRef).toBe(
      "10-verification-examples#" + (c.caseId === "CP24" ? "match" : "ball"),
    );
    expect(expected.toString()).toContain('<a id="' + c.expectedRef.split("#")[1] + '"></a>');
  }
  expect(candidate.candidateDigest).toBe(
    "2392db53a176f8ed019da6a421a5763e144bb5f9081497c112cd0f51c4fda25f",
  );
});

test("CP05 preserves 881:T:1 to T0297.2 and freezes only reproducible, validation-only execution", () => {
  const files = freezeCandidate(inputs());
  const c = parseCandidate(files, sha256);
  expect(c.header.purpose).toBe("validation_only");
  expect(c.ledger.records.map((r) => r.source.printId)).toEqual([1, 209, 881]);
  const ball = c.ledger.records[2]!;
  expect(ball.source).toMatchObject({
    slotKey: "881:T:1",
    memberId: "T0297.2",
    originalOrder: 1,
    sourceFieldPath: "detail.ruleText",
  });
  const result = c.execution.definitions.find((d) => d.definitionId === ball.entry.definitionId)!;
  expect(result.positions.map((p) => p.stepId)).toEqual([
    "declare",
    "pay",
    "search",
    "shuffle",
    "finish",
  ]);
  expect(result.rule).toMatchObject({
    category: "trainer",
    requires: "deck",
    effect: [
      { kind: "pay_discard_cost", count: 2 },
      { kind: "search_deck", filter: "pokemon", max: 1, reveal: true },
      { kind: "shuffle_deck" },
      { kind: "dispose_in_use" },
    ],
  });
  expect(Object.isFrozen(result.rule)).toBe(true);
  expect(JSON.stringify(c.execution)).not.toMatch(
    /T0297|rawText|reviewer|fixtureSha256|scripted-tape/,
  );
});

const encode = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
test("CP03/05/07 reject a relabeled fixture, wrong member, missing slot, scope or unresolved dependency", () => {
  const { authoring, source } = inputs();
  const item = JSON.parse(authoring.toString());
  for (const [memberId, slotKey] of [
    ["T0297", "881:T:1"],
    ["T0297.1", "881:T:1"],
    ["T0297.2", "881:V:1"],
  ]) {
    const copy = structuredClone(item);
    Object.assign(copy.entries[2], { memberId, slotKey });
    expect(() => freezeCandidate({ authoring: encode(copy), source })).toThrow(
      /881:T:1 expected T0297.2/,
    );
  }
  for (const change of [
    { ...item, identity: { ...item.identity, purpose: "formal" } },
    { ...item, scope: { ...item.scope, effectiveUntil: item.scope.effectiveFrom } },
    { ...item, entries: item.entries.slice(0, 2) },
    { ...item, entries: [item.entries[0], item.entries[0], item.entries[2]] },
    {
      ...item,
      plan: {
        ...item.plan,
        cases: item.plan.cases.filter((c: { caseId: string }) => c.caseId !== "CP24"),
      },
    },
    { ...item, entries: item.entries.map((e: object) => ({ ...e, gameplayId: "same" })) },
    { ...item, entries: item.entries.map((e: object) => ({ ...e, slotId: "same" })) },
    { ...item, plan: { ...item.plan, cases: [...item.plan.cases, item.plan.cases[0]] } },
    { ...item, identity: { ...item.identity, predecessorRevision: "other" } },
    { ...item, identity: { ...item.identity, approved: true } },
  ]) {
    expect(() => freezeCandidate({ authoring: encode(change), source })).toThrow();
  }
});
test("CP12/14/15 strict paths and bytes disallow unknown operations, misplaced costs and self-approval", () => {
  const files = freezeCandidate(inputs());
  const read = (key: keyof typeof files) => JSON.parse(new TextDecoder().decode(files[key]));
  const candidate = read("candidate.json");
  const content = read("execution/content.json");
  const actions = content.definitions.find(
    (d: { definitionId: string }) => d.definitionId === "def.ball",
  ).rule.effect;
  function rejected(key: keyof typeof files, data: unknown) {
    expect(() => parseCandidate({ ...files, [key]: canonicalBytes(data) }, sha256)).toThrow();
  }
  for (const key of ["candidateDigest", "approved", "decidedAt", "result"]) {
    rejected("candidate.json", { ...candidate, body: { ...candidate.body, [key]: true } });
  }
  const action = actions[1];
  for (const value of [
    { ...action, reveal: false },
    { ...action, privateTo: "both" },
    { kind: "code" },
    { ...action, filter: "trainer" },
  ]) {
    actions[1] = value;
    rejected("execution/content.json", content);
  }
  actions[1] = action;
  actions.reverse();
  rejected("execution/content.json", content);
  rejected("candidate.json", { ...candidate, candidateDigest: "0".repeat(64) });
  const plan = read("execution/plan.json");
  plan.cases[0].expectedRef = "other";
  rejected("execution/plan.json", plan);
  const ledger = read("ledger/index.json");
  ledger.records[0].entry.author = "altered";
  rejected("ledger/index.json", ledger);
  expect(() =>
    parseCandidate(
      { ...files, "../candidate.json": files["candidate.json"] } as typeof files,
      sha256,
    ),
  ).toThrow();
});

test.each(["T0297", "T0297.1", "T0297.5", "replace-public-text", "replace-both"])(
  "CP05/06 a coordinated edit and fresh local hashes do not change the reviewed search (%s)",
  (mutation) => {
    const data = inputs();
    const req = JSON.parse(data.authoring.toString());
    const fixture = JSON.parse(data.source.bytes.toString());
    const entry = req.entries[2],
      source = fixture.prints[2];
    if (mutation.startsWith("T")) source.memberId = entry.memberId = mutation;
    else {
      source.facts.text = "抽取3张。";
      if (mutation === "replace-both") source.rawText = source.facts.text;
    }
    entry.sourceRecordSha256 = sha256(canonicalBytes(source));
    expect(() =>
      freezeCandidate({
        authoring: encode(req),
        source: { kind: "fixture", bytes: encode(fixture) },
      }),
    ).toThrow(/881:T:1.*T0297.2/);
  },
);
test("CP17 a single missing branch cannot be covered by a sibling with the same case ID", () => {
  const { authoring, source } = inputs();
  const input = JSON.parse(authoring.toString());
  input.plan.cases = input.plan.cases.filter((c: { branch: string }) => c.branch !== "take-none");
  expect(() => freezeCandidate({ authoring: encode(input), source })).toThrow(/CP21.*take-none/);
});
