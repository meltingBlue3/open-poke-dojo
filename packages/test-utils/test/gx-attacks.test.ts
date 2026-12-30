import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, it } from "vitest";
import {
  advanceMatch,
  top,
  lookup,
  type AbilitySlotId,
  type AttackSlotDefinition,
  type MatchContentBundle,
} from "@open-poke-dojo/engine";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import { command, currentPrompt, opening } from "../src/index.js";
import {
  actions,
  active,
  answer,
  attack,
  attach,
  cold,
  config,
  cycle,
  pass,
  use,
  act,
} from "./scenarios.js";

const mon = (c: MatchContentBundle, print: string) => {
  const d = lookup(c, print);
  if (d.category !== "pokemon") throw Error("fixture");
  return d;
};
const gx = (id: string, extra: Partial<AttackSlotDefinition> = {}): AttackSlotDefinition => ({
  id,
  name: id,
  damage: 0,
  cost: [],
  powerKind: "gx",
  ...extra,
});
const borrowed = (print: string, slot: string) => ({
  kind: "attack",
  attack: "perfection:" + print + ":" + slot,
});
const ownMoves = (c: MatchContentBundle, moves: AttackSlotDefinition[]) => {
  const a = mon(c, "cn:30006");
  a.attacks = moves;
  a.ruleTags = ["GX"];
  a.hp = 300;
  return a;
};
const equip = (c: MatchContentBundle) => {
  const a = ownMoves(c, [gx("native", { cost: [11] })]);
  a.abilities = [{ id: "perfection" as AbilitySlotId, name: "完美", script: "perfection" }];
  mon(c, "cn:30003").ruleTags = ["GX"];
  mon(c, "cn:30003").attacks = [{ id: "ordinary", name: "普通", damage: 20, cost: [11] }];
  mon(c, "cn:31030").ruleTags = ["GX"];
  mon(c, "cn:31030").attacks = [
    gx("borrow-power", {
      damage: 30,
      cost: [11],
      extraEnergyEffect: { cost: [11], effect: [{ kind: "draw_cards", count: 1 }] },
    }),
  ];
  mon(c, "cn:9100").hp = 350;
};
it("Perfection pays copied costs, sees the bench and discard, shares the GX marker and survives replay", () => {
  const c = config(
    ["cn:30006", "cn:30003", "cn:31030", "cn:30001", "cn:30016"],
    ["cn:9100"],
    [],
    [{ kind: "move_hand", destination: "discard", count: "all" }],
  );
  equip(c.content);
  let s = opening(c, [1]);
  expect(actions(s)).not.toContainEqual(borrowed("cn:30003", "ordinary"));
  s = attach(s, "cn:30001");
  s = use(s, "cn:30016");
  s = cycle(s);
  expect(actions(s)).toContainEqual(borrowed("cn:30003", "ordinary"));
  expect(actions(s)).toContainEqual(borrowed("cn:31030", "borrow-power"));
  expect(actions(s)).toContainEqual({ kind: "attack", attack: "native" });
  s = cold(attack(s, borrowed("cn:31030", "borrow-power").attack));
  expect(s.players.A.gxUsed).toBe(true);
  expect(s.events.filter((e) => e.type === "power")).toMatchObject([
    { seat: "A", powerKind: "gx", slot: "borrow-power" },
  ]);
  expect(s.events.filter((e) => e.type === "attackCopied")).toMatchObject([
    { attack: "borrow-power" },
  ]);
  expect(active(s, "B").damageCounters).toBe(3);
  s = pass(s);
  expect(actions(s)).not.toContainEqual({ kind: "attack", attack: "native" });
  expect(actions(s)).not.toContainEqual(borrowed("cn:31030", "borrow-power"));
  expect(actions(s)).toContainEqual(borrowed("cn:30003", "ordinary"));
});

