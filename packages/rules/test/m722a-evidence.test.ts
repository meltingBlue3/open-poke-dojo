import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { authoringInput } from "../../../tools/card-content/src/authoring.js";
import { deriveMembership } from "../../../tools/card-content/src/membership.js";
import { authoringSchema } from "../../../tools/card-content/src/membership-schema.js";
import { assertFrozenSourceEvidence, frozenSource } from "./helpers/frozen-source-evidence.js";

const evidence = {
  unique: [
    11399, 11946, 11973, 11986, 12297, 12478, 13917, 13920, 15309, 15310, 15311, 15312, 15313,
    15314, 15573, 16230, 16285, 16299, 17364, 17455, 17488, 17497, 17541, 18182, 18388, 18389,
    18390, 18391, 18392, 18393, 18394, 18588, 18632, 18686, 19212, 19316, 19431, 19438, 19448,
    19952, 19973, 19989, 20020, 20181, 20739, 20742, 21290, 21474, 21475, 21476, 21477, 21478,
    21479, 21480, 21639, 21984, 21998, 22376, 22389, 22489, 22527, 22573, 22607, 22848, 22930,
    23208, 23209, 23210, 23211, 23212, 23213, 23214,
  ],
  mirrors: [
    11580, 11719, 12099, 12212, 12330, 16482, 16529, 16542, 16655, 16702, 16715, 17709, 17740,
    17749, 17785, 17885, 17916, 17925, 17961, 18852, 18890, 18939, 18966, 19029, 19067, 19116,
    19143, 19672, 19678, 19686, 19843, 19849, 19857, 20239, 20272, 20299, 20437, 20470, 20497,
    22061, 22075, 22405, 22430, 22661, 22695, 22741, 22775, 23018, 23098,
  ],
  sha: "213287fa4433cfd2cdec5c3e0b9add527a0ceea348551f3451c65fb15f5285f7",
  allSha: "013bcc0b4b32ddc07cc76ba2e23717d9635c11c5d694827924514ae85dfacdd8",
};
const root = new URL("../../../content/source/", import.meta.url);
const read = (file: string) => JSON.parse(readFileSync(new URL(file, root), "utf8"));
test.skipIf(!frozenSource)("M7.22a seven-column print and mirror evidence", () =>
  assertFrozenSourceEvidence([evidence]),
);
test("M7.22a preserves all nine other formats and 33 rosters, normalized to M3a permanent IDs", () => {
  const lock = read("authoring.lock.json");
  expect(lock.rosters).toHaveLength(33);
  expect(lock.formats).toHaveLength(10);
  // m722b-evidence pins both the original 4,288 IDs and the 228 Silver additions.
  expect(lock.formats[0]).toMatchObject({ id: "standard", playableCount: 4288 + 228 });
  expect(
    createHash("sha256")
      .update(JSON.stringify([lock.formats.slice(1), lock.rosters]))
      .digest("hex"),
  ).toBe("e4995bbb2f9302bdae7239c58a0897b15b469e81ec8fa8f91aa7bf8ad8acede6");
});
test("M7.22a registers only distinct prints with complete Standard evolution lines", () => {
  const key = "wishlab-std-meta-m722a";
  expect(read("eligibility/sources.json")[key].revision).toBe(evidence.sha);
  const { body } = deriveMembership(
    authoringSchema.parse(authoringInput(fileURLToPath(root))),
    false,
  );
  const standard = body.formats.find((f) => f.id === "standard")!;
  const legal = new Set(standard.playablePrintIds);
  const prints = body.prints.filter((p) => evidence.unique.includes(p.printId));
  expect(prints).toHaveLength(72);
  expect(prints.every((p) => legal.has(p.printId))).toBe(true);
  expect(body.prints.filter((p) => evidence.mirrors.includes(p.printId))).toEqual([]);
  const bindings = new Map(
    standard.effectiveDefinitions.map((b) => [b.gameplayId, b.definitionId]),
  );
  const active = new Set(bindings.values());
  const definitions = body.revisions
    .map((r) => r.definition)
    .filter((d) => active.has(d.definitionId));
  const names = new Set(definitions.filter((d) => d.category === "pokemon").map((d) => d.name));
  for (const print of prints) {
    const d = definitions.find((d) => d.definitionId === bindings.get(print.gameplayId))!;
    expect(d.gameplayId).toBe(print.gameplayId);
    if (d.category === "pokemon" && !d.basic) {
      expect(names.has(d.evolvesFrom!), d.name).toBe(true);
      if (d.stage === "stage2")
        expect(
          definitions.some(
            (mid) =>
              mid.category === "pokemon" &&
              mid.name === d.evolvesFrom &&
              mid.evolvesFrom === d.skipFrom &&
              names.has(d.skipFrom!),
          ),
        ).toBe(true);
    }
  }
  expect(prints.find((p) => p.printId === 22389)?.gameplayId).toBe("GC-001513");
});
