import { comparePrintId, toCnSourceRow } from "../../cards/src/print-id.js";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { findScriptResolutionErrors, type CardDefinition } from "@open-poke-dojo/engine";
import { authoringInput } from "../../../tools/card-content/src/authoring.js";
import { deriveMembership } from "../../../tools/card-content/src/membership.js";
import { DEFAULT_RULE_SCRIPTS } from "../src/index.js";

const batch = `
GC-001548 丹瑜 H - - 17376 17576 17617 17632 18183 19227 19234 19528
GC-001698 火箭队的兰斯 I - - 20164 20212 22059
GC-001589 祭典会场 H - - 17578 19229 19538 21899
GC-001636 阿蜜的目光 H - - 18773 18810 18826
GC-001463 招式学习器_暗中奇袭 G - - 14359 18180
GC-001488 招式学习器_临危一击 G - - 15256 15707
GC-000461 裹蜜虫 H 啃果虫 - 17401 19192 19349 21460 21461 21462 21463 21464 21465 21466
GC-000499 角金鱼 H - - 17427 19204 19370
GC-001135 绵绵泡芙 H - - 17462 19208 19411
GC-000502 金鱼王 H 角金鱼 - 19205 19371
GC-001246 啪咚猴 H 敲音猴 - 17398 19347
GC-001545 耿鬼ex H 鬼斯通 鬼斯 17047 21500
GC-001509 波荡水ex H - - 16240 16382 16405 16419 17287 19392 19594
GC-001511 铁头壳ex H - - 16277 16388 16407 16420 19422 19573
GC-001609 太乐巴戈斯ex H - - 18745 18802 18821 18832 19493 19585 19596
GC-001664 火箭队的超梦ex I - - 20036 20190 20219 20233 21276 21999
GC-001492 铁武者ex G - - 15653 15729 15740 15747 17058 19418 19572
GC-000430 铁毒蛾 G - - 15612 15716 19364
GC-001410 狂欢浪舞鸭ex G 涌跃鸭 润水鸭 12691 12797 12812 12820 13943 14041 15472
GC-000445 古剑豹 H - - 18623 20672 21874
GC-000464 裹蜜虫 I 啃果虫 - 19193 19964 21859
GC-000202 魔幻假面喵 G 蒂蕾喵 新叶喵 11838
GC-000212 炙烫鳄 G 呆火鳄 - 15611
GC-001772 椰蛋树 G 蛋蛋 - 14709
GC-001333 萨戮德 H - - 18584
GC-000215 润水鸭 G - - 11237 11238 11239 11240 11241 11243 11244 11245 12689
GC-000269 奥利纽 G 迷你芙 - 11842 11956 15998 16049
GC-000628 章鱼桶 G 铁炮鱼 - 14682 16972
GC-001212 沙丘娃 H - - 17294
GC-001215 噬沙堡爷 H 沙丘娃 - 17295
GC-000463 裹蜜虫 H 啃果虫 - 18582 19191
GC-000072 尼多后 G 尼多娜 尼多兰 11394
GC-000789 姆克鹰 G 姆克鸟 姆克儿 12762
GC-001453 音波龙ex G 嗡蝠 - 13972 14044 14334 14384
GC-001513 奇麒麟ex H 麒麟奇 - 16307 16391
`
  .trim()
  .split("\n")
  .map((row) => {
    const [gid, name, mark, parent, base, ...ids] = row.split(" ");
    return {
      gid: gid!,
      name: name!.replaceAll("_", " "),
      mark,
      parent,
      base,
      ids: ids.map((n) => "cn:" + n),
    };
  });
