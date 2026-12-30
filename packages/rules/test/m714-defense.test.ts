import { expect, test } from "vitest";
import { basic } from "./duel.js";
import { attach, check, dummy, hit, host, pass, source, testGame } from "./m71-fixture.js";
import { evolve, opening } from "./m710-fixture.js";
import { battery, retreat } from "./m714-fixture.js";
const sand = source("GC-001212"),
  castle = source("GC-001215");
test.each([true, false])("Sand Attack delays the coin until opposing declaration (%s)", (heads) => {
  const g = testGame(
    [sand, battery],
    [
      attach(battery),
      hit("E2287"),
      check((s) => expect(s.modifiers[0]?.kind).toBe("attack_coin_flip")),
      hit("hit"),
    ],
    { tape: [heads] },
  );
  expect(g.s.players.A.active!.damageCounters).toBe(Number(heads));
});
test.each([true, false])("evolution or retreat clears Sand Attack (evolve=%s)", (up) => {
  const free = basic("free", { retreat: 0 });
  const g = testGame(
    [sand, battery],
    [...opening, attach(battery), hit("E2287"), up ? evolve(castle) : retreat],
    { B: up ? [sand, castle] : [free, dummy], bench: up ? {} : { B: [1] } },
  );
  expect(g.s.modifiers).toHaveLength(0);
});
test.each(["basic", "basic ex", "stage1 ex"])(
  "Armor Tail checks both stage and rule tag (%s)",
  (mode) => {
    const giraf = source("GC-000597"),
      far = source("GC-001513"),
      attacker = basic("attacker", { hp: 500, ruleTags: mode === "basic ex" ? ["ex"] : [] }),
      evolution = basic("evolved", {
        hp: 500,
        basic: false,
        stage: "stage1",
        evolvesFrom: attacker.name,
        ruleTags: ["ex"],
      });
    const g = testGame(
      [giraf, far, battery],
      [
        ...opening,
        evolve(far),
        attach(battery),
        hit("E3529"),
        host(),
        ...(mode === "stage1 ex" ? [evolve(evolution)] : []),
        hit("hit"),
      ],
      { B: [attacker, evolution, dummy], bench: { B: [2] } },
    );
    expect(g.s.players.B.bench[0]!.damageCounters).toBe(3);
    expect(g.s.players.A.active!.damageCounters).toBe(mode === "basic ex" ? 0 : 1);
  },
);
test("Coating Attack prevents a basic hit then expires", () => {
  const dip = source("GC-000463");
  const g = testGame(
    [source("GC-001279"), dip, battery],
    [
      ...opening,
      evolve(dip),
      attach(battery),
      hit("E1152"),
      hit("hit"),
      check((s) => expect(s.players.A.active!.damageCounters).toBe(0)),
      pass,
      hit("hit"),
    ],
  );
  expect(g.s.players.A.active!.damageCounters).toBe(1);
});
test("Dominating Echo locks special hand energy and stadium only for the next opponent turn", () => {
  const bat = source("GC-001453"),
    hall = source("GC-001589");
  const g = testGame(
    [source("GC-001158"), bat, battery],
    [
      ...opening,
      evolve(bat),
      attach(battery),
      hit("E1072"),
      check((_, g) =>
        expect(
          g
            .actions()
            .some((a) => a.kind === "stadium" || (a.kind === "attach" && a.card === g.hand(0))),
        ).toBe(false),
      ),
      ...opening,
    ],
    { B: [dummy, battery, hall] },
  );
  expect(g.actions().some((a) => a.kind === "stadium")).toBe(true);
});