it("Perfection is suppressed by an active rule-box suppressor and does not borrow modern ex attacks", () => {
  const c = config(["cn:30006", "cn:30003", "cn:31030", "cn:30001"], ["cn:16257"]);
  equip(c.content);
  mon(c.content, "cn:31030").ruleTags = ["ex"];
  let s = opening(c, [1, 2]);
  s = cycle(attach(s, "cn:30001"));
  expect(actions(s)).not.toContainEqual(borrowed("cn:30003", "ordinary"));
  expect(actions(s)).not.toContainEqual(borrowed("cn:31030", "borrow-power"));
  expect(actions(s)).toContainEqual({ kind: "attack", attack: "native" });
});

it("GX surplus requirements match distinct units of the requested attribute", () => {
  const c = config(["cn:30006", "cn:30001"], ["cn:9100"]);
  ownMoves(c.content, [
    gx("bonus", {
      cost: [11],
      extraEnergyEffect: { cost: [7], effect: [{ kind: "draw_cards", count: 1 }] },
    }),
  ]);
  let s = cycle(attach(opening(c), "cn:30001"));
  let hand = s.players.A.hand.length;
  s = cold(attack(s, "bonus"));
  expect(s.players.A.hand.length).toBe(hand);
  expect(s.players.A.gxUsed).toBe(true);
  const b = config(["cn:30006", "cn:30002", "cn:30001"], ["cn:9100"]);
  ownMoves(b.content, [
    gx("bonus", {
      cost: [11],
      extraEnergyEffect: { cost: [7], effect: [{ kind: "draw_cards", count: 1 }] },
    }),
  ]);
  s = cycle(attach(opening(b), "cn:30002"));
  s = attach(s, "cn:30001");
  hand = s.players.A.hand.length;
  s = cold(attack(s, "bonus"));
  expect(s.players.A.hand.length).toBe(hand + 1);
});

it("Black Lance targets only a historical GX or EX on the opposing bench", () => {
  const c = config(["cn:30006"], ["cn:9100", "cn:209", "cn:31030", "cn:30003"]);
  ownMoves(c.content, [
    {
      id: "lance",
      name: "黑枪",
      cost: [],
      damage: 30,
      targets: { benchDamage: 60, traits: ["GX", "EX"] },
    },
  ]);
  mon(c.content, "cn:31030").ruleTags = ["GX"];
  mon(c.content, "cn:30003").ruleTags = ["ex"];
  mon(c.content, "cn:9100").hp = 350;
  mon(c.content, "cn:31030").hp = 350;
  let s = cold(attack(cycle(opening(c, [], [1, 2, 3])), "lance"));
  expect(currentPrompt(s).options.map((x) => String(x).split("-").at(-1))).toEqual(["2"]);
  s = cold(answer(s, { kind: "select_target", target: String(currentPrompt(s).options[0]) }));
  expect(s.players.B.bench.map((e) => e.damageCounters)).toEqual([0, 6, 0]);
});

it("Trainer hand lock blocks all trainer categories but not Pokémon or Energy, and Horror House also locks those", () => {
  const make = (kind: "trainer_hand_lock" | "hand_play_lock") => {
    const c = config(
      ["cn:30006"],
      ["cn:9100", "cn:209", "cn:30001", "cn:881", "cn:31004", "cn:31040"],
    );
    ownMoves(c.content, [
      gx("lock", {
        a5Effect: [
          { kind: "behavior", id: kind === "trainer_hand_lock" ? "lock.trainers" : "lock.hand" },
        ],
      }),
    ]);
    return cold(attack(cycle(opening(c)), "lock"));
  };
  const t = make("trainer_hand_lock");
  expect(actions(t).map((a) => a.kind)).toContain("play");
  expect(actions(t).map((a) => a.kind)).toContain("attach");
  expect(actions(t).some((a) => ["stadium", "trainer", "tool"].includes(a.kind))).toBe(false);
  let h = make("hand_play_lock");
  expect(actions(h).map((a) => a.kind)).toEqual(["pass"]);
  h = cycle(h);
  expect(actions(h).map((a) => a.kind)).toContain("attach");
  expect(actions(h).map((a) => a.kind)).toContain("trainer");
});

