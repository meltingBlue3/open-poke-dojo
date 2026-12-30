import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { readPackage } from "@open-poke-dojo/cards";
import {
  advanceMatch,
  lookup,
  queryAttackDamageModifiers,
  type AbilitySlotId,
  type MatchConfig,
  type AttackSlotDefinition,
} from "@open-poke-dojo/engine";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import { command, currentPrompt, opening, permutation } from "../src/index.js";
import {
  act,
  actions,
  active,
  answer,
  attack,
  attach,
  cold,
  config,
  cycle,
  evolve,
  tool,
  pass,
  pick,
  use,
} from "./scenarios.js";

function form(c: MatchConfig, print: string, fusion = true) {
  const d = lookup(c.content, print);
  if (d.category !== "pokemon") throw Error("fixture needs Pokémon");
  if (fusion) d.ruleTags = [...(d.ruleTags ?? []), "fusion_strike"];
  return d;
}
const ability = { kind: "ability" as const, target: 1, slot: "draw" as AbilitySlotId };

it("draws to the current number of own Fusion Pokémon, permits separate physical hosts and refuses when hand is full", () => {
  const c = config(
    ["cn:30006", "cn:209", "cn:209", "cn:9100", "cn:31030", "cn:30001"],
    ["cn:9100", "cn:209"],
  );
  form(c, "cn:30006");
  form(c, "cn:9100");
  form(c, "cn:209").abilities = [
    {
      id: "draw" as AbilitySlotId,
      name: "汇流抽牌",
      quota: "entity",
      activation: {
        trigger: "manual",
        effect: [{ kind: "draw_cards", count: { untilOwnTrait: "fusion_strike" } }],
      },
    },
  ];
  form(c, "cn:31030", false);
  const before = opening(c, [1, 2, 3, 4], [1]);
  expect(before.players.A.hand.length).toBe(3);
  const after = cold(act(before, ability));
  expect(after.players.A.hand.length).toBe(4);
  expect(actions(after).filter((a) => a.kind === "ability")).toEqual([]);
  const attached = attach(after, "cn:30001");
  expect(actions(attached).filter((a) => a.kind === "ability")).toEqual([
    { ...ability, target: 2 },
  ]);
  const refilled = cold(act(attached, { ...ability, target: 2 }));
  expect(refilled.players.A.hand.length).toBe(4);
  expect(actions(refilled).filter((a) => a.kind === "ability")).toEqual([]);
});

