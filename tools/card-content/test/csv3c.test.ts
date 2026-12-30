import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parseDeckList } from "@open-poke-dojo/cards/client";
import { readPackage, sha256 } from "../src/index.js";
import { readMatch, type MatchState } from "@open-poke-dojo/engine";
import { act, answer, hand, permutation } from "./match.js";
import {
  actions,
  active,
  attach,
  attack,
  cycle,
  evolve,
  hosts,
  invoke,
  moves,
  outside,
  pass,
  prints,
  prompt,
  reject,
  resume,
  select,
  starter,
  target,
} from "./batch-fixture.js";

function loadPackage(version: string) {
  return readPackage(
    readFileSync(new URL(`../../../content/packages/${version}.json`, import.meta.url)),
    sha256,
  );
}
const batch = loadPackage("cn-multi-7.3-a");
const era = "era-csv3c";

test("the unified edition preserves the standard pool and all three standard rosters", () => {
  const old = loadPackage("cn-standard-7.2-d");
  expect(batch.formats).toEqual(["standard", era]);
  expect(batch.formatMeta[era]).toEqual({
    id: era,
    name: "无畏太晶 (CSV3C)",
    shortName: "CSV3C 无畏太晶",
    eraId: "CSV3C",
    startsOn: "2025-05-16",
    legalMarks: ["E", "F", "G"],
  });
  expect(batch.presets).toHaveLength(5);
  expect(batch.presets.filter((p) => p.format === "standard")).toEqual(old.presets);
  expect(batch.profiles.standard!.catalog).toEqual(old.profiles.standard!.catalog);
  expect(batch.profiles.standard!.content.definitions).toEqual(
    old.profiles.standard!.content.definitions,
  );
});

test.each([
  ["gardevoir-csv3c", ["基本超能量 CSVE1C PSY 将使用 30thDC PSY"]],
  [
    "lost-zone-box-csv3c",
    [
      "基本水能量 CSVE1C WAT 将使用 CSVH6C WAT",
      "基本超能量 CSVE1C PSY 将使用 30thDC PSY",
      "基本雷能量 CSVE1C LIG 将使用 30thDC LIG",
    ],
  ],
] as const)(
  "the supplied tcg.mik.moe export resolves to %s with only the verified substitutions",
  (id, substitutions) => {
    const list = readFileSync(new URL(`./fixtures/${id}.txt`, import.meta.url), "utf8");
    const preset = batch.presets.find((p) => p.id === id);
    expect(preset?.format).toBe(era);
    const parsed = parseDeckList(list, batch.profiles[era]!.catalog, era);
    expect(parsed.cards).toEqual(preset?.cards);
    expect(parsed.substitutions).toEqual(substitutions);
    expect(parsed.cards.reduce((n, c) => n + c.count, 0)).toBe(60);
    expect(() => parseDeckList(list, batch.profiles.standard!.catalog, "standard")).toThrow();
  },
);

const start = starter(batch.profiles[era]!, "cn:9827");
const stadium = (s: MatchState, id: string) =>
  act(s, { kind: "stadium", card: hand(s, s.current, id) });
const equip = (s: MatchState, target: number) =>
  act(s, { kind: "tool", target, card: hand(s, s.current, "cn:11000") });
test("a granted VSTAR search requires a V, can take any single card privately and spends the shared quota", () => {
  let s = start(["cn:10355", "cn:7318", "cn:8287", "cn:11000", "cn:11000", "cn:11000"], {
    benchA: [1, 2],
    tail: ["cn:10710"],
    tape: [permutation(45)],
  });
  s = equip(s, 0);
  expect(hosts(s, "T0548")).toEqual([]);
  s = equip(equip(s, 1), 2);
  expect(hosts(s, "T0548")).toEqual([1, 2]);
  const use = actions(s).find((a) => a.kind === "ability" && a.slot === "T0548" && a.target === 1)!;
  expect(use).toMatchObject({ attachment: 0 });
  s = act(s, use);
  const p = prompt(s);
  expect(p).toMatchObject({ zone: "deck", min: 1, max: 1, exact: 1 });
  expect(p.options).toHaveLength(46);
  reject(s, []);
  for (const viewer of outside)
    expect(JSON.stringify(readMatch(s, viewer, DEFAULT_RULE_SCRIPTS))).not.toContain("10710");
  s = select(resume(s), "cn:10710");
  expect(prints(s, s.players.A.hand)).toContain("cn:10710");
  expect(s.players.A.vstarUsed).toBe(true);
  expect(s.players.A.deckEpoch).toBe(2);
  for (const viewer of outside)
    expect(JSON.stringify(readMatch(s, viewer, DEFAULT_RULE_SCRIPTS))).not.toContain("10710");
  expect(hosts(resume(cycle(s)), "T0548")).toEqual([]);
});

test("a bench-reducing Stadium replacing a neutral one makes the incoming owner discard first", () => {
  const line = ["cn:9827", "cn:10355", "cn:10355", "cn:10963", "cn:9556", "cn:8287"],
    bench = [1, 2, 3, 4, 5];
  let s = start([...line, "cn:12785"], { B: [...line, "cn:11005"], benchA: bench, benchB: bench });
  s = stadium(pass(stadium(s, "cn:12785")), "cn:11005");
  expect(s.pendingOverflows.map((o) => o.seat)).toEqual(["B", "A"]);
  s = answer(resume(s), "B", { kind: "overflow", indices: [1] });
  expect(prompt(s, "A")).toMatchObject({ kind: "overflow", exact: 1 });
  s = answer(resume(s), "A", { kind: "overflow", indices: [4] });
  expect(resume(s).window).toBe("M");
  expect(prints(s, s.players.A.discard)).toEqual(["cn:12785", "cn:8287"]);
  expect(prints(s, s.players.B.discard)).toEqual(["cn:10355"]);
});

test("two Ralts and Kirlia identities keep their own attacks and can share the same evolution line", () => {
  let s = start(["cn:10963", "cn:6576", "cn:9827", "cn:6577"], {
    benchA: [2],
    tail: ["cn:6576", "cn:10964", "cn:10964"],
    tape: [permutation(42)],
  });
  s = cycle(attach(s, "cn:16129"));
  expect(moves(s)).toEqual(["E2738"]);
  s = evolve(s, "cn:6576");
  expect(moves(s)).toEqual(["E1895"]);
  s = attack(s, "E1895");
  expect(prompt(s)).toMatchObject({ filterDesc: "bench_named", max: 3 });
  s = pass(select(resume(s), "cn:10964", "cn:6576", "cn:10964"));
  expect(hosts(s, "F0017")).toEqual([2, 4]);
  s = evolve(s, "cn:6577", 2);
  expect(hosts(s, "F0305")).toEqual([2]);
  s = invoke(s, "F0305", 2);
  s = select(s, "cn:16129", "cn:16129");
  s = target(resume(s), 2);
  s = target(resume(s), 0);
  expect(active(s).attachments).toHaveLength(2);
  expect(s.players.A.bench[1]!.attachments).toHaveLength(1);
  expect(resume(s).players.A.attached).toBe(false);
});
