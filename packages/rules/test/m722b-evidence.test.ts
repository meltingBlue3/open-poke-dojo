import { comparePrintId, toCnSourceRow } from "../../cards/src/print-id.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { authoringInput } from "../../../tools/card-content/src/authoring.js";
import { deriveMembership } from "../../../tools/card-content/src/membership.js";
import { authoringSchema } from "../../../tools/card-content/src/membership-schema.js";
import { assertFrozenSourceEvidence, frozenSource } from "./helpers/frozen-source-evidence.js";
import { migrations } from "./helpers/silver-cohorts.js";

const source = new URL("../../../content/source/", import.meta.url);
const input = authoringSchema.parse(authoringInput(fileURLToPath(source)));
const { body } = deriveMembership(input, false);
const standard = body.formats.find((f) => f.id === "standard")!;
const playable = new Set(standard.playablePrintIds);
const bindings = new Map(standard.effectiveDefinitions.map((b) => [b.gameplayId, b.definitionId]));
const definitions = new Map(
  body.revisions.map((r) => [String(r.definition.definitionId), r.definition]),
);
const definition = (gid: string) => definitions.get(bindings.get(gid)!)!;

test.each(migrations)(
  "$current keeps the former Bronze subcohort without a second live identity",
  ({ current, ids }) => {
    expect(input.reviewedDefinitions.filter((d) => d === current + ".v1")).toHaveLength(1);
    expect(body.revisions.filter((r) => r.definition.gameplayId === current)).toHaveLength(1);
    expect(definition(current)).toMatchObject({
      gameplayId: current,
      definitionId: current + ".v1",
    });
    expect(body.prints.filter((p) => ids.includes(p.printId)).map((p) => p.gameplayId)).toEqual(
      ids.map(() => current),
    );
    for (const id of ids) {
      expect(body.prints.filter((p) => p.printId === id).map((p) => p.gameplayId)).toEqual([
        current,
      ]);
      expect(playable.has(id)).toBe(true);
    }
  },
);

test("the six corrected print faces use the image-reviewed damage, rule tag, ability and retreat", () => {
  expect(definition("GC-000193")).toMatchObject({
    hp: 70,
    attacks: [
      { id: "D0070", name: "抓", damage: 10 },
      { name: "树叶", damage: 20 },
    ],
  });
  expect(definition("GC-000195")).toMatchObject({
    hp: 60,
    attacks: [{ name: "日光收集" }, { id: "D0630", name: "种子炸弹", damage: 10 }],
  });
  expect(definition("GC-000456").ruleTags).toEqual(["future"]);
  expect(definition("GC-001302")).toMatchObject({ retreat: 1 });
  expect(definition("GC-000379")).toMatchObject({ abilities: [{ id: "F0158", name: "轰鸣引擎" }] });
  for (const id of ["cn:13917", "cn:13920"]) {
    const print = body.prints.find((p) => p.printId === id)!;
    expect(Object.keys(print.slotText!).sort()).toEqual(["E0232", "F0158"]);
    expect(print.slotText).toEqual(body.prints.find((p) => p.printId === "cn:11924")!.slotText);
  }
});

test.skipIf(!frozenSource)("the original six Bronze rows remain independently verifiable", () =>
  assertFrozenSourceEvidence([
    {
      unique: migrations.flatMap((m) => m.ids),
      sha: "9bec730adc213624a53487b1406d9a040589c4e64bc1b22e4eb73753c5d6349e",
    },
  ]),
);

