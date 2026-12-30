import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { readPackage } from "@open-poke-dojo/cards";
import { sha256 } from "../src/hash.js";
import { deriveMembership } from "../src/membership.js";
import { authoringSchema, revisionSchema, type Authoring } from "../src/membership-schema.js";
import { writeApprovedFixture } from "./membership-fixture.js";
import { runContentCli } from "./process.js";

type PackageBody = ReturnType<typeof deriveMembership>["body"];
const root = resolve(import.meta.dirname, "../../..");
const read = (p: string) => JSON.parse(readFileSync(join(root, p), "utf8"));
const evidence = {
  uri: "https://github.com/meltingBlue3/open-poke-dojo/blob/e37e4f4f7b55f80b3de862795747f3044a3f1845/content/source/decks.json",
  revision: "e37e4f4f7b55f80b3de862795747f3044a3f1845",
  locator: "reviewed fixture: GC-001442 GC-001442.v1 as in the verified standard profile",
};
function official(): Authoring {
  const { policy } = read("tools/format-policy/examples/cn-expanded-excerpt.json");
  const { prints, revisions } = read("content/source/cards/GC-001442.json");
  const scope = {
    kind: "source-policy",
    policyId: policy.id,
    revision: policy.revision,
    mode: "tournament",
    asOf: "2026-11-16",
  };
  return authoringSchema.parse({
    reviewedDefinitions: ["GC-001442.v1"],
    version: "formal-policy-fixture",
    formats: [
      {
        id: "expanded",
        name: "开放资格局部验例",
        membership: scope,
        unresolvedCombinations: [],
      },
    ],
    prints,
    revisions,
    presets: [],
    eligibility: {
      policies: [policy],
      facts: [read("tools/card-content/test/fixtures/csv3c-eligibility-fact.json")],
    },
  });
}
const sample = (): Authoring =>
  authoringSchema.parse(read("tools/card-content/examples/starter.json"));
