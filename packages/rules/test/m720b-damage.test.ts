import {
  Energy,
  readMatch,
  type AttackSlotDefinition,
  type EnergyAttributeCode,
  type CardScript,
  type CardDefinition,
} from "@open-poke-dojo/engine";
import { expect, test } from "vitest";
import { basic, duel, identity, observers, slot } from "./duel.js";
import { source } from "./m71-fixture.js";

const berryCases = [
  ["GC-001524", Energy.Water],
  ["GC-001575", Energy.Psychic],
  ["GC-001576", Energy.Fire],
  ["GC-001625", Energy.Darkness],
  ["GC-001626", Energy.Metal],
  ["GC-001651", Energy.Dragon],
] as const;

const move = { id: "hit", name: "Hit", cost: [], damage: 100 };
const hit = { kind: "attack", attack: move.id } as const;
const pass = { kind: "pass" } as const;
const waiting = {
  kind: "optional" as const,
  nodes: [{ kind: "draw_cards" as const, count: 1 }],
};
const defender = basic("defender", { hp: 300 });
const early: CardScript = {
  id: "probe.early",
  onQueryDamage: ({ step }) => (step === "D2" ? { prevent: true } : undefined),
};
const shield: CardScript = {
  id: "probe.shield",
  onQueryDamage: ({ step, host, defender }) =>
    step === "D6" && host === defender ? { prevent: true } : undefined,
};
const pierce: CardScript = {
  id: "probe.pierce",
  onQueryDamagePierce: ({ host, user }) => host === user,
};
const toolsOff: CardDefinition = {
  ...identity("tools off"),
  category: "trainer",
  subtype: "stadium",
  requires: "none",
  effect: [],
  stadiumRule: "suppress_tools",
};

function start(
  tool: CardDefinition,
  attribute: EnergyAttributeCode,
  attack: AttackSlotDefinition = move,
  target = defender,
  attackerOverrides: Partial<typeof defender> = {},
  stadium?: CardDefinition,
) {
  const attacker = basic("attacker", { attribute, attacks: [attack], ...attackerOverrides });
  const g = duel({
    A: stadium ? [attacker, stadium] : [attacker],
    B: [target, tool],
    scripts: [early, shield, pierce],
  });
  g.act(pass);
  g.act({ kind: "tool", card: g.hand(0), target: 0 });
  g.act(pass);
  if (stadium) g.act({ kind: "stadium", card: g.hand(0) });
  return g;
}

test.each(berryCases)("%s precisely reduces %s damage and consumes once", (id, attribute) => {
  for (const damage of [100, 40]) {
    const g = start(source(id), attribute, { ...move, damage, a5Effect: [waiting] });
    const berry = g.s.players.B.active!.attachments[0]!.card;
    g.act(hit);
    expect(g.s.window).toBe("A5");
    expect(g.s.players.B.active!.damageCounters).toBe(damage === 100 ? 4 : 0);
    expect(g.s.players.B.discard).toEqual([berry]);
    expect(g.s.players.B.active!.attachments).toEqual([]);
    expect(g.s.events.filter((e) => e.type === "cardsDiscarded")).toHaveLength(1);
    for (const observer of observers) {
      const view = JSON.stringify(readMatch(g.s, observer, g.scripts));
      expect(view).not.toContain("std.consume-typed-damage-reduction");
      expect(view).not.toMatch(/consume(d)?Attachments?/);
    }
    g.audit();
    g.decide("A", { kind: "choose_option", option: 0 });
    g.act(pass);
    g.act(hit);
    expect(g.s.players.B.active!.damageCounters).toBe(damage === 100 ? 14 : 4);
    expect(g.s.players.B.discard).toEqual([berry]);
    g.audit();
  }
  const g = start(source(id), Energy.Grass);
  g.act(hit);
  expect(g.s.players.B.active!.damageCounters).toBe(10);
  expect(g.s.players.B.active!.attachments).toHaveLength(1);
  expect(g.s.players.B.discard).toEqual([]);
  g.audit();
});

