import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, test } from "vitest";
import { authoringInput } from "../../../tools/card-content/src/authoring.js";
import { deriveMembership } from "../../../tools/card-content/src/membership.js";

const batch = [
  { gid: "GC-001457", mark: "G", ids: [14340, 14385, 14396, 16041, 16117, 16940] },
  { gid: "GC-001385", sourceSlot: "T0336", mark: "G", ids: [11934, 12350, 15475, 15555, 16879] },
  { gid: "GC-001491", mark: "G", ids: [15638, 15727, 15739, 16020, 16119, 16874, 19397, 19568] },
  { gid: "GC-001510", mark: "H", ids: [16257, 16385, 19319] },
  { gid: "GC-000434", mark: "G", ids: [13205, 13296, 14099, 14162, 15265] },
  { gid: "GC-000089", mark: "I", ids: [19956, 23229, 23230, 23231, 23232, 23233, 23234, 23235] },
  { gid: "GC-000859", mark: "H", ids: [18731, 19331, 19485, 20681] },
];
const root = new URL("../../../", import.meta.url);
const { body } = deriveMembership(
  authoringInput(fileURLToPath(new URL("content/source", root))),
  false,
);
const standard = body.formats.find((f) => f.id === "standard")!;
const catalog = JSON.parse(
  readFileSync(new URL("docs/specs/battle-rules/data/09-rule-coverage.json", root), "utf8"),
) as { printIndex: [number, string, string, string[], string[], string[], string][] };
const index = new Map(catalog.printIndex.map((row) => [row[0], row]));
test.each(batch)(
  "$gid has unique standard faces with reviewed slots",
  ({ gid, mark, ids, sourceSlot }) => {
    const bindings = standard.effectiveDefinitions.filter((b) => b.gameplayId === gid);
    expect(bindings).toHaveLength(1);
    const d = body.revisions.find(
      (r) => r.definition.definitionId === bindings[0]!.definitionId,
    )!.definition;
    const slots =
      d.category === "pokemon" ? [...d.attacks, ...d.abilities].map((a) => a.id) : [sourceSlot];
    const prints = body.prints.filter((p) => p.gameplayId === gid && ids.includes(p.printId));
    expect(prints).toHaveLength(ids.length);
    expect(new Set(prints.map((p) => p.setCode + "/" + p.collectorNumber)).size).toBe(ids.length);
    for (const id of ids) {
      expect(standard.playablePrintIds).toContain(id);
      const face = index.get(id)!;
      expect([face[1], face[3], face[6]]).toEqual([d.name, slots, mark]);
    }
  },
);
test("historical Electric Generator stays playable in both Standard and its original era", () => {
  expect(standard.playablePrintIds).toContain(13117);
  expect(body.formats.find((f) => f.id === "era-csve1c2")!.playablePrintIds).toContain(13117);
});
const path = process.env.OPD_BATCH_SQLITE;
test.skipIf(!path)("seven raw columns match the reviewed axes", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const url = pathToFileURL(path!);
  url.search = "?mode=ro&immutable=1";
  const db = new DatabaseSync(url.href, { readOnly: true });
  try {
    db.exec("PRAGMA query_only=ON");
    const query = db.prepare(
      "SELECT id,name,yoren_code,card_type,commodity_code,list_json,detail_json FROM cards WHERE id=?",
    );
    const rows = batch
      .flatMap((b) => b.ids)
      .sort((a, b) => a - b)
      .map((id) => Object.values(query.get(id)!));
    expect(createHash("sha256").update(JSON.stringify(rows)).digest("hex")).toBe(
      "cdfbd05967f2df274a828b6c3d582319d8584f88bf7f2ca8ea8654c76de39dac",
    );
  } finally {
    db.close();
  }
});
