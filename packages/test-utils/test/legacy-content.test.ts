import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import * as cards from "@open-poke-dojo/cards";
import {
  CARD_CATALOG,
  PRESET_DECKS,
  standardPlayableContent as content,
  parseDeckCode,
  exportDeckCode,
} from "@open-poke-dojo/cards/verification";
import {
  canonical,
  lookup,
  clone,
  advanceMatch,
  replayMatch,
  restoreMatch,
  splitMixSeed,
  type AdvanceInput,
  type MatchState,
} from "@open-poke-dojo/engine";
import { standardRuleset } from "@open-poke-dojo/rules";

import { policyFacts, runSimulatedMatch } from "@open-poke-dojo/simulator";

const fingerprint = (value: unknown) => createHash("sha256").update(canonical(value)).digest("hex");

test("CP49 only the verification entry interprets OPD1 and the Stage 4 catalog", () => {
  for (const name of [
    "CARD_CATALOG",
    "PRESET_DECKS",
    "stage3Content",
    "verificationContent",
    "standardPlayableContent",
    "parseDeckCode",
    "exportDeckCode",
  ])
    expect(cards).not.toHaveProperty(name);
  const legacy = "OPD1-9001x2-9002x1-30021x1";
  const list = parseDeckCode(legacy);
  expect(exportDeckCode(list)).toBe(legacy);
  expect(list.map(({ printId }) => CARD_CATALOG[printId]?.name)).toEqual([
    "博士的研究",
    "宝可梦交替",
    "大护符",
  ]);
  expect(lookup(content, 30021).hpBonus).toBe(50);
  expect(CARD_CATALOG[4158]).toBeUndefined();
  expect(() => parseDeckCode("OPD1-4158x1")).toThrow();
  // Full public, executable and preset records captured before splitting a2d6b27.
  expect(fingerprint(content)).toBe(
    "2b95259956d1eab0592122b6710469d122344a15e832ecab3addc565932b8f8b",
  );
  expect(fingerprint(CARD_CATALOG)).toBe(
    "585385af91fb4cffbdbd57de60fdcbd47113e4e9c213aa938f9403c1d71e8dfb",
  );
  expect(fingerprint(PRESET_DECKS)).toBe(
    "b2d5f43ab179020ba61bb2d474ad330d7ed1d7dc63fa9b62cc94644c38d1eeb0",
  );
});

