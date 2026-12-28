import {
  calculateDamage,
  Energy,
  other,
  pokemon,
  readMatch,
  type AttackSlotDefinition,
  type CardDefinition,
  type CardScript,
  type EffectNode,
} from "@open-poke-dojo/engine";
import { expect, test } from "vitest";
import { basic, duel, identity, observers, slot } from "./duel.js";

const berry: CardScript = {
  id: "test.consume",
  onQueryDamage({ s, seat, step, user, host, defender }) {
    if (
      step === "D5" &&
      s.current !== seat &&
      host === defender &&
      pokemon(s, user).attribute === Energy.Fire
    )
      return { delta: -60, consumeAttachment: true };
  },
};
const tool: CardDefinition = {
  ...identity("reducer"),
  category: "trainer",
  subtype: "pokemon_tool",
  requires: "none",
  effect: [],
  script: berry.id,
};
const move = { id: "hit", name: "Hit", cost: [], damage: 100 };
const hit = { kind: "attack", attack: move.id } as const;
const guard: CardScript = {
  id: "test.prevent",
  onQueryDamage: ({ step, host, defender }) =>
    step === "D6" && host === defender ? { prevent: true } : undefined,
};
const earlier: CardScript = {
  id: "test.prevent-early",
  onQueryDamage: ({ step }) => (step === "D2" ? { prevent: true } : undefined),
};
const pierce: CardScript = {
  id: "test.pierce",
  onQueryDamagePierce: ({ host, user }) => host === user,
};
const second: CardScript = {
  id: "test.repeat",
  effectExecute({ s, seat, ops, result }) {
    const rival = other(seat);
    const id = s.players[rival].active!.id;
    ops.flow.complete(result(ops.board.dealAttackDamage({ seat: rival, id }, 40)));
  },
};
const defender = basic("defender", { hp: 300 });
const wait: EffectNode = { kind: "optional", nodes: [{ kind: "draw_cards", count: 1 }] };
function start(
  attack: AttackSlotDefinition,
  target = defender,
  user: Partial<typeof defender> = {},
  script = berry,
) {
  const g = duel({
    A: [basic("attacker", { attribute: Energy.Fire, attacks: [attack], ...user })],
    B: [target, tool],
    scripts: [script, guard, earlier, pierce, second],
  });
  g.act({ kind: "pass" });
  g.act({ kind: "tool", card: g.hand(0), target: 0 });
  g.act({ kind: "pass" });
  return g;
}
test.each([100, 40])("a D5 reduction from %i pays once, even if nothing reaches D6", (damage) => {
  const g = start({ ...move, damage, a5Effect: [wait] });
  const id = g.s.players.B.active!.attachments[0]!.card;
  g.act(hit);
  expect(g.s.window).toBe("A5");
  expect(g.s.players.B.active!.damageCounters).toBe(damage === 100 ? 4 : 0);
  expect(g.s.players.B.discard).toEqual([id]);
  expect(g.s.players.B.active!.attachments).toEqual([]);
  const discards = g.s.events.filter((e) => e.type === "cardsDiscarded");
  expect(discards).toEqual([{ type: "cardsDiscarded", seat: "B", cards: [id] }]);
  expect(g.s.events.filter((e) => e.type === "damage")).toHaveLength(damage === 100 ? 1 : 0);
  for (const observer of observers) {
    const view = JSON.stringify(readMatch(g.s, observer, g.scripts));
    expect(view).not.toContain(berry.id);
    expect(view).not.toMatch(/consume(d)?Attachments?/);
    expect(view).not.toContain(JSON.stringify(id));
  }
  g.audit();
  g.decide("A", { kind: "choose_option", option: 0 });
  g.audit();
});

const protectedTarget = basic("shield", { hp: 300, protections: { preventAttackDamage: true } });
const d6 = basic("D6", { hp: 300, abilities: [slot(guard.id)] });
const resistant = basic("resistant", { resistance: { attribute: Energy.Fire, amount: 30 } });
const shield: CardScript = {
  id: "test.early",
  priority: -1,
  onQueryDamage: ({ step }) => (step === "D5" ? { delta: -100 } : undefined),
};

