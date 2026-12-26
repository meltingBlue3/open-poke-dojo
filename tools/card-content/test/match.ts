import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import {
  advanceMatch,
  createMatch,
  handRefs,
  type AdvanceInput,
  type MatchConfig,
  type MatchState,
  type SeatId,
  type Decision,
  type Action,
} from "@open-poke-dojo/engine";
export const permutation = (n = 60) => Array.from({ length: n }, (_, i) => i);
type PlayerInput = Exclude<AdvanceInput, { actorSeat: "system" }>;
export function input(
  s: MatchState,
  actorSeat: SeatId,
  payload: PlayerInput["payload"],
): PlayerInput {
  const base = { actorSeat, commandId: "v1-" + s.commitVersion };
  return payload.type === "decision"
    ? { ...base, payload, expectedPromptGeneration: s.observerPromptSeq[actorSeat] }
    : { ...base, payload, expectedCommitVersion: s.commitVersion };
}
export function submit(s: MatchState, i: AdvanceInput) {
  const result = advanceMatch(s, i, DEFAULT_RULE_SCRIPTS);
  if (result.status !== "candidate") throw Error("commit " + s.commitVersion + " " + result.status);
  return result.state;
}
export function act(s: MatchState, action: Action) {
  return submit(s, input(s, s.current, { type: "action", action }));
}
export function answer(s: MatchState, seat: SeatId, decision: Decision) {
  return submit(s, input(s, seat, { type: "decision", decision }));
}
export function open(cfg: MatchConfig, bench: Partial<Record<SeatId, number[]>> = {}) {
  let s = createMatch(cfg, DEFAULT_RULE_SCRIPTS).state;
  s = answer(s, "A", { kind: "order", choice: "first" });
  for (const seat of ["A", "B"] as const) {
    const refs = handRefs(s, seat);
    s = answer(s, seat, {
      kind: "placement",
      active: refs[0]!,
      bench: (bench[seat] ?? []).map((i) => refs[i]!),
    });
  }
  return s;
}
export function hand(s: MatchState, seat: SeatId, id: number) {
  const index = s.players[seat].hand.findIndex((c) => s.instances[c]?.printId === id);
  return handRefs(s, seat)[index]!;
}
