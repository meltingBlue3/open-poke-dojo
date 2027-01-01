import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { it } from "vitest";
import { challenge, finish } from "./scenarios.js";
it("T18 Consecutive_attack", () => {
  const s = challenge(1);
  finish(1, s);
  const terminal = answer(
    attack(cycle(stadium(start(["cn:31001", "cn:31040"], ["cn:209"]), "cn:31040")), "dance"),
    {
      kind: "prize",
      slot: 0,
    },
  );
  expect(terminal.next.type).toBe("ended");
  expect(
    terminal.events
      .slice(terminal.events.findLastIndex((x) => x.type === "attack"))
      .some((x) => x.type === "window" && ["Z", "C"].includes(x.window)),
  ).toBe(false);
});
it("T19 Coin_rounds", () => {
  const s = challenge(2);
  finish(2, s);
  const early = attack(
    cycle(start(["cn:31030", "cn:31002"], ["cn:209"], [1], [], [false, true])),
    "coin-early",
  );
  expect(early.random.cursor).toBe(3);
  expect(auto(pick(early, 1)).random.cursor).toBe(5);
});
it("T20 Sleep", () => {
  const s = challenge(3);
  finish(3, s);
});
it("T21 Survival", () => {
  const s = challenge(4);
  finish(4, s);
});
it("T22 Trainer_check", () => {
  const s = challenge(5);
  finish(5, s);
  for (const heads of [false, true])
    for (const id of ["cn:31036", "cn:9632"]) {
      const before = attack(cycle(start(["cn:31005"], ["cn:209", id], [], [], [heads])), "E4828");
      const pending = id === "cn:9632" ? stadium(before, id) : use(before, id);
      const done = auto(auto(pending));
      expect(done.players.B.supporterUsed).toBe(id === "cn:31036" && heads);
      expect(done.players.B.stadiumPlayed).toBe(id === "cn:9632" && heads);
      expect(done.random.cursor).toBe(4);
      if (!heads) expect(done.players.B.discard).toEqual(["B:1"]);
    }
});
it("T23 Borrow", () => {
  const s = challenge(6);
  finish(6, s);
});
it("T24 Harmony", () => {
  const s = challenge(7);
  finish(7, s);
});
it("T25 Switch", () => {
  const s = challenge(8);
  finish(8, s);
});
it("T26 Setup", () => {
  const s = challenge(9);
  finish(9, s);
});
it("T27 Burn", () => {
  const s = challenge(10);
  finish(10, s);
});
it("T28 Confusion", () => {
  const s = challenge(11);
  finish(11, s);
});
it("T29 Followup", () => {
  const s = challenge(12);
  finish(12, s);
});
it("T30 RPS", () => {
  const s = challenge(13);
  finish(13, s);
  for (const move of ["E1975", "E3562"]) {
    const first = attack(cycle(start(["cn:31030"], ["cn:31030"])), move);
    const next = step(step(first, "A", { kind: "rps", sign: "paper" }), "B", {
      kind: "rps",
      sign: "rock",
    });
    expect(active(next, "B").damageCounters).toBe(move === "E1975" ? 12 : 9);
    if (move === "E3562") expect(active(attack(next, "lethal")).damageCounters).toBe(0);
  }
});
it("T31 Rewrite", () => {
  const s = challenge(14);
  finish(14, s);
});
it("T32 Poison", () => {
  const s = challenge(15);
  finish(15, s);
});
it("T33 Exemption", () => {
  const s = challenge(16);
  finish(16, s);
});
it("T34 Boomerang", () => {
  const s = challenge(17);
  finish(17, s);
});
it("T35 Prize_batch", () => {
  const s = challenge(18);
  finish(18, s);
});
it.each([true, false])(
  "T35 last prize opportunity precedes victory (skipDecidedPromotion=%s)",
  (skipDecidedPromotion) => {
    const last = lastPrize(skipDecidedPromotion);
    expect(pick(last, 0).result?.winner).toBe("draw");
    const promoted = pick(last, 1);
    expect(currentPrompt(promoted).kind).toBe("promote");
    expect(answer(promoted, { kind: "promote", bench: 0 }).result?.winner).toBe("A");
  },
);
it("T36 Embrace", () => {
  const s = challenge(19);
  finish(19, s);
});
it("T37 Isolation", () => {
  const s = challenge(20);
  finish(20, s);
});

