import { verificationContent } from "@open-poke-dojo/cards/verification";
import { standardRuleset, DEFAULT_RULES_BEHAVIORS } from "@open-poke-dojo/rules";
import {
  advanceMatch,
  clone,
  createMatch,
  handRefs,
  lookup,
  other,
  type Action,
  type Decision,
  type AdvanceInput,
  type MatchState,
  type MatchConfig,
  type SeatId,
} from "@open-poke-dojo/engine";
export function opening(config: MatchConfig, benchA: number[] = [], benchB: number[] = []) {
  let s = step(createMatch(config, DEFAULT_RULES_BEHAVIORS).state, "A", {
    kind: "order",
    choice: "first",
  });
  for (const seat of ["A", "B"] as const) {
    const hand = handRefs(s, seat);
    s = step(s, seat, {
      kind: "placement",
      active: hand[0]!,
      bench: (seat === "A" ? benchA : benchB).map((i) => hand[i]!),
    });
  }
  return s;
}
export function currentPrompt(s: MatchState) {
  if (s.next.type !== "decision") throw Error("no prompt");
  return s.next.group.prompts[0]!;
}
export function trainerAction(s: MatchState, print: number): Action {
  const d = lookup(s.config.content, print);
  const seat = s.current,
    p = s.players[seat],
    refs = handRefs(s, seat);
  return {
    kind: "trainer",
    cards: refs
      .filter((_, i) => s.instances[p.hand[i]!]!.printId === print)
      .slice(0, d.category === "trainer" ? (d.pairPlayCount ?? 1) : 1),
  };
}
export const permutation = () => Array.from({ length: 60 }, (_, i) => i);
export function example(first: SeatId = "A", bench = false): MatchConfig {
  const deck = () => [209, ...Array<number>(59).fill(1)];
  const decks = { A: deck(), B: deck() };
  if (bench) decks[first][2] = 209;
  return clone({
    matchId: "example-8",
    rules: standardRuleset,
    content: verificationContent,
    decks,
    random: { version: "scripted-tape-v1", tape: [first === "A", permutation(), permutation()] },
  });
}
export function command(
  s: MatchState,
  actorSeat: SeatId | "spectator",
  intent: Action | Decision,
): AdvanceInput {
  const base = {
    actorSeat,
    commandId: "cmd-" + s.commitVersion,
    expectedCommitVersion: s.commitVersion,
  };
  switch (intent.kind) {
    case "attach_batch":
    case "embrace":
    case "tool":
    case "role":
    case "stadium":
    case "ability":
    case "evolve":
    case "assemble":
    case "use_stadium":
    case "discard_self":
    case "recover_discard":
    case "trainer":
    case "play":
    case "attach":
    case "retreat":
    case "pass":
    case "attack":
      return { ...base, payload: { type: "action", action: intent } };
    default:
      return {
        ...base,
        expectedCommitVersion: s.next.type === "decision" ? s.next.group.opened : s.commitVersion,
        expectedPromptGeneration: actorSeat === "spectator" ? 0 : s.observerPromptSeq[actorSeat],
        payload: { type: "decision", decision: intent },
      };
  }
}
export function step(s: MatchState, seat: SeatId, intent: Action | Decision) {
  const r = advanceMatch(s, command(s, seat, intent), DEFAULT_RULES_BEHAVIORS);
  if (r.status !== "candidate") throw Error(r.status + " " + intent.kind);
  return r.state;
}
export function placement(s: MatchState, a: SeatId, bench = false): Decision {
  const refs = handRefs(s, a);
  return { kind: "placement", active: refs[0]!, bench: bench ? [refs[2]!] : [] };
}
export function walkthrough(first: SeatId = "A", bench = false) {
  const second = other(first);
  const states = [createMatch(example(first, bench)).state];
  const push = (seat: SeatId, intent: Action | Decision) =>
    states.push(step(states.at(-1)!, seat, intent));
  push(first, { kind: "order", choice: "first" });
  for (const a of [first, second]) push(a, placement(states.at(-1)!, a, bench && a === first));
  for (let i = 1; i <= 6; i++) {
    const a = i % 2 ? first : second;
    if (i <= 2) push(a, { kind: "attach", card: handRefs(states.at(-1)!, a)[0]!, target: 0 });
    push(a, i === 1 ? { kind: "pass" } : { kind: "attack", attack: "D0033" });
  }
  push(second, { kind: "prize", slot: 0 });
  return states;
}
