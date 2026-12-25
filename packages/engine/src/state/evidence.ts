import type { ResolutionFrame } from "../resolution/frame.js";
import { canonical, type MatchState, type AdvanceInput } from "./model.js";
export function intent({ payload, expectedCommitVersion, expectedPromptGeneration }: AdvanceInput) {
  return canonical({ payload, expectedCommitVersion, expectedPromptGeneration });
}
// Deterministic comparison fingerprint. Trusted admission also compares full canonical material.
export function digest(value: unknown) {
  const text = canonical(value);
  let a = 2166136261,
    b = 5381;
  for (let i = 0; i < text.length; i++) {
    const x = text.charCodeAt(i);
    a = Math.imul(a ^ x, 16777619);
    b = Math.imul(b, 33) ^ x;
  }
  return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, "0")).join("");
}
export function stateDigest({ receipts: _receipts, ...state }: MatchState) {
  return digest(state);
}

export function paymentEvidence(
  s: MatchState,
  frame: ResolutionFrame,
  paid: NonNullable<ResolutionFrame["locals"][number]["paidCards"]>,
  lost: boolean,
) {
  const rootVersion = Number(frame.rootActionId.slice(5));
  const start = s.receipts.find((r) => r.commitVersion === rootVersion - 1)?.eventEnd ?? 0;
  return s.events.slice(start).some((e, index, events) => {
    if (
      (e.type !== "cardsDiscarded" && e.type !== "cardsLost") ||
      !e.fromHand ||
      e.seat !== frame.controller ||
      (lost && e.type !== "cardsLost")
    )
      return false;
    const next = events[index + 1];
    const cards =
      e.cards.length < paid.length &&
      e.type === "cardsDiscarded" &&
      next?.type === "cardsLost" &&
      next.seat === e.seat &&
      !next.fromHand
        ? [...e.cards, ...next.cards]
        : e.cards;
    return cards.length === paid.length && paid.every((card) => cards.includes(card));
  });
}
