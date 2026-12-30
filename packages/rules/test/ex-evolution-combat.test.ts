import { expect, expectTypeOf, test } from "vitest";
import {
  readMatch,
  type Action,
  type CardDefinition,
  type CardScript,
  type RuleOps,
  type ZoneMove,
} from "@open-poke-dojo/engine";
import { basic, observers, order } from "./duel.js";
import {
  G,
  L,
  source,
  dummy,
  attach,
  check,
  hit,
  pass,
  pick,
  host,
  opt,
  special,
  cardIndex,
  testGame,
} from "./m71-fixture.js";
import { opening, pad, paired } from "./m710-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";

const fire = source("GC-001785");
const candy = source("GC-001865");
const charmander = source("GC-000012");
const charmeleon = source("GC-000016");
const tera = source("GC-001366");
const flame = source("GC-001365");
const sprigatito = source("GC-000196");
const meow = source("GC-001401");
const fuecoco = source("GC-000205");
const crocalor = source("GC-000210");
const skeledirge = source("GC-001406");
const evolve = (d: CardDefinition, rare = false): ScenarioStep => ({
  handAct: (h, g) => ({
    kind: "evolve",
    target: 0,
    card: h(cardIndex(g, d)),
    ...(rare ? { candy: h(cardIndex(g, candy)) } : {}),
  }),
});
const hidden = check((s, g) => {
  for (const o of observers.slice(1)) {
    const v = readMatch(s, o, g.scripts);
    expect(v).toMatchObject({ prompt: null, viewing: null });
    expect(JSON.stringify(v)).not.toContain("searchRef");
  }
});
const bouquet: Action = { kind: "ability", slot: "F0079", target: 0 };

test("Infernal Reign with Rare Candy: three private deck choices, any allocation, and exact 180 damage", () => {
  const g = paired((swap) => ({
    A: [...pad([charmander, tera, candy, dummy, L], 15), fire, fire, fire, swap ? fire : G],
    bench: { A: [3] },
    steps: [
      ...opening,
      evolve(tera, true),
      opt(1),
      hidden,
      pick(3),
      host(0),
      host(0),
      host(1),
      hit("E0132"),
    ],
    tape: [order(42)],
  }));
  expect(g.s.players.A.active!.attachments).toHaveLength(2);
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(1);
  expect(g.s.players.B.active!.damageCounters).toBe(18);
});

test("ordinary Charizard evolution can decline Infernal Reign", () => {
  const g = testGame(
    [charmander, charmeleon, tera],
    [...opening, evolve(charmeleon), ...opening, evolve(tera), opt(0)],
  );
  expect(g.s.players.A.active!.layers).toHaveLength(3);
  expect(g.s.players.A.active!.attachments).toHaveLength(0);
});

test("fire Charizard checks own damage and discards the selected three energy units", () => {
  const g = testGame(
    [charmander, charmeleon, flame, fire, fire, fire, fire],
    [
      attach(fire),
      pass,
      hit("hit"),
      evolve(charmeleon),
      attach(fire),
      pass,
      hit("hit"),
      evolve(flame),
      attach(fire),
      hit("E0530"),
      hit("hit"),
      attach(fire),
      hit("E0490"),
      pick(3),
    ],
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(1);
  expect(g.s.players.B.active!.damageCounters).toBe(49);
});

test("Bouquet Magic filters the private hand fee, then chooses only an opposing bench and spends one entity use", () => {
  const g = testGame(
    [sprigatito, meow, candy, G, fire, special],
    [
      ...opening,
      evolve(meow, true),
      { act: bouquet },
      hidden,
      check((_, g) => expect(g.prompt("A").options).toHaveLength(1)),
      pick(),
      host(),
      check((s, g) => {
        expect(s.players.A.discard).toContain("A:3");
        expect(s.players.B.bench[0]!.damageCounters).toBe(3);
        expect(g.actions()).not.toContainEqual(bouquet);
      }),
    ],
    { B: [dummy, dummy], bench: { B: [1] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(0);
});

test.each([true, false])(
  "Bouquet Magic rejects an absent bench or absent basic Grass: bench=%s",
  (hasBench) => {
    testGame(
      [sprigatito, meow, candy, hasBench ? fire : G, special],
      [...opening, evolve(meow, true), { rejected: [bouquet, "rejected"] }],
      { B: [dummy, dummy], bench: hasBench ? { B: [1] } : {} },
    );
  },
);

test("Skeledirge heals all own Pokémon by up to 30 and subtracts own damage from Burning Voice", () => {
  const wave = basic("field-hit", {
    hp: 600,
    attacks: [
      { id: "wave", name: "Wave", damage: 40, cost: [], targets: { benchDamage: 20, all: true } },
    ],
  });
  const g = testGame(
    [fuecoco, crocalor, skeledirge, candy, dummy, fire, fire],
    [
      attach(fire),
      pass,
      hit("wave"),
      evolve(skeledirge, true),
      attach(fire),
      hit("E0322"),
      check((s) => {
        expect(s.players.A.active!.damageCounters).toBe(1);
        expect(s.players.A.bench[0]!.damageCounters).toBe(0);
      }),
      hit("wave"),
      hit("E0338"),
    ],
    { B: [wave], bench: { A: [4] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(27);
});

test("Infernal Reign may inspect and choose zero while still shuffling the deck", () => {
  const g = testGame(
    [...pad([charmander, tera, candy], 15), fire],
    [...opening, evolve(tera, true), opt(1), hidden, pick(0)],
    { tape: [order(45)] },
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(0);
});

test("Burning Darkness counts an actual prize already taken rather than remaining prizes", () => {
  const weak = basic("weak opening active", { hp: 10 });
  const g = testGame(
    [...pad([weak, charmander, tera, candy], 15), fire, fire],
    [
      pass,
      hit("hit"),
      { decide: ["B", { kind: "prize", slot: 0 }] },
      { decide: ["A", { kind: "promote", bench: 0 }] },
      evolve(tera, true),
      opt(1),
      pick(2),
      host(),
      host(),
      hit("E0132"),
    ],
    { bench: { A: [1] }, tape: [order(43)] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(21);
});

// The admitted direct return path is covered by m714-energy.test.ts.
test("Screw Shoot RFC: discard then recover still schedules a false reattachment response", () => {
  expectTypeOf<Parameters<RuleOps["board"]["detach"]>[2]>().toEqualTypeOf<
    "discard" | "lost_zone" | "hand" | "deck_shuffle" | undefined
  >();
  expectTypeOf<Extract<ZoneMove["from"], "attachment">>().toBeNever();
  // The former workaround (discard then recover) falsely schedules
  // Boomerang Energy's discard-trigger response. Returning it to hand must not.
  const probe = basic("detachment gap probe", {
    attacks: [
      {
        id: "probe",
        name: "Probe",
        cost: [],
        damage: 0,
        a5Effect: [{ kind: "behavior", id: "test.return-energy-via-discard" }],
      },
    ],
  });
  const script: CardScript = {
    id: "test.return-energy-via-discard",
    effectExecute({ s, seat, ops, result }) {
      const h = s.players[seat].active!;
      const card = h.attachments[0]!.card;
      const n = ops.board.detach({ seat, id: h.id }, card);
      ops.zones.move({ seat, from: "discard", to: "hand", cards: [card], reveal: "public" });
      ops.flow.complete(result(n));
    },
  };
  const boon = source("GC-001594");
  const g = testGame([probe, boon], [attach(boon), hit("probe")], { scripts: [script] });
  expect(g.s.events.some((e) => e.type === "reattachmentScheduled")).toBe(true);
  expect(g.s.players.A.hand).toContain("A:1");
});
