import { expect, test } from "vitest";
import { basic } from "./duel.js";
import {
  attach,
  check,
  dummy,
  G,
  hit,
  host,
  opt,
  pass,
  pick,
  source,
  testGame,
} from "./m71-fixture.js";
import { evolve, field, opening } from "./m710-fixture.js";
import { battery, bench, rivalTarget } from "./m714-fixture.js";
const duck = source("GC-000215"),
  middle = source("GC-000222"),
  final = source("GC-001410"),
  water = source("GC-001786"),
  boom = source("GC-001594");
const line = [duck, middle, final],
  build = [...opening, evolve(middle), ...opening, evolve(final)];
test("Spiral Shot returns two physical single units without Boomerang Energy reattachment", () => {
  const g = testGame(
    [...line, water, boom],
    [attach(water), ...build, attach(boom), hit("E0359"), pick(), pick()],
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(0);
  expect(g.s.players.A.discard).toHaveLength(0);
  expect(g.s.players.A.hand).toEqual(expect.arrayContaining(["A:3", "A:4"]));
  expect(g.s.players.B.active!.damageCounters).toBe(23);
});
test("Spiral Shot selects a multi-unit card alone and cannot add a redundant single", () => {
  const g = testGame(
    [...line, battery, boom],
    [
      attach(battery),
      ...build,
      attach(boom),
      hit("E0359"),
      check((_, g) => expect(g.prompt("A").options).toHaveLength(1)),
      pick(),
    ],
  );
  expect(g.s.players.A.active!.attachments[0]!.card).toBe("A:4");
  expect(g.s.players.A.hand).toContain("A:3");
});
test("Samba switches its own side first and the opponent chooses their replacement", () => {
  const g = testGame(
    [...line, water, dummy],
    [
      ...build,
      attach(water),
      hit("E0300"),
      host(),
      check((s) => expect(s.players.A.active!.layers[0]!.card).toBe("A:4")),
      rivalTarget,
    ],
    { B: [dummy, dummy], bench: { A: [4], B: [1] } },
  );
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(6);
});
test("Icy Ring returns a single card and Snow Sink removes the Stadium from hand entry", () => {
  const cat = source("GC-000445"),
    hall = source("GC-001589");
  const g = testGame(
    [basic("free", { retreat: 0 }), cat, hall, battery],
    [
      field(hall),
      bench(cat),
      opt(1),
      { act: { kind: "retreat", bench: 0, discard: [] } },
      attach(battery),
      hit("E0269"),
      pick(),
    ],
  );
  expect(g.s.stadium).toBeFalsy();
  expect(g.s.players.A.hand).toContain("A:3");
});
test("Trick Cape returns the opponent's energy only to its owner", () => {
  const mid = source("GC-000201"),
    cat = source("GC-000202");
  const g = testGame(
    [source("GC-000193"), mid, cat, G],
    [
      pass,
      attach(boom),
      pass,
      evolve(mid),
      ...opening,
      evolve(cat),
      attach(G),
      hit("E1991"),
      opt(1),
      pick(),
    ],
    { B: [dummy, boom] },
  );
  expect(g.s.players.B.hand).toContain("B:1");
  expect(g.s.players.B.active!.attachments).toHaveLength(0);
});
test.each([0, 1])("Jungle Whip returns all for a flat bonus only when chosen (%i)", (n) => {
  const g = testGame(
    [source("GC-001333"), battery, G],
    [attach(battery), ...opening, attach(G), hit("E1467"), opt(n)],
  );
  expect(g.s.players.B.active!.damageCounters).toBe(n ? 16 : 8);
  expect(g.s.players.A.active!.attachments).toHaveLength(n ? 0 : 2);
});
