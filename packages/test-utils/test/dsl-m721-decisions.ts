import { test, expect } from "vitest";
import {
  advanceMatch,
  checkInvariants,
  readMatch,
  restoreMatch,
  clone,
  type EffectNode,
} from "@open-poke-dojo/engine";
import { currentPrompt, command } from "../src/index.js";
import { game, item, mute, scripts, skill, hit } from "./m721-fixture.js";
import { mon, trainer } from "./dsl-composability-fixture.js";
test.each([0, 1, 2])("M7.21 private search stops after %i layers and shuffles once", (layers) => {
  const g = game(
    [
      mon("seed"),
      { ...mon("middle"), basic: false, stage: "stage1", evolvesFrom: "seed" },
      { ...mon("end"), basic: false, stage: "stage2", evolvesFrom: "middle" },
      item("search"),
    ],
    ["cn:3", "cn:6"],
    { tail: ["cn:1", "cn:4", "cn:5"], tape: [Array.from({ length: 45 - layers }, (_, i) => i)] },
  );
  g.pass();
  g.pass();
  g.play("search");
  const pick = (take: boolean) => {
    const prompt = currentPrompt(g.s);
    expect(prompt.options).toHaveLength(1);
    g.run({ kind: "select_cards", cards: take ? prompt.options.map(String) : [] });
  };
  pick(layers > 0);
  if (layers) {
    const s = g.s;
    expect(s.players.A.active!.layers).toHaveLength(1);
    expect(s.events.some((e) => e.type === "deckShuffled")).toBe(false);
    expect(
      advanceMatch(s, command(s, "B", { kind: "select_cards", cards: [] }), scripts).status,
    ).toBe("rejected");
    const corrupted = clone(s);
    const plan = corrupted.stack.at(-1)?.stepState;
    if (plan?.kind !== "behavior") throw Error();
    plan.data.first = "invalid";
    expect(restoreMatch(corrupted, s.config, scripts).status).toBe("invalid");
    pick(layers === 2);
  }
  expect(g.s.players.A.active!.layers).toHaveLength(layers + 1);
  expect(g.s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(1);
});
test("M7.21 script recovery filters forbidden instances and rejects forged answers", () => {
  const g = game(
    [mon("host"), { ...mon("sealed"), script: "seal" }, item("mill"), item("rescue")],
    ["cn:3", "cn:5", "cn:6"],
    { tail: ["cn:4", "cn:2"] },
  );
  g.play("mill");
  const s = g.play("rescue");
  const p = currentPrompt(s);
  expect(p.options).toHaveLength(1);
  expect(p.candidates?.map((c) => c.print)).toEqual(["cn:2"]);
  expect(
    advanceMatch(
      s,
      command(s, "A", { kind: "select_cards", cards: ["discard-A-" + p.generation + "-0"] }),
      scripts,
    ).status,
  ).toBe("rejected");
  g.run({ kind: "select_cards", cards: p.options.map(String) });
  expect(g.s.players.A.discard).toContain(s.players.A.discard[0]);
});
test("M7.21 active tax blocks declaration until suppressed, execution evidence stays private", () => {
  const g = game(
    [
      { ...mon("payer"), attacks: [hit("free")] },
      { ...mon("taxer"), abilities: [skill("tax")] },
      mute,
    ],
    ["cn:3", "cn:5"],
    { B: ["cn:4"] },
  );
  const attack = { kind: "attack", attack: "free" } as const;
  expect(g.actions()).not.toContainEqual(attack);
  expect(advanceMatch(g.s, command(g.s, "A", attack), scripts).status).toBe("rejected");
  g.run({ kind: "stadium", card: g.ref("quiet") });
  const s = g.run(attack);
  expect(s.players.A.turnAttacks).toHaveLength(1);
  const tampered = clone(s);
  tampered.players.A.turnAttacks![0]!.name = "forged";
  expect(checkInvariants(tampered, scripts)).toContainEqual({
    code: "I13",
    detail: "executed attacks",
  });
  expect(restoreMatch(tampered, s.config, scripts).status).toBe("invalid");
  for (const role of [
    { role: "player", seat: "A" },
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const)
    expect(JSON.stringify(readMatch(s, role, scripts))).not.toContain(s.players.A.active!.id);
});
test("M7.21 manual ability and Trainer recoveries reopen after suppression", () => {
  const recover: EffectNode = {
    kind: "recover_discard",
    filters: ["pokemon"],
    destination: "hand",
    max: 1,
  };
  const g = game(
    [
      {
        ...mon("host"),
        abilities: [
          {
            id: "take",
            name: "take",
            quota: "entity",
            activation: { trigger: "manual", effect: [recover] },
          },
        ],
      },
      { ...mon("block"), abilities: [skill("aura")] },
      item("mill"),
      trainer("get", [recover]),
      mute,
    ],
    ["cn:3", "cn:5", "cn:6", "cn:7"],
    { B: ["cn:4"], tail: ["cn:2", "cn:1"] },
  );
  g.play("mill");
  const trainerAction = { kind: "trainer", cards: [g.ref("get")] };
  const ability = { kind: "ability", target: 0, slot: "take" };
  expect(g.actions()).not.toContainEqual(trainerAction);
  expect(g.actions()).not.toContainEqual(ability);
  g.run({ kind: "stadium", card: g.ref("quiet") });
  expect(g.actions()).toContainEqual({ ...trainerAction, cards: [g.ref("get")] });
  expect(g.actions()).toContainEqual(ability);
});

test.each([true, false])(
  "M7.21 same-stage replacement checks the predecessor before removing any layer (%s)",
  (compatible) => {
    const stage = { ...mon("middle"), basic: false, stage: "stage1", evolvesFrom: "seed" };
    const g = game(
      [
        { ...mon("seed"), abilities: [skill("speed")] },
        stage,
        {
          ...stage,
          gameplayId: "next",
          definitionId: "next",
          name: "next",
          evolvesFrom: compatible ? "seed" : "other",
        },
        item("exchange_top"),
        { ...mon("rival"), attacks: [hit("ping")] },
      ],
      ["cn:3", "cn:4", "cn:6"],
      {
        B: ["cn:7"],
        tail: ["cn:1", "cn:5"],
        tape: compatible ? [Array.from({ length: 45 }, (_, i) => i)] : [],
      },
    );
    g.attach();
    g.run({ kind: "evolve", card: g.ref("middle"), target: 0 });
    g.pass();
    g.attack("ping");
    const before = g.s.players.A.active!,
      incoming = g.s.players.A.deck[0]!;
    const s = g.play("exchange_top"),
      p = s.players.A;
    expect(p.active).toMatchObject({
      id: before.id,
      damageCounters: 1,
      attachments: before.attachments,
      formGeneration: compatible ? 3 : 2,
    });
    expect(p.active!.layers).toEqual([
      before.layers[0],
      compatible ? expect.objectContaining({ card: incoming }) : before.layers[1],
    ]);
    expect(p.deck.includes(before.layers[1]!.card)).toBe(compatible);
    expect(s.stats.evolutions).toBe(1);
    expect(s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(Number(compatible));
  },
);