// Inputs are historical bytes, independent of the current AI policy.
const recorded: AdvanceInput[] = [
  {
    commandId: "sim-0",
    actorSeat: "B",
    payload: { type: "decision", decision: { kind: "order", choice: "first" } },
    expectedPromptGeneration: 1,
  },
  {
    commandId: "sim-1",
    actorSeat: "B",
    payload: {
      type: "decision",
      decision: { kind: "placement", active: "B-1-1", bench: ["B-1-2", "B-1-4"] },
    },
    expectedPromptGeneration: 2,
  },
  {
    commandId: "sim-2",
    actorSeat: "A",
    payload: {
      type: "decision",
      decision: { kind: "placement", active: "A-2-2", bench: ["A-2-3"] },
    },
    expectedPromptGeneration: 1,
  },
  {
    commandId: "sim-3",
    actorSeat: "B",
    payload: { type: "decision", decision: { kind: "bonus", count: 1 } },
    expectedPromptGeneration: 3,
  },
  {
    commandId: "sim-4",
    actorSeat: "B",
    payload: { type: "decision", decision: { kind: "supplement", bench: [] } },
    expectedPromptGeneration: 4,
  },
  {
    commandId: "sim-5",
    actorSeat: "B",
    payload: { type: "action", action: { kind: "attach", card: "B-3-4", target: 0 } },
    expectedCommitVersion: 5,
  },
  {
    commandId: "sim-6",
    actorSeat: "B",
    payload: { type: "action", action: { kind: "pass" } },
    expectedCommitVersion: 6,
  },
  {
    commandId: "sim-7",
    actorSeat: "A",
    payload: { type: "action", action: { kind: "attach", card: "A-3-4", target: 0 } },
    expectedCommitVersion: 7,
  },
  {
    commandId: "sim-8",
    actorSeat: "A",
    payload: { type: "action", action: { kind: "trainer", cards: ["A-4-1"] } },
    expectedCommitVersion: 8,
  },
  {
    commandId: "sim-9",
    actorSeat: "A",
    payload: { type: "decision", decision: { kind: "select_cards", cards: ["A-4-0", "A-4-2"] } },
    expectedPromptGeneration: 2,
  },
  {
    commandId: "sim-10",
    actorSeat: "A",
    payload: { type: "decision", decision: { kind: "select_cards", cards: ["deck-A-3-2-4"] } },
    expectedPromptGeneration: 3,
  },
];
test("a2d6b27 can resume its paid search and accept the original private answer", () => {
  const config = {
    matchId: "simulation",
    decks: {
      A: cards.expandDeck(PRESET_DECKS[0]!.cards),
      B: cards.expandDeck(PRESET_DECKS[1]!.cards),
    },
    rules: { ...standardRuleset, format: "standard" as const },
    content,
    random: { version: "xoshiro128ss-v1" as const, seed: splitMixSeed(1) },
  };
  const previous = replayMatch(config, recorded.slice(0, -1));
  if (previous.status !== "insufficient_evidence") throw Error(previous.status);
  const snapshot = JSON.parse(JSON.stringify(previous.state)) as MatchState;
  expect(fingerprint(snapshot)).toBe(
    "9b9c20e1b48ce16d61821c40a444c9d9f9e34edc0faf440c28e123a225a37acf",
  );
  expect(snapshot.manifest).toMatchObject({
    cardSetVersion: "local-stage4-v1",
    contentDigest: "4240ee63fa248e79",
  });
  expect(snapshot.next).toMatchObject({
    type: "decision",
    group: { prompts: [{ seat: "A", kind: "select_cards", zone: "deck", generation: 3 }] },
  });
  const r = restoreMatch(snapshot, config);
  if (r.status !== "restored") throw Error(r.status);
  const next = advanceMatch(r.state, recorded.at(-1)!);
  if (next.status !== "candidate") throw Error(next.status);
  expect(fingerprint(next.state)).toBe(
    "54ad80c6d7e1b50f8ae2850961b3f982ca3d1c1db4552f5016021ff1b9a697d3",
  );
});

test("bot reads public traits from the selected version even for reused numbers", () => {
  const changed = clone(content);
  const a = lookup(changed, 9001),
    b = lookup(changed, 9002);
  if (a.category !== "trainer" || b.category !== "trainer") throw Error();
  [a.effect, b.effect] = [b.effect, a.effect];
  expect(policyFacts(content)(9001)?.trainer).toBe("refresh");
  expect(policyFacts(changed)(9001)?.trainer).toBe("switch");
  expect(policyFacts(changed)(9002)?.trainer).toBe("refresh");
  expect(policyFacts(changed)(4158)).toBeUndefined();
  const ids = cards.expandDeck(PRESET_DECKS[0]!.cards);
  // @ts-expect-error A simulator caller must explicitly select its content.
  expect(() => runSimulatedMatch({ decks: { A: ids, B: ids }, seed: 1, maxCommits: 0 })).toThrow(
    "content required",
  );
});

test("the built protocol, simulator and general cards entry do not initialize any sample or SQLite module", () => {
  const result = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      String.raw`
 import {registerHooks} from "node:module";
 const seen=[];
 registerHooks({load(url,context,nextLoad){
   if(url==="node:sqlite"||/\/cards\/dist\/(catalog\.js|stage3\.js|verification\.js|verification\/)/u.test(url)) seen.push(url);
   return nextLoad(url,context);
 }});
 await import("@open-poke-dojo/protocol");
 await import("@open-poke-dojo/cards");
 await import("@open-poke-dojo/simulator");
 if(seen.length)throw Error("implicit content dependency: "+seen.join(","));
 // Positive control: the explicit legacy import must hit the same guard.
 await import("@open-poke-dojo/cards/verification");
 if(!seen.some(url=>url.endsWith("/catalog.js")))throw Error("missing control");
 `,
    ],
    { cwd: import.meta.dirname, encoding: "utf8" },
  );
  expect(result.status, result.stderr).toBe(0);
});
