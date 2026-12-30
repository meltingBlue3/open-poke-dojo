import { expect } from "vitest";
import { type CardDefinition, type RuleTag } from "@open-poke-dojo/engine";
import { basic, identity } from "./duel.js";
import { source, play, check, pass, hit, testGame, cardIndex } from "./m71-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";

// Test-only witnesses; these incomplete candidate declarations never enter a release.
export function temporaryDamageFilterProbe(
  attackerTags: RuleTag[],
  defenderTags: RuleTag[],
  damage: number,
) {
  const candidate: CardDefinition = {
    ...identity("temporary attack delta"),
    category: "trainer",
    subtype: "item",
    requires: "none",
    effect: [
      {
        kind: "modifier",
        side: "self",
        modifier: {
          kind: "damage_out",
          scope: "seat",
          value: 40,
          duration: "until_end_of_own_turn",
          filter: { opponentActiveOnly: true, requireTrait: "ex" },
        },
      },
    ],
  };
  testGame(
    [basic("striker", { ruleTags: attackerTags }), candidate],
    [
      play(candidate),
      hit("hit"),
      check((s) => expect(s.players.B.active!.damageCounters * 10).toBe(damage)),
    ],
    { B: [basic("recipient", { ruleTags: defenderTags })] },
  );
}

export function immunityReactivationProbe() {
  const tower = source("GC-001592"),
    other = source("GC-001424");
  const candidate: CardDefinition = {
    ...identity("ancient immunities"),
    category: "trainer",
    subtype: "pokemon_tool",
    requires: "none",
    effect: [],
    staticModifiers: [
      {
        kind: "immune_conditions",
        scope: "self",
        target: { kind: "hasTrait", value: "ancient" },
        conditions: ["poison"],
      },
    ],
  };
  const poisoner = basic("poison attack", {
    attacks: [
      {
        id: "poison",
        name: "inflict",
        damage: 0,
        cost: [],
        a5Effect: [{ kind: "condition", side: "opponent", spec: { kind: "poison" } }],
      },
    ],
  });
  const field = (d: CardDefinition): ScenarioStep => ({
    handAct: (h, g) => ({ kind: "stadium", card: h(cardIndex(g, d)) }),
  });
  const tool: ScenarioStep = {
    handAct: (h, g) => ({ kind: "tool", target: 0, card: h(cardIndex(g, candidate)) }),
  };
  testGame(
    [basic("ancient", { ruleTags: ["ancient"] }), tower, other, candidate],
    [
      tool,
      field(tower),
      pass,
      hit("poison"),
      check((s) => expect(s.players.A.active!.conditions.poison).not.toBeNull()),
      field(other),
      check((s) => expect(s.players.A.active!.conditions.poison).not.toBeNull()),
    ],
    { B: [poisoner] },
  );
}
