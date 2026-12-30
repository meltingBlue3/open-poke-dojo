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
    "cn:11399",
    "cn:11946",
    "cn:11973",
    "cn:11986",
    "cn:12297",
    "cn:12478",
    "cn:13917",
    "cn:13920",
    "cn:15309",
    "cn:15310",
    "cn:15311",
    "cn:15312",
    "cn:15313",
    "cn:15314",
    "cn:15573",
    "cn:16230",
    "cn:16285",
    "cn:16299",
    "cn:17364",
    "cn:17455",
    "cn:17488",
    "cn:17497",
    "cn:17541",
    "cn:18182",
    "cn:18388",
    "cn:18389",
    "cn:18390",
    "cn:18391",
    "cn:18392",
    "cn:18393",
    "cn:18394",
    "cn:18588",
    "cn:18632",
    "cn:18686",
    "cn:19212",
    "cn:19316",
    "cn:19431",
    "cn:19438",
    "cn:19448",
    "cn:19952",
    "cn:19973",
    "cn:19989",
    "cn:20020",
    "cn:20181",
    "cn:20739",
    "cn:20742",
    "cn:21290",
    "cn:21474",
    "cn:21475",
    "cn:21476",
    "cn:21477",
    "cn:21478",
    "cn:21479",
    "cn:21480",
    "cn:21639",
    "cn:21984",
    "cn:21998",
    "cn:22376",
    "cn:22389",
    "cn:22489",
    "cn:22527",
    "cn:22573",
    "cn:22607",
    "cn:22848",
    "cn:22930",
    "cn:23208",
    "cn:23209",
    "cn:23210",
    "cn:23211",
    "cn:23212",
    "cn:23213",
    "cn:23214",
  ],
  mirrors: [
    "cn:11580",
    "cn:11719",
    "cn:12099",
    "cn:12212",
    "cn:12330",
    "cn:16482",
    "cn:16529",
    "cn:16542",
    "cn:16655",
    "cn:16702",
    "cn:16715",
    "cn:17709",
    "cn:17740",
    "cn:17749",
    "cn:17785",
    "cn:17885",
    "cn:17916",
    "cn:17925",
    "cn:17961",
    "cn:18852",
    "cn:18890",
    "cn:18939",
    "cn:18966",
    "cn:19029",
    "cn:19067",
    "cn:19116",
    "cn:19143",
    "cn:19672",
    "cn:19678",
    "cn:19686",
    "cn:19843",
    "cn:19849",
    "cn:19857",
    "cn:20239",
    "cn:20272",
    "cn:20299",
    "cn:20437",
    "cn:20470",
    "cn:20497",
    "cn:22061",
    "cn:22075",
    "cn:22405",
    "cn:22430",
    "cn:22661",
    "cn:22695",
    "cn:22741",
    "cn:22775",
    "cn:23018",
    "cn:23098",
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
  // Same physical members, bindings and ordered deck lines as the numeric M3a witness.
  const membership = [
    lock.formats
      .slice(1)
      .map((f: { id: string; playablePrints: string; bindingsSha256: string }) => [
        f.id,
        f.playablePrints.replaceAll("cn:", ""),
        f.bindingsSha256,
      ]),
    lock.rosters.map((r: { id: string; format: string; cards: string }) => [
      r.id,
      r.format,
      r.cards.replaceAll("cn:", ""),
    ]),
  ];
  expect(createHash("sha256").update(JSON.stringify(membership)).digest("hex")).toBe(
    "612cf6ab8d2feb48564306d241deda49671b40f13228eb0534faeae78f95e5c6",
  );
  expect(lock.rosters).toHaveLength(33);
  expect(lock.formats).toHaveLength(10);
  // m722b-evidence pins both the original 4,288 IDs and the 228 Silver additions.
  expect(lock.formats[0]).toMatchObject({ id: "standard", playableCount: 4288 + 228 });
  expect(
    createHash("sha256")
      .update(JSON.stringify([lock.formats.slice(1), lock.rosters]))
      .digest("hex"),
  ).toBe("b3937c9577acd41593416e7193967452b70ae39fb79af6d4657044f7edb23c5d");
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
  expect(prints.find((p) => p.printId === "cn:22389")?.gameplayId).toBe("GC-001513");
});