const digests = [
  "126af9e13036316da6e5a4cd49d53ffeb021f0320f118f51e3e55d7c0c8d76e1",
  "30ff62865bfae5c299856ce46376bab75c0c6b8306cdeff0c42e26d3c848844f",
  "bf17aa5233c58e6a79718135203f491b132015da821bca12709a1291db8d28ce",
];
const root = new URL("../../../", import.meta.url);
const catalog = JSON.parse(
  readFileSync(new URL("docs/specs/battle-rules/data/09-rule-coverage.json", root), "utf8"),
) as { printIndex: [number, string, string, string[], string[], string[], string][] };
const index = new Map(catalog.printIndex.map((p) => ["cn:" + p[0], p]));
const { body } = deriveMembership(
  authoringInput(fileURLToPath(new URL("content/source", root))),
  false,
);
const standard = body.formats.find((f) => f.id === "standard")!;
const binding = new Map<string, string>(
  standard.effectiveDefinitions.map((b) => [b.gameplayId, b.definitionId]),
);
const definitions = new Map<string, CardDefinition>(
  body.revisions.map((r) => [r.definition.definitionId, r.definition]),
);
const available = [...binding.values()].map((id) => definitions.get(id)!);
const selected = batch.map(({ gid }) => definitions.get(binding.get(gid)!)!);
const ids = batch.flatMap((e) => e.ids);
const prints = body.prints.filter((p) => ids.includes(p.printId));
test.each(batch)(
  "$gid binds all reviewed prints and its complete evolution chain",
  ({ gid, name, mark, parent, base, ids }) => {
    const d = definitions.get(binding.get(gid)!)!;
    expect(d).toMatchObject({ gameplayId: gid, definitionId: gid + ".v1", name });
    // M7.22a verified this promo against the printed cost. Keep the M7.14 evidence set frozen.
    const registered = gid === "GC-001513" ? [...ids, "cn:22389"] : [...ids];
    expect(
      body.prints
        .filter((p) => p.gameplayId === gid)
        .map((p) => p.printId)
        .sort(comparePrintId),
    ).toEqual(registered.sort(comparePrintId));
    for (const id of ids) {
      const face = index.get(id)!;
      expect([face[1], face[6]]).toEqual([name, mark]);
      expect(standard.playablePrintIds).toContain(id);
      if (d.category === "pokemon")
        expect([...d.attacks, ...d.abilities].map((a) => a.id)).toEqual(face[3]);
    }
    if (d.category !== "pokemon") return;
    expect(d.evolvesFrom ?? "-").toBe(parent);
    expect(d.skipFrom ?? "-").toBe(base);
    expect(d.stage).toBe(parent === "-" ? "basic" : base === "-" ? "stage1" : "stage2");
    if (d.basic) return;
    expect(
      available.some(
        (p) => p.category === "pokemon" && p.basic && p.name === (base === "-" ? parent : base),
      ),
    ).toBe(true);
    if (base !== "-")
      expect(
        available.some(
          (p) =>
            p.category === "pokemon" &&
            p.stage === "stage1" &&
            p.name === parent &&
            p.evolvesFrom === base,
        ),
      ).toBe(true);
  },
);
const hash = (x: unknown) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
test("distinct faces and resolved script references", () => {
  expect(new Set(prints.map((p) => p.setCode + "/" + p.collectorNumber)).size).toBe(124);
  expect(new Set(ids).size).toBe(124);
  expect(new Set(selected.map((d) => d.definitionId)).size).toBe(35);
  expect(
    findScriptResolutionErrors(
      {
        version: "m7.14",
        definitions: Object.fromEntries(selected.map((d) => [d.gameplayId, d])),
        prints: Object.fromEntries(
          prints.map((p) => [
            p.printId,
            { ...p, gameplayId: definitions.get(binding.get(p.gameplayId)!)!.gameplayId },
          ]),
        ),
      },
      undefined,
      DEFAULT_RULE_SCRIPTS,
    ),
  ).toEqual([]);
});
// Optional offline source verification. Never normalize either JSON string before hashing.
const dbPath = process.env.OPD_BATCH_SQLITE;
test.skipIf(!dbPath)(
  "seven raw columns of primary prints, unique reprints and the complete batch",
  async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const url = pathToFileURL(dbPath!);
    url.search = "?mode=ro&immutable=1";
    const db = new DatabaseSync(url.href, { readOnly: true });
    try {
      db.exec("PRAGMA query_only=ON");
      const query = db.prepare(
        "SELECT id,name,yoren_code,card_type,commodity_code,list_json,detail_json FROM cards WHERE id=?",
      );
      const project = (keys: string[]) =>
        hash(
          [...keys].sort(comparePrintId).map((id) => Object.values(query.get(toCnSourceRow(id))!)),
        );
      expect([
        project(batch.map((e) => e.ids[0]!)),
        project(batch.flatMap((e) => e.ids.slice(1))),
        project(ids),
      ]).toEqual(digests);
    } finally {
      db.close();
    }
  },
);
