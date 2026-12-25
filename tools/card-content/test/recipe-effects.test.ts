import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  readConfirmedSource,
  type ConfirmedSource,
  type RawCardRow,
} from "@open-poke-dojo/card-import";
import { type AttackSlotDefinition } from "@open-poke-dojo/engine";
import { recipeReport } from "../src/recipes.js";
import { planDrafts } from "../src/recipe-drafts.js";
import { confirmRows } from "./confirmed-fixture.js";
import {
  accepted,
  assignment,
  attackParameters,
  rawRow,
  unsafe,
} from "./recipe-effects-fixture.js";

const root = resolve(import.meta.dirname, "../../..");
const cliPath = join(root, "tools/card-content/dist/recipes-cli.js");
const ids = accepted.map((s) => s.id);
const inputs = [...accepted, ...unsafe];
let base: string, store: string, source: ConfirmedSource, pin: ReturnType<typeof confirmRows>;
const bytes = (v: unknown) => Buffer.from(JSON.stringify(v));
const mapping = (samples = accepted) => ({
  confirmedBatchId: pin.batchId,
  manifestSha256: pin.manifestSha256,
  cards: samples.map(assignment),
});

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), "opd-effect-drafts-"));
  store = join(base, "store");
  mkdirSync(store);
  pin = confirmRows(store, inputs.map(rawRow));
  source = readConfirmedSource(store, pin.batchId, pin.manifestSha256);
}, 30_000);
afterAll(() => {
  if (base) rmSync(base, { recursive: true, force: true });
});

function run(args: string[]) {
  return spawnSync(process.execPath, args, { cwd: root, encoding: "utf8" });
}
function cli(output: string, samples = accepted) {
  const pathname = join(base, "mapping.json");
  writeFileSync(pathname, bytes(mapping(samples)));
  return run([
    cliPath,
    "--store",
    store,
    "--confirmed-batch",
    pin.batchId,
    "--manifest-sha256",
    pin.manifestSha256,
    "--ids",
    samples.map((s) => s.id).join(","),
    "--map",
    pathname,
    "--draft-dir",
    output,
  ]);
}

test("guarded attacks bind exact pinned 09 members and all raw slots, including safe D siblings", () => {
  const report = recipeReport(
    source,
    inputs.map((s) => s.id),
  );
  for (const sample of accepted) {
    expect(report.prints.find((p) => p.evidence.printId === sample.id)).toMatchObject({
      status: "candidate",
      recipe: {
        family: "simple_attack_effects",
        parameters: { attacks: attackParameters(sample) },
      },
      evidence: {
        slots: sample.slots.map((s) => ({ memberId: s.memberId })),
      },
    });
  }
  for (const sample of unsafe) {
    const row = report.prints.find((p) => p.evidence.printId === sample.id)!;
    expect(row).toMatchObject({
      status: "needs_review",
      evidence: { slots: sample.slots.map((s) => ({ memberId: s.memberId })) },
    });
    expect(row).not.toHaveProperty("recipe");
  }
});

