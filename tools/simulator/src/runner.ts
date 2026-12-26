import {
  advanceMatch,
  createMatch,
  readMatch,
  checkAuditInvariants,
  xoshiro128ss,
  splitMixSeed,
  type AdvanceInput,
  type MatchConfig,
  type MatchState,
} from "@open-poke-dojo/engine";
import { DEFAULT_RULES_BEHAVIORS, standardRuleset } from "@open-poke-dojo/rules";
import { chooseObserverInput, policyFacts, type Difficulty } from "./ai.js";
export interface SimulationOptions extends Partial<MatchConfig> {
  decks: MatchConfig["decks"];
  content: MatchConfig["content"];
  format?: string;
  seed: number;
  difficulty?: Difficulty;
  maxCommits?: number;
  swapPolicies?: boolean;
}
export function policyStreams(seed: number, swap = false) {
  function policy(stream: number) {
    let words = splitMixSeed(seed, stream);
    return () => {
      const next = xoshiro128ss(words);
      words = next.seed;
      return next.value / 2 ** 32;
    };
  }
  return swap ? { A: policy(2), B: policy(1) } : { A: policy(1), B: policy(2) };
}
export function runSimulatedMatch({
  decks,
  seed,
  matchId = "simulation",
  rules = standardRuleset,
  format = rules.format ?? "standard",
  content,
  difficulty = "tactical",
  maxCommits = 500,
  swapPolicies = false,
  random = { version: "xoshiro128ss-v1", seed: splitMixSeed(seed) },
}: SimulationOptions) {
  if (!content) throw Error("content required");
  const facts = policyFacts(content);
  const streams = policyStreams(seed, swapPolicies);
  if (rules.format && rules.format !== format) throw Error("format mismatch");
  const opening = createMatch(
    { decks, matchId, rules: { ...rules, format }, content, random },
    DEFAULT_RULES_BEHAVIORS,
  );
  if (opening.status !== "candidate") throw Error(opening.status);
  let state = opening.state;
  const invariantViolations = checkAuditInvariants(state, DEFAULT_RULES_BEHAVIORS);
  while (state.next.type !== "ended" && state.inputs.length < maxCommits) {
    const input = nextInput(state, difficulty, streams, facts);
    const result = advanceMatch(state, input, DEFAULT_RULES_BEHAVIORS);
    if (result.status !== "candidate")
      throw Error(JSON.stringify({ seed, input, status: result.status }));
    state = result.state;
    invariantViolations.push(...checkAuditInvariants(state, DEFAULT_RULES_BEHAVIORS));
    if (Object.keys(state.instances).length !== 120) throw Error("card conservation");
  }
  return {
    state,
    commits: state.inputs.length,
    turns: state.turn,
    winner: state.result?.winner,
    reason: state.result?.reason,
    invariantViolations,
    ended: state.next.type === "ended",
  };
}

function nextInput(
  state: MatchState,
  difficulty: Difficulty,
  streams: ReturnType<typeof policyStreams>,
  facts: ReturnType<typeof policyFacts>,
): AdvanceInput {
  const next = state.next,
    commandId = "sim-" + state.commitVersion,
    expectedCommitVersion = state.commitVersion;
  if (next.type === "auto_continue")
    return {
      actorSeat: "system",
      commandId,
      expectedCommitVersion,
      payload: { type: "auto_continue" },
    };
  else {
    if (next.type === "ended") throw Error("match ended");
    const actorSeat =
      next.type === "action"
        ? next.seat
        : next.group.prompts.find((p) => !next.group.sealed[p.seat])!.seat;
    const view = readMatch(state, { role: "player", seat: actorSeat }, DEFAULT_RULES_BEHAVIORS);
    if (!("actions" in view)) throw Error("invalid role");
    const payload = chooseObserverInput(view, actorSeat, difficulty, streams[actorSeat], facts);
    if (payload.type === "auto_continue") throw Error("invalid action");
    return payload.type === "action"
      ? { commandId, actorSeat, payload, expectedCommitVersion }
      : { commandId, actorSeat, payload, expectedPromptGeneration: view.prompt!.generation };
  }
}
