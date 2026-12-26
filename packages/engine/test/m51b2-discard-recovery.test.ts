import { flowOps } from "../src/effects/operations.js";
import { expect, test } from "vitest";
import {
  discardRecoveryActions,
  discardRecoveryChoices,
  isPendingMainSource,
} from "../src/choices/discard-recovery.js";
import { initial, instanceId, fixtureTx } from "./mutation-fixture.js";
import type { MatchConfig } from "../src/state/model.js";
import type { CardDefinitionId, GameplayCardId } from "../src/domain/identity.js";

const source = "source" as GameplayCardId;
const sameName = "other-print" as GameplayCardId;
const energy = "energy" as GameplayCardId;
const cfg: MatchConfig = {
  rules: { version: "test", deckSize: 60, benchSize: 5, prizeCount: 6, copyLimit: 4 },
  matchId: "recovery-fixture",
  content: {
    version: "test",
    prints: {
      1: { printId: 1, gameplayId: source },
      2: { printId: 2, gameplayId: sameName },
      3: { printId: 3, gameplayId: energy },
    },
    definitions: {
      [source]: {
        gameplayId: source,
        definitionId: "source.v1" as CardDefinitionId,
        category: "trainer",
        subtype: "supporter",
        name: "Same Name",
        requires: "none",
        effect: [],
        discardRecovery: { discardCost: 2, excludeSameName: true },
      },
      [sameName]: {
        gameplayId: sameName,
        definitionId: "other.v1" as CardDefinitionId,
        category: "trainer",
        subtype: "supporter",
        name: "Same Name",
        requires: "none",
        effect: [],
      },
      [energy]: {
        gameplayId: energy,
        definitionId: "energy.v1" as CardDefinitionId,
        category: "energy",
        basic: true,
        provides: [6],
        name: "Energy",
      },
    },
  },
  decks: { A: [1, 2, 3, 3], B: [1, 3, 3] },
  random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
};
const card = (i: number) => instanceId("A", i);

test("different print/gameplay identity with the same printed name is forbidden; affordability and zone are required", () => {
  const s = initial(cfg),
    tx = fixtureTx(s),
    p = s.players.A;
  p.discard = [card(0)];
  p.hand = [card(1), card(2), card(3)];
  p.deck = [];
  expect(discardRecoveryChoices(s, "A", card(0))).toEqual({
    count: 2,
    options: ["A-0-1", "A-0-2"],
  });
  expect(discardRecoveryActions(s, "A")).toEqual([{ kind: "recover_discard", index: 0 }]);
  expect(discardRecoveryActions(s, "B")).toEqual([]);
  flowOps.pushFrame(tx, [{ kind: "discard_recovery" }], [card(0)], "M");
  expect(isPendingMainSource(s, s.stack.at(-1)!, card(0))).toBe(true);
  p.hand.pop();
  expect(discardRecoveryActions(s, "A")).toEqual([]);
  expect(isPendingMainSource(s, s.stack.at(-1)!, card(0))).toBe(false);
  p.discard = [];
  expect(discardRecoveryChoices(s, "A", card(0))).toBeNull();
});
