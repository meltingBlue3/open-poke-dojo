import { test, expect } from "vitest";
import {
  borrowedAttackRef,
  collectDefinitionScripts,
  queryEffectiveMaxHP,
  readMatch,
  advanceMatch,
  type EffectNode,
  top,
  restoreMatch,
  canLeaveDiscard,
} from "@open-poke-dojo/engine";
import { effectNode } from "@open-poke-dojo/cards";
import { BattleViewEnvelopeSchema, buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import { command, currentPrompt, permutation } from "../src/index.js";
import { game, skill, hit, item, mute, scripts, body } from "./m721-fixture.js";
import { mon, energy, trainer, drive } from "./dsl-composability-fixture.js";
const tool = { ...trainer("gear", []), subtype: "pokemon_tool" };
const timed = (kind: "attack_cost_delta" | "remove_weakness"): EffectNode => ({
  kind: "modifier",
  side: kind === "remove_weakness" ? "self" : "opponent",
  modifier: { kind, value: 1, scope: "entity", duration: "until_end_of_opponent_next_turn" },
});
const attacks = (g: ReturnType<typeof game>) =>
  g.actions().flatMap((a) => (a.kind === "attack" ? [a.attack] : []));
const stage = { ...mon("middle"), stage: "stage1", basic: false, evolvesFrom: "base" };
const last = { ...mon("last"), stage: "stage2", basic: false, evolvesFrom: "middle" };
const base = mon("base");
test.each(["attack_cost_delta", "remove_weakness"] as const)(
  "M7.21 bounded modifier %s",
  (kind) => {
    const node = timed(kind);
    if (node.kind !== "modifier") throw Error();
    expect(effectNode.safeParse(node).success).toBe(true);
    const invalid = trainer("bad", [{ ...node, modifier: { ...node.modifier, value: 0 } }]);
    expect(collectDefinitionScripts(invalid, scripts).errors).toContain("invalid timed modifier");
    for (const bad of [
      { scope: "global" },
      { duration: "while_in_play" },
      { value: 0 },
      { value: 61 },
    ])
      expect(
        effectNode.safeParse({ ...node, modifier: { ...node.modifier, ...bad } }).success,
      ).toBe(false);
  },
);
test.each([
  [2, 3],
  [2, 11],
  [3, 11],
  [4, 4],
])("M7.21 real units %i/%i", (x, y) => {
  const g = game(
    [
      {
        ...base,
        attacks: [
          { ...hit("tri"), cost: [2, 3, 11] },
          { ...hit("rewrite"), cost: [2, 3, 11], script: "rewrite" },
        ],
      },
      { ...tool, script: "waive" },
      { ...energy("pair"), basic: false, provides: [x, y] },
      trainer("mute", [], "suppress_tools"),
    ],
    ["cn:3", "cn:4", "cn:5", "cn:6"],
  );
  g.run({ kind: "attach", card: g.ref("pair"), target: 0 });
  expect(attacks(g)).toEqual(["rewrite"]);
  g.run({ kind: "tool", card: g.ref("gear"), target: 0 });
  expect(attacks(g).includes("tri")).toBe(x !== 4);
  g.run({ kind: "stadium", card: g.ref("mute") });
  expect(attacks(g)).toEqual(["rewrite"]);
});
test.each(["item", "pokemon_tool", "stadium", "energy"])("M7.21 hand gate %s", (subtype) => {
  const candidate =
    subtype === "energy" ? { ...energy("ace"), basic: false } : { ...trainer("ace", []), subtype };
  const g = game(
    [
      { ...base, abilities: [skill("gate")] },
      tool,
      { ...candidate, ruleTags: ["ace_spec"] },
      trainer("off", [], "suppress_tools"),
    ],
    ["cn:3", "cn:4"],
    { B: ["cn:2", "cn:5", "cn:6"] },
  );
  g.run({ kind: "tool", card: g.ref("gear"), target: 0 });
  g.pass();
  const offered = () => JSON.stringify(g.actions()).includes(g.ref("ace"));
  expect(offered()).toBe(false);
  g.run({ kind: "stadium", card: g.ref("off") });
  expect(offered()).toBe(subtype !== "stadium");
  if (subtype === "stadium") {
    g.pass();
    g.pass();
    expect(offered()).toBe(true);
  }
});
test("M7.21 hand timing and alternate predecessor are independent", () => {
  const g = game(
    [
      { ...base, abilities: [skill("speed")] },
      stage,
      { ...mon("alt"), abilities: [skill("alias")] },
      mute,
    ],
    ["cn:3", "cn:5", "cn:4", "cn:4", "cn:6"],
    { bench: 1 },
  );
  const targets = () => g.actions().flatMap((a) => (a.kind === "evolve" ? [a.target] : []));
  expect(targets()).toEqual([0, 0]);
  g.run({ kind: "evolve", card: g.ref("middle"), target: 0 });
  g.pass();
  g.pass();
  expect(targets()).toEqual([1]);
  g.run({ kind: "stadium", card: g.ref("quiet") });
  expect(targets()).toEqual([]);
});
test.each(["chain", "single"])(
  "M7.21 deck %s checks timing, keeps the host and shuffles once",
  (id) => {
    const n = id === "chain" ? 2 : 1;
    const g = game(
      [base, stage, last, item(id), { ...mon("striker"), attacks: [hit("ping")] }],
      ["cn:3", "cn:6", "cn:6"],
      { B: ["cn:7"], tail: ["cn:1", "cn:4", "cn:5"], tape: [permutation().slice(0, 45 - n)] },
    );
    g.attach();
    const host = g.s.players.A.active!;
    g.play(id);
    expect(g.s.players.A.deckEpoch).toBe(1);
    g.pass();
    g.attack("ping");
    g.play(id);
    expect(g.s.players.A.active).toMatchObject({
      id: host.id,
      attachments: host.attachments,
      damageCounters: 1,
      formGeneration: 1 + n,
    });
    expect(g.s.players.A.active!.layers).toHaveLength(n + 1);
    expect(g.s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(1);
  },
);
test("M7.21 public layer and named bench attacks require payment and effective grants", () => {
  const g = game(
    [
      { ...base, abilities: [skill("speed")], attacks: [hit("old")] },
      stage,
      { ...mon("team1"), abilities: [skill("share")], attacks: [{ ...hit("paid"), cost: [4] }] },
      { ...mon("stranger"), attacks: [hit("unrelated")] },
      mute,
    ],
    ["cn:3", "cn:5", "cn:6", "cn:4", "cn:7"],
    { bench: 2 },
  );
  g.run({ kind: "evolve", card: g.ref("middle"), target: 0 });
  const old = borrowedAttackRef("share", "cn:3", "old"),
    paid = borrowedAttackRef("share", "cn:5", "paid");
  expect(attacks(g)).toEqual([old]);
  g.attach();
  expect(attacks(g)).toEqual([paid, old]);
  const result = g.attack(old);
  expect(result.players.A.turnAttacks).toMatchObject([{ slot: "old", attacker: "middle" }]);
  g.pass();
  g.run({ kind: "stadium", card: g.ref("quiet") });
  expect(attacks(g)).toEqual([]);
});
const copy = { ...hit("copy", 0), script: "copy" };
const guard = {
  ...hit("guard"),
  cost: [2, 2],
  script: "lock",
  a5Effect: [timed("remove_weakness"), timed("attack_cost_delta")],
};
test("M7.21 discarded attack executes once, reduces weakness and locks the actual name", () => {
  const g = game(
    [
      {
        ...mon("lead", ["ancient"]),
        weakness: { attribute: 4, factor: 2 },
        attacks: [copy, { ...guard, cost: [] }],
      },
      { ...mon("source"), attacks: [guard, copy] },
      { ...mon("rival"), attacks: [hit("ping")] },
    ],
    ["cn:3"],
    { B: ["cn:5"], tail: ["cn:4"] },
  );
  const s = g.attack("copy");
  expect(currentPrompt(s).options).toEqual(["guard"]);
  const env = () =>
    buildBattleViewEnvelope(
      g.s,
      { role: "player", seat: "A" },
      "solo_mirror",
      () => "token",
      undefined,
      undefined,
      scripts,
    );
  expect(BattleViewEnvelopeSchema.safeParse(env()).success).toBe(true);
  g.run({ kind: "resolve", index: 0 });
  expect(env().view.players.A.active).toMatchObject({ weaknessRemoved: true });
  expect(attacks(g)).toEqual([]);
  g.attach();
  g.attack("ping");
  expect(g.s.players.A.active!.damageCounters).toBe(1);
  expect(g.s.players.A.previousAttacks).toEqual([
    {
      user: g.s.players.A.active!.id,
      slot: "guard",
      name: "guard",
      attacker: "lead",
      basic: true,
      attribute: 4,
      ruleTags: ["ancient"],
    },
  ]);
  expect(attacks(g)).toEqual(["copy"]);
  expect(g.s.modifiers).toEqual([]);
  g.pass();
  g.pass();
  expect(attacks(g)).toContain("guard");
});
test("M7.21 no recursive or rule-box copy, extra personal turn rotates history", () => {
  const extra = { ...hit("extra"), a5Effect: [body("extra")] };
  const g = game(
    [
      { ...base, attacks: [copy, extra] },
      { ...mon("target"), ruleTags: ["ex"], attacks: [hit("forbidden")] },
    ],
    ["cn:3"],
    { tail: ["cn:1", "cn:4"] },
  );
  g.attack("extra");
  expect(g.s.players.A.previousAttacks?.[0]?.slot).toBe("extra");
  g.attack("copy");
  expect(g.s.current).toBe("B");
  expect(g.s.players.B.active!.damageCounters).toBe(1);
});
test.each(["fresh", "retain"])("M7.21 replace %s", (id) => {
  const g = game(
    [base, item(id), { ...mon("striker"), attacks: [hit("ping")] }, { ...tool, hpBonus: 40 }],
    ["cn:3", "cn:4", "cn:6"],
    {
      B: ["cn:5"],
      tail: ["cn:1", "cn:2"],
      tape: [permutation().slice(0, 44)],
    },
  );
  g.attach();
  g.run({ kind: "tool", card: g.ref("gear"), target: 0 });
  g.pass();
  g.attack("ping");
  const old = g.s.players.A.active!;
  g.play(id);
  const p = g.s.players.A;
  expect(p.active!.id).not.toBe(old.id);
  expect(p.discard).toContain(top(old));
  expect(p.active!.damageCounters).toBe(Number(id === "retain"));
  expect(p.active!.attachments).toHaveLength(id === "retain" ? 2 : 0);
  expect(queryEffectiveMaxHP({ ...g.s, behaviors: scripts }, p.active!)).toBe(
    id === "retain" ? 140 : 100,
  );
  expect(p.discard.includes(old.attachments[0]!.card)).toBe(id === "fresh");
  expect(p.deckEpoch).toBe(2);
});
test.each([true, false])("M7.21 one prize coin for two sources %s", (coin) => {
  const g = game(
    [
      { ...base, attacks: [hit("ko", 120)] },
      { ...mon("watch"), abilities: [skill("bonus")] },
    ],
    ["cn:3", "cn:4", "cn:4"],
    { bench: 2, B: ["cn:2", "cn:2"], otherBench: 1, tape: [coin] },
  );
  const s = g.attack("ko");
  expect(s.events.find((e) => e.type === "knockout")).toMatchObject({ prizes: coin ? 2 : 1 });
  expect(s.random.records.filter((r) => r.purpose === "knockout:group")).toHaveLength(1);
  expect(drive(s, scripts)).toBeGreaterThan(0);
});
test("M7.21 discard eligibility and atomic movement agree, attack text can recover", () => {
  const recover: EffectNode = {
    kind: "recover_discard",
    filters: ["pokemon"],
    max: 1,
    destination: "hand",
  };
  const g = game(
    [
      { ...base, attacks: [{ ...hit("get"), a5Effect: [recover] }] },
      { ...mon("sealed"), script: "seal" },
      { ...mon("block"), abilities: [skill("aura")] },
      item("mill"),
      trainer("get", [recover]),
      item("blocked"),
    ],
    ["cn:3", "cn:6", "cn:7", "cn:8"],
    { B: ["cn:5"], tail: ["cn:4", "cn:2"] },
  );
  g.play("mill");
  const s = g.s,
    [sealed, other] = s.players.A.discard;
  for (const to of ["deck", "hand"] as const)
    expect(canLeaveDiscard({ ...s, behaviors: scripts }, sealed!, to, "attack")).toBe(false);
  expect(canLeaveDiscard({ ...s, behaviors: scripts }, other!, "hand", "ability")).toBe(false);
  expect(g.actions()).not.toContainEqual({ kind: "trainer", cards: [g.ref("get")] });
  expect(
    advanceMatch(s, command(s, "A", { kind: "trainer", cards: [g.ref("blocked")] }), scripts)
      .status,
  ).toBe("unresolved_ruling");
  expect(currentPrompt(g.attack("get")).options).toHaveLength(1);
  g.run({ kind: "select_cards", cards: currentPrompt(g.s).options.map(String) });
  expect(g.s.players.A.hand).toContain(other);
  expect(
    restoreMatch({ ...s, manifest: { ...s.manifest, engineVersion: "0.5.0" } }, s.config, scripts)
      .status,
  ).not.toBe("restored");
});

test.each(["retreat", "evolve"])("M7.21 timed effects end on %s", (mode) => {
  const shield = timed("remove_weakness");
  if (shield.kind !== "modifier") throw Error();
  const g = game(
    [
      {
        ...mon("source"),
        attacks: [
          {
            ...hit("tag"),
            a5Effect: [timed("attack_cost_delta"), { ...shield, side: "opponent" }],
          },
        ],
      },
      { ...base, abilities: [skill("speed")] },
      stage,
    ],
    ["cn:3"],
    { B: ["cn:4", "cn:2", "cn:5"], otherBench: 1 },
  );
  g.attack("tag");
  expect(g.s.modifiers).toHaveLength(2);
  if (mode === "retreat") g.run({ kind: "retreat", bench: 0, discard: [] });
  else g.run({ kind: "evolve", card: g.ref("middle"), target: 0 });
  expect(g.s.modifiers).toHaveLength(0);
});
test("M7.21 suppressed bonus never spends RNG", () => {
  const g = game(
    [
      { ...base, attacks: [hit("ko", 120)] },
      { ...mon("watch"), abilities: [skill("bonus")] },
      mute,
    ],
    ["cn:3", "cn:4", "cn:5"],
    { bench: 1, B: ["cn:2", "cn:2"], otherBench: 1 },
  );
  g.run({ kind: "stadium", card: g.ref("quiet") });
  const s = g.attack("ko");
  expect(s.events.find((e) => e.type === "knockout")).toMatchObject({ prizes: 1 });
  expect(drive(s, scripts)).toBeGreaterThan(0);
});
test("M7.21 top identity is invisible before declaration and recursive copies terminate", () => {
  function setup(card: string) {
    return game(
      [
        { ...base, attacks: [copy] },
        { ...mon("echo"), attacks: [copy] },
      ],
      ["cn:3"],
      { tail: [card, card === "cn:4" ? "cn:1" : "cn:4"] },
    );
  }
  const a = setup("cn:4"),
    b = setup("cn:1");
  for (const role of [
    { role: "player", seat: "A" },
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const)
    expect(readMatch(a.s, role, scripts)).toEqual(readMatch(b.s, role, scripts));
  for (const g of [a, b]) {
    const s = g.attack("copy");
    expect(s.current).toBe("B");
    expect(s.players.B.active!.damageCounters).toBe(0);
  }
});
