import type { ScenarioStep } from "./table-scenarios.js";
import { expect, it } from "vitest";
import {
  Energy,
  queryEffectiveAbilities,
  readMatch,
  type CardDefinition,
} from "@open-poke-dojo/engine";
import { rulesPosition } from "../src/index.js";
import { basic, identity, order } from "./duel.js";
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
  pay,
  pick,
  play,
  source as readSource,
  testGame,
} from "./m71-fixture.js";
import * as fixture from "./m710-fixture.js";
const { equip, evolve, item, opening, pad, paired, prize, promote, secret } = fixture;

function source(id: string) {
  const d = readSource(id);
  if (d.category !== "pokemon") throw Error("expected Pokemon");
  return d;
}
const units = Object.values(Energy);
const charge: CardDefinition = {
  ...identity("charge"),
  category: "energy",
  basic: false,
  energyProfile: { units: [units, units, units, units] },
};
const ready = (id: string) => [attach(charge), hit(id)];
const ability = (slot: string) => ({ act: { kind: "ability", slot, target: 0 } }) as const;
const spent = (slot: string) =>
  check((_, g) => expect(g.actions()).not.toContainEqual(ability(slot).act));
const genesect = source("GC-001710"),
  scizor = source("GC-000612"),
  rev = source("GC-000379"),
  gimm = source("GC-000439"),
  gold = source("GC-000442"),
  jolt = source("GC-000998"),
  spider = source("GC-001001"),
  owl = source("GC-000551"),
  flutter = source("GC-000423"),
  keys = source("GC-001152"),
  mew = source("GC-001474"),
  koko = source("GC-000165");

