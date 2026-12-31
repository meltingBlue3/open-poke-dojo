import "./catalog-fixture";
import { expect, test, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { createMatch } from "@open-poke-dojo/engine";
import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { resultSound, setupSounds } from "../src/audio/battleSounds";
import { gainForDb, playbackPlan } from "../src/audio/playback";
import { createDojoAudioSession } from "../src/audio/connectDojoAudio";
import { useDojoStore, type DojoStoreState } from "../src/services/dojoStore";
import { buildRemoteSnapshot } from "../src/services/store/matchMappers";
import { buildBattleViewEnvelope, type BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { example, opening, step } from "@open-poke-dojo/test-utils";
import { planBattleFx } from "../src/hooks/useBattleEventFx";
import { advance, attack, live } from "./battle-fx-fixture";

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
  expect(setupSounds(order, dealt)).toEqual([{ kind: "draw", count: 4 }]);
  expect(setupSounds(undefined, dealt)).toEqual([]);
  expect(setupSounds(dealt, structuredClone(dealt))).toEqual([]);
  const mulligan = advance(dealt);
  mulligan.view.mulligans.push({ type: "mulligan", seat: "B", prints: [], mutual: false });
  expect(setupSounds(dealt, mulligan)).toEqual(["shuffle", { kind: "draw", count: 4 }]);
  expect(setupSounds(undefined, { ...order, observerRole: { role: "public_replay" } })).toEqual([]);
});

test("only newly projected positive damage sounds, once even for several targets", () => {
  const hit = { type: "damage", seat: "B", target: "active", D6: 30 } as const;
  const batch = next(attack, hit, { ...hit, target: "bench", bench: 0, D6: 160 });
  expect(sounds(initial, next(attack, { ...hit, D6: 0 }))).toEqual([]);
  expect(sounds(initial, batch)).toEqual([{ kind: "hit", damage: 160 }]);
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
  expect(sounds(initial, redraw)).toEqual(["place", "shuffle", { kind: "draw", count: 4 }]);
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
    const turn = observer.role === "player" && observer.seat === "B" ? ["turn"] : [];
    expect(sounds(view(attached), view(passed))).toEqual([{ kind: "draw", count: 1 }, ...turn]);
    expect(sounds(view(passed), view(passed))).toEqual([]);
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
  expect(sounds(initial, after)).toEqual([{ kind: "prize", ordinal: 1 }]);
  self.prizes[0] = true;
  self.deck -= 2;
  self.handCount += 2;
  expect(sounds(initial, after)).toEqual([{ kind: "draw", count: 3 }]);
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
  expect(sounds(before, after, true)).toEqual(["coin", { kind: "draw", count: 1 }, "turn"]);
});

test("a Pokémon joining the bench makes one placement sound without relying on its identity", () => {
  const s = opening(example("A", true));
  const before = buildBattleViewEnvelope(s, player, "solo_mirror", () => "token");
  const play = before.legalActions.find((action) => action.kind === "play");
  if (!play) throw Error("expected a basic Pokémon");
  const after = buildBattleViewEnvelope(step(s, "A", play), player, "solo_mirror", () => "token");
  expect(sounds(before, after)).toEqual(["place"]);
});

test("evolution, knockout and returning a card use distinct public motion", () => {
  const evolved = next();
  const entity = live(initial);
  entity.forms.push(["new form"]);
  entity.print = "new form";
  evolved.view.players.A.active = entity;
  expect(sounds(initial, evolved)).toEqual(["evolve"]);
  const ko = advance(evolved, { type: "damage", seat: "A", target: "active", D6: 200 });
  ko.view.players.A.active = null;
  ko.view.players.A.discard.push(entity.print);
  expect(sounds(evolved, ko)).toEqual([{ kind: "hit", damage: 200 }, "ko"]);
  const returned = advance(evolved, { type: "returned", seat: "A", print: entity.print });
  returned.view.players.A.active = null;
  returned.view.players.A.handCount++;
  expect(sounds(evolved, returned)).toEqual([]);
});

