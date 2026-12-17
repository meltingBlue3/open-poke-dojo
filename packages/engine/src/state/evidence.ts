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