it("delayed knockout happens before checkup at the end of the affected player's next turn; retreat clears it", () => {
  const c = config(["cn:30006"], ["cn:9100", "cn:209", "cn:30001"]);
  ownMoves(c.content, [gx("moon", { a5Effect: [{ kind: "behavior", id: "knockout.at-end" }] })]);
  const b = mon(c.content, "cn:9100");
  b.retreat = 1;
  b.hp = 350;
  let s = cold(attack(cycle(opening(c, [], [1])), "moon"));
  expect(s.players.B.active).toBeTruthy();
  const marked = s;
  s = cold(pass(s));
  expect(currentPrompt(s).kind).toBe("prize");
  expect(s.events.findLast((e) => e.type === "knockout")).toMatchObject({
    seat: "B",
    origin: "end_turn",
  });
  expect(s.events.findLast((e) => e.type === "window")).toMatchObject({ window: "K" });
  expect(
    s.events.filter((e) => e.type === "window" && e.window === "C" && e.turn === marked.turn),
  ).toHaveLength(0);
  s = cold(answer(s, { kind: "prize", slot: 0 }));
  s = cold(answer(s, { kind: "promote", bench: 0 }));
  expect(s.current).toBe("A");
  const expected = [
    { victimSeat: "B", topCard: top(marked.players.B.active!), byAttackDamage: false },
  ];
  expect(s.previousTurn).toEqual({ turn: marked.turn, seat: "B", knockouts: expected });
  const attached = attach(marked, "cn:30001");
  const retreat = actions(attached).find((a) => a.kind === "retreat")!;
  s = cold(pass(act(attached, retreat)));
  expect(s.events.some((e) => e.type === "knockout")).toBe(false);
});

it("Night Watch selects two distinct blind positions, only the actor inspects both faces, then shuffles once", () => {
  const c = config(
    ["cn:30006"],
    ["cn:9100", "cn:881", "cn:31004", "cn:31040"],
    [Array.from({ length: 7 }, (_, i) => i), Array.from({ length: 48 }, (_, i) => i)],
  );
  ownMoves(c.content, [
    {
      id: "watch",
      name: "守夜",
      cost: [],
      damage: 0,
      a5Effect: [{ kind: "shuffle_opponent_hand_cards", count: 2 }],
    },
  ]);
  let s = cold(attack(cycle(opening(c)), "watch"));
  const initial = s.players.B.hand.length;
  expect(currentPrompt(s)).toMatchObject({ kind: "choose_option", reason: "blind_hand" });
  s = cold(answer(s, { kind: "choose_option", option: 0 }));
  expect(currentPrompt(s).options).not.toContain(0);
  s = cold(answer(s, { kind: "choose_option", option: 1 }));
  expect(currentPrompt(s)).toMatchObject({
    exact: 2,
    candidates: [{ print: "cn:881" }, { print: "cn:31004" }],
  });
  for (const observer of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const) {
    expect(
      buildBattleViewEnvelope(s, observer, "online_matchmaking", () => "unused").prompt,
    ).toBeFalsy();
  }
  s = cold(answer(s, { kind: "select_cards", cards: currentPrompt(s).options.map(String) }));
  expect(s.players.B.hand.length).toBe(initial - 1); // next turn has drawn one.
  expect(s.random.records.filter((r) => r.purpose === "blind-hand-choice")).toHaveLength(1);
  expect(s.random.records.filter((r) => r.purpose === "shuffle-B")).toHaveLength(2); // opening + one shuffle
});