test("prizes ascend by side and in acquisition order, independently of the chosen slots", () => {
  let before = initial;
  for (const [i, slot] of [4, 2, 1, 3, 5, 0].entries()) {
    const after = advance(before);
    const player = after.view.players.A;
    player.prizes[slot] = false;
    player.handCount++;
    const cues = sounds(before, after);
    expect(cues).toEqual([{ kind: "prize", ordinal: i + 1 }]);
    expect(playbackPlan(cues, 1)[0]?.rate).toBeCloseTo(2 ** (i / 12));
    before = after;
  }
  const double = advance(before);
  const opp = double.view.players.B;
  opp.prizes[5] = opp.prizes[0] = false;
  opp.handCount += 2;
  expect(sounds(before, double)).toEqual([
    { kind: "prize", ordinal: 1 },
    { kind: "prize", ordinal: 2 },
  ]);
  const reveal = next();
  reveal.view.players.B.faceUpPrizes[0] = "visible";
  expect(sounds(initial, reveal)).toEqual([]);
  const discard = next();
  discard.view.players.B.prizes[2] = false;
  expect(sounds(initial, discard)).toEqual([]);
});

test("one impact follows the highest D6 with distinct light, middle and heavy voices", () => {
  function hit(damage: number) {
    return playbackPlan([{ kind: "hit", damage }], 1, () => 0.5)[0]!;
  }
  const light = hit(30),
    medium = hit(40),
    heavy = hit(150);
  expect(light.level).toBeLessThan(medium.level);
  expect(medium.level).toBeLessThan(heavy.level);
  expect(light.rate).toBeGreaterThan(medium.rate);
  expect(medium.rate).toBeGreaterThan(heavy.rate);
  expect(hit(120)).toEqual(medium);
  expect(hit(140)).toEqual(medium);
  expect(light.delay).toBeCloseTo(0.12);
  expect(playbackPlan([{ kind: "hit", damage: 40 }], 0.45)[0]?.delay).toBeCloseTo(0.043);
});

test("a full draw is capped, staggered and ascending even at fast speed", () => {
  const after = next();
  after.view.players.B.handCount += 7;
  after.view.players.B.deck -= 7;
  const plan = playbackPlan(sounds(initial, after), 0.45);
  expect(plan).toHaveLength(4);
  for (const [i, cue] of plan.entries()) {
    expect(cue.sound).toBe("draw");
    expect(cue.delay).toBeCloseTo(0.055 * i);
    if (i) expect(cue.rate).toBeGreaterThan(plan[i - 1]!.rate);
  }
});

test("microvariation applies only to frequent physical sounds", () => {
  const plan = (value: number) =>
    playbackPlan(
      [
        { kind: "draw", count: 1 },
        "place",
        "coin",
        { kind: "hit", damage: 60 },
        "energy",
        "evolve",
        "turn",
      ],
      1,
      () => value,
    );
  const low = plan(0),
    high = plan(1);
  for (const i of [0, 1, 2, 3]) {
    expect(low[i]?.level).toBeCloseTo(gainForDb(-1.2));
    expect(high[i]?.level).toBeCloseTo(gainForDb(1.2));
    expect(low[i]?.rate).toBeCloseTo(2 ** (-50 / 1200));
    expect(high[i]?.rate).toBeCloseTo(2 ** (50 / 1200));
  }
  expect(low.slice(4)).toEqual(high.slice(4));
  expect(low.find((cue) => cue.sound === "evolve")?.delay).toBe(0);
});

test("a live result can arrive as a summary or a final view, never a spectator or replay cue", () => {
  const after = next();
  const summary = { winner: "B", matchId: after.matchId } as const;
  expect(resultSound(after, summary)).toBe("defeat");
  after.observerRole = { role: "player", seat: "B" };
  expect(resultSound(after, summary)).toBe("defeat");
  after.mode = "friend_room";
  expect(resultSound(after, summary)).toBe("victory");
  expect(resultSound(after, { ...summary, matchId: "old" })).toBeNull();
  after.view.result = { winner: "A", reason: "ordinary" };
  expect(resultSound(after, null)).toBe("defeat");
  after.view.result.winner = "draw";
  expect(resultSound(after, null)).toBeNull();
  for (const role of ["spectator", "public_replay"] as const) {
    after.observerRole = { role };
    expect(resultSound(after, summary)).toBeNull();
  }
});

