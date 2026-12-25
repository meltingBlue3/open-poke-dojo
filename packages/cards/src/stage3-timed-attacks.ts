import type { CardDefinition, AttackSlotDefinition } from "@open-poke-dojo/engine";

type Pokemon = Extract<CardDefinition, { category: "pokemon" }>;

export function registerTimedAttacks(
  mon: (id: number, name: string, fields?: Partial<Pokemon>) => void,
  free: (
    id: string,
    damage: number,
    fields?: Partial<AttackSlotDefinition>,
  ) => AttackSlotDefinition,
) {
  mon(31030, "招式时序样本", {
    hp: 230,
    attacks: [
      free("coin-pair", 0, { a5Effect: [{ kind: "coins", count: 2, designated: true }] }),
      free("coin-early", 0, {
        a5Effect: [{ kind: "coins", count: 2, designated: true, offerAfter: 1 }],
      }),
      free("E0113", 40, { preDamageSwitch: "self" }),
      free("E2046", 160, { preDamageSwitch: "opponent" }),
      free("E1686", 60, {
        preDamageSwitch: "self",
        a5Effect: [
          {
            kind: "random_branch",
            heads: [{ kind: "condition", side: "opponent", spec: { kind: "paralysis" } }],
            tails: [],
          },
        ],
      }),
      free("E0400", 120, { preDamageSwitch: "self", requiresSupporter: "xerosic" }),
      free("E1975", 60, { rpsDamage: true }),
      free("E3562", 90, { a5Effect: [{ kind: "rps", reward: "protect" }] }),
      free("E0083", 200, {
        cost: [2, 2, 11],
        a5Effect: [{ kind: "discard_energy" }, { kind: "pause" }],
      }),
      free("E1515", 0, { a5Effect: [{ kind: "borrow", from: "own_hand" }] }),
      free("E3963", 0, { a5Effect: [{ kind: "borrow", from: "rival_discard" }] }),
      free("E0766", 200, {
        cost: [6, 6, 11],
        powerKind: "gx",
        a5Effect: [{ kind: "gx_survival" }],
      }),
      free("E1291", 0, { a5Effect: [{ kind: "force_tails" }] }),
      free("E2818", 0, {
        a5Effect: [
          { kind: "condition", side: "opponent", spec: { kind: "confusion", counters: 6 } },
        ],
      }),
      free("E2879", 0, {
        a5Effect: [
          { kind: "condition", side: "opponent", spec: { kind: "confusion", counters: 8 } },
        ],
      }),
      free("E3907", 0, {
        a5Effect: [
          {
            kind: "condition",
            side: "opponent",
            spec: { kind: "sleep", coinsRequired: 2, headsRequired: 2 },
          },
        ],
      }),
      free("lethal", 230),
      free("early", 10, { firstTurn: true }),
      free("tails", 100, { failOnTails: true }),
      free("before", 100, { discardBefore: true }),
      free("after", 100, { a5Effect: [{ kind: "detach", target: 0, index: 0 }] }),
    ],
  });
}