test("actual compiler builds from reviewed CN policy and exact print identity, independent of presets; a same-name sibling remains unknown", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opd-official-"));
  try {
    const x = official();
    await writeApprovedFixture(dir, x, "src.json");
    const r = await runContentCli(dir, "build", "--input", "src.json", "--out", "package.json");
    expect(r.status, r.stderr).toBe(0);
    const wire = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    expect(wire.formats[0].playablePrintIds).toEqual(["cn:13286"]);
    expect(wire.formats[0].effectiveDefinitions).toEqual([
      { gameplayId: "GC-001442", definitionId: "GC-001442.v1" },
    ]);
    const audit = await runContentCli(dir, "membership", "--input", "src.json");
    expect(audit.status, audit.stderr).toBe(0);
    expect(JSON.parse(audit.stdout)).toMatchObject({
      packageStatus: "verified",
      packageSha256: wire.sha256,
    });
    const f = JSON.parse(audit.stdout).formats[0];
    expect(f).toMatchObject({
      membership: { kind: "source-policy", revision: "cn-20261116-day1-r1", asOf: "2026-11-16" },
      counts: { eligible: 1, illegal: 0, selected: 1 },
    });
    expect(f.decisions).toContainEqual(
      expect.objectContaining({
        printId: "cn:13286",
        selectedForBuild: true,
        physicalEligibility: expect.objectContaining({
          verdict: "legal",
          clauseIds: ["known-series"],
        }),
      }),
    );
    expect(f.decisions).toContainEqual(
      expect.objectContaining({
        printId: "cn:13312",
        selectedForBuild: false,
        physicalEligibility: { verdict: "unknown", reason: "no_reviewed_facts" },
        binding: { status: "reviewed", definitionId: "GC-001442.v1" },
      }),
    );
    x.reviewedDefinitions = [];
    writeFileSync(join(dir, "src.json"), JSON.stringify(x));
    expect(
      deriveMembership(x).report.formats[0]!.decisions.find((d) => d.printId === "cn:13286"),
    ).toMatchObject({
      physicalEligibility: { verdict: "legal" },
      binding: { status: "not_reviewed" },
      selectedForBuild: false,
    });
    const empty = await runContentCli(dir, "build", "--input", "src.json", "--out", "empty.json");
    expect(empty.stderr).toMatch(/STALE_AUTHORING_LOCK|EMPTY_PLAYABLE_PROFILE/);
    const blocked = await runContentCli(dir, "membership", "--input", "src.json");
    expect(JSON.parse(blocked.stdout)).toMatchObject({
      packageStatus: "blocked",
      packageError: expect.stringMatching(/EMPTY_PLAYABLE_PROFILE|STALE_AUTHORING_LOCK/),
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("per-format generated lock tracks relevant facts, policy, behavior and rules without hand pins", () => {
  const original = deriveMembership(official()).lock;
  for (const change of [
    (x: Authoring) => {
      x.eligibility.policies[0]!.rules = [];
    },
    (x: Authoring) => {
      x.eligibility.facts[0]!.facts.name = "其他";
    },
    (x: Authoring) => {
      x.revisions[0]!.definition.name = "edited";
    },
    (x: Authoring) => {
      x.formats[0]!.firstTurn = { attack: true, supporter: false };
    },
  ]) {
    const x = official();
    change(x);
    expect(deriveMembership(x).lock).not.toEqual(original);
  }
  const bad = official();
  bad.eligibility.facts[0]!.printId = "cn:13312";
  expect(() => deriveMembership(bad)).toThrow(/FACT_PRINT_IDENTITY_MISMATCH/);
  const dup = official();
  dup.eligibility.facts.push(structuredClone(dup.eligibility.facts[0]!));
  expect(() => deriveMembership(dup)).toThrow(/DUPLICATE_FACT_PRINT/);
  const unused = official();
  const unrelated = structuredClone(unused.eligibility.facts[0]!);
  unrelated.printId = "cn:13312";
  unrelated.facts.key = "other-policy:example";
  unrelated.facts.number = unused.prints.find((p) => p.printId === "cn:13312")!.collectorNumber!;
  unrelated.facts.region = "other-region";
  unused.eligibility.facts.push(unrelated);
  unused.eligibility.policies.push({
    ...structuredClone(unused.eligibility.policies[0]!),
    id: "unreferenced",
  });
  expect(deriveMembership(unused).lock).toEqual(original);
});
test("a ban or an out-of-window policy prevents admission despite reviewed definitions", () => {
  const x = official();
  const rule = x.eligibility.policies[0]!.rules[0]!;
  x.eligibility.policies[0]!.rules.push({
    ...rule,
    id: "synthetic-ban",
    kind: "ban",
    where: { name: "奇树" },
  });
  expect(
    deriveMembership(x).report.formats[0]!.decisions.find((d) => d.printId === "cn:13286"),
  ).toMatchObject({
    physicalEligibility: { verdict: "illegal", reason: "banned" },
    selectedForBuild: false,
  });
  x.formats[0]!.membership.asOf = "2026-11-17";
  expect(
    deriveMembership(x).report.formats[0]!.decisions.find((d) => d.printId === "cn:13286"),
  ).toMatchObject({
    physicalEligibility: { verdict: "unknown", reason: "outside_reviewed_dates" },
    selectedForBuild: false,
  });
});
test("unresolved crosswalk cannot select an incomplete or ambiguous print, even with a reviewed rule", () => {
  const x = official();
  delete x.eligibility.facts[0]!.facts.product;
  expect(
    deriveMembership(x).report.formats[0]!.decisions.find((d) => d.printId === "cn:13286"),
  ).toMatchObject({
    physicalEligibility: { reason: "incomplete_print_identity", verdict: "unknown" },
    selectedForBuild: false,
  });
  const y = official();
  y.prints.push({ ...y.prints.find((p) => p.printId === "cn:13286")!, printId: "cn:99999" });
  expect(
    deriveMembership(y).report.formats[0]!.decisions.find((d) => d.printId === "cn:13286"),
  ).toMatchObject({
    physicalEligibility: { reason: "ambiguous_print_identity", verdict: "unknown" },
    selectedForBuild: false,
  });
});
function reviewedTwins() {
  const x = official();
  const original = x.eligibility.facts[0]!;
  const print = x.prints.find((p) => p.printId === original.printId)!;
  original.facts.evidence.push({
    uri: "urn:opd:confirmed-source:test",
    revision: "1",
    locator: "print:" + print.printId.slice(3),
  });
  const twin = structuredClone(original);
  twin.printId = "cn:99999";
  twin.facts.key = "fixture:twin";
  twin.facts.evidence.at(-1)!.locator = "print:99999";
  x.eligibility.facts.push(twin);
  x.prints.push({ ...print, printId: twin.printId });
  return x;
}
const twinDecisions = (x: Authoring) =>
  deriveMembership(x).report.formats[0]!.decisions.filter((d) =>
    ["cn:13286", "cn:99999"].includes(d.printId),
  );
test("equivalent reviewed facts admit both registered prints, without transferring an exact-key rule or combining keys", () => {
  const x = reviewedTwins();
  expect(twinDecisions(x).map((d) => [d.printId, d.selectedForBuild])).toEqual([
    ["cn:13286", true],
    ["cn:99999", true],
  ]);
  x.eligibility.policies[0]!.rules.push({
    kind: "ban",
    id: "one-key-only",
    where: { key: "fixture:twin" },
    evidence,
  });
  expect(twinDecisions(x).map((d) => [d.printId, d.selectedForBuild])).toEqual([
    ["cn:13286", true],
    ["cn:99999", false],
  ]);
});
test.each([
  "gameplay",
  "mark",
  "abilities",
  "attacks",
  "release",
  "revision",
  "non-row evidence",
  "foreign locator",
  "missing partner",
  "unreviewed third",
])("duplicate group remains wholly unknown for %s", (kind) => {
  const x = reviewedTwins();
  const twin = x.eligibility.facts.at(-1)!;
  switch (kind) {
    case "gameplay":
      twin.gameplayId = "other-gameplay";
      x.prints.at(-1)!.gameplayId = twin.gameplayId;
      break;
    case "mark":
      twin.facts.mark = "F";
      break;
    case "abilities":
      twin.facts.abilities = { observed: ["other"], complete: false };
      break;
    case "attacks":
      twin.facts.attacks = { observed: ["other"], complete: false };
      break;
    case "release":
      twin.facts.release!.date = "2025-06-28";
      break;
    case "revision":
      twin.facts.revision += "-new";
      break;
    case "non-row evidence":
      twin.facts.evidence[0]!.locator += " changed";
      break;
    case "foreign locator":
      twin.facts.evidence.at(-1)!.locator = "print:7";
      break;
    case "missing partner":
      x.eligibility.facts.pop();
      break;
    case "unreviewed third":
      x.prints.push({ ...x.prints.at(-1)!, printId: "cn:100000" });
      break;
  }
  const decisions = twinDecisions(x);
  expect(decisions).toHaveLength(2);
  for (const d of decisions)
    expect(d).toMatchObject({
      physicalEligibility: { verdict: "unknown", reason: "ambiguous_print_identity" },
      selectedForBuild: false,
    });
});
test("a policy reprint witness cannot attest the behavior of an unrelated gameplay identity", () => {
  const x = official();
  const orig = x.eligibility.facts[0]!;
  const witness = { ...structuredClone(orig), printId: "cn:99999", gameplayId: "unrelated" };
  witness.facts.key = "fixture:unrelated";
  witness.facts.number = "fixture-2";
  x.prints.push({
    printId: witness.printId,
    gameplayId: witness.gameplayId,
    setCode: witness.facts.product!,
    collectorNumber: witness.facts.number,
  });
  x.eligibility.facts.push(witness);
  x.eligibility.policies[0]!.practiceReprints.push({
    id: "wrong-witness",
    print: { key: orig.facts.key, revision: orig.facts.revision },
    witness: { key: witness.facts.key, revision: witness.facts.revision },
    evidence,
  });
  expect(() => deriveMembership(x)).toThrow(/REPRINT_GAMEPLAY_MISMATCH/);
});
test("practice roster admits only reviewed identity, count and order; new presets never grant membership", () => {
  const x = sample();
  const first = x.presets[0]!;
  const newPrint = { ...x.prints[0]!, printId: "cn:999" };
  x.prints.push(newPrint);
  x.presets.push({
    ...structuredClone(first),
    id: "unreviewed",
    cards: [{ printId: "cn:999", count: 60 }],
  });
  const r = deriveMembership(x);
  expect(r.body.formats[0]!.playablePrintIds).not.toContain("cn:999");
  expect(r.report.formats[0]!.decisions.find((d) => d.printId === "cn:999")).toMatchObject({
    physicalEligibility: { verdict: "unknown" },
    admission: { verdict: "not_reviewed" },
    selectedForBuild: false,
  });
  first.cards.reverse();
  expect(deriveMembership(x).lock.rosters).not.toEqual(r.lock.rosters);
  const fork = sample();
  fork.formats[0]!.toolsAreItems = true;
  expect(deriveMembership(fork).lock).not.toEqual(deriveMembership(sample()).lock);
  const isolated = sample();
  isolated.formats[0]!.unresolvedCombinations = [["B01"]];
  expect(deriveMembership(isolated).lock).not.toEqual(deriveMembership(sample()).lock);
  const turn = sample();
  turn.formats[0]!.firstTurn = { attack: true, supporter: true };
  expect(deriveMembership(turn).lock).not.toEqual(deriveMembership(sample()).lock);
  const mixed = sample();
  Object.assign(mixed.formats[0]!, { playablePrintIds: ["cn:999"] });
  expect(() => deriveMembership(mixed)).toThrow(/playablePrintIds/);
});
test("production compilation aligns eras with WishLab timeline and preserves all historical cohorts", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opd-practice-"));
  try {
    const input = join(root, "content/source");
    const r = await runContentCli(dir, "build", "--input", input, "--out", "pkg.json");
    expect(r.status, r.stderr).toBe(0);
    const frozen = readFileSync(join(root, "content/packages/cn-multi-7.3-d.json"));
    const loadedFrozen = readPackage(frozen, sha256);
    const currentBytes = readFileSync(join(dir, "pkg.json"));
    const current = JSON.parse(currentBytes.toString("utf8")) as PackageBody;
    const loadedCurrent = readPackage(currentBytes, sha256);

    const alignedHistoricMap: ReadonlyArray<readonly [string, string, boolean]> = [
      ["era-csv3c", "era-csv3c", false],
      ["era-lugia-mew", "era-cs6ac-cs6bc", false],
      ["era-tag-team-cde", "era-cs4ac-cs4bc", true],
      ["era-blacephalon-adpz-abcd", "era-cs2.5c", true],
    ];
    for (const [oldId, newId, exactPool] of alignedHistoricMap) {
      const oldProfile = loadedFrozen.profiles[oldId]!;
      const newProfile = loadedCurrent.profiles[newId]!;
      if (exactPool) {
        expect(Object.keys(newProfile.content.prints)).toEqual(
          Object.keys(oldProfile.content.prints),
        );
        expect(Object.keys(newProfile.content.definitions)).toHaveLength(
          Object.keys(oldProfile.content.definitions).length,
        );
      }
      // Align historical and live definitions through the same immutable print, not an alias table.
      for (const [printId, oldPrint] of Object.entries(oldProfile.content.prints)) {
        const live = newProfile.content.prints[printId]!;
        expect(live.gameplayId).toMatch(/^GC-\d{6}$/u);
        const before = oldProfile.content.definitions[oldPrint.gameplayId]!;
        const after = newProfile.content.definitions[live.gameplayId];
        const owner = { gameplayId: live.gameplayId, definitionId: live.gameplayId + ".v1" };
        expect(after).toEqual({
          ...before,
          ...owner,
          ...(before.category === "trainer" && before.asPokemon
            ? { asPokemon: { ...before.asPokemon, ...owner } }
            : {}),
        });
      }
      expect(newProfile.rules).toMatchObject({
        firstTurn: oldProfile.rules.firstTurn,
        ...(oldProfile.rules.toolsAreItems ? { toolsAreItems: true } : {}),
      });
    }
    for (const printId of Object.keys(loadedFrozen.profiles.standard!.content.prints)) {
      expect(loadedCurrent.profiles.standard!.content.prints[printId]).toBeDefined();
    }
    const publicFormats = loadedCurrent.formats.filter(
      (id) => loadedCurrent.formatMeta[id]?.audience !== "internal",
    );
    expect(publicFormats).toEqual([
      "standard",
      "era-csv3c",
      "era-csve1c2",
      "era-cs6ac-cs6bc",
      "era-cs4ac-cs4bc",
      "era-cs2.5c",
      "era-cs1.5c",
    ]);
    expect(loadedCurrent.formatMeta.expanded?.audience).toBe("internal");
    expect(Object.keys(loadedCurrent.profiles.expanded!.content.prints)).toHaveLength(31);

    const a = await runContentCli(dir, "membership", "--input", input);
    expect(a.status, a.stderr).toBe(0);
    const filtered = await runContentCli(
      dir,
      "membership",
      "--input",
      input,
      "--format",
      "era-csv3c",
      "--prints",
      "cn:16129",
    );
    expect(filtered.status, filtered.stderr).toBe(0);
    const out = JSON.parse(filtered.stdout);
    expect(out.packageSha256).toBe(JSON.parse(a.stdout).packageSha256);
    expect(out.formats).toHaveLength(1);
    expect(out.formats[0].counts.selected).toBe(157);
    expect(out.formats[0].decisions).toEqual([
      expect.objectContaining({
        printId: "cn:16129",
        selectedForBuild: true,
        admission: expect.objectContaining({ reason: "reviewed_catalog_practice_reprint" }),
      }),
    ]);
    const rows = JSON.parse(a.stdout).formats;
    expect(rows).toHaveLength(current.formats.length);
    expect(rows[1].membership).toMatchObject({
      kind: "source-policy",
      policyId: "dojo-source-era-csv3c",
      revision: "cn-20250516-practice-r1",
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 120_000);

test("aligned era validation rejects non-WishLab eraIds and out-of-window regulation marks on public formats", () => {
  const badEra = sample();
  Object.assign(badEra.formats[0]!, {
    id: "era-csvm2ac-practice",
    eraId: "CSVM2aC",
    startsOn: "2026-08-21",
  });
  expect(() => deriveMembership(badEra)).toThrow(/UNALIGNED_FORMAT_ERA/);

  const badMarks = sample();
  Object.assign(badMarks.formats[0]!, {
    id: "era-cs1.5c",
    eraId: "CS1.5C",
    startsOn: "2023-06-28",
    legalMarks: ["D"],
    toolsAreItems: true,
  });
  for (const p of badMarks.presets) p.format = "era-cs1.5c";
  expect(() => deriveMembership(badMarks)).toThrow(/UNALIGNED_LEGAL_MARKS/);

  const internalOk = sample();
  Object.assign(internalOk.formats[0]!, {
    id: "era-litmus",
    audience: "internal",
  });
  for (const p of internalOk.presets) p.format = "era-litmus";
  expect(deriveMembership(internalOk).body.formats[0]?.audience).toBe("internal");
});

test("multiple registered revisions require a reviewed override in each admitting format; the older face and rules survive", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opd-revisions-"));
  try {
    const x = sample();
    const old = x.revisions.find((r) => r.definition.gameplayId === "ball")!;
    old.face = { text: "old face" };
    const next = revisionSchema.parse({
      definition: { ...old.definition, definitionId: "ball.new", name: "新版高级球" },
      face: { text: "new face" },
    });
    x.revisions.push(next);
    const f = x.formats[0]!;
    const other = structuredClone(f);
    other.id = "expanded";
    x.formats.push(other);
    for (const p of x.presets.slice())
      x.presets.push({ ...structuredClone(p), id: p.id + "-second", format: other.id });
    if (other.membership.kind !== "reviewed-practice") throw Error("fixture");
    other.membership.rosters = x.presets.filter((p) => p.format === other.id).map((p) => p.id);
    expect(() => deriveMembership(x)).toThrow(/FORMAT_OVERRIDE_REQUIRED: standard\/ball/);
    f.definitionOverrides = [{ gameplayId: "ball", definitionId: old.definition.definitionId }];
    expect(() => deriveMembership(x)).toThrow(/FORMAT_OVERRIDE_REQUIRED: expanded\/ball/);
    other.definitionOverrides = [{ gameplayId: "ball", definitionId: "ball.new" }];
    expect(() => deriveMembership(x)).toThrow(/UNREVIEWED_OVERRIDE/);
    x.reviewedDefinitions.push("ball.new");
    const wrong = structuredClone(x);
    wrong.formats[0]!.definitionOverrides![0]!.definitionId = "B01";
    expect(() => deriveMembership(wrong)).toThrow(/DEFINITION_OWNER_MISMATCH/);
    await writeApprovedFixture(dir, x);
    const build = () => runContentCli(dir, "build", "--input", "source.json", "--out", "v2.json");
    const out = await build();
    expect(out.status, out.stderr).toBe(0);
    const { readPackage, sha256 } = await import("../src/index.js");
    const pkg = readPackage(readFileSync(join(dir, "v2.json")), sha256);
    expect(pkg.profiles.standard!.catalog["cn:881"]!.trainerText).toBe("old face");
    expect(pkg.profiles.expanded!.catalog["cn:881"]!.trainerText).toBe("new face");
    expect(pkg.profiles.expanded!.content.definitions.ball!.name).toBe("新版高级球");
    const lockPath = join(dir, "source.json.lock.json");
    const bytes = readFileSync(lockPath);
    expect((await runContentCli(dir, "refresh-lock", "--input", "source.json")).status).toBe(0);
    expect(readFileSync(lockPath)).toEqual(bytes);
    next.face!.text = "unexpected edit";
    writeFileSync(join(dir, "source.json"), JSON.stringify(x));
    expect((await build()).stderr).toContain("STALE_AUTHORING_LOCK");
    expect(readFileSync(lockPath)).toEqual(bytes);
    const report = await runContentCli(dir, "membership", "--input", "source.json");
    expect(JSON.parse(report.stdout)).toMatchObject({ packageStatus: "blocked" });
    // A refresh is explicit, but cannot bless an invalid multi-revision face.
    delete old.face;
    writeFileSync(join(dir, "source.json"), JSON.stringify(x));
    expect((await runContentCli(dir, "refresh-lock", "--input", "source.json")).stderr).toContain(
      "MISSING_REVISION_FACE",
    );
    expect(readFileSync(lockPath)).toEqual(bytes);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
