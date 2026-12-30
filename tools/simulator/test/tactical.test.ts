import { expect, test } from "vitest";
import { readMatch } from "@open-poke-dojo/engine";
import { basic, order } from "../../../packages/rules/test/duel.js";
import {
  attach,
  dummy,
  G,
  pass,
  source,
  testGame,
} from "../../../packages/rules/test/m71-fixture.js";
import { evolve, field, opening, pad } from "../../../packages/rules/test/m710-fixture.js";
import { battery, retreat } from "../../../packages/rules/test/m714-fixture.js";
import type { ScenarioGame } from "../../../packages/rules/test/table-scenarios.js";
import { chooseObserverInput, policyFacts } from "../src/ai.js";

function step(g: ScenarioGame) {
  const view = readMatch(g.s, { role: "player", seat: "A" }, g.scripts);
  if (!("actions" in view)) throw Error("missing projection");
  const input = chooseObserverInput(view, "A", "tactical", () => 0, policyFacts(g.config.content));
  if (input.type === "action") g.act(input.action);
  else if (input.type === "decision") g.decide("A", input.decision);
  else throw Error("unexpected continuation");
  g.settle();
  g.audit();
  return input;
}
const free = basic("free", { retreat: 0 });
test("accept Tachyon Bits and place counters", () => {
  const g = testGame([free, source("GC-001492")], [retreat], { bench: { A: [1] } });
  step(g);
  step(g);
  expect(g.s.players.B.active!.damageCounters).toBe(2);
});
test("accept Thermal Reactor and gather Fire", () => {
  const g = testGame([free, source("GC-000430"), battery], [attach(battery), retreat], {
    bench: { A: [1] },
  });
  step(g);
  step(g);
  expect(g.s.players.A.active!.attachments).toHaveLength(1);
});
test("first player spends the opening Supporter on Carmine", () => {
  const g = testGame(
    [
      basic("starter", { attacks: [{ id: "start", name: "start", damage: 20, cost: [5] }] }),
      source("GC-001548"),
    ],
    [],
  );
  step(g);
  step(g);
  expect(g.s.players.A.supporterUsed).toBe(true);
  expect(g.s.players.A.hand).toHaveLength(5);
});
test("first player searches three Rockets with Lance", () => {
  const r = source("GC-000006");
  const g = testGame([...pad([dummy, source("GC-001698")], 14), r, r, r], [], {
    tape: [order(43)],
  });
  step(g);
  step(g);
  expect(g.s.players.A.supporterUsed).toBe(true);
  expect(g.s.players.A.hand).toHaveLength(9);
});
test("Festival Lead selects and resolves the second attack", () => {
  const hall = source("GC-001589");
  const g = testGame([source("GC-001135"), hall, battery], [field(hall), attach(battery)], {
    B: [dummy, dummy],
    bench: { B: [1] },
  });
  step(g);
  step(g);
  step(g);
  step(g);
  expect(g.s.players.B.active!.damageCounters).toBe(4);
});
test("Quick Search resolves before attacking", () => {
  const mid = source("GC-000044"),
    bird = source("GC-001457");
  const g = testGame(
    [source("GC-000042"), mid, bird, battery],
    [attach(battery), ...opening, evolve(mid), ...opening, evolve(bird)],
    { tape: [order(43)] },
  );
  const count = g.s.players.A.hand.length;
  expect(step(g)).toMatchObject({ action: { slot: "F0162" } });
  step(g);
  expect(g.s.players.A.hand).toHaveLength(count + 1);
});
test("Super Cold attaches twice without using the normal attachment", () => {
  const mid = source("GC-000433"),
    final = source("GC-000434"),
    water = source("GC-001786");
  const g = testGame(
    [source("GC-000431"), mid, final, water, water],
    [...opening, evolve(mid), ...opening, evolve(final)],
  );
  for (let i = 0; i < 6; i++) step(g);
  expect(g.s.players.A.active!.attachments).toHaveLength(2);
  expect(g.s.players.A.attached).toBe(false);
});
test("Erasure Ball pays a benched energy for additional damage", () => {
  const r = source("GC-000006"),
    energy = source("GC-001707");
  const g = testGame(
    [source("GC-001664"), r, r, r, battery, energy],
    [attach(energy, 1), pass, pass, attach(battery)],
    { bench: { A: [1, 2, 3] } },
  );
  step(g);
  step(g);
  step(g);
  expect(g.s.players.B.active!.damageCounters).toBe(22);
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(0);
});

test("Jungle Whip returns Energy and adds damage", () => {
  const g = testGame([source("GC-001333"), battery], [attach(battery)]);
  step(g);
  step(g);
  expect(g.s.players.A.active!.attachments).toHaveLength(0);
  expect(g.s.players.B.active!.damageCounters).toBe(16);
});
test("Tricky Steps moves the opposing Energy to the bench", () => {
  const mid = source("GC-000273"),
    final = source("GC-001545");
  const g = testGame(
    [source("GC-000244"), mid, final, battery],
    [...opening, evolve(mid), ...opening, evolve(final), attach(battery), pass, attach(G), pass],
    { B: [dummy, dummy, G], bench: { B: [1] } },
  );
  step(g);
  step(g);
  step(g);
  step(g);
  expect(g.s.players.B.active!.attachments).toHaveLength(0);
  expect(g.s.players.B.bench[0]!.attachments).toHaveLength(1);
});
