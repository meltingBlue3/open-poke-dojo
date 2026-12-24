import { advanceMatch, createMatch } from "../core/engine.js";
import { canonical, type AdvanceInput, type MatchConfig, type MatchState } from "../state/model.js";
import { checkInvariants } from "../invariants/checks.js";
import { manifest } from "../effects/mutate.js";
import { withBehaviorSet } from "../behaviors/registry.js";
import type { CardBehaviorSet } from "../behaviors/types.js";

export function replayMatch(
  trustedConfig: MatchConfig,
  inputs: AdvanceInput[],
  expected?: MatchState,
  behaviors?: CardBehaviorSet,
) {
  return behaviors
    ? withBehaviorSet(behaviors, () => replay(trustedConfig, inputs, expected))
    : replay(trustedConfig, inputs, expected);
}
function prefixMismatch(expected: MatchState, state: MatchState, at: number) {
  const receipt = state.receipts.at(-1),
    saved = expected.receipts[at - 1];
  if (receipt) {
    if (!saved) return "receipt";
    for (const field of [
      "seat",
      "commandId",
      "intent",
      "commitVersion",
      "eventEnd",
      "cursor",
      "nextDigest",
      "stateDigest",
    ] as const)
      if (receipt[field] !== saved[field]) return "receipt." + field;
  }
  if (canonical(state.events) !== canonical(expected.events.slice(0, state.events.length)))
    return "events";
  if (
    canonical(state.random.records) !==
    canonical(expected.random.records.slice(0, state.random.records.length))
  )
    return "random.records";
}
function replay(trustedConfig: MatchConfig, inputs: AdvanceInput[], expected?: MatchState) {
  let at = 0;
  const diverged = (field: string) => ({ status: "diverged" as const, at, field });
  try {
    const opening = createMatch(trustedConfig);
    if (opening.status !== "candidate") return { ...opening, at: 0, field: "admission" };
    let state = opening.state;
    if (expected) {
      if (canonical(expected.manifest) !== canonical(state.manifest)) return diverged("manifest");
      if (canonical(expected.config) !== canonical(trustedConfig)) return diverged("config");
    }
    for (;;) {
      if (expected) {
        const mismatch = prefixMismatch(expected, state, at);
        if (mismatch) return diverged(mismatch);
      }
      if (at === inputs.length) break;
      const input = inputs[at++]!;
      if (expected && canonical(input) !== canonical(expected.inputs[at - 1]))
        return diverged("input");
      const r = advanceMatch(state, input);
      if (r.status !== "candidate") return diverged("authorization");
      state = r.state;
    }
    if (!expected) return { status: "insufficient_evidence" as const, state };
    if (expected.inputs.length > at) {
      at++;
      return diverged("input");
    }
    for (const field of Object.keys(state) as (keyof MatchState)[])
      if (canonical(state[field]) !== canonical(expected[field])) return diverged(field);
    if (canonical(state) !== canonical(expected)) return diverged("state");
    return { status: "verified" as const, state };
  } catch {
    return {
      status: "invalid_material" as const,
      at,
      field: at ? "input_or_random_material" : "opening",
    };
  }
}
export function restoreMatch(
  snapshot: MatchState,
  trustedConfig: MatchConfig,
  behaviors?: CardBehaviorSet,
) {
  return behaviors
    ? withBehaviorSet(behaviors, () => restore(snapshot, trustedConfig))
    : restore(snapshot, trustedConfig);
}
function restore(snapshot: MatchState, trustedConfig: MatchConfig) {
  try {
    if (
      trustedConfig &&
      canonical(snapshot.manifest) === canonical(manifest(trustedConfig)) &&
      canonical(trustedConfig) === canonical(snapshot.config)
    ) {
      const errors = checkInvariants(snapshot);
      if (errors.length) return { status: "invalid" as const, errors };
      const replay = replayMatch(trustedConfig, snapshot.inputs, snapshot);
      if (replay.status === "verified") return { status: "restored" as const, state: replay.state };
      return { status: "invalid" as const, errors: [{ code: "I10", detail: "replay mismatch" }] };
    }
  } catch {
    /* Invalid external data never becomes authoritative. */
  }
  return { status: "invalid" as const, errors: [{ code: "I01", detail: "opening mismatch" }] };
}