it("GX trait prize boost only applies when damage KOs GX/EX, not modern ex or direct knockout", () => {
  for (const tag of ["GX", "EX", "ex"] as const) {
    const c = config(["cn:30006"], ["cn:9100", "cn:209"]);
    ownMoves(c.content, [
      {
        id: "hit",
        name: "打",
        cost: [],
        damage: 100,
        prizeBonus: {
          count: 1,
          where: {
            kind: "any",
            predicates: [
              { kind: "hasTrait" as const, value: "GX" as const },
              { kind: "hasTrait" as const, value: "EX" as const },
            ],
          },
        },
      },
    ]);
    const defender = mon(c.content, "cn:9100");
    defender.hp = 60;
    defender.prizes = 2;
    defender.ruleTags = [tag];
    defender.weakness = null;
    defender.resistance = null;
    const s = cold(attack(cycle(opening(c, [], [1])), "hit"));
    expect(currentPrompt(s).exact).toBe(tag === "ex" ? 2 : 3);
  }
});

it("Poltergeist looks at the opposing hand privately, computes trainer count, and exposes no card identities in public replays", () => {
  const c = config(["cn:30006"], ["cn:9100", "cn:881", "cn:31004", "cn:31040"]);
  ownMoves(c.content, [
    {
      id: "look",
      name: "骚灵现象",
      cost: [],
      damage: 0,
      damageExpr: {
        kind: "mul",
        factor: 50,
        expr: {
          kind: "hand_cards",
          scope: "opponent",
          predicate: { kind: "category", value: "trainer" },
        },
      },
    },
  ]);
  const defender = mon(c.content, "cn:9100");
  defender.hp = 350;
  defender.weakness = null;
  defender.resistance = null;
  const s = cold(attack(cycle(opening(c)), "look"));
  expect(active(s, "B").damageCounters).toBe(15);
  const project = (observer: Parameters<typeof buildBattleViewEnvelope>[1]) =>
    buildBattleViewEnvelope(s, observer, "online_matchmaking", () => "unused");
  expect(
    project({ role: "player", seat: "A" }).recentEvents.filter((e) => e.type === "cardsInspected"),
  ).toMatchObject([
    { seat: "A", prints: expect.arrayContaining(["cn:881", "cn:31004", "cn:31040"]) },
  ]);
  expect(project({ role: "spectator" }).recentEvents.some((e) => e.type === "cardsInspected")).toBe(
    false,
  );
  expect(
    project({ role: "public_replay" }).recentEvents.some((e) => e.type === "cardsInspected"),
  ).toBe(false);
});

it("a copied GX from an opponent pays the declaration cost and consumes the same marker", () => {
  const c = config(["cn:30006"], ["cn:9100"]);
  ownMoves(c.content, [
    { id: "copy", name: "借用", cost: [], damage: 0, copy: { from: "opponent" as const } },
    gx("native"),
  ]);
  const defender = mon(c.content, "cn:9100");
  defender.attacks = [gx("rival", { cost: [7, 7, 7], damage: 20 })];
  defender.hp = 350;
  defender.weakness = null;
  defender.resistance = null;
  let s = cold(attack(cycle(opening(c)), "copy"));
  expect(currentPrompt(s).options).toEqual(["rival"]);
  s = cold(answer(s, { kind: "resolve", index: 0 }));
  expect(s.players.A.gxUsed).toBe(true);
  expect(s.players.B.gxUsed).toBe(false);
  s = pass(s);
  expect(actions(s).filter((a) => a.kind === "attack")).toEqual([]);
});

it("returning the attacker on a GX returns attached cards to hand, paralyzes defender, and promotes the bench", () => {
  const c = config(["cn:30006", "cn:30003", "cn:30001"], ["cn:9100"]);
  ownMoves(c.content, [
    gx("return", {
      cost: [11],
      damage: 20,
      a5Effect: [
        { kind: "condition", side: "opponent", spec: { kind: "paralysis" } },
        { kind: "return_pokemon", target: "source", keepAttachments: true },
      ],
    }),
  ]);
  const defender = mon(c.content, "cn:9100");
  defender.hp = 350;
  defender.weakness = null;
  defender.resistance = null;
  let s = cold(attack(cycle(attach(opening(c, [1]), "cn:30001")), "return"));
  expect(currentPrompt(s).kind).toBe("promote");
  expect(s.players.A.hand.map((id) => s.instances[id]!.printId)).toEqual(
    expect.arrayContaining(["cn:30006", "cn:30001"]),
  );
  expect(s.players.A.discard.map((id) => s.instances[id]!.printId)).not.toContain("cn:30001");
  expect(active(s, "B").conditions.exclusive?.kind).toBe("paralysis");
  s = cold(answer(s, { kind: "promote", bench: 0 }));
  expect(s.current).toBe("B");
  expect(s.players.A.gxUsed).toBe(true);
});