test.each([
  ["ignore", { ...move, ignore: { defenderEffects: true } }, defender, {}, 10],
  ["penetrating ability", move, defender, { abilities: [slot(pierce.id)] }, 10],
  ["other attribute", move, defender, { attribute: Energy.Water }, 10],
  ["protection", move, protectedTarget, {}, 0],
  ["earlier prevention", move, basic("guard", { abilities: [slot(earlier.id)] }), {}, 0],
  ["D6 prevention", move, d6, {}, 0],
  ["D6 prevention even if D5 would reduce to zero", { ...move, damage: 40 }, d6, {}, 0],
  ["D1 zero", { ...move, damage: 0 }, defender, {}, 0],
  [
    "D2 zero",
    move,
    defender,
    { staticModifiers: [{ kind: "damage_out", scope: "self", amount: -100 }] },
    0,
  ],
  ["D4 zero", { ...move, damage: 30 }, resistant, {}, 0],
  [
    "static D5 zero",
    move,
    basic("armor", { staticModifiers: [{ kind: "damage_in", scope: "self", delta: -100 }] }),
    {},
    0,
  ],
] satisfies [string, AttackSlotDefinition, typeof defender, Partial<typeof defender>, number][])(
  "no payment for %s",
  (_, attack, target, user, counters) => {
    const g = start(attack, target, user);
    g.act(hit);
    expect(g.s.players.B.active!.damageCounters).toBe(counters);
    expect(g.s.players.B.active!.attachments).toHaveLength(1);
    expect(g.s.players.B.discard).toEqual([]);
    g.audit();
  },
);

test.each(["suppression", "earlier D5"] as const)("no payment under %s", (mode) => {
  const stadium: CardDefinition = {
    ...identity("stadium"),
    category: "trainer",
    subtype: "stadium",
    requires: "none",
    effect: [],
    ...(mode === "suppression" ? { stadiumRule: "suppress_tools" } : { script: shield.id }),
  };
  const user = basic("attacker", { attribute: Energy.Fire, attacks: [move] });
  const g = duel({ A: [user, stadium], B: [defender, tool], scripts: [berry, shield] });
  g.act({ kind: "pass" });
  g.act({ kind: "tool", card: g.hand(0), target: 0 });
  g.act({ kind: "pass" });
  g.act({ kind: "stadium", card: g.hand(0) });
  g.act(hit);
  expect(g.s.players.B.active!.damageCounters).toBe(mode === "suppression" ? 10 : 0);
  expect(g.s.players.B.active!.attachments).toHaveLength(1);
  expect(g.s.players.B.discard).toEqual([]);
  g.audit();
});

test.each([40, 100, 130])(
  "a %i hit consumes only reductions reached with positive damage",
  (damage) => {
    const g = duel({
      A: [basic("attacker", { attribute: Energy.Fire, attacks: [{ ...move, damage }] })],
      B: [
        basic("two tools", { staticModifiers: [{ kind: "tool_limit", scope: "self", limit: 2 }] }),
        tool,
        tool,
      ],
      scripts: [berry],
    });
    g.act({ kind: "pass" });
    for (let i = 0; i < 2; i++) g.act({ kind: "tool", card: g.hand(0), target: 0 });
    g.act({ kind: "pass" });
    const cards = g.s.players.B.active!.attachments.map((a) => a.card);
    g.act(hit);
    const paid = damage > 60 ? 2 : 1;
    expect(g.s.players.B.discard).toEqual(cards.slice(0, paid));
    expect(g.s.players.B.active!.attachments.map((a) => a.card)).toEqual(cards.slice(paid));
    expect(g.s.players.B.active!.damageCounters).toBe(damage === 130 ? 1 : 0);
    if (damage === 130) {
      const event = g.s.events.find((e) => e.type === "damage")!;
      expect(event.trace.input.consumedAttachments).toEqual(cards);
      expect(calculateDamage(JSON.parse(JSON.stringify(event.trace.input)))).toEqual(event.trace);
    }
    g.audit();
  },
);

