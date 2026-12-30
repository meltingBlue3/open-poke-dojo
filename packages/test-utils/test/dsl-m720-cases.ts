import { expect, test } from "vitest";
import {
  advanceMatch,
  checkInvariants,
  findScriptResolutionErrors,
  openMatch,
  restoreMatch,
  type CardScript,
  type Decision,
  type MatchState,
  type SeatId,
} from "@open-poke-dojo/engine";
import { command } from "../src/index.js";
import { buildBattleViewEnvelope, BattleViewEnvelopeSchema } from "@open-poke-dojo/protocol";
import { createRulesScriptSet, materialize } from "@open-poke-dojo/rules";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { catalogFor, drive } from "./dsl-composability-fixture.js";
import {
  apply,
  atEntry,
  atPoisonKnockout,
  atTurnEnd,
  probes,
  scripts,
  setup,
  turn,
} from "./m720-fixture.js";

test("M7.20 P1: audit and opening reject missing, misconfigured or non-executable Z scripts", () => {
  const config = setup();
  const { content, rules } = config;
  const catalog = catalogFor(Object.values(content.definitions));
  for (const card of Object.values(catalog)) card.formats = [rules.format!];
  const invalid: [string, CardScript[]][] = [
    ["unregistered card behavior", probes],
    ["invalid script parameters", [...probes, { ...turn, validateParams: () => false }]],
    ["missing effectExecute", [...probes, { id: turn.id, onHostTurnEnd: turn.onHostTurnEnd! }]],
  ];
  for (const [reason, set] of invalid) {
    const broken = createRulesScriptSet(set);
    expect(findScriptResolutionErrors(content, undefined, broken).join()).toContain(reason);
    expect(materialize(content, rules, config.decks, broken)).toBeNull();
    expect(auditContentBundle(content, catalog, [], rules, broken).errors).toEqual([
      expect.stringContaining(turn.id),
      expect.stringContaining(turn.id),
    ]);
    expect(openMatch(config, broken).status).toBe("unresolved_ruling");
  }
  expect(auditContentBundle(content, catalog, [], rules, scripts)).toEqual({
    ok: true,
    errors: [],
    blockedPairs: [],
  });
  expect(materialize(content, rules, config.decks, scripts)).not.toBeNull();
  expect(openMatch(config, scripts).status).toBe("candidate");
  const missing = setup();
  const target = missing.content.definitions.target!;
  if (target.category !== "pokemon") throw Error("missing host");
  target.abilities[0]!.script = turn.id;
  expect(auditContentBundle(missing.content, catalog, [], rules, scripts).errors).toEqual([
    expect.stringContaining("invalid script parameters: " + turn.id),
  ]);
  expect(materialize(missing.content, rules, config.decks, scripts)).toBeNull();
  expect(openMatch(missing, scripts).status).toBe("unresolved_ruling");
});

test("M7.20 ordered sources identify public slots and reject invalid metadata", () => {
  const state = atTurnEnd(atEntry(), 0);
  const env = buildBattleViewEnvelope(
    state,
    { role: "player", seat: "A" },
    "solo_mirror",
    () => "token",
    undefined,
    undefined,
    scripts,
  );
  const sources = env.view.promptMeta!.orderSources!;
  expect(sources).toEqual([
    { print: "cn:1", slot: 1, abilityIndex: 0 },
    { print: "cn:2", slot: 0, abilityIndex: 1 },
  ]);
  for (const orderSources of [
    sources.slice(1),
    [{ ...sources[0], abilityIndex: null }, sources[1]],
    [{ ...sources[0], abilityIndex: -1 }, sources[1]],
    [{ ...sources[0], slot: 0 }, sources[1]],
    [{ ...sources[0], card: "A:0" }, sources[1]],
  ]) {
    const view = { ...env.view, promptMeta: { orderSources } };
    expect(BattleViewEnvelopeSchema.safeParse({ ...env, view }).success).toBe(false);
  }
});

test("M7.20 P2: the active prompt enforces bounds, owner and continuation integrity", () => {
  function reject(s: MatchState, seat: SeatId, answer: Decision) {
    expect(advanceMatch(s, command(s, seat, answer), scripts).status).toBe("rejected");
  }
  const entry = atEntry();
  reject(entry, "A", { kind: "choose_option", option: 2 });
  const order = atTurnEnd(entry, 0);
  for (const values of [[1], [0, 0], [0, 2], [0, 1, 2]])
    reject(order, "A", { kind: "choose_order", order: values });
  const own = apply(order, "A", { kind: "choose_order", order: [0, 1] });
  reject(own, "B", { kind: "choose_option", option: 1 });
  const count = apply(own, "A", { kind: "choose_option", option: 1 });
  for (const option of [0, 3]) reject(count, "A", { kind: "choose_option", option });
  const rival = apply(count, "A", { kind: "choose_option", option: 1 });
  reject(rival, "A", { kind: "choose_option", option: 1 });
  function invalid(mutate: (s: MatchState) => void) {
    const bad = structuredClone(rival);
    mutate(bad);
    expect(checkInvariants(bad, scripts).some((e) => e.code === "I06")).toBe(true);
    expect(restoreMatch(bad, rival.config, scripts).status).toBe("invalid");
  }
  invalid((s) => (s.stack.at(-1)!.controller = "A"));
  invalid((s) => (s.checkpointOrigin = "checkup"));
  invalid((s) => delete s.progress.ending);
});

test("M7.20 P2-P4: optional entry, shared D5, A5 batch return, ordered Z across seats and C1", () => {
  const entry = atEntry();
  expect(drive(entry, scripts)).toBe(2);
  for (const option of [0, 1]) {
    const s = atTurnEnd(entry, option);
    expect(s.players.A.entityAbilityUsed).toHaveLength(option);
    expect(s.players.B.active).toMatchObject({ damageCounters: 4, attachments: [] });
    expect(s.players.B.bench).toHaveLength(1);
    expect(s.players.B.deck).toHaveLength(48);
    expect(s.window).toBe("Z");
    // Two orderings, three own branches (decline, draw one or two), two rival choices.
    expect(drive(s, scripts)).toBe(12);
  }
}, 30000);

test("M7.20 P2-P4: all six prize choices and promotion after a C1 knockout", () => {
  const s = atPoisonKnockout();
  expect(s.checkpointOrigin).toBe("checkup");
  expect(s.pendingPrizes).toHaveLength(1);
  expect(drive(s, scripts)).toBe(6);
});