const calls = vi.hoisted(() => ({
  play: vi.fn(),
  finish: vi.fn(),
  pause: vi.fn(),
  close: vi.fn(),
}));
vi.mock("../src/audio/DojoAudio", () => ({
  DojoAudio: class {
    play = calls.play;
    finish = calls.finish;
    pause = calls.pause;
    close = calls.close;
    volume() {}
    resume() {}
    setMusic() {}
    zoom() {}
    preload() {}
    stopEffects() {}
  },
}));

function sessionFixture() {
  const base = useDojoStore.getInitialState();
  const snapshot = (view: BattleViewEnvelope) => buildRemoteSnapshot(view, null, null, null, {});
  const store = createStore<DojoStoreState>(() => ({
    ...base,
    route: "battle",
    account: { ...base.account, loggedIn: true, onboarded: true },
    activeMatch: snapshot(initial),
  }));
  vi.clearAllMocks();
  const subscribe = vi.spyOn(useDojoStore, "subscribe").mockImplementation(store.subscribe);
  const getState = vi.spyOn(useDojoStore, "getState").mockImplementation(store.getState);
  const events = new Map<string, (e: { isTrusted: boolean }) => void>();
  vi.stubGlobal("window", {
    addEventListener: events.set.bind(events),
    removeEventListener: events.delete.bind(events),
    matchMedia: () => ({ matches: false }),
  });
  const doc = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal("document", doc);
  const session = createDojoAudioSession();
  const disconnect = session.connect();
  return {
    gesture: (isTrusted: boolean) => events.get("pointerup")!({ isTrusted }),
    play: () => session.play(["coin"], 1),
    hidden(value: boolean) {
      doc.hidden = value;
      doc.dispatchEvent(new Event("visibilitychange"));
    },
    view: (v: BattleViewEnvelope) => store.setState({ activeMatch: snapshot(v) }),
    end() {
      const v = next();
      v.view.result = { winner: "A", reason: "ordinary" };
      store.setState({ activeMatch: snapshot(v), route: "result" });
    },
    set: store.setState,
    cleanup() {
      disconnect();
      subscribe.mockRestore();
      getState.mockRestore();
      vi.unstubAllGlobals();
    },
  };
}

test("the audio session consumes a live frame once and discards missed and recovered frames", () => {
  const session = sessionFixture();
  try {
    session.gesture(false);
    session.view(next());
    session.gesture(true);
    session.play();
    expect(calls.play).not.toHaveBeenCalled();
    session.view(next());
    session.play();
    session.play();
    expect(calls.play).toHaveBeenCalledTimes(1);
    session.view(next());
    session.hidden(true);
    session.hidden(false);
    session.play();
    expect(calls.pause).toHaveBeenCalledOnce();
    session.set({ realtimeStatus: "reconnecting" });
    session.set({ realtimeStatus: "idle" });
    session.view(next());
    session.play();
    expect(calls.play).toHaveBeenCalledTimes(1);
    session.view(next());
    session.play();
    expect(calls.play).toHaveBeenCalledTimes(2);
    session.end();
    session.end();
    expect(calls.finish).toHaveBeenCalledExactlyOnceWith("victory", 0);
  } finally {
    session.cleanup();
  }
  expect(calls.close).toHaveBeenCalledOnce();
});

test("recovery into a finished match skips both historical board cues and the result phrase", () => {
  const session = sessionFixture();
  try {
    session.gesture(true);
    session.set({ realtimeStatus: "offline" });
    session.set({ realtimeStatus: "idle" });
    session.end();
    session.play();
    expect(calls.play).not.toHaveBeenCalled();
    expect(calls.finish).not.toHaveBeenCalled();
  } finally {
    session.cleanup();
  }
});
