import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, it } from "vitest";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import {
  advanceMatch,
  lookup,
  readMatch,
  type AbilitySlotId,
  type AttackSlotDefinition,
  type MatchState as S,
  type EffectNode,
} from "@open-poke-dojo/engine";
import { currentPrompt, opening, command } from "../src/index.js";
import {
  actions,
  active,
  answer,
  attack,
  attach,
  cold,
  config,
  cycle,
  evolve,
  use,
} from "./scenarios.js";

function snipe(effect?: EffectNode[], tera = true) {
  const c = config(["cn:31030"], ["cn:9100", "cn:9100", "cn:209"]);
  const user = lookup(c.content, "cn:31030"),
    weak = lookup(c.content, "cn:9100"),
    crystal = lookup(c.content, "cn:209");
  if (user.category !== "pokemon" || weak.category !== "pokemon" || crystal.category !== "pokemon")
    throw Error("missing forms");
  user.attacks = [
    {
      id: "aim",
      name: "选择",
      damage: 100,
      cost: [],
      targets: { zone: "any_opponent" },
      ...(effect ? { a5Effect: effect } : {}),
    },
  ];
  weak.weakness = { attribute: user.attribute, factor: 2 };
  weak.resistance = { attribute: user.attribute, amount: 30 };
  weak.hp = 240;
  if (tera) crystal.ruleTags = ["tera"];
  return attack(cycle(opening(c, [], [1, 2])), "aim");
}
const hit = (s: S, i: number) =>
  answer(s, { kind: "select_target", target: String(currentPrompt(s).options[i]) });