test.each([
  ["piercing attack", { ...move, ignore: { defenderEffects: true } }, defender, {}, 10],
  ["piercing ability", move, defender, { abilities: [slot(pierce.id)] }, 10],
  [
    "printed protection",
    move,
    basic("shield", { protections: { preventAttackDamage: true } }),
    {},
    0,
  ],
  ["D2 prevention", move, basic("before", { abilities: [slot(early.id)] }), {}, 0],
  ["D6 prevention", move, basic("after", { abilities: [slot(shield.id)] }), {}, 0],
  [
    "D6 prevention of zero",
    { ...move, damage: 40 },
    basic("after", { abilities: [slot(shield.id)] }),
    {},
    0,
  ],
  ["zero damage", { ...move, damage: 0 }, defender, {}, 0],
  [
    "D5 already zero",
    move,
    basic("armor", { staticModifiers: [{ kind: "damage_in", scope: "self", delta: -100 }] }),
    {},
    0,
  ],
] satisfies [string, AttackSlotDefinition, typeof defender, Partial<typeof defender>, number][])(
  "real Fire berry is not consumed by %s",
  (_, attack, target, user, damage) => {
    const g = start(source("GC-001576"), Energy.Fire, attack, target, user);
    g.act(hit);
    expect(g.s.players.B.active!.damageCounters).toBe(damage);
    expect(g.s.players.B.active!.attachments).toHaveLength(1);
    expect(g.s.players.B.discard).toEqual([]);
    g.audit();
  },
);

test("tool suppression preserves the actual Fire berry", () => {
  const g = start(source("GC-001576"), Energy.Fire, move, defender, {}, toolsOff);
  g.act(hit);
  expect(g.s.players.B.active!.damageCounters).toBe(10);
  expect(g.s.players.B.active!.attachments).toHaveLength(1);
  expect(g.s.players.B.discard).toEqual([]);
  g.audit();
});

test("A4 simultaneous recipients consume only applied real berries", () => {
  const tool = source("GC-001576");
  const attack = { ...move, targets: { benchDamage: 40, all: true } };
  const g = duel({
    A: [basic("attacker", { attribute: Energy.Fire, attacks: [attack] })],
    B: [defender, basic("reserve"), basic("shield", { ruleTags: ["tera"] }), tool, tool, tool],
    bench: { B: [1, 2] },
  });
  g.act(pass);
  for (const target of [0, 1, 2]) g.act({ kind: "tool", card: g.hand(0), target });
  g.act(pass);
  const { active, bench } = g.s.players.B;
  const cards = [active!, ...bench].map((h) => h.attachments[0]!.card);
  g.act(hit);
  const b = g.s.players.B;
  expect([b.active!, ...b.bench].map((h) => h.damageCounters)).toEqual([4, 0, 0]);
  expect(b.discard).toEqual(cards.slice(0, 2));
  expect(b.bench[1]!.attachments[0]!.card).toBe(cards[2]);
  g.audit();
});

const stadiumCases = [
  ["GC-001540", "steel", Energy.Metal, true],
  ["GC-001540", "ordinary", Energy.Fighting, false],
  ["GC-001699", "大吾的铁哑铃", Energy.Metal, true],
  ["GC-001699", "大吾的宝可梦", Energy.Psychic, true],
  ["GC-001699", "非大吾的宝可梦", Energy.Fighting, false],
] as const;
for (const [id, name, attribute, matches] of stadiumCases)
  for (const owner of ["A", "B"] as const)
    test.each([false, true])(`${id} ${name} owned by ${owner}, piercing=%s`, (pierces) => {
      const card = source(id);
      const user = basic(name, {
        hp: 300,
        attribute,
        attacks: [
          {
            ...move,
            damage: 50,
            recoil: { user: 40 },
            ...(pierces ? { ignore: { defenderEffects: true } } : {}),
          },
        ],
      });
      const g = duel({ A: [user, card], B: [user, card] });
      if (owner === "B") g.act(pass);
      g.act({ kind: "stadium", card: g.hand(0) });
      if (owner === "B") g.act(pass);
      g.act(hit);
      const incoming = matches && !pierces ? 2 : 5;
      expect(g.s.players.B.active!.damageCounters).toBe(incoming);
      expect(g.s.players.A.active!.damageCounters).toBe(4);
      g.audit();
      g.act(hit);
      expect(g.s.players.A.active!.damageCounters).toBe(incoming + 4);
      expect(g.s.players.B.active!.damageCounters).toBe(incoming + 4);
      g.audit();
    });
