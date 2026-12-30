import { expect, test } from "vitest";
import {
  Energy,
  queryEffectiveEnergyUnits,
  readMatch,
  restoreMatch,
  type CardDefinition,
  type EffectNode,
} from "@open-poke-dojo/engine";
import { basic, identity, observers, order, slot } from "./duel.js";
import {
  attach,
  check,
  dummy,
  G,
  L,
  hit,
  host,
  opt,
  pass,
  pick,
  play,
  prompt,
  source,
  special,
  testGame,
} from "./m71-fixture.js";
import { evolve, item, opening, paired } from "./m710-fixture.js";

const yanma = source("GC-000589"),
  yanmega = source("GC-001654");
const lead = basic("Free pivot", { retreat: 0 });
const swap: EffectNode = { kind: "switch_active", side: "self", target: "active" };
const doubleSwitch = item("Return-and-reenter", swap, swap);
const retreat = { act: { kind: "retreat", bench: 0, discard: [] as number[] } } as const;
const specialGrass: CardDefinition = {
  ...identity("Special grass"),
  category: "energy",
  basic: false,
  provides: [Energy.Grass],
};
const hidden = check((s, g) => {
  expect(g.prompt("A")).toMatchObject({ kind: "select_cards", zone: "deck", min: 0, max: 3 });
  expect(g.prompt("A").options).toHaveLength(4);
  for (const observer of observers.slice(1)) {
    const view = readMatch(s, observer, g.scripts);
    expect(view).toMatchObject({ viewing: null, prompt: null });
    expect(JSON.stringify(view)).not.toContain("searchRef");
  }
});
function stock(head: CardDefinition[]) {
  return [...head, ...Array<CardDefinition>(15 - head.length).fill(L), G, G, G, G, specialGrass];
}

test.each([0, 1, 2, 3])(
  "Yanmega declines, re-enters and chooses %i basic Grass while preserving the entity quota and privacy",
  (count) => {
    const g = testGame(
      stock([lead, yanma, yanmega, doubleSwitch, doubleSwitch]),
      [
        ...opening,
        evolve(yanmega, 1),
        check((s) => {
          expect(s.players.A.entityAbilityUsed).toEqual([]);
          expect(s.next.type).toBe("action");
        }),
        retreat,
        opt(0),
        check((s) => {
          expect(s.players.A.entityAbilityUsed).toEqual([]);
          expect(s.players.A.deckEpoch).toBe(1);
        }),
        play(doubleSwitch),
        host(),
        host(),
        opt(1),
        hidden,
        pick(count),
        check((s) => {
          expect(s.players.A.active!.attachments).toHaveLength(count);
          expect(s.players.A.bench[0]!.attachments).toHaveLength(0);
          expect(s.players.A.entityAbilityUsed).toHaveLength(1);
          expect(s.players.A.deckEpoch).toBe(2);
        }),
        play(doubleSwitch),
        host(),
        host(),
      ],
      { bench: { A: [1] }, tape: [order(45 - count)] },
    );
    expect(g.s.next.type).toBe("action");
    expect(g.s.players.A.active!.attachments).toHaveLength(count);
    expect(g.s.players.A.deckEpoch).toBe(2);
  },
);

test("Yanmega cannot use the entry ability when suppressed or moved to Active during the opponent turn", () => {
  const silence = {
    id: "test.entry-silence",
    onQuerySuppression: ({ slot: query }: { slot: { id: string } }) => query.id === "F0243",
  };
  const silencer = basic("Silencer", { abilities: [slot(silence.id)] });
  const gust = item("Opponent swap", { kind: "switch_active", side: "opponent", target: "active" });
  testGame(
    [lead, yanma, yanmega],
    [
      ...opening,
      evolve(yanmega, 1),
      retreat,
      check((s) => expect(s.players.A.entityAbilityUsed).toEqual([])),
    ],
    { bench: { A: [1] }, B: [silencer], scripts: [silence] },
  );
  const g = testGame(
    [lead, yanma, yanmega],
    [
      ...opening,
      evolve(yanmega, 1),
      pass,
      play(gust),
      prompt((p) => ({ kind: "select_target", target: String(p.options[0]) }), "B"),
    ],
    { bench: { A: [1] }, B: [dummy, gust] },
  );
  expect(g.s.next.type).toBe("action");
  expect(g.s.players.A.entityAbilityUsed).toEqual([]);
  expect(g.s.players.A.active!.layers).toHaveLength(2);
});