const lock: AttackSlotDefinition = {
  id: "blast",
  name: "科技爆破",
  cost: [8, 8, 11],
  damage: 210,
  a5Effect: [
    {
      kind: "modifier",
      side: "self",
      modifier: {
        kind: "cannot_attack",
        scope: "entity",
        duration: "until_end_of_next_turn_of",
        value: 1,
      },
    },
  ],
};
const copied: AttackSlotDefinition = {
  id: "cross",
  name: "交叉汇流",
  cost: [11, 11],
  damage: 0,
  copy: { from: "bench" as const, trait: "fusion_strike" },
};
it.each([false, true])(
  "filters native bench moves by prefix under ability suppression=%s",
  (suppressed) => {
    const rival = suppressed ? "cn:31034" : "cn:9100";
    const c = config(["cn:30006", "cn:209", "cn:31030", "cn:7", "cn:7", "cn:30001"], [rival]);
    const user = form(c, "cn:30006", false);
    user.abilities = [
      {
        id: "draw" as AbilitySlotId,
        name: "交易",
        quota: "entity",
        activation: { trigger: "manual", effect: [{ kind: "draw_cards", count: 1 }] },
      },
    ];
    user.attacks = [
      {
        ...copied,
        name: "暗夜王牌",
        cost: [7, 7],
        copy: { from: "bench", predicate: { kind: "namePrefix", value: "N的" } },
      },
    ];
    const source = form(c, "cn:209", false);
    source.name = "N的样本";
    source.attacks = [lock, copied];
    const other = form(c, "cn:31030", false);
    other.name = "非N的样本";
    other.attacks = [{ ...lock, id: "other", cost: [] }];
    const defender = form(c, rival, false);
    defender.hp = 500;
    defender.weakness = defender.resistance = null;
    const start = opening(c, [1, 2]);
    const move = { kind: "attack", attack: "cross" };
    const one = cycle(attach(start, "cn:7"));
    expect(actions(one)).not.toContainEqual(move);
    expect(actions(attach(one, "cn:30001"))).not.toContainEqual(move);
    const ready = attach(one, "cn:7");
    expect(actions(ready).some((a) => a.kind === "ability")).toBe(!suppressed);
    expect(actions(ready)).toContainEqual(move);
    const prompt = cold(attack(ready, "cross"));
    expect(currentPrompt(prompt).options).toEqual(["0:blast"]);
    expect(active(cold(pick(prompt)), "B").damageCounters).toBe(21);
  },
);
function copyFixture() {
  const c = config(
    ["cn:30006", "cn:209", "cn:31030", "cn:30001", "cn:30016"],
    ["cn:9100", "cn:31030"],
    [],
    [{ kind: "switch_active", side: "self", target: "bench" }],
  );
  const user = form(c, "cn:30006");
  user.attribute = 5;
  user.retreat = 0;
  user.attacks = [
    copied,
    { id: "pierce", name: "极巨奇迹", cost: [11], damage: 130, ignore: { defenderEffects: true } },
  ];
  form(c, "cn:209").attacks = [lock];
  form(c, "cn:31030", false).attacks = [
    { id: "not-fusion", name: "非汇流", cost: [], damage: 100 },
  ];
  const defender = form(c, "cn:9100", false);
  defender.hp = 500;
  defender.weakness = defender.resistance = null;
  return cycle(attach(opening(c, [1, 2], [1]), "cn:30001"));
}
it("copies only a native Fusion Bench attack with declaration energy; persists its source and applies attack lock to the user", () => {
  const before = copyFixture(),
    prompt = cold(attack(before, "cross"));
  expect(currentPrompt(prompt)).toMatchObject({
    reason: "copy_bench_attack",
    options: ["0:blast"],
  });
  expect(
    advanceMatch(prompt, command(prompt, "A", { kind: "resolve", index: 1 }), DEFAULT_RULE_SCRIPTS)
      .status,
  ).toBe("rejected");
  for (const observer of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const)
    expect(
      buildBattleViewEnvelope(prompt, observer, "online_matchmaking", () => "opaque").prompt,
    ).toBeFalsy();
  const done = cold(pick(prompt));
  expect(active(done, "B").damageCounters).toBe(21);
  expect(done.events.filter((e) => e.type === "attack")).toMatchObject([{ attack: "cross" }]);
  const next = pass(done);
  expect(actions(next).filter((a) => a.kind === "attack")).toEqual([]);
  const mod = next.modifiers.find((m) => m.kind === "cannot_attack");
  expect(mod?.target).toBe(active(next).id);
  expect(mod?.expires).toEqual({ seat: "A", turn: next.players.A.personalTurns });
  // Retreat clears the user's attack-applied modifier, and a Switch effect restores it Active.
  const retreat = act(next, { kind: "retreat", bench: 0, discard: [] });
  const switched = use(retreat);
  // Slot 1 is the original attacker after switching out (bench preserves ordering).
  const result = cold(
    answer(switched, { kind: "select_target", target: String(currentPrompt(switched).options[0]) }),
  );
  expect(actions(result)).toContainEqual({ kind: "attack", attack: "cross" });
  expect(actions(pass(pass(next)))).toContainEqual({ kind: "attack", attack: "cross" });
});

it("named-energy damage counts attached physical cards on both of the user's positions, not energy units or opponent attachments", () => {
  const c = config(
    ["cn:30006", "cn:209", "cn:30001", "cn:30001"],
    ["cn:9100", "cn:30001", "cn:209"],
  );
  const user = form(c, "cn:30006");
  user.attacks = [
    {
      id: "beam",
      name: "回响",
      cost: [],
      damage: 0,
      damageExpr: {
        kind: "mul",
        factor: 40,
        expr: { kind: "attached_energy_cards", scope: "own_board", name: "双重无色能量" },
      },
      targets: { zone: "any_opponent" },
    },
  ];
  const rival = form(c, "cn:9100", false);
  rival.hp = 500;
  rival.weakness = rival.resistance = null;
  form(c, "cn:209", false).hp = 500;
  const before = pass(attach(pass(attach(opening(c, [1], [2]), "cn:30001")), "cn:30001"));
  const ready = attach(before, "cn:30001", 1);
  const pending = cold(attack(ready, "beam"));
  for (const i of [0, 1]) {
    const done = cold(
      answer(pending, { kind: "select_target", target: String(currentPrompt(pending).options[i]) }),
    );
    const damage = done.events.findLast((e) => e.type === "damage");
    expect(damage?.type === "damage" && damage.trace.D1).toBe(80);
  }
});
it("damage aura covers all own Fusion Pokémon once, not non-Fusion targets or own damage; Max Miracle pierces it", () => {
  const c = config(["cn:30006"], ["cn:9100", "cn:209", "cn:209", "cn:31030"]);
  const user = form(c, "cn:30006", false);
  user.attacks = [
    { id: "hit", name: "冲击", cost: [], damage: 130, targets: { zone: "any_opponent" } },
    { id: "pierce", name: "极巨奇迹", cost: [], damage: 130, ignore: { defenderEffects: true } },
  ];
  const rival = form(c, "cn:9100");
  rival.hp = 500;
  rival.weakness = rival.resistance = null;
  const aura = form(c, "cn:209");
  aura.hp = 500;
  aura.abilities = [
    {
      id: "lesson" as AbilitySlotId,
      name: "热血课程",
      staticModifiers: [
        {
          kind: "damage_in",
          scope: "own_board",
          delta: -20,
          defender: { kind: "hasTrait", value: "fusion_strike" },
          opponentAttackOnly: true,
          nonStacking: true,
        },
      ],
    },
  ];
  form(c, "cn:31030", false).hp = 500;
  const a = cycle(opening(c, [], [1, 2, 3]));
  const targets = [active(a, "B"), ...a.players.B.bench];
  expect(targets.map((t) => queryAttackDamageModifiers(a, active(a), t).defender)).toEqual([
    -20, -20, -20, 0,
  ]);
  expect(queryAttackDamageModifiers(a, active(a, "B"), targets[1]!).defender).toBe(0);
  const q = attack(a, "hit");
  for (const [i, expected] of [
    [0, 110],
    [1, 110],
    [3, 130],
  ]) {
    const done = cold(
      answer(q, { kind: "select_target", target: String(currentPrompt(q).options[i!]) }),
    );
    const damage = done.events.findLast((e) => e.type === "damage");
    expect(damage?.type === "damage" && damage.trace.D6).toBe(expected);
  }
  const pierced = cold(attack(a, "pierce"));
  expect(active(pierced, "B").damageCounters).toBe(13);
});