import { expect } from "vitest";
import {
  createMatch,
  lookup,
  advanceMatch,
  victory,
  handRefs,
  remainingHP,
} from "@open-poke-dojo/engine";
import { currentPrompt, command, step, permutation, opening } from "../src/index.js";
import {
  config,
  stadium,
  start,
  actions,
  pass,
  cycle,
  attach,
  active,
  use,
  attack,
  condition,
  answer,
  auto,
  pick,
} from "./scenarios.js";
it("T01 mutual then single redraw", () => {
  const c = config(["cn:209"], ["cn:209"]),
    miss = permutation();
  [miss[0], miss[12]] = [12, 0];
  c.random = { version: "scripted-tape-v1", tape: [true, miss, miss, permutation(), miss, miss] };
  let s = step(createMatch(c, DEFAULT_RULE_SCRIPTS).state, "A", { kind: "order", choice: "first" });
  s = step(s, "B", { kind: "placement", active: "B-2-0", bench: [] });
  expect(s.players.B.mulliganBonusMax).toBe(1);
  expect(s.events.filter((e) => e.type === "mulligan")).toHaveLength(3);
});
it("T02 first player exceptions", () => {
  const a = actions(start(["cn:31030", "cn:9001", "cn:30007", "cn:30006"], ["cn:209"], [3]));
  expect(a.filter((x) => ["attack", "trainer", "evolve"].includes(x.kind))).toEqual([
    { kind: "attack", attack: "early" },
  ]);
});
it("T03 second player attack and supporter precede evolution", () => {
  const a = actions(
    pass(start(["cn:209"], ["cn:31030", "cn:9001", "cn:30006", "cn:30007"], [], [2])),
  ).map((x) => x.kind);
  expect(a).toContain("trainer");
  expect(a).toContain("attack");
  expect(a).not.toContain("evolve");
});
it("T04 exhausting the deck by effect defers loss", () => {
  const s = use(
    start(["cn:209", "cn:30016"], ["cn:209"], [], [], [], [{ kind: "draw_cards", count: 46 }]),
  );
  expect(s.result).toBeNull();
  expect(cycle(s).result?.reason).toBe("deck_out");
});
it("T05 full bench asleep switch", () => {
  const s = use(
    attach(
      start(
        [
          "cn:209",
          "cn:209",
          "cn:209",
          "cn:209",
          "cn:9100",
          "cn:9100",
          "cn:9002",
          "cn:1",
          "cn:1",
          "cn:1",
          "cn:1",
          "cn:1",
          "cn:1",
          "cn:1",
        ],
        ["cn:209"],
        [1, 2, 3, 4, 5],
      ),
      "cn:1",
    ),
    "cn:9002",
  );
  expect(currentPrompt(s).options).toHaveLength(5);
  const sleeping = use(
    start(
      ["cn:209", "cn:30016", "cn:9002", "cn:209"],
      ["cn:209"],
      [3],
      [],
      [],
      [condition("sleep")],
    ),
  );
  expect(actions(sleeping).some((a) => a.kind === "retreat")).toBe(false);
  expect(currentPrompt(use(sleeping, "cn:9002")).kind).toBe("select_target");
});
function confused(first: boolean) {
  const c = config(
    ["cn:31030", "cn:30016"],
    ["cn:209"],
    [first, false],
    [condition("confusion", 3)],
  );
  const d = lookup(c.content, "cn:31030");
  if (d.category === "pokemon")
    d.attacks.find((a) => a.id === "early")!.script = "verify.declaration";
  return attack(use(opening(c)), "early");
}
it("T06 external failure consumes one flip", () => {
  const s = confused(false);
  expect(s.random.cursor).toBe(4);
  expect(active(s).damageCounters).toBe(0);
});
it("T07 confusion tails after successful check", () => {
  const s = auto(confused(true));
  expect(active(s).damageCounters).toBe(3);
  expect(s.events.some((e) => e.type === "attack")).toBe(false);
});
it("T08 failed attack text still counts as use", () => {
  const s = attack(cycle(start(["cn:31030"], ["cn:9100"], [], [], [false])), "tails");
  expect(s.events.some((x) => x.type === "attack")).toBe(true);
  expect(active(s, "B").damageCounters).toBe(0);
});
it("T09 pre damage vs post damage removal", () => {
  const s = cycle(attach(start(["cn:31030", "cn:9181"]), "cn:9181"));
  expect(["before", "after"].map((id) => active(attack(s, id), "B").damageCounters)).toEqual([
    10, 8,
  ]);
});
it("T10 simultaneous lethal counters settle in one batch", () => {
  const s = use(
    start(
      ["cn:209", "cn:30016"],
      ["cn:9100", "cn:209", "cn:209"],
      [],
      [1, 2],
      [],
      [{ kind: "sequence", forEach: "opponent", nodes: [{ kind: "place_counter", count: 6 }] }],
    ),
  );
  expect(currentPrompt(s).exact).toBe(2);
  expect(s.players.B.bench).toHaveLength(0);
});
it("T11 poison burn sleep process in order", () => {
  const s = pass(
    use(
      start(
        ["cn:9100", "cn:30016"],
        ["cn:209"],
        [],
        [],
        [true, true, true],
        [condition("poison"), condition("burn", 2), condition("sleep")],
      ),
    ),
  );
  const done = auto(auto(s));
  expect(active(done).damageCounters).toBe(3);
  expect(active(done).conditions).toMatchObject({
    exclusive: null,
    burn: null,
    poison: { counters: 1 },
  });
});
it("T12 paralysis replaces sleep only", () => {
  const s = use(
    start(
      ["cn:9100", "cn:30016"],
      ["cn:209"],
      [],
      [],
      [],
      [
        condition("poison"),
        condition("sleep"),
        { kind: "condition", side: "self", spec: { kind: "paralysis" } },
      ],
    ),
  );
  expect(active(s).conditions.exclusive?.kind).toBe("paralysis");
  expect(active(pass(s)).damageCounters).toBe(1);
});
it("T13 order H cards after simultaneous take", () => {
  const s = challenge(18);
  expect(currentPrompt(pick(s, 2)).reason).toBe("dream");
  expect(pick(s, 1).pendingPrizes).toHaveLength(1);
});
it("T14 shield persists through checkup only until opponent end", () => {
  const s = attack(cycle(attach(start(["cn:30003"]), "cn:1")), "steel");
  expect(s.modifiers[0]?.expires).toEqual({ seat: "B", turn: 2 });
  expect(pass(s).modifiers).toEqual([]);
});
it("T15 poison KO belongs to checkup", () => {
  const s = pass(
    use(start(["cn:209", "cn:30016"], ["cn:209"], [], [], [], [condition("poison", 6)])),
  );
  expect(s.events.find((x) => x.type === "knockout")).toMatchObject({ origin: "checkup" });
});
it("T16 wrong seat cannot answer private prompt", () => {
  const s = use(start(["cn:209", "cn:881"]), "cn:881");
  const d = command(s, "B", { kind: "select_cards", cards: handRefs(s, "A").slice(1, 3) });
  expect(advanceMatch(s, d, DEFAULT_RULE_SCRIPTS).status).toBe("rejected");
  expect(remainingHP(s, active(s))).toBe(60);
});
it("T17 all victory combinations are symmetric", () => {
  for (let i = 0; i < 16; i++) {
    const [P, Q, X, Y] = [1, 2, 4, 8].map((k) => !!(i & k)) as [boolean, boolean, boolean, boolean];
    const v = victory({ P, Q, X, Y });
    expect(victory({ P: Q, Q: P, X: Y, Y: X })).toBe(v === "A" ? "B" : v === "B" ? "A" : v);
  }
});

