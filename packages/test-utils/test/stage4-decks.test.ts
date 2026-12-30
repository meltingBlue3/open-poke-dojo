import { simulateTestHand, runTestHandStats } from "../src/verification/index.js";
import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { test, expect } from "vitest";
import { expandDeck, drawNextTestCard } from "@open-poke-dojo/cards";
import {
  stage3Content,
  standardPlayableContent as content,
  CARD_CATALOG,
  PRESET_DECKS,
  exportDeckCode,
  parseDeckCode,
} from "@open-poke-dojo/test-utils/verification";
import { standardRuleset, validateDeckForFormat } from "@open-poke-dojo/rules";
import { replayMatch } from "@open-poke-dojo/engine";
import { runSimulatedMatch } from "@open-poke-dojo/simulator";
const seen = new Set<string>();
for (const [i, d] of PRESET_DECKS.entries()) {
  const A = expandDeck(d.cards);
  test(d.id, () => {
    expect(A).toHaveLength(60);
    expect(parseDeckCode(exportDeckCode(d.cards))).toEqual(d.cards);
    for (const format of ["standard", "expanded"] as const)
      expect(validateDeckForFormat(d.cards, content, standardRuleset, format).legal).toBe(
        format === "expanded" || d.format === format,
      );
    const s = simulateTestHand(A, content, 42);
    expect(s).toEqual(simulateTestHand(A, content, 42));
    expect(drawNextTestCard(s).hand).toEqual([...s.hand, s.remainingDeck[0]]);
    expect([...s.hand, ...s.prizes, ...s.remainingDeck].sort()).toEqual([...A].sort());
    const counts = Array.from(
      { length: 100 },
      (_, j) =>
        simulateTestHand(A, content, j).hand.filter((id) => CARD_CATALOG[id]!.stage === "basic")
          .length,
    );
    expect(runTestHandStats(A, content, 0, 100)).toEqual({
      trials: 100,
      basicRate: counts.filter(Boolean).length / 100,
      mulliganRate: counts.filter((x) => !x).length / 100,
      averageOpeningBasics: counts.reduce((a, b) => a + b) / 100,
    });
  });
  for (const [j, b] of PRESET_DECKS.entries())
    if (j >= i)
      test(d.id + " vs " + b.id, () => {
        const result = runSimulatedMatch({
          content,
          decks: { A, B: expandDeck(b.cards) },
          format: b.format === "expanded" || d.format === "expanded" ? "expanded" : "standard",
          seed: 42 + i * 4 + j,
        });
        expect(result.ended).toBe(true);
        expect(result.invariantViolations).toEqual([]);
        const { state } = result;
        for (const e of state.events) seen.add(e.type);
        for (const x of state.inputs)
          if (x.payload.type === "action") seen.add(x.payload.action.kind);
        expect(replayMatch(state.config, state.inputs, state, DEFAULT_RULE_SCRIPTS).status).toBe(
          "verified",
        );
      });
}
test("gameplay coverage", () => {
  for (const kind of ["evolve", "trainerUsed", "attach", "attack", "knockout", "prize"])
    expect(seen.has(kind), kind).toBe(true);
});

test("format diagnostics aggregate duplicates and reject unknown prints", () => {
  const report = validateDeckForFormat(
    [
      { printId: "cn:30016", count: 1 },
      { printId: "cn:30016", count: 1 },
      { printId: "cn:30018", count: 2 },
      { printId: "cn:881", count: 3 },
      { printId: "cn:881", count: 2 },
      { printId: "cn:999999", count: 1 },
      { printId: "cn:2", count: 50 },
    ],
    content,
    standardRuleset,
    "standard",
  );
  expect(report).toMatchObject({
    legal: false,
    totalCards: 60,
    missingCards: ["cn:999999"],
    noOrdinaryBasic: true,
    aceSpecViolations: ["cn:30016", "cn:30016"],
    formatViolations: ["cn:30016", "cn:30016", "cn:30018"],
    prismStarViolations: [CARD_CATALOG["cn:30018"]!.name],
    copyViolations: [CARD_CATALOG["cn:881"]!.name],
  });
  expect(() => parseDeckCode("OPD1-999999x1")).toThrow();
});
test("opening flags exclude setup exceptions and draws stop at exhaustion", () => {
  let session = simulateTestHand(Array<string>(60).fill("cn:31010"), stage3Content, 9);
  expect(session).toMatchObject({ isMulligan: true, hasOrdinaryBasic: false, basicIndices: [] });
  for (let i = 0; i < 48; i++) session = drawNextTestCard(session);
  expect(session.remainingDeck).toHaveLength(0);
  expect(session.hand).toHaveLength(54);
});