test("an unused reduction at zero cannot cancel a later D5 bonus", () => {
  const increase: CardScript = {
    id: "test.late",
    priority: 1,
    onQueryDamage: ({ step }) => (step === "D5" ? { delta: 20 } : undefined),
  };
  const g = duel({
    A: [basic("attacker", { attribute: Energy.Fire, attacks: [move] })],
    B: [
      basic("armor", {
        staticModifiers: [{ kind: "damage_in", scope: "self", delta: -100 }],
        abilities: [slot(increase.id)],
      }),
      tool,
    ],
    scripts: [berry, increase],
  });
  g.act({ kind: "pass" });
  g.act({ kind: "tool", card: g.hand(0), target: 0 });
  g.act({ kind: "pass" });
  g.act(hit);
  expect(g.s.players.B.discard).toEqual([]);
  expect(g.s.players.B.active!.damageCounters).toBe(2);
  g.audit();
});

test("A4 freezes three recipients, then detaches exactly the two applied reductions", () => {
  const attack = { ...move, targets: { benchDamage: 40, all: true } };
  const user = basic("attacker", { attribute: Energy.Fire, attacks: [attack] });
  const g = duel({
    A: [user],
    B: [defender, basic("bench"), basic("protected", { ruleTags: ["tera"] }), tool, tool, tool],
    bench: { B: [1, 2] },
    scripts: [berry],
  });
  g.act({ kind: "pass" });
  for (const target of [0, 1, 2]) g.act({ kind: "tool", card: g.hand(0), target });
  g.act({ kind: "pass" });
  const { active, bench } = g.s.players.B;
  const cards = [active!, ...bench].map((h) => h.attachments[0]!.card);
  g.act(hit);
  const b = g.s.players.B;
  expect([b.active!, ...b.bench].map((h) => h.damageCounters)).toEqual([4, 0, 0]);
  expect(b.discard).toEqual(cards.slice(0, 2));
  expect(b.bench[1]!.attachments[0]!.card).toBe(cards[2]);
  expect(g.s.events.filter((e) => e.type === "cardsDiscarded")).toHaveLength(2);
  g.audit();
});

test.each([0, 40, 100])("A5 uses the remaining attachments after a %i base hit", (damage) => {
  const g = start({ ...move, damage, a5Effect: [{ kind: "behavior", id: second.id }, wait] });
  g.act(hit);
  expect(g.s.players.B.active!.damageCounters).toBe(damage === 100 ? 8 : damage === 40 ? 4 : 0);
  expect(g.s.stack[0]!.locals[0]!.actualCount).toBe(damage ? 40 : 0);
  expect(g.s.players.B.discard).toHaveLength(1);
  expect(g.s.events.filter((e) => e.type === "cardsDiscarded")).toHaveLength(1);
  g.audit();
  g.decide("A", { kind: "choose_option", option: 0 });
  g.audit();
});

test("an applied reduction honors the actual discard replacement", () => {
  const g = start(move, defender, {}, { ...berry, wouldMoveZone: () => "hand" });
  const card = g.s.players.B.active!.attachments[0]!.card;
  g.act(hit);
  expect(g.s.players.B.active!.damageCounters).toBe(4);
  expect(g.s.players.B.hand).toContain(card);
  expect(g.s.players.B.discard).toEqual([]);
  expect(g.s.events.filter((e) => e.type === "returned")).toEqual([
    { type: "returned", seat: "B", card },
  ]);
  g.audit();
});

test.each([
  ["D2", "D2", -10],
  ["positive", "D5", 10],
  ["no delta", "D5", undefined],
  ["wrong host", "D5", -10],
  ["fraction", "D5", -0.5],
  ["unsafe", "D5", -1e20],
] as const)("invalid consumption %s is isolated", (mode, window, delta) => {
  const script: CardScript = {
    ...berry,
    onQueryDamage({ step }) {
      if (step === window)
        return { consumeAttachment: true, ...(delta !== undefined && { delta }) };
    },
  };
  const g = start(
    mode === "wrong host" ? { ...move, recoil: { user: 20 } } : move,
    defender,
    {},
    script,
  );
  expect(g.rejected(hit)).toBe("unresolved_ruling");
  expect(g.s.players.B.active!.attachments).toHaveLength(1);
  expect(g.s.players.B.active!.damageCounters).toBe(0);
  g.audit();
});
