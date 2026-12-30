import { rulesPosition } from "@open-poke-dojo/rules";
import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { isDeckList, parseDeckList } from "@open-poke-dojo/cards/client";
import { queryEffectiveRetreat, readMatch } from "@open-poke-dojo/engine";
import { readPackage, sha256 } from "../src/index.js";
import { act, answer, permutation } from "./match.js";
import {
  actions,
  moves,
  starter,
  active,
  attach,
  attack,
  cycle,
  evolve,
  hosts,
  invoke,
  outside,
  pass,
  prints,
  prompt,
  resume,
  select,
  target,
} from "./batch-fixture.js";
import { tool, stadium } from "./batch-c-fixture.js";
const batch = readPackage(
  readFileSync(new URL("../../../content/packages/cn-standard-7.2-d.json", import.meta.url)),
  sha256,
);
const start = starter(batch.profiles.standard!, "cn:19959");
const list = `# Created by: tcg.mik.moe

# 宝可梦官方微信小程序卡组ID: wyfJ0p03snEj0hRSBQ

4 愿增猿 CSV8C 094
3 玛俐的捣蛋小妖 CSV10C 146
2 玛俐的诈唬魔 CSV10C 147
2 玛俐的长毛巨魔ex CSV10C 148
3 雪童子 CSV7C 057
2 雪妖女 CSV7C 059
1 含羞苞 CSV9.5C 004
1 米立龙 CSV8C 160
1 沙铃仙人掌 CSV10C 008
1 铁包袱 CSV6C 042
4 莉莉艾的决心 30thDC 040
4 派帕 CSV1C 123
3 奇树 CSV3C 123
2 老大的指令 30thDC 039
3 宝可平板 30thC 102
2 反击捕捉器 CSV6C 114
2 夜间担架 CSV8C 183
1 厉害钓竿 CSV1C 109
1 秘密箱 CSV8C 176
1 神奇糖果 CSVH1C 045
1 友好宝芬 CSV7C 177
3 尖钉镇道馆 CSV10C 216
2 招式学习器 进化 CSV5C 119
1 气球 CSV10.5C 082
1 招式学习器 退化 CSV5C 120
9 基本恶能量 CSVE1C DAR`;
test("the supplied deck list resolves exactly to the new preset", () => {
  const { cards, substitutions } = parseDeckList(
    list.replaceAll("\n", "\r\n\r\n"),
    batch.profiles.standard!.catalog,
    "standard",
  );
  expect(cards).toEqual(batch.presets[2]!.cards);
  expect(substitutions).toHaveLength(1);
  expect(cards.reduce((sum, c) => sum + c.count, 0)).toBe(60);
  for (const bad of [
    "# only",
    "1 愿增猿 CSV8C 095",
    "1 含羞苞 CSV8C 094",
    "0 愿增猿 CSV8C 094",
    list + "\n1 愿增猿 CSV8C 094",
  ])
    expect(() => parseDeckList(bad, batch.profiles.standard!.catalog, "standard")).toThrow();
  expect(
    parseDeckList(
      "1 愿增猿 CSV8C 94\n3 愿增猿 CSV8C 094/207",
      batch.profiles.standard!.catalog,
      "standard",
    ).cards,
  ).toEqual([cards[0]]);
});
test("hand evolution attaches only basic Darkness to the named line, then damages both recipients", () => {
  let s = cycle(
    start(["cn:20097", "cn:12383", "cn:20099", "cn:20097", "cn:17471"], {
      benchA: [3, 4],
      B: ["cn:19959", "cn:17537"],
      benchB: [1],
      tail: ["cn:21851", "cn:21851", "cn:21851"],
      tape: [permutation(42)],
    }),
  );
  s = evolve(s, "cn:20099", 0, "cn:12383");
  s = answer(resume(s), "A", { kind: "choose_option", option: 1 });
  expect(prompt(s).options).toHaveLength(3);
  for (const observer of outside)
    expect(readMatch(s, observer, DEFAULT_RULE_SCRIPTS)).toMatchObject({ prompt: null });
  s = select(s, "cn:21851", "cn:21851", "cn:21851");
  expect(prompt(s).options).toHaveLength(2);
  s = target(target(target(resume(s), 0), 1), 0);
  expect(active(s).attachments).toHaveLength(2);
  expect(s.players.A.attached).toBe(false);
  s = attack(resume(s), "E3674");
  expect(prompt(s).options).toHaveLength(1);
  s = target(resume(s), 0);
  expect(active(s).damageCounters).toBe(6);
  expect(s.players.B.bench[0]?.damageCounters).toBe(3);
  resume(s);
});
test("checkup stacks across hosts but excludes the same name and non-ability hosts", () => {
  let s = cycle(
    start(["cn:16223", "cn:16223", "cn:16225", "cn:16225", "cn:17471"], {
      benchA: [1, 4],
      B: ["cn:20097", "cn:17537"],
      benchB: [1],
    }),
  );
  s = pass(evolve(evolve(s, "cn:16225"), "cn:16225", 1));
  expect(
    [active(s), ...s.players.A.bench, active(s, "B"), ...s.players.B.bench].map(
      (e) => e.damageCounters,
    ),
  ).toEqual([0, 0, 2, 0, 2]);
  resume(s);
});