function lastPrize(skipDecidedPromotion: boolean) {
  const c = config(
    [
      "cn:209",
      "cn:31030",
      "cn:30016",
      "cn:1",
      "cn:1",
      "cn:1",
      "cn:1",
      "cn:1",
      "cn:1",
      "cn:1",
      "cn:1",
      "cn:1",
      "cn:31017",
    ],
    ["cn:209", "cn:9100"],
    [],
    [
      { kind: "sequence", forEach: "self", nodes: [{ kind: "place_counter", count: 6 }] },
      { kind: "sequence", forEach: "opponent", nodes: [{ kind: "place_counter", count: 6 }] },
    ],
  );
  const basic = lookup(c.content, "cn:209"),
    attacker = lookup(c.content, "cn:31030");
  if (basic.category !== "pokemon" || attacker.category !== "pokemon") throw Error();
  c.rules.skipDecidedPromotion = skipDecidedPromotion;
  basic.prizes = 5;
  attacker.attacks.find((a) => a.id === "lethal")!.a5Effect = [
    { kind: "sequence", forEach: "self", nodes: [{ kind: "place_counter", count: 17 }] },
  ];
  let s = use(opening(c, [1], [1]));
  for (let i = 0; i < 2; i++) s = answer(s, { kind: "prize", slots: [0, 1, 2, 3, 4] });
  for (let i = 0; i < 2; i++) s = answer(s, { kind: "promote", bench: 0 });
  s = attack(cycle(s), "lethal");
  s = answer(s, { kind: "prize", slot: 5 });
  return answer(s, { kind: "prize", slot: 5 });
}
