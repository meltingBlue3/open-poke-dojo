import { readFileSync } from "node:fs";
import { test, expect, vi } from "vitest";
import { canonicalBytes, type Authoring, readContentJson } from "@open-poke-dojo/cards";
import { verifyCandidate } from "@open-poke-dojo/rule-audit";
import type * as Engine from "@open-poke-dojo/engine";
import { freezeCandidate } from "../src/index.js";

// Only instrument the verifier's engine boundary in this test process. Leave
// the candidate and its hand-worked expectations unchanged for the active case.
const probe = vi.hoisted(() => ({ fault: "", hits: 0 }));
vi.mock("@open-poke-dojo/engine", async (importOriginal) => {
  const original = await importOriginal<typeof Engine>();
  const advanceMatch: typeof original.advanceMatch = (state, input) => {
    const { payload } = input;
    if (
      probe.fault === "substitute" &&
      payload.type === "decision" &&
      payload.decision.kind === "select_cards" &&
      payload.decision.cards.length === 2
    ) {
      const { cards } = payload.decision;
      const refs = original.handRefs(state, "A");
      const alternate = refs.find(
        (r, i) => !cards.includes(r) && state.instances[state.players.A.hand[i]!]!.printId === 1,
      );
      if (alternate && input.actorSeat === "A" && input.expectedPromptGeneration !== undefined) {
        probe.hits++;
        return original.advanceMatch(state, {
          ...input,
          expectedPromptGeneration: input.expectedPromptGeneration,
          payload: {
            type: "decision",
            decision: { kind: "select_cards", cards: [cards[0]!, alternate] },
          },
        });
      }
    }
    return original.advanceMatch(state, input);
  };
  const readMatch: typeof original.readMatch = (state, observer) => {
    const out = original.readMatch(state, observer);
    if (
      probe.fault === "full-only" &&
      state.commitVersion === 0 &&
      state.config.content.prints[881] &&
      observer.role === "player" &&
      observer.seat === "B" &&
      "events" in out
    ) {
      probe.hits++;
      return { ...out, waiting: !out.waiting };
    }
    if (
      observer.role === "player" &&
      observer.seat === "B" &&
      state.next.type === "decision" &&
      "events" in out
    ) {
      const prompt = state.next.group.prompts[0];
      if (
        probe.fault !== "substitute" &&
        prompt?.kind === "select_cards" &&
        prompt.zone === "deck" &&
        prompt.options.length > 0
      ) {
        probe.hits++;
        if (probe.fault === "throw") throw Error("projection fault");
        if (probe.fault === "leak" && probe.hits === 1) return { ...out, waiting: !out.waiting };
      }
    }
    return out;
  };
  return { ...original, advanceMatch, readMatch };
});
function simulate(id: string, fault: string) {
  const from = (file: string) =>
    readFileSync(new URL("../examples/" + file + ".json", import.meta.url));
  const authoring: Authoring = JSON.parse(from("authoring").toString());
  for (const c of authoring.plan.cases) if (c.caseId !== id) c.environment = "outside-sample";
  const files = freezeCandidate({
    authoring: canonicalBytes(authoring),
    source: { kind: "fixture", bytes: from("source") },
  });
  const { candidateDigest } = JSON.parse(Buffer.from(files["candidate.json"]).toString());
  probe.fault = fault;
  probe.hits = 0;
  const result = verifyCandidate(files, {
    candidateDigest,
    operator: "independent",
    runId: "mutation",
    recordedAt: "2026-12-18T00:00:00.000Z",
  });
  expect(probe.hits).toBeGreaterThan(0);
  const row = result.report.results.find((x) => x.caseId === id)!;
  return {
    row,
    inputs: readContentJson(result.attachments.get(row.inputSha256!)!),
    actual: readContentJson(result.attachments.get(row.actualSha256!)!),
  };
}

test("CP20 rejects a replayable substitution of a same-print payment entity at equal counts", () => {
  const { row, actual } = simulate("CP20", "substitute");
  expect(row).toMatchObject({
    status: "failed",
    firstDifference: "facts.exactPayment",
    assertions: { state: "passed", facts: "failed" },
  });
  expect(actual).toMatchObject({ observations: { state: { ledger: [2, 20, 2, 1, 35] } } });
});
test("CP22 rejects a transient public difference even when the final views coincide", () => {
  const { row } = simulate("CP22", "leak");
  expect(row).toMatchObject({
    status: "failed",
    firstDifference: "visibility.sameOutsideA.0",
    assertions: { visibility: "failed" },
  });
});
test("CP20 failed projection keeps inputs, committed movements and incomplete axes", () => {
  const { row, inputs, actual } = simulate("CP20", "throw");
  expect(row).toMatchObject({
    status: "failed",
    firstDifference: "visibility:projection.player.B",
    assertions: { visibility: "failed", state: "incomplete" },
  });
  expect(inputs).toMatchObject({
    trials: [{ attempts: expect.arrayContaining([expect.objectContaining({ actorSeat: "A" })]) }],
  });
  expect(actual).toMatchObject({
    trials: [
      { events: expect.arrayContaining([expect.objectContaining({ type: "trainerUsed" })]) },
    ],
  });
});

test("CP31 full-only opening divergence records both digests and the exact first field", () => {
  const { row, actual, inputs } = simulate("CP24", "full-only");
  expect(row).toMatchObject({
    status: "failed",
    firstDifference: "visibility:CP31.step.0.views.1.waiting",
    assertions: { visibility: "failed" },
  });
  expect(inputs).toMatchObject({ trials: [{ attempts: [], prints: ["1", "209"] }] });
  const { trials } = actual as {
    trials: {
      comparisons: { commitVersion: number; fullSha256: string; minimalSha256: string }[];
    }[];
  };
  expect(trials[0]!.comparisons).toHaveLength(1);
  const [first] = trials[0]!.comparisons;
  expect(first!.commitVersion).toBe(0);
  expect(first!.fullSha256).not.toBe(first!.minimalSha256);
});
