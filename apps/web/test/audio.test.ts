import { expect, test } from "vitest";
import { createMatch } from "@open-poke-dojo/engine";
import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { setupSounds } from "../src/audio/battleSounds";
import { buildBattleViewEnvelope, type BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { example, opening, step } from "@open-poke-dojo/test-utils";
import { planBattleFx } from "../src/hooks/useBattleEventFx";
import { advance, attack } from "./battle-fx-fixture";

const player = { role: "player", seat: "A" } as const;
const state = opening(example());
const initial = buildBattleViewEnvelope(state, player, "solo_mirror", () => "token");

function next(...events: BattleViewEnvelope["recentEvents"]) {
  return advance(initial, ...events);
}

function sounds(before: BattleViewEnvelope, after: BattleViewEnvelope, pass = false) {
  const seat = after.observerRole.role === "player" ? after.observerRole.seat : "A";
  return planBattleFx(before, after, seat, {}, pass ? { kind: "pass" } : undefined).sounds;
}

test("a new live match flips once and deals once even when setup skips intermediate windows", () => {
  const start = createMatch(example(), DEFAULT_RULE_SCRIPTS).state;
  const view = (s: typeof start) =>
    buildBattleViewEnvelope(s, player, "solo_mirror", () => "token");
  const order = view(start);
  const dealt = view(step(start, "A", { kind: "order", choice: "first" }));
  expect(setupSounds(undefined, order)).toEqual(["coin"]);
  expect(setupSounds(order, structuredClone(order))).toEqual([]);
  expect(setupSounds(order, dealt)).toEqual(["draw"]);
  expect(setupSounds(undefined, dealt)).toEqual([]);
  expect(setupSounds(dealt, structuredClone(dealt))).toEqual([]);
  const mulligan = advance(dealt);
  mulligan.view.mulligans.push({ type: "mulligan", seat: "B", prints: [], mutual: false });
  expect(setupSounds(dealt, mulligan)).toEqual(["shuffle", "draw"]);
});

test("only newly projected positive damage sounds, once even for several targets", () => {
  const hit = { type: "damage", seat: "B", target: "active", D6: 30 } as const;
  const batch = next(attack, hit, { ...hit, target: "bench", bench: 0 });
  expect(sounds(initial, next(attack, { ...hit, D6: 0 }))).toEqual([]);
  expect(sounds(initial, batch)).toEqual(["hit"]);
  expect(sounds(batch, structuredClone(batch))).toEqual([]);
  expect(sounds(batch, next(attack))).toEqual([]);
});

test("uses public event batches only and skips manual seat changes and replay", () => {
  const flip: BattleViewEnvelope["recentEvents"][number] = {
    type: "coinFlipped",
    seat: "A",
    flips: [true, false],
  };
  const batch = next(
    { type: "cardsInspected", seat: "A", prints: ["private"] },
    flip,
    { type: "deckShuffled", seat: "B" },
    { type: "deckShuffled", seat: "A" },
  );
  expect(sounds(initial, batch)).toEqual(["coin", "shuffle"]);
  const trainer = { type: "trainerUsed", seat: "A" } as const;
  expect(sounds(initial, next({ ...trainer, prints: ["shown"] }))).toEqual(["place"]);
  expect(sounds(initial, next({ ...flip, flips: [] }))).toEqual([]);
  expect(sounds(initial, { ...batch, observerRole: { role: "player", seat: "B" } })).toEqual([]);
  const replay = { role: "public_replay" } as const;
  expect(sounds({ ...initial, observerRole: replay }, { ...batch, observerRole: replay })).toEqual(
    [],
  );
});

test("a trainer reshuffling a full hand can draw several cards with no net change in count", () => {
  const redraw = next(
    { type: "trainerUsed", seat: "A", prints: ["shown"] },
    { type: "deckShuffled", seat: "B" },
  );
  expect(sounds(initial, redraw)).toEqual(["place", "shuffle", "draw"]);
});

test("actual attachments and turn draws sound alike for both players and spectators", () => {
  const attach = initial.legalActions.find((action) => action.kind === "attach");
  if (!attach) throw Error("expected a legal energy attachment");
  const attached = step(state, "A", attach);
  const passed = step(attached, "A", { kind: "pass" });
  for (const observer of [player, { role: "player", seat: "B" }, { role: "spectator" }] as const) {
    const view = (s: typeof state) =>
      buildBattleViewEnvelope(s, observer, "solo_mirror", () => "token");
    expect(sounds(view(state), view(attached))).toEqual(["energy"]);
    expect(sounds(view(attached), view(passed))).toEqual(["draw"]);
  }
});

test("deck loss, private inspection, prizes and energy unit boosts aren't draws or attachments", () => {
  const after = next({ type: "cardsInspected", seat: "A", prints: ["private"] });
  const self = after.view.players.A;
  self.deck -= 1;
  if (self.active && !("faceDown" in self.active)) self.active.energyUnits.push([1, 2]);
  expect(sounds(initial, after)).toEqual([]);
  self.handCount += 1;
  self.prizes[0] = false;
  expect(sounds(initial, after)).toEqual([]);
  self.prizes[0] = true;
  self.deck -= 2;
  self.handCount += 2;
  expect(sounds(initial, after)).toEqual(["draw"]);
});

test("a submitted turn transition in double-sided play keeps its public draw across seats, not private history", () => {
  const before = structuredClone(initial);
  before.recentEvents.push({ type: "cardsInspected", seat: "A", prints: ["private"] });
  const pass = step(state, "A", { kind: "pass" });
  const after = buildBattleViewEnvelope(
    pass,
    { role: "player", seat: "B" },
    "solo_mirror",
    () => "token",
  );
  after.recentEvents.push({ type: "coinFlipped", seat: "B", flips: [false] });
  expect(sounds(before, after)).toEqual([]);
  expect(sounds(before, after, true)).toEqual(["coin", "draw"]);
});

test("a Pokémon joining the bench makes one placement sound without relying on its identity", () => {
  const s = opening(example("A", true));
  const before = buildBattleViewEnvelope(s, player, "solo_mirror", () => "token");
  const play = before.legalActions.find((action) => action.kind === "play");
  if (!play) throw Error("expected a basic Pokémon");
  const after = buildBattleViewEnvelope(step(s, "A", play), player, "solo_mirror", () => "token");
  expect(sounds(before, after)).toEqual(["place"]);
});
