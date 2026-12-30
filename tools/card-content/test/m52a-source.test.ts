import { comparePrintId } from "@open-poke-dojo/cards/print-id";
import { DatabaseSync } from "node:sqlite";
import { statSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { expect, test } from "vitest";
import {
  cleanSinglePrint,
  freezeSourceSnapshot,
  sha256Hex,
  type FrozenRawRecord,
  type RawCardRow,
} from "@open-poke-dojo/card-import";
import type { CardDefinition } from "@open-poke-dojo/engine";
import type { Authoring } from "../src/membership-schema.js";
import { derived, profile } from "./m52a-fixture.js";

const sourcePath = process.env["OPD_M52A_SOURCE_SQLITE"]?.trim();
const digest = (value: unknown) => sha256Hex(JSON.stringify(value));
const digests = {
  printIdsSha256: "75d8354bc0f9b9e4a35aad03ff37ac8be138ebd84f31593c0bfbac4bc1b38816",
  projection09Sha256: "6769c5f47dbe59542de9995f345c06da41c1c4b7dcd494bc2c2056db79ac2dee",
  sevenColumnSha256: "d3baf77eb159047a1f6ea1b6f9e4da8b27d4bc499950839e60d6c8337e18bf97",
};

function readSubset(
  product: string,
  sql = "SELECT * FROM cards WHERE commodity_code=? ORDER BY id",
) {
  if (!sourcePath) throw Error("OPD_M52A_SOURCE_SQLITE is required");
  // Never create SQLite sidecars or write to the user's source. An uncheckpointed snapshot
  // cannot be inspected using immutable=1; require a frozen copy in that case.
  if ((statSync(sourcePath + "-wal", { throwIfNoEntry: false })?.size ?? 0) !== 0)
    throw Error("Source WAL must be empty for read-only frozen subset verification");
  const db = new DatabaseSync(pathToFileURL(sourcePath).href + "?immutable=1", { readOnly: true });
  try {
    db.exec("PRAGMA query_only=ON");
    const rows = db.prepare(sql).all(product) as unknown as RawCardRow[];
    return freezeSourceSnapshot(rows, {
      sourceSystem: "wishlab-sqlite",
      dataset: "cards",
      region: "CN",
      language: "zh-CN",
      scopeKind: "subset_draft",
      expectedCommodities: [product],
      completeCredential: true,
      effectiveAt: "2026-12-25T00:00:00Z",
    });
  } finally {
    db.close();
  }
}

test.skipIf(!sourcePath)(
  "live CS1.5C source reproduces 141 print IDs, 55 identities and all cleaned raw slots",
  () => {
    const snapshot = readSubset("CS1.5C");
    expect(snapshot.digests).toEqual(digests);
    expect(snapshot.records.map((r) => r.printId)).toEqual(
      Array.from({ length: 141 }, (_, i) => 5184 + i),
    );
    expect(new Set(snapshot.records.map((r) => r.row.yoren_code)).size).toBe(55);
    expect(snapshot.batchBlockingErrors).toEqual([]);
    expect(snapshot.records.flatMap((r) => r.crossLocationIssues)).toEqual([]);
    const cleaned = snapshot.records.map(cleanSinglePrint);
    expect(cleaned.flatMap((r) => r.findings)).toEqual([]);
    expect(cleaned.filter((r) => r.baseFacts.printedCategory === "pokemon")).toHaveLength(103);
    expect(cleaned.filter((r) => r.baseFacts.printedCategory === "trainer")).toHaveLength(29);
    expect(cleaned.filter((r) => r.baseFacts.printedCategory === "energy")).toHaveLength(9);
    expect(cleaned.every((r) => r.baseFacts.regulationMarkText === "D")).toBe(true);
    const slots = cleaned.flatMap((r) => r.rawSlots);
    expect(slots).toHaveLength(217);
    const none = slots.filter((s) => s.rawText === "none");
    expect(none).toHaveLength(48);
    expect(none.every((s) => s.kind === "D")).toBe(true);
    const feature = snapshot.records.filter((r) => r.parsedDetail?.["featureFlag"] === "1");
    expect(feature).toHaveLength(40);
    expect(feature.every((r) => cleanSinglePrint(r).rawSlots.some((s) => s.kind === "F"))).toBe(
      true,
    );
    expect(digest(cleaned.map((r) => [r.printId, r.baseFacts, r.rawSlots, r.findings]))).toBe(
      "f455d3d5512edeb15801a0389a3d2f921a76c28f947e70ea111274aa70e75a0a",
    );
    const signatures = new Map<string, Set<string>>();
    for (const [i, r] of snapshot.records.entries()) {
      const signature = digest([
        cleaned[i]!.baseFacts,
        cleaned[i]!.rawSlots.map((s) => s.catalogSignature),
        r.parsedDetail?.["ruleText"],
      ]);
      const key = r.row.yoren_code!;
      const values = signatures.get(key) ?? new Set<string>();
      values.add(signature);
      signatures.set(key, values);
    }
    expect([...signatures.values()].every((v) => v.size === 1)).toBe(true);
  },
);

type Face = Authoring["prints"][number];
type Pokemon = Extract<CardDefinition, { category: "pokemon" }>;
const preservedText = new Set([5219, 5223, 5226, 5235, 5238]);
function checkPokemon(face: Face, def: Pokemon, raw: FrozenRawRecord) {
  const { baseFacts: f, rawSlots } = cleanSinglePrint(raw);
  const stage = (
    { 基础: "basic", "1阶进化": "stage1", "2阶进化": "stage2", V进化: "vmax" } as Record<
      string,
      string
    >
  )[f.evolveText!];
  expect(def).toMatchObject({
    hp: f.hp,
    attribute: f.attributeCode,
    retreat: f.retreatCost,
    basic: stage === "basic",
    stage,
    weakness: f.weaknessType
      ? { attribute: Number(f.weaknessType), factor: Number(f.weaknessFormula?.replace("×", "")) }
      : null,
    resistance: f.resistanceType
      ? { attribute: Number(f.resistanceType), amount: Math.abs(Number(f.resistanceFormula)) }
      : null,
  });
  const attacks = rawSlots.filter((s) => s.kind === "D" || s.kind === "E");
  const abilities = rawSlots.filter((s) => s.kind === "F");
  expect(def.attacks.map((a) => a.name)).toEqual(attacks.map((a) => a.rawName));
  expect(def.abilities.map((a) => a.name)).toEqual(abilities.map((s) => s.rawName));
  const text: Record<string, string> = {};
  for (const [i, slot] of attacks.entries()) {
    const a = def.attacks[i]!;
    expect(a.cost).toEqual(slot.cost?.knownCodes);
    expect(a.id.startsWith(slot.kind)).toBe(true);
    if (slot.damage?.kind === "number") expect(a.damage).toBe(slot.damage.baseValue);
    if (slot.rawText && slot.rawText !== "none") text[a.id] = slot.rawText;
  }
  for (const [i, slot] of abilities.entries()) text[def.abilities[i]!.id] = slot.rawText!;
  if (!preservedText.has(Number(face.printId.slice(3)))) expect(face.slotText ?? {}).toEqual(text);
  const rule = raw.parsedDetail?.["ruleText"];
  if (rule) {
    expect(face.text).toBe(rule);
    const vmax = stage === "vmax";
    expect(def.ruleTags).toContain(vmax ? "VMAX" : "V");
    expect(def.prizes).toBe(vmax ? 3 : 2);
  }
}

test.skipIf(!sourcePath)(
  "all 140 admitted product faces match cleaned category, source stats, ordered slots and rule box",
  () => {
    const snapshot = readSubset("CS1.5C");
    const faces = derived.body.prints.filter(
      (p) => p.setCode === "CS1.5C" && profile.content.prints[p.printId],
    );
    expect(faces).toHaveLength(140);
    // Independent print -> Bronze source family -> permanent Silver owner crosswalk.
    const owners = [...faces]
      .sort((a, b) => comparePrintId(a.printId, b.printId))
      .map((p) => [
        Number(p.printId.slice(3)),
        snapshot.recordById.get(Number(p.printId.slice(3)))!.row.yoren_code,
        p.gameplayId,
      ]);
    expect(digest(owners)).toBe("2bed043b6a16a847396c46ca213504245437ab93695450a7211cdb453fc7e56e");
    for (const face of faces) {
      const raw = snapshot.recordById.get(Number(face.printId.slice(3)))!;
      const { rawName, baseFacts, trainer, rawSlots } = cleanSinglePrint(raw);
      const def = profile.content.definitions[face.gameplayId]!;
      expect(face.collectorNumber).toBe(raw.parsedDetail?.["collectionNumber"]);
      expect(def.name).toBe(rawName);
      expect(def.category).toBe(baseFacts.printedCategory);
      if (def.category === "pokemon") checkPokemon(face, def, raw);
      if (def.category === "trainer") {
        expect(def.subtype).toBe(trainer?.adoptedSubtype);
        if (!preservedText.has(Number(face.printId.slice(3))))
          expect(face.text).toBe(trainer?.proprietaryText);
      }
      if (def.category === "energy" && !preservedText.has(Number(face.printId.slice(3))))
        expect(face.text).toBe(rawSlots[0]?.rawText);
    }
    // Same-collector physical row 5312 must stay outside the formal package, not
    // invalidate old 5226 via existing ambiguous crosswalk protection.
    expect(snapshot.recordById.get(5312)?.row.yoren_code).toBe("Y587");
    expect(snapshot.recordById.get(5312)?.parsedDetail?.["collectionNumber"]).toBe("043/055");
    expect(derived.body.prints.find((p) => p.printId === "cn:5312")).toBeUndefined();
  },
);

test.skipIf(!sourcePath)(
  "same-era CS1DC basic energy print evidence is separate and not a fabricated CS1.5C association",
  () => {
    const snapshot = readSubset(
      "CS1DC",
      "SELECT * FROM cards WHERE commodity_code=? AND id BETWEEN 10 AND 17 ORDER BY id",
    );
    expect(snapshot.digests.sevenColumnSha256).toBe(
      "3335446e7f208286af99f6aec02c0fd21e75e4ce11daa6652854e61d9d6cc7e8",
    );
    expect(snapshot.records.map((r) => cleanSinglePrint(r).baseFacts.attributeCode)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    for (const raw of snapshot.records) {
      const face = derived.body.prints.find((p) => p.printId === "cn:" + raw.printId)!;
      expect(face.setCode).toBe("CS1DC");
      expect(face.collectorNumber).toBe(raw.parsedDetail?.["collectionNumber"]);
      expect(face.productAliases).not.toContain("CS1.5C");
    }
  },
);
