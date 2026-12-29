import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect } from "vitest";
import {
  advanceMatch,
  checkInvariants,
  readMatch,
  restoreMatch,
  replayMatch,
  fitsCardSelection,
  type MatchState,
  type Decision,
  type PlayerPrompt,
  type AdvanceInput,
} from "@open-poke-dojo/engine";
import { command, currentPrompt } from "../src/index.js";

function subsets(options: string[], max: number): string[][] {
  const out: string[][] = [[]];
  for (const option of options) {
    out.push(...out.filter((x) => x.length < max).map((x) => [...x, option]));
  }
  return out;
}
function orderings(values: number[]): number[][] {
  if (!values.length) return [[]];
  return values.flatMap((value, index) =>
    orderings(values.filter((_, i) => i !== index)).map((rest) => [value, ...rest]),
  );
}
function proposedAnswers(p: PlayerPrompt): Decision[] {
  switch (p.kind) {
    case "select_cards":
      return subsets(p.options.map(String), p.max).map((cards) => ({
        kind: "select_cards",
        cards,
      }));
    case "select_target":
      return p.options.map((target) => ({ kind: "select_target", target: String(target) }));
    case "choose_order":
      return orderings(p.options.map(Number)).map((order) => ({ kind: "choose_order", order }));
    case "promote":
      return p.options.map((bench) => ({ kind: "promote", bench: Number(bench) }));
    case "prize":
      if (p.max > 1)
        return subsets(p.options.map(String), p.max)
          .filter((a) => a.length === p.max)
          .map((a) => ({ kind: "prize", slots: a.map(Number) }));
      return p.options.map((slot) => ({ kind: "prize", slot: Number(slot) }));
    case "choose_option":
      return p.options.map((option) => ({ kind: "choose_option", option: Number(option) }));
    case "resolve":
      return p.options.map((index) => ({ kind: "resolve", index: Number(index) }));
    default:
      throw Error("Unexpected prompt " + p.kind);
  }
}
export function checkState(s: MatchState, scripts = DEFAULT_RULE_SCRIPTS) {
  expect(checkInvariants(s, scripts)).toEqual([]);
  const restored = restoreMatch(JSON.parse(JSON.stringify(s)) as MatchState, s.config, scripts);
  expect(restored.status).toBe("restored");
  if (restored.status !== "restored") throw Error("Invalid snapshot");
  // restoreMatch already verifies the entire prefix by replay; independently verify each terminal path.
  if (s.next.type === "action" || s.next.type === "ended")
    expect(replayMatch(s.config, s.inputs, s, scripts).status).toBe("verified");
  for (const observer of [
    { role: "player", seat: "A" },
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const) {
    const v = readMatch(s, observer, scripts);
    if (v.role === "verifier") throw Error("unexpected verifier");
    for (const seat of ["A", "B"] as const) {
      if (observer.role !== "player" || observer.seat !== seat)
        expect(v.players[seat].hand).toBeNull();
      expect(typeof v.players[seat].deck).toBe("number");
    }
    if (
      s.next.type === "decision" &&
      (observer.role !== "player" || observer.seat !== currentPrompt(s).seat)
    ) {
      expect(v.prompt).toBeNull();
      expect(v.viewing).toBeNull();
      expect(v.promptMeta).toBeNull();
    }
    const encoded = JSON.stringify(v);
    expect(Object.keys(s.instances).some((id) => encoded.includes(JSON.stringify(id)))).toBe(false);
  }
  return restored.state;
}
export function drive(s: MatchState, scripts = DEFAULT_RULE_SCRIPTS, depth = 0): number {
  expect(depth).toBeLessThan(20);
  const restored = checkState(s, scripts);
  if (s.next.type === "action" || s.next.type === "ended") return 1;
  const input: AdvanceInput[] =
    s.next.type === "auto_continue"
      ? [
          {
            actorSeat: "system",
            commandId: "auto-" + s.commitVersion,
            expectedCommitVersion: s.commitVersion,
            payload: { type: "auto_continue" },
          },
        ]
      : proposedAnswers(currentPrompt(s)).map((d) => command(s, currentPrompt(s).seat, d));
  let accepted = 0;
  for (const cmd of input) {
    const result = advanceMatch(s, cmd, scripts);
    if (cmd.payload.type === "decision" && cmd.payload.decision.kind === "select_cards") {
      expect(result.status === "candidate").toBe(
        fitsCardSelection(currentPrompt(s), cmd.payload.decision.cards),
      );
    }
    if (result.status !== "candidate") {
      expect(result.status).toBe("rejected");
      continue;
    }
    const replayed = advanceMatch(restored, cmd, scripts);
    expect(replayed).toEqual(result);
    accepted += drive(result.state, scripts, depth + 1);
  }
  expect(accepted).toBeGreaterThan(0);
  return accepted;
}
