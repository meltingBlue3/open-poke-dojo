import { expect, test } from "vitest";
import { Energy, queryEffectiveAbilities, type Action, type SeatId } from "@open-poke-dojo/engine";
import { rulesPosition } from "../src/index.js";
import type { ScenarioGame } from "./table-scenarios.js";
import { basic, slot } from "./duel.js";
import { G, O, check, dummy, pass, pick, play, prompt, source, testGame } from "./m71-fixture.js";
import { field, item } from "./m710-fixture.js";

const miraidon = source("Y1196");
const squawkabilly = source("Y1253");
const ironLeaves = source("Y1383");
const watchtower = source("Y1632");
const gravityMountain = source("Y1427");

// 16257/Y1392 is NOT formally admitted. The existing generic script faithfully
// models its Initialization text, tested here in isolation rather than pretending
// its unrelated attack or source print has been reviewed.
const initializationFixture = basic("Initialization fixture (source 16257)", {
  ruleTags: ["ex", "future"],
  attribute: Energy.Lightning,
  hp: 230,
  abilities: [slot("suppress_box")],
});
const ordinary = basic("ordinary fixture", {
  abilities: [slot("exempt")],
});
const swap = item("swap probe", { kind: "switch_active", side: "self", target: "active" });

function slots(g: ScenarioGame, seat: SeatId, index: number) {
  const s = rulesPosition(g.s, g.scripts);
  const p = s.players[seat];
  const host = index === 0 ? p.active! : p.bench[index - 1]!;
  return queryEffectiveAbilities(s, host).map((a) => a.id);
}
const dance: Action = { kind: "ability", slot: "F0040", target: 0 };
const tandem: Action = { kind: "ability", slot: "F0048", target: 1 };
const redraw: Action = { kind: "ability", slot: "F0110", target: 0 };

test("Initialization fixture: bilateral rule-box suppression, Future/non-rule exceptions and immediate recovery on Bench", () => {
  const g = testGame(
    [O, miraidon, ironLeaves, ordinary, G],
    [
      check((_, g) => {
        expect(slots(g, "A", 0)).toEqual([]);
        expect(slots(g, "A", 1)).toEqual([]);
        expect(slots(g, "A", 2)).toEqual(["F0097"]);
        expect(slots(g, "A", 3)).toEqual(["exempt"]);
        expect(slots(g, "B", 2)).toEqual([]);
        expect(g.actions()).not.toContainEqual(dance);
        expect(g.rejected(dance)).toBe("rejected");
        expect(g.actions()).not.toContainEqual(tandem);
        expect(g.rejected(tandem)).toBe("rejected");
      }),
      pass,
      play(swap),
      prompt((p) => ({ kind: "select_target", target: String(p.options[0]) }), "B"),
      check((_, g) => {
        expect(slots(g, "A", 0)).toEqual(["F0040"]);
        expect(slots(g, "A", 1)).toEqual(["F0048"]);
        expect(slots(g, "A", 2)).toEqual(["F0097"]);
        expect(slots(g, "B", 2)).toEqual(["F0040"]);
      }),
      pass,
      { act: dance },
      pick(),
    ],
    { B: [initializationFixture, dummy, O, swap], bench: { A: [1, 2, 3], B: [1, 2] } },
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(1);
});

test("formal Watchtower: suppress Colorless ex on both fields, retain non-Colorless ex, and release on stadium replacement", () => {
  const g = testGame(
    [squawkabilly, O, miraidon, ironLeaves, G, watchtower],
    [
      check((_, g) => {
        expect(slots(g, "A", 0)).toEqual(["F0110"]);
        expect(g.actions()).toContainEqual(redraw);
      }),
      field(watchtower),
      check((_, g) => {
        expect(slots(g, "A", 0)).toEqual([]);
        expect(slots(g, "B", 0)).toEqual([]);
        expect(slots(g, "A", 1)).toEqual(["F0040"]);
        expect(slots(g, "A", 2)).toEqual(["F0048"]);
        expect(slots(g, "A", 3)).toEqual(["F0097"]);
        expect(g.actions()).not.toContainEqual(redraw);
        expect(g.rejected(redraw)).toBe("rejected");
      }),
      pass,
      { rejected: [redraw, "rejected"] },
      field(gravityMountain),
      check((_, g) => {
        expect(slots(g, "A", 0)).toEqual(["F0110"]);
        expect(slots(g, "B", 0)).toEqual(["F0110"]);
        expect(g.actions()).toContainEqual(redraw);
      }),
      { act: redraw },
      check((s) => expect(s.players.B.hand).toHaveLength(6)),
    ],
    { B: [squawkabilly, gravityMountain], bench: { A: [1, 2, 3] } },
  );
  expect(g.s.players.B.namedAbilityUsed).toContain("std.opening-discard-redraw");
});
