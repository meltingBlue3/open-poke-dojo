import { createBatchSource } from "./card-batch-fixture.mjs";
import { cp, rm } from "node:fs/promises";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test } from "vitest";
import { packageBodySchema } from "../packages/cards/dist/index.js";
import { read, formatted, write, projection, shards } from "./card-batch-io.mjs";
import { protectHistory, appendReviewed } from "./card-batch-sync.mjs";
import { attackTemplate, classify } from "./card-batch-templates.mjs";
import { parseRow } from "./card-batch-facts.mjs";
let root, source, db;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "dojo-batch-test-"));
  source = join(root, "source");
  db = join(root, "cards.sqlite3");
  mkdirSync(join(source, "cards"), { recursive: true });
});
afterEach(() => rm(root, { recursive: true, force: true }));
const execute = promisify(execFile);
const runSyncCommand = (...args) => run("sync", ...args);
async function run(tool, ...args) {
  const cli = ["scripts/card-batch-" + tool + ".mjs", "--source", source];
  if (tool !== "sync") cli.push("--db", db);
  const { stdout } = await execute(process.execPath, [...cli, ...args], {
    encoding: "utf8",
    windowsHide: true,
  });
  return JSON.parse(stdout);
}
const tackle = { abilityName: "撞击", abilityText: "none", abilityCost: "11", abilityDamage: "20" };
function record(id, gid, name, changes = {}, kind = "1") {
  const shared = { id, yorenCode: gid, cardType: kind, commodityCode: "CSVM0" };
  const base = { ...shared, cardName: name, regulationMarkText: "G", collectionNumber: "003/100" };
  const poke = {
    evolveText: "基础",
    hp: 60,
    attribute: "11",
    retreatCost: 1,
    featureFlag: "2",
    abilityItemList: [tackle],
  };
  return {
    id,
    name,
    yoren_code: gid,
    card_type: kind,
    commodity_code: "CSVM0",
    list_json: JSON.stringify({ ...shared, name }),
    detail_json: JSON.stringify({ ...base, ...(kind === "1" ? poke : {}), ...changes }),
  };
}
function seed(data) {
  const sql = new DatabaseSync(db);
  try {
    sql.exec(
      "CREATE TABLE cards(id INTEGER PRIMARY KEY,name TEXT,yoren_code TEXT,card_type TEXT,commodity_code TEXT,list_json TEXT,detail_json TEXT)",
    );
    const stmt = sql.prepare("INSERT INTO cards VALUES (?,?,?,?,?,?,?)");
    for (const row of data) stmt.run(...Object.values(row));
  } finally {
    sql.close();
  }
}
const print = (gameplayId, sourceRow, collectorNumber) => ({
  gameplayId,
  printId: "cn:" + sourceRow,
  setCode: "CSVM0",
  collectorNumber,
});
async function shard(id, gid, name, edits = {}) {
  const d = {
    gameplayId: gid,
    definitionId: gid + ".v1",
    name,
    category: "pokemon",
    basic: true,
    stage: "basic",
    hp: 60,
    attribute: 11,
    retreat: 1,
    abilities: [],
    attacks: [{ id: "D1", name: "撞击", cost: [11], damage: 20 }],
    ...edits,
  };
  const data = { prints: [print(gid, id, "003/100")], revisions: [{ definition: d }] };
  const file = join(source, "cards", gid + ".json");
  write(file, await formatted(file, data));
  return file;
}
const effect = (text, damage = "20") => ({
  abilityItemList: [
    { abilityName: "试招", abilityText: text, abilityDamage: damage, abilityCost: "11" },
  ],
});
test("exact matches append without touching revision bytes; conflicting namesakes, HP, moves, costs and mirror variants cannot attach", async () => {
  const old = record(91001, "P163", "咕咕"),
    exact = record(91002, "P163", "咕咕", { collectionNumber: "004/100" }),
    mirror = record(91007, "P163", "咕咕");
  seed([
    old,
    exact,
    mirror,
    record(91003, "P163", "咕咕", { hp: 70, collectionNumber: "005/100" }),
    record(91004, "P163", "咕咕", { ...effect("none"), collectionNumber: "006/100" }),
    record(91005, "P206", "土龙弟弟", { collectionNumber: "010/100" }),
    record(91006, "P206", "土龙弟弟", {
      collectionNumber: "011/100",
      abilityItemList: [{ ...tackle, abilityCost: "11,11" }],
    }),
  ]);
  const file = await shard(old.id, "P163", "咕咕");
  await shard(91005, "P206", "土龙弟弟");
  const before = readFileSync(file, "utf8");
  await expect(run("reprints", "--out-report", db)).rejects.toThrow(/SQLite/);
  await expect(run("reprints", "--out-report", file)).rejects.toThrow(/source content/);
  const dry = await run("reprints", "--dry-run");
  expect(dry.new_prints).toBe(1);
  expect(dry.skipped_mismatch.map((x) => x.printId)).toEqual([
    "cn:91003",
    "cn:91004",
    "cn:91006",
    "cn:91007",
  ]);
  expect(dry.skipped_mismatch.find((x) => x.printId === "cn:91007")?.reason).toBe(
    "duplicate_set_collector_variant",
  );
  expect(dry.projection7_sha256).toBe(projection([exact]));
  expect(readFileSync(file, "utf8")).toBe(before);
  expect((await run("reprints", "--exclude-gids", "P163")).new_prints).toBe(0);
  expect((await run("reprints", "--gids", "P163", "--apply")).new_prints).toBe(1);
  expect(read(file).prints[0]).toEqual(JSON.parse(before).prints[0]);
  expect(read(file).prints.map((p) => p.printId)).toEqual(["cn:91001", "cn:91002"]);
  expect(readFileSync(file, "utf8").split('"revisions":')[1]).toBe(before.split('"revisions":')[1]);
  expect((await run("reprints", "--apply")).new_prints).toBe(0);
});
test("knockout energy must occur in one effect slot, never across the ex rule, attacks or abilities", () => {
  const gap = "ko_energy_transfer";
  const flags = (row) => classify(parseRow(row))[1];
  const charge = "选择1张基本能量，附着于这只宝可梦身上。";
  const ko = "受到对手宝可梦的招式的伤害而【昏厥】时，";
  const ability = (featureDesc) => ({ cardFeatureItemList: [{ featureDesc }] });
  const ruleText = "当宝可梦ex【昏厥】时，对手将拿取2张奖赏卡。";
  for (const slot of [effect(charge), ability(charge)])
    expect(flags(record(1, "P1", "试龙ex", { ruleText, ...slot }))).not.toContain(gap);
  expect(flags(record(2, "P2", "跨槽", { ...effect(ko), ...ability(charge) }))).not.toContain(gap);
  const split = [effect(ko), effect(charge)].flatMap((x) => x.abilityItemList);
  expect(flags(record(13257, "P823", "钢铠鸦", { abilityItemList: split }))).not.toContain(gap);
  const body = ko + "选择其身上附着的1张基本能量，转附于备战宝可梦身上。";
  const tools = { 11942: "学习装置", 16354: "沉重接力棒" };
  for (const [id, name] of Object.entries(tools))
    expect(flags(record(Number(id), "T", name, { ruleText: body }, "2"))).toContain(gap);
  const energy = { energyType: "2", ruleText: body };
  expect(flags(record(3, "N", "特殊能量", energy, "3"))).toContain(gap);
  const rescue = ability(ko + "将其身上附着的「基本【水】能量」全部放回手牌。");
  expect(flags(record(20009, "P367", "猎斑鱼", rescue))).toContain(gap);
});
test("five distinct planning buckets, complete lists and nonoverlapping workers", async () => {
  seed([
    record(91101, "P1", "一"),
    record(91102, "P1", "一"),
    record(91108, "P1alias", "一"),
    record(91103, "P2", "二", effect("给这只宝可梦也造成10点伤害。")),
    record(91104, "T1", "三", { ruleText: "从自己的牌库上方抽取2张卡牌。" }, "2"),
    record(91105, "T2", "四", { ruleText: "依次处理复杂规则。" }, "2"),
    record(91106, "T3", "五", { ruleText: "上个回合使用这个招式。" }, "2"),
    record(91107, "P1", "一", { hp: 80 }),
  ]);
  const out = join(root, "plan.json");
  const report = await run("cluster", "--out", out, "--split-workers", "2");
  expect(Object.values(report.counts)).toEqual([2, 1, 1, 1, 1]);
  expect(read(out).groups.bucket_vanilla_pokemon[0].printIds).toEqual([
    "cn:91101",
    "cn:91102",
    "cn:91108",
  ]);
  const [a, b] = ["a", "b"].map((x) => read(join(root, "worker-" + x + ".json")).items);
  expect(a.length + b.length).toBe(6);
  expect(a.every((x) => !b.some((y) => y.gameplayId === x.gameplayId))).toBe(true);
  const vanilla = ["--bucket", "bucket_vanilla_pokemon", "--limit", "1"];
  expect(
    (await run("cluster", "--out", out, "--split-workers", "2", ...vanilla)).workerSizes,
  ).toEqual([1, 0]);
});
test("scaffolds schema-valid vanilla and recoil, splits conflicting gameplay, isolates manual slots and refuses overwrite", async () => {
  seed([
    record(91201, "P1", "一"),
    record(91202, "P1", "一", effect("给这只宝可梦也造成10点伤害。")),
    record(91203, "P3", "三", effect("一个复杂的效果。")),
  ]);
  const out = join(root, "draft"),
    manifest = join(root, "manifest.json"),
    tests = join(out, "cases.test.ts");
  const items = ["cn:91201", "cn:91202", "cn:91203"].map((printId) => ({ printId }));
  write(manifest, JSON.stringify({ items }));
  expect((await run("scaffold", "--manifest", manifest, "--out", out)).manual).toEqual([
    "cn:91203",
  ]);
  expect(existsSync(out)).toBe(false);
  await run("scaffold", "--manifest", manifest, "--out", out, "--with-test", tests, "--write");
  const schema = packageBodySchema.pick({ prints: true, revisions: true });
  for (const g of ["P1", "P1.91202"])
    expect(schema.safeParse(read(join(out, g + ".json"))).success).toBe(true);
  expect(read(join(out, "P1.91202.json")).revisions[0].definition.attacks[0].recoil).toEqual({
    user: 10,
  });
  expect(read(join(out, "P3.manual.json")).TODO_MANUAL).not.toHaveLength(0);
  expect(readFileSync(tests, "utf8")).toContain("runCardScenario");
  await expect(run("scaffold", "--ids", "cn:91201", "--out", out, "--write")).rejects.toThrow();
});
test.each([
  ["抛掷2次硬币，造成正面次数×20点伤害。", "20×", "coin_count_per"],
  ["使对手的战斗宝可梦陷入【混乱】状态。", "20", "condition"],
  ["给对手的1只备战宝可梦，造成30点伤害。[备战宝可梦不计算弱点、抗性。]", "none", "bench_target"],
])("only complete templates emit executable fields: %s", (txt, damage, tag) => {
  expect(attackTemplate(effect(txt, damage).abilityItemList[0])?.tag).toBe(tag);
  expect(attackTemplate(effect(txt + "然后执行未知效果。", damage).abilityItemList[0])).toBeNull();
});
test("sync stages the real lock command in a temporary source clone; dry-run, apply, replay", async () => {
  await cp(resolve("content/source"), source, { recursive: true });
  const file = join(source, "reviewed-definitions.json"),
    old = read(file),
    removed = old.at(-1);
  write(file, JSON.stringify(old.slice(0, -1)) + "\n");
  const bytes = readFileSync(file);
  expect((await runSyncCommand("--dry-run")).addedDefinitions).toContain(removed);
  expect(readFileSync(file)).toEqual(bytes);
  expect((await runSyncCommand("--apply")).addedDefinitions).toContain(removed);
  expect(read(file)).toEqual(old);
  expect((await runSyncCommand("--apply")).changed).toEqual([]);
}, 180_000);
test("reviewed IDs are additive, history cannot be silently replaced", () => {
  const cards = [
    { revisions: ["Z", "A", "Z"].map((definitionId) => ({ definition: { definitionId } })) },
  ];
  expect(appendReviewed(["retired"], cards)).toEqual(["retired", "A", "Z"]);
  const prev = { formats: [{ id: "old", rules: {} }], rosters: [{ id: "deck", cards: "1x60" }] };
  expect(() => protectHistory(prev, { ...prev, formats: [] }, null)).toThrow(
    /Historical lock drift/,
  );
  expect(() => protectHistory(prev, { ...prev, rosters: [] }, null)).toThrow(/rosters/);
});
test("trainer and energy reprints normalize only verified boilerplate, retain rule and subtype differences", async () => {
  const ruleText = "从自己的牌库上方抽取2张卡牌。";
  const supporter = { trainerType: "2", trainerTypeText: "支援者", ruleText };
  const special = { energyType: "2", energyTypeText: "特殊能量", ruleText: "每次提供2个能量。" };
  const trainer = (id, over) => record(id, "T4", "护符", { ...supporter, ...over }, "2");
  const energy = (id, over) => record(id, "N4", "能量", { ...special, ...over }, "3");
  seed([
    trainer(91501, { collectionNumber: "001/100" }),
    trainer(91502, {
      collectionNumber: "002/100",
      ruleText: "从自己的牌库上方\n抽取2张卡牌。|在自己的回合只可以使用1张支援者卡。",
    }),
    trainer(91503, { collectionNumber: "003/100", ruleText: "从自己的牌库上方抽取3张卡牌。" }),
    trainer(91504, { collectionNumber: "004/100", trainerType: "1", trainerTypeText: "物品" }),
    energy(91505, { collectionNumber: "005/100" }),
    energy(91506, { collectionNumber: "006/100" }),
    energy(91507, { collectionNumber: "007/100", ruleText: "每次提供3个能量。" }),
  ]);
  await shard(91501, "T4", "护符", { category: "trainer", subtype: "supporter" });
  await shard(91505, "N4", "能量", { category: "energy", basic: false });
  const r = await run("reprints");
  expect(r.sample).toEqual(["cn:91502", "cn:91506"]);
  expect(r.skipped_mismatch.map((x) => x.printId)).toEqual(["cn:91503", "cn:91504", "cn:91507"]);
});
test("optional sync format path exercises the real lock validator; unknown print never touches source", async () => {
  await createBatchSource(source, "GC-000001");
  const format = "01-standard.json",
    file = join(source, "formats", format),
    bytes = readFileSync(file);
  const add = ["--format", format, "--add-prints"];
  expect((await runSyncCommand(...add, "cn:20662,cn:20666", "--apply")).changed).toEqual([]);
  await expect(runSyncCommand(...add, "cn:999999", "--apply")).rejects.toThrow(
    /Unregistered print: cn:999999/,
  );
  expect(readFileSync(file)).toEqual(bytes);
  const dst = shards(source).find((s) => s.prints.some((p) => p.printId === "cn:20662"));
  const { file: shardFile, ...content } = dst,
    template = dst.prints.find((p) => p.printId === "cn:20662");
  expect(template.gameplayId).toMatch(/^GC-\d{6}$/u);
  expect(dst.revisions[0].definition.definitionId).toBe(template.gameplayId + ".v1");
  for (const id of ["cn:91998", "cn:91999"]) content.prints.push({ ...template, printId: id });
  write(shardFile, JSON.stringify(content));
  const request = [...add, "cn:91998..91999"];
  expect((await runSyncCommand(...request)).addedPrints).toEqual(["cn:91998", "cn:91999"]);
  expect(readFileSync(file)).toEqual(bytes);
  const applied = await runSyncCommand(...request, "--apply");
  expect(applied.addedPrints).toEqual(["cn:91998", "cn:91999"]);
  expect(
    read(file).membership.exceptionGroups.some((g) =>
      g.printRanges.some((x) => x.includes("cn:91998..91999")),
    ),
  ).toBe(true);
  expect((await runSyncCommand(...request, "--apply")).changed).toEqual([]);
});
test("empty skills array normalizes identically to absent skills while non-empty skills stay distinct", async () => {
  seed([
    record(91601, "P906", "新叶喵", { collectionNumber: "001/100" }),
    record(91602, "P906", "新叶喵", { collectionNumber: "002/100", skills: [] }),
    record(91603, "P906", "新叶喵", {
      collectionNumber: "003/100",
      skills: [{ related: "vstar", type: "feature", name: "星耀测试", desc: "测试" }],
    }),
  ]);
  await shard(91601, "P906", "新叶喵");
  const r = await run("reprints");
  expect(r.sample).toEqual(["cn:91602"]);
  expect(r.skipped_mismatch.map((x) => [x.printId, x.reason])).toEqual([
    ["cn:91603", "source_gameplay_signature"],
  ]);
});
test("a printed bench-only attack uses its text damage, with strict target and amount checks", async () => {
  const text = "给对手的1只备战宝可梦，造成40伤害。[备战宝可梦不计算弱点、抗性。]";
  const targets = { zone: "opponent_bench" };
  const attack = { id: "E1", name: "试招", cost: [11], damage: 40, targets };
  const file = await shard(92101, "P01", "一", { attacks: [attack] });
  const changes = effect(text, "none");
  seed([
    record(92101, "P01", "一", changes),
    record(92102, "P01", "一", { ...changes, collectionNumber: "019/100" }),
  ]);
  expect((await run("reprints", "--dry-run")).new_prints).toBe(1);
  const invalidMoves = [
    { ...attack, damage: 30 },
    { ...attack, targets: undefined },
  ];
  for (const invalid of invalidMoves) {
    const data = read(file);
    data.revisions[0].definition.attacks = [invalid];
    write(file, await formatted(file, data));
    expect((await run("reprints", "--dry-run")).new_prints).toBe(0);
  }
});
test("a fossil reprint preserves the in-play ability and rejects missing or mismatched slots", async () => {
  const feature = { featureName: "甲壳", featureDesc: "这只宝可梦所受到的招式的伤害「-30」。" };
  const fossil = {
    trainerType: "1",
    trainerTypeText: "物品",
    ruleText: "这张卡牌可以作为基础宝可梦。",
    cardFeatureItemList: [feature],
  };
  const sourceCard = (id, collectionNumber) =>
    record(id, "T01", "化石", { ...fossil, collectionNumber }, "2");
  seed([sourceCard(92201, "003/100"), sourceCard(92202, "004/100")]);
  const file = await shard(92201, "T01", "化石", {
    category: "trainer",
    subtype: "item",
    asPokemon: { abilities: [{ id: "F1", name: feature.featureName }] },
  });
  const data = read(file);
  data.prints[0].slotText = { F1: feature.featureDesc };
  write(file, await formatted(file, data));
  expect((await run("reprints", "--dry-run")).new_prints).toBe(1);
  for (const abilities of [[], [{ id: "F1", name: "不同特性" }]]) {
    data.revisions[0].definition.asPokemon.abilities = abilities;
    write(file, await formatted(file, data));
    expect((await run("reprints", "--dry-run")).new_prints).toBe(0);
  }
  data.revisions[0].definition.asPokemon.abilities = [{ id: "F1", name: feature.featureName }];
  data.prints[0].slotText.F1 = "不同文本";
  write(file, await formatted(file, data));
  expect((await run("reprints", "--dry-run")).new_prints).toBe(0);
  data.prints[0].slotText.F1 = feature.featureDesc;
  write(file, await formatted(file, data));
  expect((await run("reprints", "--apply")).new_prints).toBe(1);
  expect(read(file).prints[1].slotText).toEqual({ F1: feature.featureDesc });
});
test.each([
  ["最多2张基本能量", "basic_energy", 2],
  ["最多3张宝可梦", "pokemon", 3],
  ["最多2张支援者", "supporter", 2],
  ["1张能量", "energy", 1],
])("only an explicit, revealed hand search can emit the %s template", (selection, filter, max) => {
  const txt = "选择自己牌库中" + selection + "，在给对手看过之后，加入手牌。并重洗牌库。";
  const get = (s, damage = "none") => attackTemplate(effect(s, damage).abilityItemList[0]);
  expect(get(txt)).toEqual({
    tag: "search",
    fields: {
      damage: 0,
      a5Effect: [{ kind: "search_deck", filter, max, reveal: true }, { kind: "shuffle_deck" }],
    },
  });
  expect(get(txt + "然后抽取1张卡牌。")).toBeNull();
  expect(get(txt.replace("加入手牌", "放于备战区"))).toBeNull();
  expect(get(txt.replace("在给对手看过之后，", ""))).toBeNull();
  expect(get(txt.replace(selection, "1张基本火能量"))).toBeNull();
  expect(get(txt, "20+")).toBeNull();
});
test("reprints match any reviewed print in a single-revision shard when the newest print lacks a source field", async () => {
  const rule = "当宝可梦ex【昏厥】时，对手将拿取2张奖赏卡。";
  seed([
    record(92301, "Y999", "试龙ex", { collectionNumber: "001/100", ruleText: rule }),
    record(92309, "Y999", "试龙ex", { collectionNumber: "009/100" }),
    record(92302, "Y999", "试龙ex", { collectionNumber: "002/100", ruleText: rule }),
    record(92303, "Y999", "试龙ex", { collectionNumber: "003/100", ruleText: rule, hp: 70 }),
  ]);
  const file = await shard(92301, "Y999", "试龙ex");
  const data = read(file);
  data.prints[0].text = rule;
  data.prints.push(print("Y999", 92309, "009/100"));
  write(file, await formatted(file, data));
  const before = readFileSync(file, "utf8");
  const applied = await run("reprints", "--apply");
  expect(applied.new_prints).toBe(1);
  expect(applied.sample).toEqual(["cn:92302"]);
  expect(applied.skipped_mismatch.map((x) => x.printId)).toEqual(["cn:92303"]);
  expect(read(file).prints.map((p) => p.printId)).toEqual(["cn:92301", "cn:92309", "cn:92302"]);
  expect(readFileSync(file, "utf8").split('"revisions":')[1]).toBe(before.split('"revisions":')[1]);
});
