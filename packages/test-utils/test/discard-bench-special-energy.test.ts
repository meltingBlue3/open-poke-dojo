import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, it } from "vitest";
import {
  advanceMatch,
  handRefs,
  lookup,
  queryEffectiveWeakness,
  readMatch,
  type AbilitySlotId,
} from "@open-poke-dojo/engine";
import { command, currentPrompt, opening, permutation } from "../src/index.js";
import {
  act,
  actions,
  answer,
  attach,
  cold,
  config,
  cycle,
  evolve,
  pass,
  ref,
  use,
} from "./scenarios.js";

const slot = "test-power" as AbilitySlotId;
const turbo = "test-attach" as AbilitySlotId;

it("places stage-two non-rule Colorless Pokémon directly from discard, then attaches special energy to a single host per ability", () => {
  const c = config(
    [
      "cn:209",
      "cn:30016",
      "cn:31030",
      "cn:31030",
      "cn:31001",
      "cn:31002",
      "cn:1",
      ...Array<string>(7).fill("cn:1"),
      "cn:30001",
      "cn:30002",
      "cn:9181",
      "cn:30001",
    ],
    ["cn:9100"],
    [permutation().slice(0, 43)],
    [
      { kind: "pay_discard_cost", count: 4 },
      { kind: "draw_cards", count: 1 },
    ],
  );
  const power = lookup(c.content, "cn:209");
  const arch = lookup(c.content, "cn:31030");
  const rule = lookup(c.content, "cn:31001");
  const offType = lookup(c.content, "cn:31002");
  if (
    power.category !== "pokemon" ||
    arch.category !== "pokemon" ||
    rule.category !== "pokemon" ||
    offType.category !== "pokemon"
  )
    throw Error("bad fixture");
  power.abilities = [
    {
      id: slot,
      name: "test power",
      powerKind: "vstar",
      quota: "entity",
      activation: {
        trigger: "manual",
        effect: [
          {
            kind: "bench_from_discard",
            max: 2,
            attribute: 11,
            noRuleBox: true,
            allowEvolution: true,
          },
        ],
      },
    },
  ];
  arch.basic = false;
  arch.stage = "stage2";
  arch.evolvesFrom = "sample stage one";
  arch.abilities = [
    {
      id: turbo,
      name: "test acceleration",
      quota: "entity",
      activation: {
        trigger: "manual",
        effect: [
          { kind: "attach_deck_energy", max: 2, specialOnly: true, sameHost: true },
          { kind: "shuffle_deck" },
        ],
      },
    },
  ];
  rule.hasRuleBox = true;
  offType.attribute = 5;
  let s = opening(c);
  expect(actions(s)).not.toContainEqual({ kind: "ability", target: 0, slot });
  const mid = use(s);
  s = answer(mid, {
    kind: "select_cards",
    cards: handRefs(mid, "A").filter((_, i) =>
      ["cn:31030", "cn:31001", "cn:31002"].includes(mid.instances[mid.players.A.hand[i]!]!.printId),
    ),
  });
  const wait = cold(act(s, { kind: "ability", target: 0, slot }));
  const prompt = currentPrompt(wait);
  const candidates = prompt.candidates!.filter((x) => prompt.options.includes(x.searchRef));
  expect(candidates.map((x) => x.print)).toEqual(["cn:31030", "cn:31030"]);
  expect(prompt).toMatchObject({ min: 1, max: 2 });
  expect(
    advanceMatch(
      wait,
      command(wait, "A", { kind: "select_cards", cards: [] }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  s = cold(answer(wait, { kind: "select_cards", cards: candidates.map((x) => x.searchRef) }));
  expect(s.players.A.vstarUsed).toBe(true);
  expect(s.players.A.bench).toHaveLength(2);
  expect(actions(s).filter((a) => a.kind === "ability")).toEqual([
    { kind: "ability", target: 1, slot: turbo },
    { kind: "ability", target: 2, slot: turbo },
  ]);
  const accel = cold(act(s, { kind: "ability", target: 1, slot: turbo }));
  const select = currentPrompt(accel);
  const eligible = select.candidates!.filter((x) => select.options.includes(x.searchRef));
  expect(eligible.every((x) => ["cn:30001", "cn:30002", "cn:9181"].includes(x.print))).toBe(true);
  expect(eligible.length).toBeGreaterThanOrEqual(2);
  const rivalView = readMatch(accel, { role: "player", seat: "B" }, DEFAULT_RULE_SCRIPTS);
  expect("prompt" in rivalView && rivalView.prompt).toBeNull();
  const target = cold(
    answer(accel, { kind: "select_cards", cards: eligible.slice(0, 2).map((x) => x.searchRef) }),
  );
  expect(currentPrompt(target).reason).toBe("attach_energy");
  s = cold(
    answer(target, { kind: "select_target", target: String(currentPrompt(target).options[0]) }),
  );
  expect(s.players.A.active!.attachments).toHaveLength(2);
  expect(s.players.A.bench.flatMap((e) => e.attachments)).toHaveLength(0);
  expect(s.players.A.attached).toBe(false);
  expect(actions(s).filter((a) => a.kind === "ability")).toEqual([
    { kind: "ability", target: 2, slot: turbo },
  ]);
  s = cold(attach(s, "cn:1"));
  expect(s.players.A.active!.attachments).toHaveLength(3);
});

it("exchanges one hidden hand card and the top card without revealing either or shuffling", () => {
  const prepare = (print: string) => {
    const c = config(["cn:209", "cn:30002", ...Array<string>(12).fill("cn:1"), print]);
    const d = lookup(c.content, "cn:209");
    if (d.category !== "pokemon") throw Error("bad sample");
    d.abilities = [
      {
        id: slot,
        name: "test exchange",
        quota: "entity",
        activation: { trigger: "manual", effect: [{ kind: "behavior", id: "exchange.hand-top" }] },
      },
    ];
    const initial = opening(c);
    const pending = cold(act(initial, { kind: "ability", target: 0, slot }));
    const index = initial.players.A.hand.findIndex(
      (card) => initial.instances[card]!.printId === "cn:30002",
    );
    const swapped = cold(
      answer(pending, { kind: "select_cards", cards: [handRefs(pending, "A")[index]!] }),
    );
    expect(swapped.players.A.deck[0]).toBe(initial.players.A.hand[index]);
    expect(swapped.players.A.hand[index]).toBe(initial.players.A.deck[0]);
    expect(swapped.players.A.epoch).toBe(initial.players.A.epoch + 1);
    expect(swapped.players.A.deckEpoch).toBe(initial.players.A.deckEpoch);
    expect(swapped.random).toEqual(initial.random);
    expect(actions(swapped).filter((a) => a.kind === "ability")).toEqual([]);
    return swapped;
  };
  const left = prepare("cn:2"),
    right = prepare("cn:3");
  for (const role of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const)
    expect(readMatch(left, role, DEFAULT_RULE_SCRIPTS)).toEqual(
      readMatch(right, role, DEFAULT_RULE_SCRIPTS),
    );
});

it("direct knockout ignores damage protection but respects attack effect protection", () => {
  for (const blocked of [true, false]) {
    const c = config(["cn:31030"], ["cn:209"]);
    const attacker = lookup(c.content, "cn:31030");
    const defender = lookup(c.content, "cn:209");
    if (attacker.category !== "pokemon" || defender.category !== "pokemon")
      throw Error("bad sample");
    attacker.attacks = [
      {
        id: "direct",
        name: "effect KO",
        cost: [],
        damage: 0,
        a5Effect: [{ kind: "behavior", id: "knockout.defender" }],
      },
    ];
    defender.protections = { preventAttackDamage: true, preventAttackEffects: blocked };
    const s = cold(act(cycle(opening(c)), { kind: "attack", attack: "direct" }));
    expect(s.players.B.active === null).toBe(!blocked);
    expect(s.events.some((e) => e.type === "damage" && e.seat === "B")).toBe(false);
    expect(s.pendingPrizes.length).toBe(blocked ? 0 : 1);
  }
});

it("a bonus prize is due only for a lethal basic Pokémon hit and self damage is real attack damage", () => {
  for (const lethal of [true, false]) {
    const c = config(["cn:31030"], ["cn:209"]);
    const d = lookup(c.content, "cn:31030");
    if (d.category !== "pokemon") throw Error("bad sample");
    d.attacks = [
      {
        id: "bonus",
        name: "bonus",
        cost: [],
        damage: lethal ? 60 : 20,
        prizeBonus: { count: 1, where: { kind: "basic", value: true } },
        recoil: { user: 30 },
      },
    ];
    const s = cold(act(cycle(opening(c)), { kind: "attack", attack: "bonus" }));
    expect(s.players.A.active!.damageCounters).toBe(3);
    expect(s.events.some((e) => e.type === "damage" && e.seat === "A" && e.trace.D6 === 30)).toBe(
      true,
    );
    expect(s.pendingPrizes.length).toBe(lethal ? 2 : 0);
    expect(s.progress.attackPrizeBonus).toBeUndefined();
  }
});

it("Colorless weakness removal applies to both sides without affecting other attributes", () => {
  const c = config(["cn:209", "cn:31030"], ["cn:209", "cn:31002"]);
  const d = lookup(c.content, "cn:31030");
  const both = lookup(c.content, "cn:209");
  const off = lookup(c.content, "cn:31002");
  if (d.category !== "pokemon" || both.category !== "pokemon" || off.category !== "pokemon")
    throw Error("bad sample");
  d.abilities = [
    {
      id: slot,
      name: "weakness removal",
      staticModifiers: [
        {
          kind: "remove_weakness",
          scope: "both_boards",
          target: { kind: "attribute", value: 11 },
          blockedByAbilityProtection: true,
        },
      ],
    },
  ];
  both.attribute = 11;
  both.weakness = { attribute: 4, factor: 2 };
  off.attribute = 5;
  off.weakness = { attribute: 7, factor: 2 };
  const s = opening(c, [1], [1]);
  expect(queryEffectiveWeakness(s, s.players.A.active!)).toBeNull();
  expect(queryEffectiveWeakness(s, s.players.B.active!)).toBeNull();
  expect(queryEffectiveWeakness(s, s.players.B.bench[0]!)).toEqual(off.weakness);
});

it("attack discard is mandatory when hand cards exist and gates the dependent draw", () => {
  const c = config(["cn:31030", "cn:30002"], ["cn:209"]);
  const d = lookup(c.content, "cn:31030");
  if (d.category !== "pokemon") throw Error("bad sample");
  d.attacks = [
    {
      id: "discard_draw",
      name: "discard draw",
      cost: [],
      damage: 0,
      a5Effect: [
        { kind: "move_hand", destination: "discard", count: 1 },
        { kind: "dependent", step: 0, nodes: [{ kind: "draw_cards", count: 3 }] },
      ],
    },
  ];
  const s = cycle(opening(c));
  const pending = cold(act(s, { kind: "attack", attack: "discard_draw" }));
  const p = currentPrompt(pending);
  expect(p).toMatchObject({ min: 1, max: 1, exact: 1 });
  const next = cold(answer(pending, { kind: "select_cards", cards: [ref(pending, "cn:30002")] }));
  expect(next.players.A.hand.length).toBe(s.players.A.hand.length + 2);
  expect(next.players.A.discard.some((card) => next.instances[card]!.printId === "cn:30002")).toBe(
    true,
  );
});

it("named energy attaches to distinct eligible Pokémon and cannot be placed twice on one recipient", () => {
  const c = config(
    ["cn:209", "cn:31030", "cn:31002", ...Array<string>(11).fill("cn:1"), "cn:30001", "cn:30001"],
    ["cn:9100"],
    [permutation().slice(0, 44)],
  );
  const host = lookup(c.content, "cn:209");
  const partner = lookup(c.content, "cn:31030");
  const off = lookup(c.content, "cn:31002");
  const energy = lookup(c.content, "cn:30001");
  if (
    host.category !== "pokemon" ||
    partner.category !== "pokemon" ||
    off.category !== "pokemon" ||
    energy.category !== "energy"
  )
    throw Error("bad sample");
  host.ruleTags = ["fusion_strike"];
  partner.ruleTags = ["fusion_strike"];
  energy.energyProfile = { ...energy.energyProfile!, hostTrait: "fusion_strike" };
  host.abilities = [
    {
      id: slot,
      name: "test distinct attach",
      quota: "entity",
      activation: {
        trigger: "manual",
        effect: [
          {
            kind: "attach_deck_energy",
            max: 2,
            specialOnly: true,
            energyName: energy.name,
            hostTrait: "fusion_strike",
            distinctTargets: true,
          },
          { kind: "shuffle_deck" },
        ],
      },
    },
  ];
  let s = cold(act(opening(c, [1, 2]), { kind: "ability", target: 0, slot }));
  const p = currentPrompt(s);
  expect(p.options).toHaveLength(2);
  s = cold(answer(s, { kind: "select_cards", cards: p.options.map(String) }));
  const first = currentPrompt(s);
  expect(first.options).toHaveLength(2);
  s = cold(answer(s, { kind: "select_target", target: String(first.options[0]) }));
  const second = currentPrompt(s);
  expect(second.options).toHaveLength(1);
  expect(String(second.options[0]).split("-").at(-1)).toBe("1");
  s = cold(answer(s, { kind: "select_target", target: String(second.options[0]) }));
  expect(s.players.A.active!.attachments).toHaveLength(1);
  expect(s.players.A.bench.map((e) => e.attachments.length)).toEqual([1, 0]);
});

it("a bonus prize does not apply to evolved Pokémon or survivors", () => {
  for (const survivor of [true, false]) {
    const c = config(["cn:31030"], survivor ? ["cn:209"] : ["cn:30006", "cn:30007"]);
    const attacker = lookup(c.content, "cn:31030");
    const foe = lookup(c.content, "cn:209");
    if (attacker.category !== "pokemon" || foe.category !== "pokemon") throw Error("bad sample");
    attacker.attacks = [
      {
        id: "lethal_bonus",
        name: "lethal bonus",
        cost: [],
        damage: 200,
        prizeBonus: { count: 1, where: { kind: "basic", value: true } },
      },
    ];
    if (survivor) foe.abilities = [{ id: slot, name: "survive", script: "survive" }];
    let s = opening(c);
    if (survivor) s = cycle(s);
    else {
      s = pass(cycle(s)); // B's second turn
      s = pass(evolve(s, "cn:30007"));
    }
    s = cold(act(s, { kind: "attack", attack: "lethal_bonus" }));
    expect(s.pendingPrizes.length).toBe(survivor ? 0 : 1);
    expect(s.progress.attackPrizeBonus).toBeUndefined();
    if (survivor) expect(s.players.B.active).not.toBeNull();
  }
});