it("selects a public recipient before D1, applies D3 and D4 only to the Active and records the actual recipient in A6", () => {
  const p = cold(snipe());
  expect(p.window).toBe("A4");
  expect(currentPrompt(p)).toMatchObject({
    kind: "select_target",
    targetSeat: "B",
    reason: "damage_target",
  });
  expect(
    buildBattleViewEnvelope(p, { role: "player", seat: "A" }, "solo_mirror", () => "opaque").prompt,
  ).toEqual(currentPrompt(p));
  expect(currentPrompt(p).options).toHaveLength(3);
  expect(p.events.some((e) => e.type === "damage")).toBe(false);
  expect(
    advanceMatch(
      p,
      command(p, "A", { kind: "select_target", target: "B-0-0" }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  const front = cold(hit(p, 0));
  expect(active(front, "B").damageCounters).toBe(17);
  const bench = cold(hit(p, 1));
  expect(active(bench, "B").damageCounters).toBe(0);
  expect(bench.players.B.bench[0]!.damageCounters).toBe(10);
  expect(bench.events.find((e) => e.type === "damage")).toMatchObject({
    trace: { D3: null, D4: null, D6: 100 },
  });
  expect(bench.events.find((e) => e.type === "attackDamageRecipients")).toMatchObject({
    targets: [p.players.B.bench[0]!.id],
  });
  for (const observer of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const) {
    const v = readMatch(bench, observer, DEFAULT_RULE_SCRIPTS);
    if (!("events" in v)) throw Error("unexpected verifier");
    const env = buildBattleViewEnvelope(bench, observer, "online_matchmaking", () => "unused");
    expect(env.recentEvents).toEqual(v.events);
    expect(v.events.find((e) => e.type === "damage")).toEqual({
      type: "damage",
      seat: "B",
      target: "bench",
      bench: 0,
      D6: 100,
    });
  }
  const knockout = cold(answer(hit(snipe(undefined, false), 2), { kind: "prize", slots: [0] }));
  expect(knockout.players.B.bench).toHaveLength(1);
  expect(knockout.players.B.active).toBeTruthy();
});

it("Tera on the Bench prevents damage at D6 but can still receive A5 counters", () => {
  const p = snipe([{ kind: "allocate_damage_counters", total: 6 }]);
  const a5 = cold(hit(p, 2));
  expect(a5.window).toBe("A5");
  expect(a5.players.B.bench[1]!.damageCounters).toBe(0);
  expect(a5.attackDamaged).toEqual([]);
  expect(a5.events.some((e) => e.type === "effectBlocked" && e.count === 10)).toBe(true);
  expect(
    advanceMatch(
      a5,
      command(a5, "A", { kind: "allocate_counters", allocations: [2, 1] }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  const k = cold(answer(a5, { kind: "allocate_counters", allocations: [0, 6] }));
  expect(k.events.find((e) => e.type === "attackDamageRecipients")).toMatchObject({ targets: [] });
  expect(k.players.B.bench).toHaveLength(1);
  expect(k.pendingPrizes).toHaveLength(1);
});

it("benches only matching Basic forms in the discard, limited by open places and the effect cap", () => {
  function setup(count: number) {
    const c = config(
      ["cn:31030", "cn:9100", "cn:9100", "cn:9100", "cn:209", "cn:209", "cn:209"],
      ["cn:9100"],
      [],
      [{ kind: "move_hand", destination: "discard", count: "all" }],
    );
    c.decks.A[13] = "cn:30016";
    const user = lookup(c.content, "cn:31030");
    if (user.category !== "pokemon") throw Error("missing form");
    user.attacks = [
      {
        id: "return",
        name: "救援",
        damage: 0,
        cost: [],
        a5Effect: [{ kind: "bench_from_discard", name: lookup(c.content, "cn:209").name, max: 2 }],
      },
    ];
    return attack(
      cycle(
        use(
          opening(
            c,
            Array.from({ length: count }, (_, i) => i + 1),
          ),
        ),
      ),
      "return",
    );
  }
  const mid = cold(setup(2));
  const p = currentPrompt(mid);
  expect(p).toMatchObject({ zone: "discard", min: 1, max: 2 });
  expect(p.options).toHaveLength(3);
  expect(
    advanceMatch(
      mid,
      command(mid, "A", { kind: "select_cards", cards: [p.candidates![0]!.searchRef] }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  const done = cold(
    answer(mid, { kind: "select_cards", cards: p.options.map(String).slice(0, 2) }),
  );
  expect(done.players.A.bench).toHaveLength(4);
  expect(
    done.players.A.discard.filter((i) => done.instances[i]!.printId === "cn:209"),
  ).toHaveLength(1);
  expect(currentPrompt(setup(4)).max).toBe(1);
  expect(setup(5).next.type).toBe("action");
});

function spread(move: Partial<AttackSlotDefinition>, bench = 2, guard = false) {
  const c = config(["cn:31030", "cn:209", "cn:209"], ["cn:9100", "cn:9100", "cn:9100", "cn:9100"]);
  const user = lookup(c.content, "cn:31030"),
    rival = lookup(c.content, "cn:9100"),
    ally = lookup(c.content, "cn:209");
  if (user.category !== "pokemon" || rival.category !== "pokemon" || ally.category !== "pokemon")
    throw Error("forms");
  user.attacks = [{ id: "spread", name: "复数", damage: 90, cost: [], ...move }];
  rival.weakness = { attribute: user.attribute, factor: 2 };
  rival.resistance = null;
  rival.hp = 300;
  const abilities = [
    { id: "guard" as AbilitySlotId, name: "保护", script: "protect_bench_damage" as const },
  ];
  if (guard) rival.abilities = abilities;
  ally.abilities = abilities;
  c.decks.A.splice(15, 5, "cn:5", "cn:30002", "cn:881", "cn:5", "cn:209");
  return attack(
    cycle(
      opening(
        c,
        [1, 2],
        Array.from({ length: bench }, (_, i) => i + 1),
      ),
    ),
    "spread",
  );
}
it("chooses distinct recipients before dealing simultaneous attack damage, with Bench protection only against the opponent", () => {
  const move = { targets: { zone: "any_opponent" as const, count: 2 } };
  const mid = cold(hit(spread(move), 0));
  expect(mid.window).toBe("A4");
  expect(mid.events.some((e) => e.type === "damage")).toBe(false);
  expect(currentPrompt(mid).options).toHaveLength(2);
  expect(
    advanceMatch(
      mid,
      command(mid, "A", {
        kind: "select_target",
        target: "A-" + currentPrompt(mid).generation + "-0",
      }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  const done = cold(hit(mid, 1));
  expect(active(done, "B").damageCounters).toBe(18);
  expect(done.players.B.bench.map((e) => e.damageCounters)).toEqual([0, 9]);
  const protectedSide = cold(hit(hit(spread(move, 2, true), 0), 0));
  expect(active(protectedSide, "B").damageCounters).toBe(18);
  expect(protectedSide.players.B.bench[0]!.damageCounters).toBe(0);
  const self = cold(spread({ recoil: { bench: 20 } }, 1, true));
  expect(self.players.A.bench.map((e) => e.damageCounters)).toEqual([2, 2]);
});
it("discards the top five only once to count Energy cards, then hits up to two opposing Benched Pokémon", () => {
  const move = {
    damage: 0,
    targets: { zone: "opponent_bench" as const, count: 2 },
    preDamageEffect: [
      { kind: "behavior" as const, id: "resource.discard_top", params: { count: 5 } },
    ],
    preDamageCount: { step: 0, per: 50 },
  };
  const mid = cold(spread(move, 3));
  expect(mid.players.A.discard.map((id) => mid.instances[id]!.printId)).toEqual([
    "cn:5",
    "cn:30002",
    "cn:881",
    "cn:5",
    "cn:209",
  ]);
  expect(currentPrompt(mid).options).toHaveLength(3);
  const done = cold(hit(cold(hit(mid, 0)), 1));
  expect(done.players.A.discard).toHaveLength(5);
  expect(active(done, "B").damageCounters).toBe(0);
  expect(done.players.B.bench.map((e) => e.damageCounters)).toEqual([15, 0, 15]);
  expect(cold(hit(spread(move, 1), 0)).players.B.bench[0]?.damageCounters).toBe(15);
  const empty = cold(spread(move, 0));
  expect(empty.players.A.discard).toHaveLength(5);
  expect(active(empty, "B").damageCounters).toBe(0);
});

it("drops two Energy units at A5, allowing one double unit card or two singles but never a redundant card", () => {
  const c = config(["cn:31030", "cn:30001", "cn:3", "cn:3"], ["cn:9100"]);
  const user = lookup(c.content, "cn:31030");
  if (user.category !== "pokemon") throw Error("host");
  user.attacks = [
    {
      id: "discard",
      name: "弃能",
      damage: 20,
      cost: [3, 3, 11],
      a5Effect: [{ kind: "discard_attached_energy", target: "active", count: 2 }],
    },
  ];
  const ready = attach(cycle(attach(cycle(attach(opening(c), "cn:30001")), "cn:3")), "cn:3");
  const mid = cold(attack(ready, "discard"));
  expect(mid.window).toBe("A5");
  expect(active(mid, "B").damageCounters).toBe(2);
  const p = currentPrompt(mid);
  expect(p).toMatchObject({
    kind: "select_cards",
    zone: "attachment",
    requiredUnits: 2,
    min: 1,
    max: 2,
  });
  const [double, x, y] = p.options.map(String);
  for (const cards of [[x!], [double!, x!], [x!, x!]])
    expect(
      advanceMatch(mid, command(mid, "A", { kind: "select_cards", cards }), DEFAULT_RULE_SCRIPTS)
        .status,
    ).toBe("rejected");
  expect(active(cold(answer(mid, { kind: "select_cards", cards: [double!] }))).attachments).toEqual(
    active(ready).attachments.slice(1),
  );
  expect(active(cold(answer(mid, { kind: "select_cards", cards: [x!, y!] }))).attachments).toEqual(
    active(ready).attachments.slice(0, 1),
  );
});

it("allocates counters freely across the entire opposing board despite protection from Bench damage", () => {
  const pending = cold(
    spread(
      { damage: 0, a5Effect: [{ kind: "allocate_damage_counters", total: 12, zone: "board" }] },
      2,
      true,
    ),
  );
  expect(currentPrompt(pending)).toMatchObject({
    kind: "allocate_counters",
    total: 12,
    options: [
      expect.stringMatching(/-0$/),
      expect.stringMatching(/-1$/),
      expect.stringMatching(/-2$/),
    ],
  });
  const done = cold(answer(pending, { kind: "allocate_counters", allocations: [3, 8, 1] }));
  expect(active(done, "B").damageCounters).toBe(3);
  expect(done.players.B.bench.map((e) => e.damageCounters)).toEqual([8, 1]);
  expect(done.events.some((e) => e.type === "damage")).toBe(false);
});

it("moves at most two counters from each friendly host onto one target, removing them even when placement is blocked", () => {
  const setup = (prevent: boolean) => {
    const c = config(
      ["cn:31030", "cn:209"],
      ["cn:9100", "cn:9100"],
      [],
      [
        { kind: "select_target", side: "self", zone: "active" },
        { kind: "place_counter", count: 4 },
        { kind: "select_target", side: "self", zone: "bench" },
        { kind: "place_counter", count: 1 },
      ],
    );
    c.decks.A[2] = "cn:30016";
    const user = lookup(c.content, "cn:31030"),
      rival = lookup(c.content, "cn:9100");
    if (user.category !== "pokemon" || rival.category !== "pokemon") throw Error("fixture");
    user.attacks = [
      {
        id: "move",
        name: "转放",
        damage: 0,
        cost: [],
        a5Effect: [{ kind: "move_counters", from: "each", max: 2 }],
      },
    ];
    rival.protections = { preventAttackEffects: prevent };
    const mid = attack(cycle(hit(hit(use(opening(c, [1], [1])), 0), 0)), "move");
    return cold(hit(cold(mid), 1));
  };
  for (const prevent of [true, false]) {
    const done = setup(prevent);
    expect(active(done).damageCounters).toBe(2);
    expect(done.players.A.bench[0]!.damageCounters).toBe(0);
    expect(done.players.B.bench[0]!.damageCounters).toBe(prevent ? 0 : 3);
    expect(done.events.some((e) => e.type === "damage")).toBe(false);
  }
});

it("locks just one opposing attack until that player's turn ends, clearing earlier on switching out or evolving", () => {
  const c = config(
    ["cn:31030"],
    ["cn:31029", "cn:9100", "cn:12713", "cn:30016", "cn:881"],
    [],
    [{ kind: "switch_active", side: "self", target: "active" }],
  );
  const user = lookup(c.content, "cn:31030"),
    basic = lookup(c.content, "cn:31029"),
    evo = lookup(c.content, "cn:12713"),
    item = lookup(c.content, "cn:881");
  if (
    user.category !== "pokemon" ||
    basic.category !== "pokemon" ||
    evo.category !== "pokemon" ||
    item.category !== "trainer"
  )
    throw Error("forms");
  item.effect = [{ kind: "switch_active", side: "self", target: "active" }];
  user.attacks = [
    {
      id: "seal",
      name: "封锁",
      damage: 10,
      cost: [],
      a5Effect: [{ kind: "behavior", id: "lock.attack" }],
    },
  ];
  basic.attacks = evo.attacks = [
    { id: "left", name: "左", damage: 10, cost: [] },
    { id: "right", name: "右", damage: 10, cost: [] },
  ];
  const pending = cold(attack(cycle(opening(c, [], [1])), "seal"));
  expect(currentPrompt(pending)).toMatchObject({
    kind: "choose_option",
    attackNames: ["左", "右"],
    options: [0, 1],
  });
  const done = cold(answer(pending, { kind: "choose_option", option: 1 }));
  const names = (s: S) => actions(s).flatMap((a) => (a.kind === "attack" ? [a.attack] : []));
  expect(names(done)).toEqual(["left"]);
  expect(names(cold(cycle(done)))).toEqual(["left", "right"]);
  expect(names(cold(evolve(done, "cn:12713")))).toEqual(["left", "right"]);
  const back = hit(use(hit(use(done), 0), "cn:881"), 0);
  expect(names(cold(back))).toEqual(["left", "right"]);
});
