import { expect, test } from "vitest";
import { queryEffectiveEnergyUnits, readMatch, type CardScript } from "@open-poke-dojo/engine";
import { basic, observers, slot } from "./duel.js";
import {
  attach,
  check,
  dummy,
  F,
  G,
  hit,
  host,
  opt,
  pick,
  pass,
  prompt,
  source,
  special,
  testGame,
} from "./m71-fixture.js";
import { equip, evolve, opening } from "./m710-fixture.js";

const tusk = source("GC-001380"),
  togepi = source("GC-000563"),
  togetic = source("GC-000564"),
  togekiss = source("GC-000848"),
  leftovers = source("GC-001399");
const silence: CardScript = {
  id: "test.native-silence",
  onQuerySuppression: ({ slot: ability }) => ["F0265", "F0500"].includes(ability.id),
};
const silencer = basic("Silencer", { abilities: [slot(silence.id)] });
const protect: CardScript = {
  id: "test.attack-protection",
  onQueryDamage: ({ step, host, defender }) =>
    step === "D6" && host === defender ? { prevent: true } : undefined,
};
const guarded = basic("Protected opponent", { hp: 600, abilities: [slot(protect.id)] });

test("Great Tusk mills the precise top five mandatory cards on own turn and not opponent turn", () => {
  const g = testGame(
    [tusk],
    [
      check((s) => expect(s.players.A.deck).toHaveLength(46)),
      pass,
      check((s) => {
        expect(s.players.A.discard).toEqual(["A:14", "A:15", "A:16", "A:17", "A:18"]);
        expect(s.players.A.deck).toHaveLength(41);
      }),
      pass,
    ],
  );
  expect(g.s.players.A.discard).toHaveLength(5);
});
test.each([false, true])(
  "only the controller sees which Z source resolves first (tool first=%s)",
  (toolFirst) => {
    const glass = source("GC-001579");
    const g = testGame(
      [tusk, glass, ...Array(24).fill(G)],
      [
        equip(glass),
        pass,
        check((s, game) => {
          const view = readMatch(s, observers[0]!, game.scripts);
          if (view.role !== "player") throw Error("Expected controller view");
          expect(view.prompt?.options).toEqual([0, 1]);
          expect(view.promptMeta?.orderSources).toEqual([
            { print: s.instances["A:0"]!.printId, slot: 0, abilityIndex: 0 },
            { print: s.instances["A:1"]!.printId, slot: 0, abilityIndex: null },
          ]);
          for (const observer of observers.slice(1))
            expect(readMatch(s, observer, game.scripts)).toMatchObject({
              prompt: null,
              promptMeta: null,
            });
        }),
        prompt(() => ({ kind: "choose_order", order: toolFirst ? [1, 0] : [0, 1] })),
        ...(toolFirst ? [] : [pick()]),
      ],
    );
    expect(g.s.players.A.discard).toHaveLength(toolFirst ? 5 : 4);
    expect(g.s.players.A.active!.attachments).toHaveLength(toolFirst ? 1 : 2);
    expect(g.s.current).toBe("B");
  },
);
test("Great Tusk does not mill from Bench or while Ability is suppressed", () => {
  const bench = testGame([dummy, tusk], [pass, pass], { bench: { A: [1] } });
  expect(bench.s.players.A.discard).toHaveLength(0);
  const blocked = testGame([tusk], [pass, pass], { B: [silencer], scripts: [silence] });
  expect(blocked.s.players.A.discard).toHaveLength(0);
});
test("Great Tusk's 260 damage bypasses defending effects and resolves mandatory mill in Z", () => {
  const g = testGame([tusk, special, F], [attach(special), ...opening, attach(F), hit("E1396")], {
    B: [guarded],
    scripts: [protect],
  });
  expect(g.s.players.B.active!.damageCounters).toBe(26);
  expect(g.s.players.A.discard).toHaveLength(10);
});
const evolveToge = [...opening, evolve(togetic), ...opening, evolve(togekiss)];
const waitEnd = check((s, g) => {
  expect(s.window).toBe("Z");
  expect(g.prompt("A")).toMatchObject({ kind: "choose_option", options: [0, 1] });
  for (const o of observers.slice(1)) {
    expect(readMatch(s, o, g.scripts)).toMatchObject({ prompt: null, viewing: null });
  }
});
test.each([0, 1])(
  "Togekiss may decline or draw exactly to eight from the Bench (option %i)",
  (option) => {
    let hand = 0;
    const g = testGame(
      [dummy, togepi, togetic, togekiss, G],
      [
        attach(G),
        ...opening,
        evolve(togetic, 1),
        ...opening,
        evolve(togekiss, 1),
        check((s) => {
          hand = s.players.A.hand.length;
          expect(hand).toBeLessThan(8);
        }),
        pass,
        waitEnd,
        opt(option),
        check((s) => expect(s.players.A.hand).toHaveLength(option ? 8 : hand)),
        pass,
      ],
      { bench: { A: [1] } },
    );
    expect(g.s.next.type).toBe("action");
    expect(g.s.players.A.hand).toHaveLength((option ? 8 : hand) + 1);
  },
);
test("Togekiss ability is not offered while suppressed", () => {
  const g = testGame([togepi, togetic, togekiss, G], [attach(G), ...evolveToge, pass], {
    B: [silencer],
    scripts: [silence],
  });
  expect(g.s.next.type).toBe("action");
  expect(g.s.current).toBe("B");
});
test("Togekiss's 110 attack transfers one physical Energy to a reserve, then allows refill", () => {
  const g = testGame(
    [togepi, dummy, togetic, togekiss, special, G],
    [
      attach(special),
      ...opening,
      evolve(togetic),
      attach(G),
      ...opening,
      evolve(togekiss),
      hit("E1602"),
      prompt((p) => ({ kind: "select_cards", cards: [String(p.options[0])] })),
      host(),
      waitEnd,
      opt(1),
    ],
    { bench: { A: [1] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(11);
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(1);
  expect(queryEffectiveEnergyUnits(g.s, g.s.players.A.bench[0]!)).toHaveLength(3);
  expect(g.s.players.A.hand).toHaveLength(8);
});
test.each([true, false])(
  "Togekiss and Leftovers are player-ordered Z responses, tool first=%s",
  (toolFirst) => {
    const recoil = basic("Opponent damage", {
      hp: 600,
      attacks: [{ id: "hit", name: "Hit", cost: [], damage: 40 }],
    });
    const g = testGame(
      [togepi, togetic, togekiss, leftovers, G],
      [
        attach(G),
        pass,
        hit("hit"),
        evolve(togetic),
        pass,
        hit("hit"),
        evolve(togekiss),
        equip(leftovers),
        pass,
        prompt((p) => {
          expect(p).toMatchObject({ kind: "choose_order", options: [0, 1] });
          return { kind: "choose_order", order: toolFirst ? [1, 0] : [0, 1] };
        }),
        waitEnd,
        check((s) => expect(s.players.A.active!.damageCounters).toBe(toolFirst ? 6 : 8)),
        opt(1),
      ],
      { B: [recoil] },
    );
    expect(g.s.players.A.active!.damageCounters).toBe(6);
    expect(g.s.players.A.hand).toHaveLength(8);
  },
);