function reviveScenario(printed: string[]) {
  const c = config(
    ["cn:30006", "cn:30003", "cn:31030", "cn:30001", "cn:30016", ...printed.slice(0, 2), "cn:209"],
    ["cn:9100"],
    [],
    [{ kind: "move_hand", destination: "discard", count: "all" }],
  );
  c.decks.A[13] = printed[2] ?? "cn:209";
  ownMoves(c.content, [
    gx("revive", {
      cost: [11],
      extraEnergyEffect: {
        cost: [11],
        replace: true,
        effect: [
          {
            kind: "bench_from_discard",
            max: 2,
            exact: true,
            attribute: 7,
            traits: ["GX", "EX"],
            allowEvolution: true,
            onPlaced: [
              {
                kind: "attach_effect_energy",
                target: "iteration",
                zone: "discard",
                max: 2,
                anyEnergy: true,
              },
            ],
          },
        ],
      },
    }),
  ]);
  const a = mon(c.content, "cn:30003");
  a.ruleTags = ["GX", "tag_team"];
  a.attribute = 7;
  const b = mon(c.content, "cn:31030");
  b.ruleTags = ["GX"];
  b.attribute = 7;
  b.basic = false;
  b.stage = "stage1";
  b.evolvesFrom = "狃拉";
  return c;
}
function chooseRevival(c: ReturnType<typeof config>) {
  const s = cold(attack(cycle(use(attach(opening(c), "cn:30001"), "cn:30016")), "revive"));
  expect(currentPrompt(s).exact).toBe(2);
  expect(currentPrompt(s).options).toHaveLength(2);
  return cold(answer(s, { kind: "select_cards", cards: currentPrompt(s).options.map(String) }));
}

it("revives an evolved dark GX directly and lets 2 energies split as either 1+1 or 2+0", () => {
  const c = reviveScenario(["cn:30002", "cn:1"]);
  const s = chooseRevival(c);
  expect(s.players.A.bench).toHaveLength(2);
  expect(currentPrompt(s)).toMatchObject({
    zone: "discard",
    filterDesc: "attach_effect_energy",
    min: 0,
    max: 2,
    targetBench: 0,
  });
  const opts = currentPrompt(s).options.map(String);
  for (const count of [0, 1, 2]) {
    let next = cold(answer(s, { kind: "select_cards", cards: opts.slice(0, count) }));
    if (count < 2) {
      expect(currentPrompt(next)).toMatchObject({ exact: 2 - count, targetBench: 1 });
      next = cold(
        answer(next, { kind: "select_cards", cards: currentPrompt(next).options.map(String) }),
      );
    }
    expect(next.players.A.bench.map((e) => e.attachments.length)).toEqual([count, 2 - count]);
    expect(next.players.A.gxUsed).toBe(true);
  }
});