const historic = readPackage(
  readFileSync(new URL("../../../content/packages/cn-multi-7.3-b.json", import.meta.url)),
  (bytes) => createHash("sha256").update(bytes).digest("hex"),
).profiles["era-lugia-mew"]!.content;

function actualCard(c: MatchConfig, printId: string, id: string) {
  const d = lookup(historic, printId);
  expect(d.gameplayId).toBe(id);
  c.content.definitions[id] = d;
  c.content.prints[printId] = { printId, gameplayId: d.gameplayId };
}

it("the authored Mew VMAX can decline or copy Psychic Leap and shuffle exactly its own evolution layers, Tool and Energy", () => {
  const c = config(
    ["cn:7932", "cn:7932", "cn:7933", "cn:30001", "cn:30021"],
    ["cn:9100"],
    [permutation().slice(0, 49)],
  );
  actualCard(c, "cn:7932", "Y503");
  actualCard(c, "cn:7933", "Y844");
  const rival = form(c, "cn:9100", false);
  rival.hp = 500;
  rival.weakness = rival.resistance = null;
  const evolved = evolve(cycle(tool(attach(opening(c, [1]), "cn:30001"), "cn:30021")), "cn:7933");
  const source = active(evolved);
  const borrowed = cold(attack(evolved, "E0565"));
  expect(currentPrompt(borrowed)).toMatchObject({ options: ["0:E1295", "0:E1265"] });
  const choice = cold(pick(borrowed, 1));
  expect(currentPrompt(choice)).toMatchObject({
    reason: "optional_shuffle_source",
    options: [0, 1],
  });
  const declined = cold(answer(choice, { kind: "choose_option", option: 0 }));
  expect(active(declined).id).toBe(source.id);
  expect(active(declined, "B").damageCounters).toBe(7);
  const returned = cold(answer(choice, { kind: "choose_option", option: 1 }));
  expect(returned.players.A.active).toBeNull();
  expect(currentPrompt(returned)).toMatchObject({ kind: "promote", seat: "A" });
  const cards = [
    ...source.layers.flatMap((l) => l.cards),
    ...source.attachments.map((a) => a.card),
  ];
  for (const card of cards) expect(returned.players.A.deck).toContain(card);
  const done = cold(answer(returned, { kind: "promote", bench: 0 }));
  expect(done.players.A.active?.id).not.toBe(source.id);
  expect(active(done, "B").damageCounters).toBe(7);
});

it("the authored Oricorio's copied attack places exactly five counters, ignoring damage-only immunity", () => {
  const c = config(["cn:7932", "cn:8253", "cn:7933", "cn:30001"], ["cn:9100", "cn:209"]);
  actualCard(c, "cn:7932", "Y503");
  actualCard(c, "cn:7933", "Y844");
  actualCard(c, "cn:8253", "P741");
  for (const p of ["cn:9100", "cn:209"]) {
    const d = form(c, p, false);
    d.hp = 500;
    d.protections = { preventAttackDamage: true };
  }
  const ready = evolve(cycle(attach(opening(c, [1], [1]), "cn:30001")), "cn:7933");
  const pending = cold(pick(attack(ready, "E0565")));
  expect(currentPrompt(pending)).toMatchObject({ kind: "allocate_counters", total: 5 });
  expect(
    advanceMatch(
      pending,
      command(pending, "A", { kind: "allocate_counters", allocations: [6, 0] }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  const done = cold(answer(pending, { kind: "allocate_counters", allocations: [2, 3] }));
  expect(active(done, "B").damageCounters).toBe(2);
  expect(done.players.B.bench[0]?.damageCounters).toBe(3);
  expect(done.events.filter((e) => e.type === "attack")).toMatchObject([{ attack: "E0565" }]);
});