test("full draft CLI runs legal attacks in the real engine; omissions and wrong side/count fail", () => {
  const dir = join(base, "effect-output");
  const out = cli(dir);
  expect(out.status, out.stderr).toBe(0);
  expect(JSON.parse(out.stdout)).toMatchObject({ drafts: accepted.length, reviewOnly: true });
  const manifest = JSON.parse(readFileSync(join(dir, "review.json"), "utf8"));
  let cases = 0;
  for (const sample of accepted) {
    const row = manifest.prints.find((r: { printId: number }) => r.printId === sample.id);
    expect(row).toMatchObject({
      family: "simple_attack_effects",
      parameters: { attacks: attackParameters(sample) },
      attackAssignments: assignment(sample).attacks,
    });
    const card = JSON.parse(readFileSync(join(dir, "print-" + sample.id + ".draft.json"), "utf8"));
    const attacks = card.revisions[0].definition.attacks as AttackSlotDefinition[];
    expect(attacks).toHaveLength(sample.slots.length);
    for (const [i, slot] of sample.slots.entries()) {
      const attack = attacks[i]!;
      const expected = attackParameters(sample)[i]!;
      expect(attack.damage).toBe(expected.damage);
      expect(attack.cost).toEqual(expected.cost);
      const t = slot.template;
      if (t?.id === "L07")
        expect(attack.a5Effect).toEqual([
          { kind: "condition", side: "opponent", spec: { kind: t.condition } },
        ]);
      else if (t?.id === "L14")
        expect(attack.a5Effect).toEqual([{ kind: "draw_cards", side: "self", count: t.count }]);
      else if (t?.id === "L21")
        expect(attack.a5Effect).toEqual([{ kind: "discard_top", side: t.side, count: t.count }]);
      else expect(attack.a5Effect).toBeUndefined();
      // Case expectations are checked against our hand-written fixture, not a
      // copy of the executable attack; require both payable and unpayable.
      const attackCases = row.testCases.filter(
        (c: { when: { attack: string } }) => c.when.attack === attack.id,
      );
      expect(attackCases.filter((c: { then: { legal: boolean } }) => c.then.legal)).toMatchObject([
        { then: { legal: true, damage: expected.damage } },
      ]);
      expect(attackCases.filter((c: { then: { legal: boolean } }) => !c.then.legal)).toHaveLength(
        expected.cost.every((c) => c === 11) ? 1 : 2,
      );
      cases += attackCases.length;
    }
  }
  expect(JSON.stringify(manifest)).not.toContain('abilityText":');
  const caseFile = join(dir, "cases.test.mjs");
  const verify = run(["--test", "--test-reporter=tap", caseFile]);
  expect(verify.status, verify.stdout + verify.stderr).toBe(0);
  expect(verify.stdout).toContain("# tests " + cases);
  expect(verify.stdout).toContain("# pass " + cases);

  const mutate = (id: number, index: number, change: (a: AttackSlotDefinition) => void) => {
    const draft = join(dir, "print-" + id + ".draft.json");
    const original = readFileSync(draft);
    const card = JSON.parse(original.toString());
    change(card.revisions[0].definition.attacks[index]);
    writeFileSync(draft, bytes(card));
    const failed = run(["--test", "--test-name-pattern=test.effect." + id + ".v1", caseFile]);
    expect(failed.status, failed.stdout + failed.stderr).toBe(1);
    writeFileSync(draft, original);
  };
  mutate(102, 0, (a) => {
    delete a.a5Effect;
  }); // missing condition
  mutate(432, 0, (a) => {
    a.a5Effect = [{ kind: "condition", side: "self", spec: { kind: "poison" } }];
  });
  mutate(7687, 0, (a) => {
    a.a5Effect = [{ kind: "draw_cards", side: "self", count: 1 }];
  });
  mutate(7687, 0, (a) => {
    a.a5Effect = [{ kind: "draw_cards", side: "opponent", count: 2 }];
  });
  mutate(4265, 0, (a) => {
    a.a5Effect = [{ kind: "discard_top", side: "self", count: 2 }];
  });
  mutate(4326, 0, (a) => {
    a.a5Effect = [{ kind: "discard_top", side: "self", count: 1 }];
  });
  mutate(10122, 1, (a) => {
    a.a5Effect = [{ kind: "draw_cards", side: "self", count: 1 }];
  });
}, 30_000);

test("one unsafe sibling aborts the entire draft batch, with neither partial card nor review", () => {
  const mixed = [accepted[0]!, unsafe.find((s) => s.id === 10043)!];
  const dest = join(base, "unsupported-output");
  const result = cli(dest, mixed);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("needs review");
  expect(result.stdout).toBe("");
  expect(existsSync(dest)).toBe(false);
  expect(() =>
    planDrafts(
      source,
      mixed.map((s) => s.id),
      bytes(mapping(mixed)),
    ),
  ).toThrow(/needs review/);
});

function alter(
  row: RawCardRow,
  change: (detail: Record<string, unknown>, attacks: Record<string, unknown>[]) => void,
) {
  const d = JSON.parse(row.detail_json!);
  change(d, d.abilityItemList);
  return { ...row, detail_json: JSON.stringify(d) };
}
test("receipt-approved matrix differences do not authorize guessed costs, damage, extra text or history", () => {
  const changed = accepted.map(rawRow).map((row) => {
    return alter(row, (d, a) => {
      const first = a[0]!;
      switch (row.id) {
        case 102:
          first.extraBenefit = "unexpected";
          break;
        case 432:
          first.abilityCost = "1,12";
          break;
        case 765:
          delete first.abilityDamage;
          break;
        case 1190:
          a.reverse();
          break;
        case 1298:
          first.abilityDamage = "30+";
          break;
        case 7687:
          first.abilityText += "若希望，可不抽取。";
          break;
        case 10122:
          a[1]!.abilityText = "未知的额外效果。";
          break;
        case 4265:
          a.pop();
          break;
        case 12729:
          d.weaknessFormula = "+20";
          break;
        case 4326:
          d.regulationMarkText = "A";
          break;
      }
    });
  });
  const dir = join(base, "changed");
  mkdirSync(dir);
  const f = confirmRows(dir, changed);
  const altered = readConfirmedSource(dir, f.batchId, f.manifestSha256);
  for (const r of recipeReport(altered, ids).prints) {
    expect(r.status, JSON.stringify(r)).toBe("needs_review");
    expect(r).not.toHaveProperty("recipe");
  }
}, 30_000);