it("revival maximizes actual legal assignment with exclusive Energy and private prompts", () => {
  const c = reviveScenario(["cn:30002", "cn:1", "cn:2"]);
  lookup(c.content, "cn:30002").energyProfile!.hostTrait = "tag_team";
  // The opening draw puts the third energy in hand before discarding.
  const s = chooseRevival(c);
  const prompt = currentPrompt(s);
  expect(prompt).toMatchObject({
    min: 1,
    max: 2,
    targetBench: 0,
    requiredCardGroup: { min: 1, options: [expect.any(String)] },
  });
  const exclusive = prompt.requiredCardGroup!.options[0]!;
  expect(prompt.candidates?.find((x) => x.searchRef === exclusive)?.print).toBe("cn:30002");
  const wrong = prompt.options.map(String).find((x) => x !== exclusive)!;
  expect(
    advanceMatch(s, command(s, "A", { kind: "select_cards", cards: [wrong] }), DEFAULT_RULE_SCRIPTS)
      .status,
  ).toBe("rejected");
  const envelope = buildBattleViewEnvelope(
    s,
    { role: "player", seat: "A" },
    "online_matchmaking",
    () => "unused",
  );
  expect(envelope.prompt?.requiredCardGroup).toEqual(prompt.requiredCardGroup);
  for (const observer of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const)
    expect(
      buildBattleViewEnvelope(s, observer, "online_matchmaking", () => "unused").prompt,
    ).toBeFalsy();
  let next = cold(answer(s, { kind: "select_cards", cards: [exclusive] }));
  expect(currentPrompt(next)).toMatchObject({ exact: 2, targetBench: 1 });
  next = cold(
    answer(next, { kind: "select_cards", cards: currentPrompt(next).options.map(String) }),
  );
  expect(next.players.A.bench.map((e) => e.attachments.length)).toEqual([1, 2]);
  expect(next.players.A.bench[0]!.attachments.map((a) => next.instances[a.card]!.printId)).toEqual([
    "cn:30002",
  ]);
});

it("Perfection borrows return GX from own bench but returns the actual attacker (plus attachments)", () => {
  const c = config(["cn:30006", "cn:30003", "cn:30001"], ["cn:9100"]);
  equip(c.content);
  const source = mon(c.content, "cn:30003");
  source.attacks = [
    gx("bounce", {
      cost: [11],
      damage: 50,
      a5Effect: [
        { kind: "condition", side: "opponent", spec: { kind: "paralysis" } },
        { kind: "return_pokemon", target: "source", keepAttachments: true },
      ],
    }),
  ];
  let s = cold(
    attack(cycle(attach(opening(c, [1]), "cn:30001")), borrowed("cn:30003", "bounce").attack),
  );
  expect(s.players.A.hand.map((id) => s.instances[id]!.printId)).toEqual(
    expect.arrayContaining(["cn:30006", "cn:30001"]),
  );
  expect(s.players.A.hand.map((id) => s.instances[id]!.printId)).not.toContain("cn:30003");
  expect(s.players.A.gxUsed).toBe(true);
  expect(currentPrompt(s).kind).toBe("promote");
  s = cold(answer(s, { kind: "promote", bench: 0 }));
  expect(s.instances[top(active(s))]!.printId).toBe("cn:30003");
});

it("ordinary V and VMAX can attack normally but are not Perfection sources", () => {
  const c = config(["cn:30006", "cn:30003", "cn:31030", "cn:30001"], ["cn:9100"]);
  equip(c.content);
  const v = mon(c.content, "cn:30003");
  v.ruleTags = ["V"];
  v.attacks = [{ id: "v-hit", name: "V", cost: [], damage: 20 }];
  const vmax = mon(c.content, "cn:31030");
  vmax.ruleTags = ["VMAX", "V"];
  vmax.basic = false;
  vmax.stage = "vmax";
  vmax.evolvesFrom = v.name;
  vmax.attacks = [{ id: "vmax-hit", name: "VMAX", cost: [], damage: 20 }];
  let s = cycle(attach(opening(c, [1]), "cn:30001"));
  expect(actions(s)).not.toContainEqual(borrowed("cn:30003", "v-hit"));
  s = act(
    s,
    actions(s).find((a) => a.kind === "evolve" && a.target === 1)!,
  );
  expect(actions(s)).not.toContainEqual(borrowed("cn:31030", "vmax-hit"));
  s = act(
    s,
    actions(s).find((a) => a.kind === "retreat")!,
  );
  expect(actions(s)).toContainEqual({ kind: "attack", attack: "vmax-hit" });
  s = cold(attack(s, "vmax-hit"));
  expect(active(s, "B").damageCounters).toBe(2);
});