test.each([1, 3])(
  "Yanmega's Jet Cyclone relocates exactly three effective Energy units to one reserve (%i physical cards)",
  (cardCount) => {
    const g = testGame(
      stock([lead, yanma, yanmega, special, G]),
      [
        attach(special, 1),
        ...opening,
        evolve(yanmega, 1),
        attach(G, 1),
        retreat,
        opt(1),
        hidden,
        pick(3),
        hit("E0938"),
        ...Array.from({ length: cardCount }, () =>
          prompt((p, g) => {
            expect(p).toMatchObject({ zone: "attachment", min: 1, max: 1 });
            const selected = p.candidates!.find(
              (c) =>
                g.config.content.prints[c.print]!.gameplayId ===
                (cardCount === 1 ? special.gameplayId : G.gameplayId),
            );
            expect(selected).toBeDefined();
            return { kind: "select_cards", cards: [selected!.searchRef] };
          }),
        ),
        check((s, g) => {
          expect(g.prompt("A")).toMatchObject({
            kind: "select_target",
            reason: "energy_move_target",
          });
          const forged = structuredClone(s),
            step = forged.stack.at(-1)!.stepState;
          if (step?.kind !== "behavior") throw Error("missing route continuation");
          step.data.cards = ["B:0"];
          expect(restoreMatch(forged, g.config, g.scripts).status).not.toBe("restored");
        }),
        host(),
      ],
      { bench: { A: [1] }, tape: [order(42)] },
    );
    expect(g.s.players.B.active!.damageCounters).toBe(21);
    const reserve = g.s.players.A.bench[0]!;
    expect(reserve.attachments).toHaveLength(cardCount);
    expect(queryEffectiveEnergyUnits(g.s, reserve)).toHaveLength(3);
    expect(queryEffectiveEnergyUnits(g.s, g.s.players.A.active!)).toHaveLength(4);
  },
);

test("Yanmega entry quotas are independent for two entities and reset on the next own turn", () => {
  const switchOne = item("Single switch", swap);
  const g = testGame(
    stock([lead, yanma, yanma, yanmega, yanmega, switchOne, switchOne]),
    [
      ...opening,
      evolve(yanmega, 1),
      evolve(yanmega, 2),
      retreat,
      opt(1),
      pick(0),
      play(switchOne),
      host(1),
      opt(1),
      pick(0),
      check((s) => {
        expect(s.players.A.entityAbilityUsed).toHaveLength(2);
        expect(new Set(s.players.A.entityAbilityUsed).size).toBe(2);
      }),
      ...opening,
      check((s) => expect(s.players.A.entityAbilityUsed).toEqual([])),
      play(switchOne),
      host(1),
      opt(1),
      pick(0),
    ],
    { bench: { A: [1, 2] }, tape: [order(45), order(45), order(44)] },
  );
  expect(g.s.players.A.entityAbilityUsed).toHaveLength(1);
  expect(g.s.players.A.deckEpoch).toBe(4);
});

test("Yanmega's hidden search cannot distinguish two differently ordered private decks to any other viewer", () => {
  paired((reverse) => {
    const A = stock([lead, yanma, yanmega]);
    if (reverse) [A[15], A[19]] = [A[19]!, A[15]!];
    return {
      A,
      steps: [...opening, evolve(yanmega, 1), retreat, opt(1), hidden, pick(0)],
      bench: { A: [1] },
      tape: [order(45)],
    };
  });
});