const upstream = {
  uri: "urn:opd:ptcg-silver:5e8b28bcadb95d1631c05e7cec88367040dba9c7",
  revision: "aed5f7ab52c80d4aeaba57b5b3cc4109b8ed99426ba9a1ea26a48b4a44803e2b",
};
const membership = input.formats.find((f) => f.id === "standard")!.membership;
if (membership.kind !== "reviewed-practice") throw Error("Expected Standard practice");
const additions = membership.exceptions.filter((p) => p.evidence.uri === upstream.uri);
const added = new Set(additions.map((p) => p.printId));
// The nine Silver representatives below share a product and number with five
// registered prints whose exact historical eligibility evidence must stay intact.
const deferred = [
  { product: "CSVH1C", number: "GRA", previous: "cn:12651", ids: ["cn:12451", "cn:12455"] },
  { product: "CSVH1C", number: "LIG", previous: "cn:12654", ids: ["cn:12452", "cn:12456"] },
  { product: "CSVH1C", number: "PSY", previous: "cn:12655", ids: ["cn:12453", "cn:12457"] },
  { product: "CSVH1C", number: "MET", previous: "cn:12658", ids: ["cn:12454", "cn:12458"] },
  { product: "CSVH6C", number: "WAT", previous: "cn:22146", ids: ["cn:22141"] },
];
test.each(deferred)(
  "$product $number keeps its reviewed print $previous and defers the new variants",
  ({ product, number, previous, ids }) => {
    const group = body.prints.filter((p) => p.setCode === product && p.collectorNumber === number);
    expect(group.map((p) => p.printId)).toEqual([previous]);
    expect(playable.has(previous)).toBe(true);
    expect(body.formats.find((f) => f.id === "era-csv3c")!.playablePrintIds).toContain(previous);
    expect(body.prints.filter((p) => ids.includes(p.printId))).toEqual([]);
    expect(ids.some((id) => added.has(id))).toBe(false);
  },
);
const digest = (rows: unknown) => createHash("sha256").update(JSON.stringify(rows)).digest("hex");
const faceDigest = (ids: Set<string>) =>
  digest(
    body.prints
      .filter((p) => ids.has(p.printId))
      .sort((a, b) => comparePrintId(a.printId, b.printId))
      .map((p) => [
        toCnSourceRow(p.printId),
        p.gameplayId,
        p.setCode,
        p.collectorNumber,
        p.text ?? null,
        Object.entries(p.slotText ?? {}).sort(),
      ]),
  );

test("M7.22b adds exactly the reviewed Silver representatives and preserves the entire M7.22a print set", () => {
  const registry = JSON.parse(readFileSync(new URL("eligibility/sources.json", source), "utf8"));
  expect(registry["wishlab-std-silver-m2b"]).toEqual(upstream);
  expect(additions).toHaveLength(228);
  expect(added.size).toBe(228);
  expect(new Set(additions.map((p) => p.gameplayId)).size).toBe(42);
  expect(
    additions.every((p) => p.evidence.revision === upstream.revision && playable.has(p.printId)),
  ).toBe(true);
  const previous = [...playable].filter((id) => !added.has(id)).sort(comparePrintId);
  expect(previous).toHaveLength(4288);
  expect(digest(previous.map(toCnSourceRow))).toBe(
    "4e75bbb992af8ef579869647dccb03c9821385d82bbff378681c4468d61de52d",
  );
  // From the ordered Silver rows, using the reviewed definition's slot IDs.
  expect(faceDigest(added)).toBe(
    "8231fa8ec0c1350a31a98b3e350719770a25f68f7bcb1144b484cdbbc248348f",
  );
  expect(faceDigest(new Set(migrations.flatMap((m) => m.ids)))).toBe(
    "8c72e26f670082f3a59b7ea5ba5d4c07d557801af8d97c32ab96e266dcba9740",
  );
});

test("six more Professor's Research prints retain the raw prefix, while Eevee ex is already registered", () => {
  const lab = body.prints.filter((p) => p.gameplayId === "GC-001796");
  const newer = lab.filter((p) => added.has(p.printId));
  expect(lab).toHaveLength(31);
  expect(newer.map((p) => p.printId)).toEqual([
    "cn:11949",
    "cn:11975",
    "cn:11976",
    "cn:18063",
    "cn:18064",
    "cn:18065",
  ]);
  expect(newer.every((p) => p.text?.startsWith("\u200c"))).toBe(true);
  expect(bindings.get("GC-001796")).toBe("GC-001796.v1");
  expect(added.has("cn:22341")).toBe(false);
  expect(body.prints.filter((p) => p.printId === "cn:22341").map((p) => p.gameplayId)).toEqual([
    "GC-001648",
  ]);
  expect(playable.has("cn:22341")).toBe(true);
});

test.skipIf(!frozenSource)(
  "M7.22b seven-column evidence for the 228 admitted and nine deferred prints",
  () =>
    assertFrozenSourceEvidence([
      {
        unique: [...added],
        sha: "67ec81ddc47e6c56bfe55f3ce4fbf41048b1ddecd6f5b24812545f8894adefa7",
      },
      {
        unique: deferred.flatMap((p) => p.ids),
        sha: "190a40d447bd223f30ff971d54aef78e88aa0f2b857e1a965fad63e90903e4a8",
      },
    ]),
);