it.each([0, 2])("Metal Signal reveals only Steel evolutions, takes %i and spends quota", (n) => {
  const g = testGame(
    [...pad([genesect]), scizor, rev, genesect, spider],
    [
      ability("F0569"),
      check((_, g) => expect(g.prompt("A").options).toHaveLength(2)),
      pick(n),
      spent("F0569"),
    ],
    { tape: [order(46 - n)] },
  );
  expect(g.s.players.A.hand).toHaveLength(7 + n);
});
it.each([0, 1])("Pay Day and hand scaling with %i benched", (n) => {
  const m = source("GC-001802");
  const g = testGame([m, charge, dummy], [...ready("E4174"), pass, hit("E3397")], {
    bench: { A: n ? [2] : [] },
  });
  expect(g.s.players.B.active!.damageCounters).toBe(1 + 8 - n);
});
it("blind hand inspection hides the chosen face from public replay", () => {
  const g = testGame(
    [source("GC-000562"), charge],
    [
      ...ready("E2075"),
      check((_, g) => expect(g.prompt("A").candidates).toBeUndefined()),
      opt(0),
      check((s, g) => {
        expect(g.prompt("A").candidates).toHaveLength(1);
        expect(JSON.stringify(readMatch(s, { role: "public_replay" }, g.scripts))).not.toContain(
          "inspect-A-",
        );
      }),
      pick(),
    ],
    { B: [dummy, G, L], tape: [order(6), order(48)] },
  );
  expect(g.s.players.B.hand).toHaveLength(6);
});
it.each([false, true])(
  "effective abilities drive both Scizor and Galvantula, suppressed=%s",
  (off) => {
    for (const [base, card, id, expected] of [
      [basic("飞天螳螂"), scizor, "E0437", 11],
      [jolt, spider, "E3003", 18],
    ] as const) {
      const g = testGame([base, card, charge], [...opening, evolve(card), ...ready(id)], {
        B: [
          off
            ? { ...flutter, hp: 500, weakness: null }
            : basic("wall", {
                hp: 500,
                abilities: owl.abilities,
              }),
          off ? dummy : owl,
          dummy,
        ],
        bench: { B: [1, 2] },
      });
      expect(g.s.players.B.active!.damageCounters).toBe(
        off ? (card === spider ? 13 : 6) : expected,
      );
    }
  },
);
it.each([false, true])("Revavroom pays one Energy from six before refilling, heads=%s", (heads) => {
  const g = testGame(
    [basic("噗隆隆"), rev, charge, G],
    [
      ...opening,
      evolve(rev),
      spent("F0158"),
      attach(charge),
      ability("F0158"),
      pick(),
      spent("F0158"),
      hit("E0232"),
    ],
    { tape: [heads] },
  );
  expect(g.s.players.A.hand).toHaveLength(6);
  expect(g.s.players.A.discard).toHaveLength(1);
  expect(g.s.players.B.active!.damageCounters).toBe(heads ? 18 : 9);
});
it.each([false, true])("Gimmighoul searches privately only on heads=%s", (heads) => {
  const g = paired(
    (swap) => ({
      A: [...pad([gimm, charge]), ...secret(swap)],
      steps: [...ready("E4695"), ...(heads ? [pick()] : [])],
      tape: heads ? [true, order(45)] : [false],
    }),
    heads ? ["A"] : [],
  );
  expect(g.s.players.A.hand).toHaveLength(heads ? 7 : 6);
});
it.each([false, true])(
  "Gholdengo evolution bonus expires and optional return includes layers and Energy=%s",
  (leave) => {
    const g = testGame(
      [gimm, gold, charge, dummy],
      [
        ...opening,
        evolve(gold),
        ...ready("E1857"),
        pass,
        hit("E1857"),
        pass,
        hit("E1565"),
        opt(+leave),
        ...(leave ? [promote("A")] : []),
      ],
      { bench: { A: [3] }, tape: leave ? [order(46)] : [] },
    );
    expect(g.s.players.B.active!.damageCounters).toBe(25);
    expect(g.s.players.A.deck).toHaveLength(leave ? 46 : 43);
  },
);
it.each([0, 2])("Joltik attaches %i of each basic type with a single shuffle", (n) => {
  const choices = [pick(n), ...(n ? [host(), host(1)] : [])];
  const g = testGame(
    [...pad([jolt, charge, dummy], 17), L, L, L, charge],
    [...ready("E0139"), ...choices, ...choices],
    { bench: { A: [2] }, tape: [order(46 - 2 * n)] },
  );
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(n);
  expect(g.s.players.A.active!.attachments).toHaveLength(1 + n);
});
it.each([false, true])("Tapu Koko checks previous attack damage KO=%s for both effects", (ko) => {
  const g = testGame(
    [basic("victim", { hp: 10 }), koko, charge],
    [pass, hit(ko ? "hit" : "place"), prize("B"), promote("A"), ...ready("E1783")],
    {
      bench: { A: [1] },
      B: [
        basic("foe", {
          hp: 500,
          attacks: [
            ...dummy.attacks,
            {
              id: "place",
              name: "place",
              cost: [],
              damage: 0,
              a5Effect: [{ kind: "condition", side: "opponent", spec: { kind: "poison" } }],
            },
          ],
        }),
      ],
    },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(ko ? 12 : 3);
  expect(g.s.players.B.active!.conditions.exclusive?.kind).toBe(ko ? "paralysis" : undefined);
});
const ex = basic("ex wall", {
  hp: 500,
  ruleTags: ["ex"],
  weakness: { attribute: Energy.Psychic, factor: 2 },
});
it.each([false, true])("Mewtwo strikes only ex with active weakness, active ex=%s", (yes) => {
  const g = testGame([mew, charge], ready("E1537"), {
    B: [yes ? ex : dummy, ex, dummy],
    bench: { B: [1, 2] },
  });
  expect(g.s.players.B.active!.damageCounters).toBe(yes ? 10 : 0);
  expect(g.s.players.B.bench.map((h) => h.damageCounters)).toEqual([5, 0]);
});
it.each([false, true])("Zeraora discards all even without a bench ex=%s", (yes) => {
  const g = testGame(
    [source("GC-001239"), charge, L],
    [
      attach(L),
      ...opening,
      ...ready("E1392"),
      ...(yes
        ? [check((s) => expect(s.players.A.active!.attachments).toHaveLength(2)), host()]
        : []),
    ],
    { B: [ex, dummy, yes ? ex : dummy], bench: { B: [1, 2] } },
  );
  expect(g.s.players.A.discard).toHaveLength(2);
  expect(g.s.players.B.bench.map((h) => h.damageCounters)).toEqual([0, yes ? 21 : 0]);
});
it.each([false, true])("Unown prize bonus requires a damage knockout=%s", (ko) => {
  const g = testGame(
    [source("GC-000596"), charge],
    [
      ...ready("E5127"),
      ...(ko
        ? [{ decide: ["A", { kind: "prize", slots: [0, 1] }] } as ScenarioStep, promote("B")]
        : []),
    ],
    { B: [basic("target", { hp: ko ? 40 : 50 }), dummy], bench: { B: [1] } },
  );
  expect(g.s.players.A.prizes.filter((p) => !p.card)).toHaveLength(ko ? 2 : 0);
});
it.each([false, true])(
  "Flutter Mane and Klefki scope and same-slot exception, both boards=%s",
  (both) => {
    const lock = both ? keys : flutter;
    const swap = item("swap", { kind: "switch_active", side: "self", target: "bench" });
    const verify = (counts: number[]) =>
      check((s, g) => {
        const { A, B } = s.players;
        expect(
          [A.active!, ...A.bench, B.active!, ...B.bench].map(
            (h) => queryEffectiveAbilities(rulesPosition(s, g.scripts), h).length,
          ),
        ).toEqual(counts);
      });
    const g = testGame(
      [lock, owl, swap, charge],
      [
        verify(both ? [1, 0, 0, 0] : [1, 1, 0, 1]),
        ...(both
          ? []
          : [
              ...ready("E0030"),
              { decide: ["A", { kind: "allocate_counters", allocations: [2] }] } as ScenarioStep,
              pass,
            ]),
        play(swap),
        host(),
        verify([1, 1, 1, 1]),
      ],
      { B: [genesect, owl], bench: { A: [1], B: [1] } },
    );
    expect(g.s.players.B.bench[0]!.damageCounters).toBe(both ? 0 : 2);
    testGame([lock, owl], [verify(both ? [1, 0, 1, 0] : [1, 1, 1, 1])], {
      B: [lock, owl],
      bench: { A: [1], B: [1] },
    });
  },
);
it("Klefki discards the opposing tool before damage", () => {
  const tool = readSource("GC-001526");
  const g = testGame([keys, G], [pass, equip(tool), pass, attach(G), hit("E0724")], {
    B: [dummy, tool],
  });
  expect(g.s.players.B.discard).toHaveLength(1);
  expect(g.s.players.B.active!.damageCounters).toBe(1);
});
it.each([false, true])(
  "Blaziken recovers only basic Energy and both heavy hits lock the next turn, Blaziken=%s",
  (fire) => {
    const chicken = source("GC-001507"),
      middle = source("GC-000659"),
      cost = pay(2);
    const A = fire
      ? [source("GC-000657"), middle, chicken, cost, G, charge, charge]
      : [mew, charge];
    const setup: ScenarioStep[] = fire
      ? [
          ...opening,
          evolve(middle),
          ...opening,
          evolve(chicken),
          spent("F0931"),
          play(cost),
          pick(2),
          ability("F0931"),
          check((_, g) => expect(g.prompt("A").options).toHaveLength(1)),
          pick(),
          host(),
          spent("F0931"),
        ]
      : [];
    const g = testGame(A, [...setup, ...ready(fire ? "E5040" : "E2591"), pass]);
    expect(g.actions().some((a) => a.kind === "attack")).toBe(false);
    expect(g.s.players.B.active!.damageCounters).toBe(fire ? 20 : 23);
  },
);
it.each([false, true])(
  "Cynthia bench counters exclude other names and ignore weakness=%s",
  (match) => {
    const spirit = source("GC-000098");
    const foe = basic("weak", {
      weakness: { attribute: Energy.Darkness, factor: 2 },
      attacks: [
        {
          id: "mark",
          name: "mark",
          cost: [],
          damage: 0,
          a5Effect: [{ kind: "allocate_damage_counters", zone: "board", total: 6 }],
        },
      ],
    });
    const g = testGame(
      [spirit, G, match ? basic("竹兰的测试") : dummy, dummy],
      [
        pass,
        hit("mark"),
        { decide: ["B", { kind: "allocate_counters", allocations: [1, 2, 3] }] },
        attach(G),
        hit("E0650"),
      ],
      { B: [foe], bench: { A: [2, 3] } },
    );
    expect(g.s.players.B.active!.damageCounters).toBe(match ? 2 : 0);
  },
);
it.each([false, true])("Insomnia blocks only sleep=%s", (sleep) => {
  const status = item("status", {
    kind: "condition",
    side: "opponent",
    spec: { kind: sleep ? "sleep" : "poison" },
  });
  const g = testGame([dummy, status], [play(status)], { B: [owl] });
  expect(g.s.players.B.active!.conditions.exclusive).toBeNull();
  expect(!!g.s.players.B.active!.conditions.poison).toBe(!sleep);
});
it.each([0, 2])("Cleffa draws to seven for free with %i benched", (n) => {
  const g = testGame([source("GC-000561"), dummy, dummy], [hit("E0238")], {
    bench: { A: n ? [1, 2] : [] },
  });
  expect(g.s.players.A.hand).toHaveLength(7);
  expect(g.s.players.A.deck).toHaveLength(46 - n);
});

it("Defense Charge reduces only the next opposing attack turn", () => {
  const foe = basic("attacker", {
    hp: 500,
    attacks: [{ id: "strike", name: "strike", cost: [], damage: 50 }],
  });
  const g = testGame(
    [genesect, charge],
    [
      ...ready("E2905"),
      hit("strike"),
      check((s) => expect(s.players.A.active!.damageCounters).toBe(2)),
      pass,
      hit("strike"),
    ],
    { B: [foe] },
  );
  expect(g.s.players.A.active!.damageCounters).toBe(7);
});
