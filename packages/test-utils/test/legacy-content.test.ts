import { hotState } from "../../engine/src/state/model.js";
import { digest as engineDigest } from "../../engine/src/state/evidence.js";
import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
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
} from "@open-poke-dojo/test-utils/verification";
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
  type MatchConfig,
} from "@open-poke-dojo/engine";
import { standardRuleset } from "@open-poke-dojo/rules";

import { policyFacts, runSimulatedMatch } from "@open-poke-dojo/simulator";

// Reconstruct only the historical numeric presentation for the independent
// golden. The live lookup, command and restoration paths always use native UIDs.
function historical(value: unknown): unknown {
  if (typeof value === "string" && /^cn:[1-9]\d*$/u.test(value)) return Number(value.slice(3));
  if (Array.isArray(value)) return value.map(historical);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      /^cn:[1-9]\d*$/u.test(key) ? key.slice(3) : key,
      historical(item),
    ]),
  );
}
const fingerprint = (value: unknown) =>
  createHash("sha256")
    .update(canonical(historical(value)))
    .digest("hex");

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
  expect(lookup(content, "cn:30021").hpBonus).toBe(50);
  expect(CARD_CATALOG["cn:4158"]).toBeUndefined();
  expect(() => parseDeckCode("OPD1-4158x1")).toThrow();
  // The M6.4 script and attack encoding changes the executable bundle and snapshot hash.
  // The independently recorded preset, public catalog and history remain pinned below.
  expect(fingerprint(content)).toBe(
    "975d323957df99c55bc257c7b74a61c69ffd5c3af2ef868adc80d89b91832d66",
  );
  expect(fingerprint(CARD_CATALOG)).toBe(
    "db49063bad8fd0c2cb2c2ed00cdee9636a8a8f5ad937329cbd19796bcf272b28",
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
// Rebuild the V5 digest chain from the fixed recorded commands and the original
// numeric presentation. No V6 state can legitimately reuse a V5 receipt.
function legacyEvidence(config: MatchConfig, inputs: AdvanceInput[]) {
  const start = replayMatch(config, [], undefined, DEFAULT_RULE_SCRIPTS);
  if (start.status !== "insufficient_evidence") throw Error(start.status);
  let state = start.state;
  let historyDigest = engineDigest([
    engineDigest(historical(config)),
    historical(state.events),
    undefined,
  ]);
  const receipts: MatchState["receipts"] = [];
  for (const input of inputs) {
    const previousEnd = state.events.length;
    const next = advanceMatch(state, input, DEFAULT_RULE_SCRIPTS);
    if (next.status !== "candidate") throw Error(next.status);
    state = next.state;
    historyDigest = engineDigest([
      historyDigest,
      historical(state.events.slice(previousEnd)),
      input,
    ]);
    receipts.push({
      ...state.receipts.at(-1)!,
      stateDigest: engineDigest(historical({ ...hotState(state), historyDigest })),
      nextDigest: engineDigest(historical(state.next)),
    });
  }
  return { historyDigest, receipts };
}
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
  const previous = replayMatch(config, recorded.slice(0, -1), undefined, DEFAULT_RULE_SCRIPTS);
  if (previous.status !== "insufficient_evidence") throw Error(previous.status);
  const snapshot = JSON.parse(JSON.stringify(previous.state)) as MatchState;
  expect(snapshot.manifest.stateSchemaVersion).toBe("6");
  // This search has identical history across the M7.20 boundary. Keep the
  // original fingerprint, but only resume a replay produced by this engine.
  const oldManifest = {
    ...snapshot.manifest,
    stateSchemaVersion: "5",
    contentDigest: engineDigest(historical([config.rules, config.content])),
  };
  const oldEvidence = legacyEvidence(config, recorded.slice(0, -1));
  const legacy = {
    ...snapshot,
    ...oldEvidence,
    manifest: { ...oldManifest, engineVersion: "0.4.0-stage4" },
  };
  expect(fingerprint(legacy)).toBe(
    "7cb5eabbfa9d9878288337b3d0d8c4b5e9959ab85df7e9def7cb61e62178d368",
  );
  expect(restoreMatch(legacy, config, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    status: "invalid",
    errors: [{ code: "I01", detail: "opening mismatch" }],
  });
  const m720 = {
    ...snapshot,
    ...oldEvidence,
    manifest: { ...oldManifest, engineVersion: "0.5.0" },
  };
  expect(restoreMatch(m720, config, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    status: "invalid",
    errors: [{ code: "I01", detail: "opening mismatch" }],
  });
  expect(fingerprint(m720)).toBe(
    "e14cfcc8788783a67a998389ce73f50c34d3803ebd3ae77b2d9ebbde99eb07b5",
  );
  // Historic facts and private choice are independent of the source instruction encoding.
  expect(
    fingerprint([
      snapshot.events,
      snapshot.random.records,
      snapshot.inputs,
      snapshot.next,
      snapshot.observerVersions,
    ]),
  ).toBe("95c538c4a12df5e9cf341e161f18bb6d3b37bdafe15320b567af0f0b357f77cd");
  expect(snapshot.manifest.cardSetVersion).toBe("local-stage4-v1");
  expect(snapshot.manifest.contentDigest).toMatch(/^[0-9a-f]{16}$/u);
  expect(snapshot.next).toMatchObject({
    type: "decision",
    group: { prompts: [{ seat: "A", kind: "select_cards", zone: "deck", generation: 3 }] },
  });
  const r = restoreMatch(snapshot, config, DEFAULT_RULE_SCRIPTS);
  if (r.status !== "restored") throw Error(r.status);
  const next = advanceMatch(r.state, recorded.at(-1)!, DEFAULT_RULE_SCRIPTS);
  if (next.status !== "candidate") throw Error(next.status);
  expect(replayMatch(config, recorded, next.state, DEFAULT_RULE_SCRIPTS).status).toBe("verified");
});

test("bot reads public traits from the selected version even for reused numbers", () => {
  const changed = clone(content);
  const a = lookup(changed, "cn:9001"),
    b = lookup(changed, "cn:9002");
  if (a.category !== "trainer" || b.category !== "trainer") throw Error();
  [a.effect, b.effect] = [b.effect, a.effect];
  expect(policyFacts(content)("cn:9001")?.trainer).toBe("refresh");
  expect(policyFacts(changed)("cn:9001")?.trainer).toBe("switch");
  expect(policyFacts(changed)("cn:9002")?.trainer).toBe("refresh");
  expect(policyFacts(changed)("cn:4158")).toBeUndefined();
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
   if(url==="node:sqlite"||/\/(?:cards|test-utils)\/dist\/(catalog\.js|stage3\.js|verification\.js|verification\/)/u.test(url)) seen.push(url);
   return nextLoad(url,context);
 }});
 await import("@open-poke-dojo/protocol");
 await import("@open-poke-dojo/cards");
 await import("@open-poke-dojo/simulator");
 if(seen.length)throw Error("implicit content dependency: "+seen.join(","));
 // Positive control: the explicit legacy import must hit the same guard.
 await import("@open-poke-dojo/test-utils/verification");
 if(!seen.some(url=>url.endsWith("/catalog.js")))throw Error("missing control");
 `,
    ],
    { cwd: import.meta.dirname, encoding: "utf8" },
  );
  expect(result.status, result.stderr).toBe(0);
});
