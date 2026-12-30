import { comparePrintId, toCnSourceRow } from "../../cards/src/print-id.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, test } from "vitest";
import { authoringInput } from "../../../tools/card-content/src/authoring.js";
import { deriveMembership } from "../../../tools/card-content/src/membership.js";

const batch = [
  {
    gid: "GC-001457",
    mark: "G",
    ids: ["cn:14340", "cn:14385", "cn:14396", "cn:16041", "cn:16117", "cn:16940"],
  },
  {
    gid: "GC-001385",
    sourceSlot: "T0336",
    mark: "G",
    ids: ["cn:11934", "cn:12350", "cn:15475", "cn:15555", "cn:16879"],
  },
  {
    gid: "GC-001491",
    mark: "G",
    ids: [
      "cn:15638",
      "cn:15727",
      "cn:15739",
      "cn:16020",
      "cn:16119",
      "cn:16874",
      "cn:19397",
      "cn:19568",
    ],
  },
  { gid: "GC-001510", mark: "H", ids: ["cn:16257", "cn:16385", "cn:19319"] },
  {
    gid: "GC-000434",
    mark: "G",
    ids: ["cn:13205", "cn:13296", "cn:14099", "cn:14162", "cn:15265"],
  },
  {
    gid: "GC-000089",
    mark: "I",
    ids: [
      "cn:19956",
      "cn:23229",
      "cn:23230",
      "cn:23231",
      "cn:23232",
      "cn:23233",
      "cn:23234",
      "cn:23235",
    ],
  },
  { gid: "GC-000859", mark: "H", ids: ["cn:18731", "cn:19331", "cn:19485", "cn:20681"] },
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
const index = new Map(catalog.printIndex.map((row) => ["cn:" + row[0], row]));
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
  expect(standard.playablePrintIds).toContain("cn:13117");
  expect(body.formats.find((f) => f.id === "era-csve1c2")!.playablePrintIds).toContain("cn:13117");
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
      .sort(comparePrintId)
      .map((id) => Object.values(query.get(toCnSourceRow(id))!));
    expect(createHash("sha256").update(JSON.stringify(rows)).digest("hex")).toBe(
      "cdfbd05967f2df274a828b6c3d582319d8584f88bf7f2ca8ea8654c76de39dac",
    );
  } finally {
    db.close();
  }
});
