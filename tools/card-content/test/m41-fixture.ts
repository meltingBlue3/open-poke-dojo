import { fileURLToPath } from "node:url";
import { expect } from "vitest";
import { buildPackage, readPackage } from "@open-poke-dojo/cards";
import {
  canonical,
  checkInvariants,
  replayMatch,
  readMatch,
  stateDigest,
  type MatchState,
  type MatchContentBundle,
  type SeatId,
} from "@open-poke-dojo/engine";
import { materialize } from "@open-poke-dojo/rules";
import { authoringInput } from "../src/authoring.js";
import { deriveMembership } from "../src/membership.js";
import { sha256 } from "../src/hash.js";
import { act, hand, open, permutation } from "./match.js";
import { deck } from "./batch-fixture.js";

export const source = fileURLToPath(new URL("../../../content/source", import.meta.url));
export const authored = deriveMembership(authoringInput(source), false);
export const encoded = buildPackage(authored.body, sha256);
export const packageM41 = readPackage(encoded, sha256);
export const format = "era-m4-stress-practice";
export const profile = packageM41.profiles[format]!;
export const hollow = 18777;
export const gardevoir = 9830;
export const pikarom = 2446;
export const lightning = 21849;
export const psychic = 16129;
export const tera = 17606;
export const dreepy = 17534;
export const candy = 12383;

type SeatSetup = { opening: number[]; bench?: number[]; draws?: number[]; filler?: number };
export function roster({ opening, draws = [], filler = psychic }: SeatSetup) {
  if (opening.length > 7) throw Error("opening must fit seven cards");
  return deck(
    [...opening, ...Array<number>(13 - opening.length).fill(filler), ...draws],
    [],
    filler,
  );
}

/** Unsupported cards/combinations stay blocked in production. Opt in only to a bounded
 * test probe that exercises their implemented sub-mechanisms through ordinary engine inputs. */
export function probeContent() {
  return { ...structuredClone(profile.content), unresolvedCombinations: [] };
}
export function start(
  A: SeatSetup,
  B: SeatSetup,
  options: {
    probe?: boolean;
    tape?: number[][];
    configureProbe?: (c: MatchContentBundle) => void;
  } = {},
) {
  const content = options.probe ? probeContent() : profile.content;
  if (options.configureProbe) {
    if (!options.probe) throw Error("Test-only probe required");
    options.configureProbe(content);
  }
  const m = materialize(content, profile.rules, { A: roster(A), B: roster(B) });
  if (!m) throw Error("M4.1 fixture was not admitted");
  return open(
    {
      matchId: "m41",
      content: m.content,
      rules: m.rules,
      decks: m.rosters,
      random: {
        version: "scripted-tape-v1",
        tape: [true, permutation(), permutation(), ...(options.tape ?? [])],
      },
    },
    { A: A.bench ?? [], B: B.bench ?? [] },
  );
}
export function place(s: MatchState, print: number) {
  return act(s, { kind: "play", card: hand(s, s.current, print) });
}
export function stadium(s: MatchState, print: number) {
  return act(s, { kind: "stadium", card: hand(s, s.current, print) });
}
export function view(s: MatchState, seat: SeatId) {
  const v = readMatch(s, { role: "player", seat });
  if (!("prompt" in v)) throw Error("Expected player projection");
  return v;
}
export function verify(s: MatchState) {
  expect(checkInvariants(s)).toEqual([]);
  const expected = JSON.parse(JSON.stringify(s)) as MatchState;
  const result = replayMatch(s.config, s.inputs, expected);
  expect(result.status).toBe("verified");
  if (result.status !== "verified") throw Error(result.status);
  expect(canonical(result.state)).toBe(canonical(s));
  expect(stateDigest(result.state)).toBe(stateDigest(s));
  expect(result.state.receipts.map((r) => r.stateDigest)).toEqual(
    s.receipts.map((r) => r.stateDigest),
  );
}