test("active-only top six privately offers just supporters, then shuffles", () => {
  let s = start(
    ["cn:17537", "cn:17537", ...Array<string>(12).fill("cn:16129"), "cn:12103", "cn:14776"],
    {
      benchA: [1],
      tape: [permutation(45)],
    },
  );
  expect(hosts(s, "F0009")).toEqual([0]);
  s = invoke(s, "F0009");
  expect(prompt(s).candidates).toHaveLength(6);
  expect(prompt(s).options).toHaveLength(1);
  for (const observer of outside)
    expect(readMatch(s, observer, DEFAULT_RULE_SCRIPTS)).toMatchObject({ prompt: null });
  s = select(resume(s), "cn:12103");
  expect(hosts(s, "F0009")).toEqual([]);
  expect(prints(s, s.players.A.hand)).toContain("cn:12103");
  expect(s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(1);
  resume(s);
});
test("stadium restricts search to the named line and spends the current player's quota", () => {
  let s = stadium(
    start(["cn:17471", "cn:20167"], {
      tail: ["cn:20097", "cn:20098", "cn:20099", "cn:16223"],
      tape: [permutation(45)],
    }),
    "cn:20167",
  );
  s = act(s, { kind: "use_stadium" });
  expect(prompt(s).options).toHaveLength(3);
  s = select(resume(s), "cn:20098");
  expect(s.players.A.stadiumUsed).toBe(true);
  expect(prints(s, s.players.A.hand)).toContain("cn:20098");
  resume(s);
});
test("bench-only switch lets the opponent choose and discards the source with its attachments", () => {
  expect(hosts(start(["cn:19959", "cn:15629"], { benchA: [1] }), "F0026")).toEqual([]);
  let s = start(["cn:15629", "cn:15629", "cn:22537"], {
    benchA: [1],
    B: ["cn:17471", "cn:16223", "cn:17537"],
    benchB: [1, 2],
  });
  expect(hosts(s, "F0026")).toEqual([1]);
  s = tool(s, "cn:22537", 1);
  expect(queryEffectiveRetreat(rulesPosition(s), s.players.A.bench[0]!)).toBe(0);
  s = invoke(s, "F0026", 1);
  const q = prompt(s, "B");
  expect(q.options).toHaveLength(2);
  s = answer(resume(s), "B", { kind: "select_target", target: String(q.options[1]) });
  expect(prints(s, s.players.A.discard)).toEqual(["cn:22537", "cn:15629"]);
  expect(prints(s, [active(s, "B").layers[0]!.card])).toEqual(["cn:17537"]);
  resume(s);
});
test("blind hand selection exposes one face only to the attacker before shuffling", () => {
  let s = cycle(
    attach(
      start(["cn:16223", "cn:21958"], {
        B: ["cn:19959", "cn:16129", "cn:20097"],
        tape: [[1, 0, 2, 3, 4, 5, 6], permutation(47)],
      }),
      "cn:21958",
    ),
  );
  s = attack(attach(s, "cn:16129"), "E0436");
  expect(prompt(s).candidates).toBeUndefined();
  s = answer(resume(s), "A", { kind: "choose_option", option: 0 });
  expect(prompt(s).candidates?.map((c) => c.print)).toEqual(["cn:20097"]);
  for (const observer of outside)
    expect(readMatch(s, observer, DEFAULT_RULE_SCRIPTS)).toMatchObject({ prompt: null });
  s = select(resume(s), "cn:20097");
  expect(prints(s, s.players.B.deck)).toContain("cn:20097");
  resume(s);
});
test("devolution returns one layer and discards the granted attack at turn end", () => {
  let s = start(["cn:19959", "cn:14777"], { B: ["cn:20097", "cn:20098"] });
  s = pass(cycle(attach(s, "cn:16129")));
  s = pass(evolve(s, "cn:20098"));
  s = attack(tool(s, "cn:14777"), "T0519");
  expect(active(s, "B").layers).toHaveLength(1);
  expect(prints(s, s.players.B.hand)).toContain("cn:20098");
  expect(prints(s, s.players.A.discard)).toContain("cn:14777");
  resume(s);
});

test("recognition keeps legacy numeric lists and OPD shares on their original paths", () => {
  for (const code of ["OPD3-ABC", "OPD1-1x1", "209 x 1, 1 x 59", "209x1\n1x59"])
    expect(isDeckList(code)).toBe(false);
  expect(isDeckList("2 招式学习器 退化 CSV5C 120")).toBe(true);
});
test("manual stage two offers an optional search, while TM evolution never triggers it", () => {
  const ready = evolve(
    cycle(
      start(["cn:19959", "cn:20097", "cn:20098", "cn:20099", "cn:14776"], {
        benchA: [1],
        tail: ["cn:20099", "cn:21851"],
        tape: [permutation(44)],
      }),
    ),
    "cn:20098",
    1,
  );
  const handEvolution = evolve(cycle(ready), "cn:20099", 1);
  expect(prompt(handEvolution).reason).toBe("optional_energy");
  const declined = answer(handEvolution, "A", { kind: "choose_option", option: 0 });
  expect(declined.players.A.deckEpoch).toBe(ready.players.A.deckEpoch);
  resume(declined);
  const fromDeck = attack(tool(attach(ready, "cn:16129"), "cn:14776"), "T0511.2");
  const end = select(select(fromDeck, "cn:20098"), "cn:20099");
  expect(end.current).toBe("B");
  expect(end.players.A.bench[0]?.layers).toHaveLength(3);
  expect(end.players.A.bench[0]?.attachments).toHaveLength(0);
  resume(end);
});
test("a failed search still shuffles and no opposing bench skips secondary damage", () => {
  let s = cycle(
    attach(
      start(["cn:20097", "cn:12383", "cn:20099", "cn:21851", "cn:21851"], {
        tape: [permutation(45)],
      }),
      "cn:21851",
    ),
  );
  s = answer(evolve(s, "cn:20099", 0, "cn:12383"), "A", { kind: "choose_option", option: 1 });
  expect(prompt(s).options).toEqual([]);
  const before = s.players.A.deckEpoch;
  s = select(s);
  expect(s.players.A.deckEpoch).toBe(before + 1);
  s = attack(attach(s, "cn:21851"), "E3674");
  expect(s.events.filter((e) => e.type === "damage")).toHaveLength(1);
  resume(s);
});
test("retreat lock overrides a free retreat and then expires", () => {
  let s = pass(
    attach(
      start(["cn:19959"], { B: ["cn:17537", "cn:22537", "cn:20097"], benchB: [2] }),
      "cn:16129",
    ),
  );
  s = tool(s, "cn:22537");
  expect(actions(s).some((a) => a.kind === "retreat")).toBe(true);
  s = attack(pass(s), "E1241");
  expect(actions(s).some((a) => a.kind === "retreat")).toBe(false);
  s = cycle(s);
  expect(actions(s).some((a) => a.kind === "retreat")).toBe(true);
  resume(s);
});
test("the attack lock only stops an evolved defender", () => {
  for (const evolved of [true, false]) {
    const setup = start(["cn:15629", "cn:21958"], {
      B: [evolved ? "cn:20097" : "cn:19959", "cn:20098", "cn:21851", "cn:21851"],
    });
    const turn = pass(attach(setup, "cn:21958"));
    const second = pass(attach(pass(attach(turn, "cn:21851")), "cn:16129"));
    const ready = attach(second, "cn:21851");
    const defender = evolved ? evolve(ready, "cn:20098") : ready;
    expect(moves(defender)).not.toHaveLength(0);
    const s = attack(attach(pass(defender), "cn:16129"), "E0065");
    expect(moves(s)).toEqual(evolved ? [] : ["E1241"]);
    resume(s);
  }
});
