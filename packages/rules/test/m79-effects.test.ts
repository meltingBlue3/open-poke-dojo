import { expect, test } from "vitest";
import { Energy, type CardDefinition } from "@open-poke-dojo/engine";
import { basic } from "./duel.js";
import {
  G,
  L,
  F,
  attach,
  pass,
  hit,
  source,
  dummy,
  testGame,
  host,
  check,
  pick,
  prompt,
  special,
} from "./m71-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";
const water = source("Y459"),
  fire = source("Y458"),
  psychic = source("Y461"),
  dark = source("Y463");
const charge = (...cards: CardDefinition[]): ScenarioStep[] =>
  cards.flatMap((c, i) => (i ? [pass, pass, attach(c)] : [attach(c)]));
const foe = basic("opposing attacker", {
  hp: 600,
  attacks: [{ id: "hit", name: "hit", cost: [], damage: 40 }],
});

test.each([true, false])(
  "bonus, failure and three condition branches choose distinct outcomes, heads=%s",
  (heads) => {
    const roll = (id: string, energy: CardDefinition, move: string) =>
      testGame([source(id), energy], [attach(energy), hit(move)], { tape: [heads] }).s.players.B
        .active!;
    expect(roll("P0194.17099", dark, "E0119").damageCounters).toBe(heads ? 3 : 1);
    expect(roll("P0532", F, "E0097").damageCounters).toBe(heads ? 4 : 0);
    expect(roll("P725.16211", fire, "E0035").conditions.exclusive?.kind).toBe(
      heads ? "paralysis" : undefined,
    );
    expect(roll("P041.15672", dark, "E2769").conditions.exclusive?.kind).toBe(
      heads ? "confusion" : undefined,
    );
    const burn = testGame([source("P0951"), G], [attach(G), hit("E1934")], {
      tape: heads ? [true, false] : [false],
    });
    expect(!!burn.s.players.B.active!.conditions.burn).toBe(heads);
  },
);
test.each([0, 1, 3])("repeat-until-tails pays only for the %i heads", (n) => {
  const g = testGame([source("P0999.14302"), G], [attach(G), hit("E0363")], {
    tape: [...Array<boolean>(n).fill(true), false],
  });
  expect(g.s.players.B.active!.damageCounters).toBe(2 * n);
});
test.each([true, false])("protection variants differ on attack effects, heads=%s", (heads) => {
  const b = basic("foe", {
    attacks: [
      {
        id: "hit",
        name: "hit",
        cost: [],
        damage: 10,
        a5Effect: [{ kind: "condition", side: "opponent", spec: { kind: "confusion" } }],
      },
    ],
  });
  for (const [id, e, move, full] of [
    ["P185.11278", F, "E0066", true],
    ["P007.11370", water, "E0522", false],
  ] as const) {
    const g = testGame([source(id), e], [attach(e), hit(move), hit("hit")], {
      tape: [heads],
      B: [b],
    });
    expect(g.s.players.A.active!.damageCounters).toBe(heads ? 0 : 1);
    expect(g.s.players.A.active!.conditions.exclusive?.kind).toBe(
      heads && full ? undefined : "confusion",
    );
  }
});
test("current damage on the defender is counted before weakness", () => {
  const b = basic("weak", { hp: 600, weakness: { attribute: Energy.Psychic, factor: 2 } });
  const g = testGame(
    [source("P203.16259"), psychic, G],
    [...charge(psychic, G), hit("E0751"), pass, hit("E0751")],
    { B: [b] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(16);
});
test("energy count uses units while the damage counter count uses the user", () => {
  const g = testGame(
    [source("P631.14146"), fire, fire],
    [attach(fire), pass, attach(special), pass, attach(fire), hit("E1296")],
    { B: [dummy, special] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(12);
  const own = testGame(
    [source("Y1245.12680"), G, G],
    [attach(G), pass, hit("hit"), attach(G), hit("E0006")],
    { B: [foe] },
  );
  expect(own.s.players.B.active!.damageCounters).toBe(6);
});
test("own and opposing bench counts differ", () => {
  const bench = { A: [1], B: [1, 2] };
  const opt = { B: [dummy, dummy, dummy], bench };
  const own = testGame(
    [source("P025.13927"), dummy, L, L, L],
    [...charge(L, L, L), hit("E4515")],
    opt,
  );
  expect(own.s.players.B.active!.damageCounters).toBe(4);
  const rival = testGame([source("P1017"), dummy, G, G], [...charge(G, G), hit("E0380")], opt);
  expect(rival.s.players.B.active!.damageCounters).toBe(6);
});
test.each(["ex", "VSTAR", undefined] as const)(
  "ex-only and ex/V additions distinguish %s",
  (tag) => {
    const b = basic("typed", { hp: 600, ruleTags: tag ? [tag] : [] });
    const ex = testGame([source("P701.19490"), G], [attach(G), hit("E1447")], { B: [b] });
    expect(ex.s.players.B.active!.damageCounters).toBe(tag === "ex" ? 6 : 1);
    const both = testGame([source("P0992"), L, L, G], [...charge(L, L, G), hit("E0784")], {
      B: [b],
    });
    expect(both.s.players.B.active!.damageCounters).toBe(tag ? 16 : 8);
  },
);
test("ignore resistance still applies weakness in the usual order", () => {
  const b = basic("weak and resistant", {
    weakness: { attribute: Energy.Fighting, factor: 2 },
    resistance: { attribute: Energy.Fighting, amount: 30 },
  });
  const g = testGame([source("P0443"), F], [attach(F), hit("E0625")], { B: [b] });
  expect(g.s.players.B.active!.damageCounters).toBe(4);
});
test("healing is capped by existing damage and never damages the rival", () => {
  const g = testGame(
    [source("P116.17424"), water],
    [attach(water), pass, hit("hit"), hit("E0037")],
  );
  expect(g.s.players.A.active!.damageCounters).toBe(0);
  expect(g.s.players.B.active!.damageCounters).toBe(0);
});
test("the next opposing attack separately reads incoming, outgoing and passive damage reductions", () => {
  for (const [id, energy, move, n] of [
    ["P366.20008", water, "E0088", 3],
    ["P025.13207", G, "E0025", 2],
  ] as const) {
    const g = testGame([source(id), energy], [attach(energy), hit(move), hit("hit")], { B: [foe] });
    expect(g.s.players.A.active!.damageCounters).toBe(n);
  }
  const g = testGame([foe], [hit("hit")], { B: [source("P387.16183")] });
  expect(g.s.players.B.active!.damageCounters).toBe(2);
  const r = testGame([foe], [hit("hit")], { B: [source("P779.18617")] });
  expect(r.s.players.A.active!.damageCounters).toBe(3);
});
test("a next-turn restriction expires on the correct player's clock", () => {
  const allowed = (yes: boolean) =>
    check((_, g) => expect(g.actions().some((a) => a.kind === "attack")).toBe(yes));
  testGame(
    [source("Y1302.17439"), water],
    [attach(water), hit("E0474"), allowed(true), pass, allowed(false), pass, pass, allowed(true)],
  );
  testGame(
    [source("P108.11471"), G, G, G],
    [...charge(G, G, G), hit("E2687"), allowed(false), pass, pass, allowed(true)],
  );
  const rival = basic("pivot", { retreat: 0 });
  const bench = (yes: boolean) =>
    check((_, g) => expect(g.actions().some((a) => a.kind === "retreat")).toBe(yes));
  testGame(
    [source("P158.16218"), water],
    [attach(water), hit("E0180"), bench(false), pass, pass, bench(true)],
    { B: [rival, dummy], bench: { B: [1] } },
  );
});
test("a status on the user remains on that side", () => {
  const g = testGame([source("P0950"), F, F, F], [...charge(F, F, F), hit("E0851")]);
  expect(g.s.players.A.active!.conditions.exclusive?.kind).toBe("confusion");
  expect(g.s.players.B.active!.conditions.exclusive).toBeNull();
  expect(g.s.players.B.active!.damageCounters).toBe(13);
});
test("discarding one own unit chooses and discards the whole selected card", () => {
  const g = testGame(
    [source("P0155"), fire, special],
    [
      ...charge(fire, special),
      hit("E0038"),
      prompt((p) => ({ kind: "select_cards", cards: [String(p.options[1])] })),
    ],
  );
  expect(g.s.players.A.discard).toEqual(["A:2"]);
  expect(g.s.players.A.active!.attachments.map((a) => a.card)).toEqual(["A:1"]);
});
test.each([true, false])(
  "coin discard of an opposing Energy has no prompt on tails, heads=%s",
  (heads) => {
    const g = testGame(
      [source("P702.12723"), psychic],
      [attach(psychic), pass, attach(special), pass, hit("E2665"), ...(heads ? [pick()] : [])],
      { B: [dummy, special], tape: [heads] },
    );
    expect(g.s.players.B.discard).toHaveLength(Number(heads));
  },
);
test("a guaranteed discard removes one chosen opposing card", () => {
  const g = testGame(
    [source("P871.14274"), L, L, L],
    [
      attach(L),
      pass,
      attach(special),
      pass,
      attach(L),
      pass,
      attach(G),
      pass,
      attach(L),
      hit("E1868"),
      pick(),
    ],
    { B: [dummy, special, G] },
  );
  expect(g.s.players.B.discard).toEqual(["B:1"]);
  expect(g.s.players.B.active!.attachments[0]?.card).toBe("B:2");
});
test("target and spread damage distinguish active weakness and bench immunity", () => {
  const b = basic("weak", { weakness: { attribute: Energy.Lightning, factor: 2 } });
  for (const target of [0, 1]) {
    const g = testGame([source("P479.12700"), G], [attach(G), hit("E2503"), host(target)], {
      B: [b, b],
      bench: { B: [1] },
    });
    expect(g.s.players.B.active!.damageCounters).toBe(target ? 0 : 4);
    expect(g.s.players.B.bench[0]!.damageCounters).toBe(target ? 2 : 0);
  }
  const tera = basic("terastal", { ruleTags: ["tera", "ex"] });
  const g = testGame([source("P245.19377"), G, G], [...charge(G, G), hit("E0556"), host(1)], {
    B: [dummy, dummy, tera],
    bench: { B: [1, 2] },
  });
  expect(g.s.players.B.active!.damageCounters).toBe(3);
  expect(g.s.players.B.bench.map((x) => x.damageCounters)).toEqual([0, 0]);
});
