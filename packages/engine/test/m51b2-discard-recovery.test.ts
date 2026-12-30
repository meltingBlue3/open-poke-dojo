import { flowOps } from "../src/effects/operations.js";
import { expect, test } from "vitest";
import { DEFAULT_RULE_SCRIPTS } from "../../rules/src/behaviors/index.js";
import { collectScriptMainActions } from "../src/behaviors/actions.js";
import { isPendingMainSource } from "../src/choices/main-source.js";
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
      "cn:1": { printId: "cn:1", gameplayId: source },
      "cn:2": { printId: "cn:2", gameplayId: sameName },
      "cn:3": { printId: "cn:3", gameplayId: energy },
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
        script: "discard.recover",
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
  decks: { A: ["cn:1", "cn:2", "cn:3", "cn:3"], B: ["cn:1", "cn:3", "cn:3"] },
  random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
};
const card = (i: number) => instanceId("A", i);

test("different print/gameplay identity with the same printed name is forbidden; affordability and zone are required", () => {
  const s = { ...initial(cfg), behaviors: DEFAULT_RULE_SCRIPTS },
    tx = fixtureTx(s),
    p = s.players.A;
  p.discard = [card(0)];
  p.hand = [card(1), card(2), card(3)];
  p.deck = [];
  expect(collectScriptMainActions(s, "A")).toEqual([
    { kind: "card_action", scriptId: "discard.recover", sourceRef: "discard-A-0-0" },
  ]);
  expect(collectScriptMainActions(s, "B")).toEqual([]);
  flowOps.pushFrame(tx, [{ kind: "behavior", id: "discard.recover" }], [card(0)], "M");
  expect(isPendingMainSource(s, s.stack.at(-1)!, card(0))).toBe(true);
  p.hand.pop();
  expect(collectScriptMainActions(s, "A")).toEqual([]);
  expect(isPendingMainSource(s, s.stack.at(-1)!, card(0))).toBe(false);
  p.discard = [];
  expect(collectScriptMainActions(s, "A")).toEqual([]);
});
