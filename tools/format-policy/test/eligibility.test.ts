import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { readConfirmedSource } from "@open-poke-dojo/card-import";
import { confirm } from "../../card-content/test/confirmed-fixture.js";
import {
  compileEligibility,
  evaluatePolicy,
  factsFromConfirmedSource,
  requestSchema,
  type PrintFacts,
} from "../src/index.js";
import type { Request } from "../src/model.js";

const example = resolve(import.meta.dirname, "../examples/cn-expanded-excerpt.json");
const original = () => requestSchema.parse(JSON.parse(readFileSync(example, "utf8")));
const cited = { uri: "urn:test:synthetic", revision: "r1", locator: "isolated contract fixture" };
function synthetic(): Request {
  const p: PrintFacts = {
    key: "test:A",
    revision: "facts1",
    region: "CN",
    language: "zh-CN",
    evidence: [cited],
    name: "A",
    mark: "G",
    release: { kind: "on", date: "2024-01-02", evidence: cited },
  };
  return {
    mode: "tournament",
    on: "2024-01-02",
    key: p.key,
    prints: [p],
    policy: {
      id: "synthetic",
      revision: "r1",
      region: "CN",
      language: "zh-CN",
      window: { from: "2024-01-01", until: "2024-02-01" },
      evidence: cited,
      allowCoverage: "closed",
      banCoverage: "closed",
      practiceReprints: [],
      rules: [
        { id: "mark", kind: "allow", where: { markIn: ["G"] }, evidence: cited },
        { id: "ban", kind: "ban", where: { name: "X", ability: "Y" }, evidence: cited },
      ],
    },
  };
}
describe("reviewed CN examples", () => {
  test("CLI applies the published PROMO/number clause on the reviewed day; metadata and release use independent evidence", () => {
    const cli = resolve(import.meta.dirname, "../dist/cli.js");
    const response = JSON.parse(
      execFileSync(process.execPath, [cli, example], { encoding: "utf8" }),
    );
    expect(response.decision).toMatchObject({ verdict: "legal", clauseIds: ["anniversary-promo"] });
    expect(response.decision.evidence).toHaveLength(2);
    const r = original(),
      p = r.prints[0]!;
    delete p.release;
    expect(evaluatePolicy(r).decision.reason).toBe("release_unconfirmed");
    p.number = "002/SV-P";
    expect(evaluatePolicy(r).decision.verdict).toBe("unknown");
    r.on = "2026-11-17";
    expect(evaluatePolicy(r).decision.reason).toBe("outside_reviewed_dates");
  });
  test("CLI refuses duplicate JSON keys before interpreting evidence, without a verdict", () => {
    const dir = mkdtempSync(join(tmpdir(), "opd-policy-json-"));
    try {
      const path = join(dir, "ambiguous.json");
      writeFileSync(
        path,
        readFileSync(example, "utf8").replace(
          '"mode": "tournament"',
          '"mode":"practice","mode":"tournament"',
        ),
      );
      const result = spawnSync(
        process.execPath,
        [resolve(import.meta.dirname, "../dist/cli.js"), path],
        { encoding: "utf8" },
      );
      expect(result.status).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain("duplicate key");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  test("the marked 30thC route does not convert an absent field into an unmarked physical print", () => {
    const r = original(),
      p = r.prints[0]!;
    // Synthetic variants exercise official product predicates, not real new print claims.
    p.product = "30thC";
    p.key = r.key = "test:product";
    p.evidence = [cited];
    p.release = { kind: "on", date: r.on, evidence: cited };
    p.name = "test";
    p.series = "not-in-series-list";
    p.mark = "G";
    expect(evaluatePolicy(r).decision.clauseIds).toEqual(["marked-30thC"]);
    delete p.mark;
    expect(evaluatePolicy(r).decision.missing).toContain("mark");
    p.mark = null;
    expect(evaluatePolicy(r).decision.reason).toBe("allow_list_partial");
    p.product = "30thDC";
    expect(evaluatePolicy(r).decision.clauseIds).toEqual(["30thDC"]);
  });
  test("actual same-name print IDs and ability slots distinguish the Open ban without fabricating missing release facts", () => {
    const path = resolve(
      import.meta.dirname,
      "../../../docs/specs/battle-rules/data/09-rule-coverage.json",
    );
    const m = JSON.parse(readFileSync(path, "utf8")) as {
      printIndex: [number, string, string, string[]][];
      rows: { id: string; n: string }[];
    };
    const src = {
      uri: "https://github.com/meltingBlue3/open-poke-dojo/blob/10ed8919c9b6555dc4064aa5a7bfe40defa2913d/docs/specs/battle-rules/data/09-rule-coverage.json",
      revision: "10ed8919",
      locator: "printIndex 160, 355, 3429; rows F0783 and F0839",
    };
    const r = original();
    const prints = [160, 355, 3429].map((id) => {
      const row = m.printIndex.find((x) => x[0] === id)!;
      const observed = row[3]
        .filter((k) => k.startsWith("F"))
        .map((k) => m.rows.find((x) => x.id === k)!.n);
      return {
        key: "matrix09:" + id,
        revision: "matrix-09",
        region: "CN",
        language: "zh-CN",
        evidence: [src],
        name: row[1],
        abilities: { observed, complete: true },
      };
    });
    expect(prints.map((p) => p.abilities.observed)).toEqual([
      ["破罐破摔"],
      ["破罐破摔"],
      ["重置洞穴"],
    ]);
    const run = compileEligibility(r.policy, prints);
    for (const p of prints.slice(0, 2))
      expect(run(p.key, r.on, "tournament").decision).toMatchObject({
        verdict: "illegal",
        reason: "banned",
        clauseIds: ["marshadow-let-loose"],
      });
    expect(run(prints[2]!.key, r.on, "tournament").decision).toMatchObject({
      verdict: "unknown",
      reason: "missing_allow_facts",
    });
  });
  test("the dated authorisation for 高级球 CSM1D 249/324 cannot promote another numbered same-name printing", () => {
    const r = synthetic(),
      p = r.prints[0]!;
    const reference = {
      uri: "https://www.pokemon.cn/tcg/other/17160.html",
      revision: "2024-04-19",
      locator: "标准赛制，2024年5月17日开始，旧训练家卡例及商品编号",
    };
    r.policy = {
      ...r.policy,
      id: "cn-standard-exact-example",
      revision: "20240517-r1",
      window: { from: "2024-05-17", until: "2024-05-18" },
      evidence: reference,
      allowCoverage: "partial",
      rules: [
        {
          id: "named-print",
          kind: "official_reprint",
          where: { name: "高级球", product: "CSM1D", number: "249/324" },
          evidence: reference,
        },
      ],
    };
    Object.assign(p, {
      name: "高级球",
      product: "CSM1D",
      number: "249/324",
      key: "CN:CSM1D:249/324",
      revision: "17160:1",
      evidence: [reference],
      release: { kind: "by", date: "2024-05-17", evidence: reference },
    });
    delete p.mark;
    r.key = p.key;
    r.on = "2024-05-17";
    expect(evaluatePolicy(r).decision).toMatchObject({
      verdict: "legal",
      clauseIds: ["named-print"],
    });
    p.key = r.key = "test:other";
    p.number = "250/324";
    expect(evaluatePolicy(r).decision.verdict).toBe("unknown");
  });
});
describe("incomplete facts, time and practice contracts", () => {
  test("inclusive start, exclusive end, release day, and upper-bound release evidence are different", () => {
    const r = synthetic(),
      p = r.prints[0]!;
    r.on = "2023-12-31";
    expect(evaluatePolicy(r).decision.reason).toBe("outside_reviewed_dates");
    r.on = "2024-01-01";
    expect(evaluatePolicy(r).decision.reason).toBe("not_yet_released");
    p.release!.kind = "by";
    expect(evaluatePolicy(r).decision.reason).toBe("release_unconfirmed");
    r.on = "2024-01-02";
    expect(evaluatePolicy(r).decision.verdict).toBe("legal");
    r.on = "2024-02-01";
    expect(evaluatePolicy(r).decision.reason).toBe("outside_reviewed_dates");
    expect(() => evaluatePolicy({ ...r, on: "2024-02-30" })).toThrow();
    expect(() => evaluatePolicy({ ...r, on: "2024-01-02T00:00:00Z" })).toThrow();
  });
  test("missing ban identity, incomplete exclusion lists, and a known exclusion all override a matching allowance", () => {
    const r = synthetic(),
      p = r.prints[0]!;
    p.name = "X";
    expect(evaluatePolicy(r).decision).toMatchObject({
      verdict: "unknown",
      reason: "possible_ban",
      missing: ["abilities"],
    });
    p.abilities = { observed: ["another"], complete: false };
    expect(evaluatePolicy(r).decision.verdict).toBe("unknown");
    p.abilities.complete = true;
    expect(evaluatePolicy(r).decision.verdict).toBe("legal");
    r.policy.banCoverage = "partial";
    expect(evaluatePolicy(r).decision.reason).toBe("ban_list_partial");
    p.abilities.observed = ["Y"];
    expect(evaluatePolicy(r).decision).toMatchObject({ verdict: "illegal", reason: "banned" });
    p.region = "OTHER";
    expect(evaluatePolicy(r).decision.verdict).toBe("unknown");
  });
  test("an exact practice proxy requires the same strictly legal witness revision and never rewrites physical eligibility", () => {
    const r = synthetic(),
      old = r.prints[0]!,
      later = {
        ...old,
        key: "test:later",
        release: { kind: "on" as const, date: "2025-01-01", evidence: cited },
      };
    r.prints.push(later);
    r.key = later.key;
    r.policy.practiceReprints = [
      {
        id: "reviewed-link",
        print: { key: later.key, revision: later.revision },
        witness: { key: old.key, revision: old.revision },
        evidence: cited,
      },
    ];
    expect(evaluatePolicy(r).decision.reason).toBe("not_yet_released");
    r.mode = "practice";
    const yes = evaluatePolicy(r);
    expect(yes.physicalEligibility.verdict).toBe("illegal");
    expect(yes.decision).toMatchObject({
      verdict: "legal",
      reason: "verified_practice_reprint",
      clauseIds: ["mark", "reviewed-link"],
    });
    later.name = "X";
    expect(evaluatePolicy(r).decision.reason).toBe("possible_ban");
    later.abilities = { observed: ["Y"], complete: true };
    expect(evaluatePolicy(r).decision.reason).toBe("banned");
    later.name = "A";
    old.revision = "facts2";
    expect(evaluatePolicy(r).decision.reason).toBe("unverified_reprint_witness");
    old.revision = "facts1";
    old.mark = null;
    expect(evaluatePolicy(r).decision.reason).toBe("witness_not_strictly_legal");
    r.prints = [later];
    expect(evaluatePolicy(r).decision.verdict).toBe("unknown");
  });
  test("an expired ban cannot bleed into another day, unsupported pool facts stay unknown and explicit exclusions remain illegal", () => {
    const r = synthetic(),
      p = r.prints[0]!;
    r.policy.rules[1]!.window = { from: "2024-01-02", until: "2024-01-03" };
    p.name = "X";
    p.abilities = { observed: ["Y"], complete: true };
    expect(evaluatePolicy(r).decision.reason).toBe("banned");
    r.on = "2024-01-03";
    expect(evaluatePolicy(r).decision.verdict).toBe("legal");
    delete p.mark;
    expect(evaluatePolicy(r).decision.verdict).toBe("unknown");
    p.mark = null;
    expect(evaluatePolicy(r).decision.verdict).toBe("illegal");
    r.policy.allowCoverage = "partial";
    expect(evaluatePolicy(r).decision.verdict).toBe("unknown");
  });
  test("rejects duplicate identities, empty selectors, unscoped official reprints and duplicate policy clauses", () => {
    const r = synthetic();
    expect(() => evaluatePolicy({ ...r, prints: [...r.prints, ...r.prints] })).toThrow();
    const rule = r.policy.rules[0]!;
    for (const rules of [
      [{ ...rule, where: {} }],
      [{ ...rule, kind: "official_reprint" }],
      [rule, rule],
    ])
      expect(() => evaluatePolicy({ ...r, policy: { ...r.policy, rules } })).toThrow();
  });
  test("same evidence and verdict ordering regardless of clause order; reusable resolver immune to caller input mutation", () => {
    const r = synthetic();
    r.policy.rules.push({ id: "another", where: { name: "A" }, kind: "allow", evidence: cited });
    const resolve = compileEligibility(r.policy, r.prints);
    const original = resolve(r.key, r.on, r.mode);
    r.policy.rules.reverse();
    expect(evaluatePolicy(r)).toEqual(original);
    r.prints[0]!.name = "changed";
    expect(resolve(r.key, r.on, r.mode)).toEqual(original);
  });
  test("only explicit facts are admitted from the existing verified reader; no release day, no inferred set or ability absence", () => {
    const dir = mkdtempSync(join(tmpdir(), "opd-policy-source-"));
    try {
      const { batchId, manifestSha256 } = confirm(dir),
        s = readConfirmedSource(dir, batchId, manifestSha256),
        p = factsFromConfirmedSource(s, "cn:209");
      expect(p).toMatchObject({ name: "伊布", product: "S", mark: "B", revision: manifestSha256 });
      for (const k of ["release", "series", "abilities", "number"]) expect(p).not.toHaveProperty(k);
      const r = synthetic();
      r.policy.rules[0]!.where = { markIn: ["B"] };
      r.prints = [p];
      r.key = p.key;
      expect(evaluatePolicy(r).decision).toMatchObject({
        verdict: "unknown",
        reason: "release_unconfirmed",
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
