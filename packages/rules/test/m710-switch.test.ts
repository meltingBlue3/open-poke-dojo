import { expect, test } from "vitest";
import { basic } from "./duel.js";
import {
  G,
  L,
  attach,
  cardIndex,
  check,
  drain,
  dummy,
  host,
  notPlayable,
  play,
  prompt,
  source,
  testGame,
} from "./m71-fixture.js";
import { equip, evolve, opening, paired, promote, secret } from "./m710-fixture.js";

const scenario = source("GC-001502"),
  giovanni = source("GC-001696"),
  shauntal = source("GC-001480"),
  ryme = source("GC-001446");
const active = basic("火箭队的先锋"),
  backup = basic("火箭队的队友");
test("Turo returns every evolution layer but discards Tools and even Pokémon serving as Energy", () => {
  const evo = basic("stage", { stage: "stage1", basic: false, evolvesFrom: active.name });
  const battery = basic("battery", {
    basic: false,
    stage: "stage1",
    evolvesFrom: "cell",
    asAttachment: "special_energy",
    energyProfile: { units: [[4], [4]] },
  });
  const band = source("GC-001805");
  const g = testGame(
    [dummy, active, evo, scenario, G, band, battery],
    [
      notPlayable(scenario),
      ...opening,
      evolve(evo, 1),
      attach(G, 1),
      equip(band, 1),
      { handAct: (h, g) => ({ kind: "role", card: h(cardIndex(g, battery)), target: 1 }) },
      play(scenario),
      host(1),
    ],
    { bench: { A: [1] } },
  );
  const { hand, discard, bench } = g.s.players.A;
  expect(hand).toEqual(expect.arrayContaining(["A:1", "A:2"]));
  expect(discard).toEqual(expect.arrayContaining(["A:3", "A:4", "A:5", "A:6"]));
  expect(bench).toEqual([]);
});
test("Turo can pick the sole active, leaving no Pokémon is a loss", () => {
  const g = testGame([active, scenario], [...opening, play(scenario), host()]);
  expect(g.s.players.A.hand).toContain("A:0");
  expect(g.s.result).toMatchObject({ winner: "B", reason: "ordinary" });
});
test("returning the active requires a promotion before another action", () => {
  const g = paired((swap) => ({
    A: [active, dummy, scenario, G, L, ...secret(swap)],
    bench: { A: [1] },
    steps: [...opening, play(scenario), host(), promote("A")],
  }));
  expect(g.s.players.A.active!.layers[0]!.card).toBe("A:1");
  expect(g.s.current).toBe("A");
});

test.each([true, false])("Giovanni needs Rocket on both slots, bad active=%s", (bad) => {
  testGame(
    [bad ? dummy : active, bad ? backup : dummy, giovanni],
    [...opening, notPlayable(giovanni)],
    { B: [dummy, dummy], bench: { A: [1], B: [1] } },
  );
});
test("Giovanni filters the first switch, then chooses the opponent's bench himself", () => {
  const g = paired((swap) => ({
    A: [active, dummy, backup, giovanni, G, L, ...secret(swap).slice(0, 1)],
    B: [dummy, active, backup],
    bench: { A: [1, 2], B: [1, 2] },
    steps: [
      ...opening,
      play(giovanni),
      prompt((p) => {
        expect(p.options).toHaveLength(1);
        return { kind: "select_target", target: String(p.options[0]) };
      }),
      check((s) => expect(s.players.A.active!.layers[0]!.card).toBe("A:2")),
      host(1),
    ],
  }));
  expect(g.s.players.B.active!.layers[0]!.card).toBe("B:2");
});
test("Giovanni may perform just the Rocket switch with no opposing bench", () => {
  const g = testGame([active, backup, giovanni], [...opening, play(giovanni), host()], {
    bench: { A: [1] },
  });
  expect(g.s.players.A.active!.layers[0]!.card).toBe("A:1");
  expect(g.s.players.B.active!.layers[0]!.card).toBe("B:0");
  expect(g.s.players.A.supporterUsed).toBe(true);
  expect(g.s.next.type).not.toBe("decision");
});
test.each([true, false])(
  "Shauntal can choose the opponent's bench on heads, one's own on tails %s",
  (heads) => {
    const g = testGame([dummy, active, backup, shauntal], [...opening, play(shauntal), host(1)], {
      B: [dummy, active, backup],
      bench: { A: [1, 2], B: [1, 2] },
      tape: [heads],
    });
    expect(g.s.players.A.active!.layers[0]!.card).toBe(heads ? "A:0" : "A:2");
    expect(g.s.players.B.active!.layers[0]!.card).toBe(heads ? "B:2" : "B:0");
  },
);
test.each([true, false])(
  "one empty bench never blocks Shauntal or forces the wrong branch %s",
  (heads) => {
    const g = testGame([dummy, backup, shauntal], [...opening, play(shauntal)], {
      B: [dummy, backup],
      bench: heads ? { A: [1] } : { B: [1] },
      tape: [heads],
    });
    expect(g.s.players.A.active!.layers[0]!.card).toBe("A:0");
    expect(g.s.players.B.active!.layers[0]!.card).toBe("B:0");
    expect(g.s.players.A.supporterUsed).toBe(true);
    expect(g.s.next.type).not.toBe("decision");
  },
);
test("both benches empty rules out Shauntal", () => {
  testGame([dummy, shauntal], [...opening, notPlayable(shauntal)]);
});

test("Ryme draws three before the opponent alone chooses their new active", () => {
  const g = paired((swap) => ({
    A: [dummy, ryme, G, L, ...secret(swap)],
    B: [dummy, active, backup],
    bench: { B: [1, 2] },
    steps: [
      ...opening,
      play(ryme),
      prompt((p, g) => {
        expect(g.s.players.A.hand).toHaveLength(10);
        expect(p.options).toHaveLength(2);
        return { kind: "select_target", target: String(p.options[1]) };
      }, "B"),
    ],
  }));
  expect(g.s.players.B.active!.layers[0]!.card).toBe("B:2");
});
test("Ryme requires either a draw or a switch and may resolve only that half", () => {
  const empty = drain("self");
  testGame([dummy, ryme, empty], [...opening, play(empty), notPlayable(ryme)]);
  const draw = testGame([dummy, ryme], [...opening, play(ryme)]);
  expect(draw.s.players.A.deck).toHaveLength(42);
  const swap = testGame(
    [dummy, ryme, empty],
    [
      ...opening,
      play(empty),
      play(ryme),
      prompt((p) => ({ kind: "select_target", target: String(p.options[0]) }), "B"),
    ],
    { B: [active, backup], bench: { B: [1] } },
  );
  expect(swap.s.players.B.active!.layers[0]!.card).toBe("B:1");
});
