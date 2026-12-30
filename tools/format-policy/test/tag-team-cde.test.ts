import { authoringInput } from "../../card-content/src/authoring.js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { compileEligibility, policySchema, printSchema, type PrintFacts } from "../src/index.js";

const root = resolve(import.meta.dirname, "../../..");
const read = (path: string) => JSON.parse(readFileSync(resolve(root, path), "utf8"));
const real = () => {
  const [policy] = policySchema.array().parse(read("content/source/eligibility/policies.json"));
  const { eligibility } = authoringInput(resolve(root, "content/source")) as {
    eligibility: { facts: { printId: string; facts: PrintFacts }[] };
  };
  const rows = eligibility.facts;
  // Keep this test fixed to the original C/D/E publication cohort, even as
  // the shared source-fact catalogue grows for independent historical dates.
  const artifact = read("content/packages/cn-multi-7.3-c.json");
  const cohort = new Set(
    artifact.formats
      .find((f: { id: string }) => f.id === "era-tag-team-cde")
      .playablePrintIds.map((id: number) => "cn:" + id),
  );
  const scoped = rows.filter((r) => cohort.has(r.printId));
  const prints = printSchema.array().parse(scoped.map((r) => r.facts));
  const byId = new Map(scoped.map((r, i) => [r.printId, prints[i]!]));
  return { policy: policy!, prints, byId };
};
const date = "2024-03-01";

test("real TAG TEAM practice facts: only exactly dated PROMO is physically verified, all eight later arts have catalogue-only witnesses", () => {
  const { policy, prints, byId } = real();
  expect(prints).toHaveLength(47);
  const run = compileEligibility(policy, prints);
  expect(
    [...byId]
      .filter(([, p]) => run(p.key, date, "tournament").decision.verdict === "legal")
      .map(([id]) => id),
  ).toEqual(["cn:3388"]);
  expect(prints.every((p) => run(p.key, date, "practice").decision.verdict === "legal")).toBe(true);
  expect(policy.practiceReprints).toHaveLength(8);
  for (const l of policy.practiceReprints) {
    const out = run(l.print.key, date, "practice");
    expect(out).toMatchObject({
      physicalEligibility: { verdict: "unknown" },
      decision: { verdict: "legal", reason: "reviewed_catalog_practice_reprint" },
      practiceWitness: { ...l.witness, physicalVerdict: "unknown", reason: "release_unconfirmed" },
    });
    expect(run(l.witness.key, date, "practice").decision.reason).toBe("reviewed_product_practice");
    expect(run(l.print.key, "2024-03-02", "practice").decision.reason).toBe(
      "outside_reviewed_dates",
    );
  }
  for (const id of ["cn:1748", "cn:2753", "cn:2754", "cn:3092", "cn:3093", "cn:3422"]) {
    const result = run(byId.get(id)!.key, date, "practice");
    expect(result.decision.reason).toBe("reviewed_product_practice");
    expect(result.physicalEligibility.verdict).toBe("unknown");
    expect(byId.get(id)!.practiceProduct!.completeAbilities).toBe(false);
    expect(
      byId
        .get(id)!
        .practiceProduct!.evidence.map((e) => e.locator)
        .some((s) => s.includes("末尾 12 是加号")),
    ).toBe(true);
  }
  expect(byId.get("cn:3388")!.release).toMatchObject({ kind: "by", date: "2023-03-26" });
});

test("explicit catalogue witness cannot grant eligibility for an unlinked, changed, banned or absent print or through a chained substitute", () => {
  const { policy, prints, byId } = real();
  const subject = byId.get("cn:11938")!;
  const witness = byId.get("cn:4340")!;
  const laterUnreviewed = { ...subject, key: "test:new-later-art", number: "112/127" };
  let run = compileEligibility(policy, [...prints, laterUnreviewed]);
  expect(run(laterUnreviewed.key, date, "practice")).toMatchObject({
    decision: { verdict: "illegal", reason: "before_practice_product_sale" },
    physicalEligibility: { verdict: "unknown" },
  });
  const l = policy.practiceReprints.find((r) => r.print.key === subject.key)!;
  delete l.catalogWitness;
  run = compileEligibility(policy, prints);
  expect(run(subject.key, date, "practice").decision.reason).toBe("witness_not_strictly_legal");

  function check(change: (x: ReturnType<typeof real>) => void) {
    const x = real();
    change(x);
    const result = compileEligibility(x.policy, x.prints)(subject.key, date, "practice");
    expect(result.decision.verdict).not.toBe("legal");
    expect(result.physicalEligibility.verdict).not.toBe("legal");
  }
  check((x) => {
    x.byId.get("cn:4340")!.revision = "new-revision";
  });
  check((x) => {
    delete x.byId.get("cn:4340")!.practiceProduct;
  });
  check((x) => {
    x.byId.get("cn:4340")!.practiceProduct!.saleOn = "2024-03-02";
  });
  check((x) => {
    x.byId.get("cn:11938")!.practiceProduct!.saleOn = "2025-02-01";
  });
  check((x) => {
    x.byId.get("cn:4340")!.mark = "F";
  });
  check((x) => {
    x.byId.get("cn:4340")!.name = "incorrect name";
  });
  check((x) => {
    x.byId.get("cn:4340")!.region = "TW";
  });
  check((x) => {
    x.policy.banCoverage = "partial";
  });
  for (const key of [witness.key, subject.key])
    check((x) => {
      x.policy.rules.push({
        kind: "ban",
        id: "test-ban",
        where: { key },
        evidence: x.policy.evidence,
      });
    });
  check((x) => {
    x.prints = x.prints.filter((p) => p.key !== witness.key);
  });
  check((x) => {
    // A future member has a valid reviewed catalogue link itself, but cannot
    // substitute as a historical witness for another print.
    const other = x.byId.get("cn:11948")!;
    const link = x.policy.practiceReprints.find((r) => r.print.key === subject.key)!;
    other.name = subject.name;
    link.witness = { key: other.key, revision: other.revision };
    link.catalogWitness!.witnessSaleOn = "2024-02-29";
  });
});

test("known out-of-scope and corrected marks stay excluded, missing facts never become verified physical eligibility", () => {
  const { policy, byId } = real();
  const old = byId.get("cn:4340")!;
  const wrongMark = { ...old, key: "test:f-mark", mark: "F", name: "非基本能量" };
  const unavailable = { ...old, key: "test:early-product", product: "CS4DaC" };
  const skyPillar = {
    ...old,
    key: "test:sky",
    name: "天空之柱",
    product: "CSM2DC",
    number: "339/342",
    mark: "C",
  };
  const undated = { ...old, key: "test:undated", practiceProduct: undefined };
  const run = compileEligibility(policy, [wrongMark, unavailable, skyPillar, undated]);
  expect(run(wrongMark.key, date, "practice").decision.verdict).toBe("unknown");
  for (const p of [unavailable, skyPillar])
    expect(run(p.key, date, "practice").decision).toMatchObject({
      verdict: "illegal",
      reason: "banned",
    });
  expect(run(undated.key, date, "practice").decision.reason).toBe("release_unconfirmed");
});
