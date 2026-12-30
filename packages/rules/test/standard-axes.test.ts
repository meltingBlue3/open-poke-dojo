import { expect, test } from "vitest";
import { basic, order } from "./duel.js";
import { attach, check, dummy, G, hit, host, pass, pick, source, testGame } from "./m71-fixture.js";
import { equip, evolve, field, opening, pad } from "./m710-fixture.js";
import { battery } from "./m714-fixture.js";

const fan = source("GC-000859"),
  hall = source("GC-001589");
test("Fan Call shares a personal opening quota and filters both HP and attribute", () => {
  const small = basic("small", { attribute: 11, hp: 100 });
  const large = basic("large", { attribute: 11, hp: 110 });
  const g = testGame(
    [...pad([fan, fan], 14), small, large, source("GC-000044"), source("GC-000431"), fan],
    [
      { act: { kind: "ability", target: 0, slot: "F0084" } },
      check((_, g) => expect(g.prompt("A").options).toHaveLength(3)),
      pick(3),
      check((_, g) => expect(g.actions().filter((a) => a.kind === "ability")).toEqual([])),
      ...opening,
      check((_, g) => expect(g.actions().filter((a) => a.kind === "ability")).toEqual([])),
    ],
    { bench: { A: [1] }, tape: [order(43)] },
  );
  expect(g.s.players.A.hand).toHaveLength(10);
});
test.each(["A", "B", null] as const)(
  "Assault Landing consumes the attack with stadium owner %s",
  (owner) => {
    const g = testGame(
      [fan, G, source("GC-001805"), hall],
      [
        attach(G),
        equip(source("GC-001805")),
        ...(owner === "A" ? [field(hall)] : []),
        pass,
        ...(owner === "B" ? [field(hall)] : []),
        pass,
        hit("E0257"),
      ],
      { B: [dummy, hall] },
    );
    expect(g.s.current).toBe("B");
    expect(g.s.players.B.active!.damageCounters).toBe(owner ? 8 : 0);
  },
);
test("two Glory Cheers stack only on the named line", () => {
  const base = source("GC-000073"),
    rose = source("GC-000089");
  for (const user of [base, dummy]) {
    const g = testGame(
      [user, base, base, rose, rose, G],
      [
        ...opening,
        evolve(rose, 1),
        evolve(rose, 2),
        attach(G),
        hit(user === base ? "D1905" : "hit"),
      ],
      { bench: { A: [1, 2] } },
    );
    expect(g.s.players.B.active!.damageCounters).toBe(user === base ? 8 : 1);
  }
});
test("Super Cold consumes only hand Water, repeats, and leaves normal attachment available", () => {
  const mid = source("GC-000433"),
    final = source("GC-000434"),
    water = source("GC-001786");
  const use = { act: { kind: "ability", target: 1, slot: "F0103" } } as const;
  const g = testGame(
    [dummy, source("GC-000431"), mid, final, water, water, G],
    [
      ...opening,
      evolve(mid, 1),
      ...opening,
      evolve(final, 1),
      use,
      pick(),
      host(),
      use,
      pick(),
      host(1),
      { rejected: [use.act, "rejected"] },
      attach(G),
    ],
    { bench: { A: [1] } },
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(2);
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(1);
});
test("Volt Cyclone transfers one attached card to the bench", () => {
  const g = testGame(
    [source("GC-001510"), dummy, battery],
    [attach(battery), hit("E1491"), pick(), host()],
    { bench: { A: [1] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(14);
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(1);
});
