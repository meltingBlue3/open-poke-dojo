import { expect, test } from "vitest";
import { advance, attack, board, live } from "./battle-fx-fixture";
import { planBattleFx } from "../src/hooks/useBattleEventFx";
import { battleSpeed } from "../src/hooks/battle/fx/timing";
import { closingLabel, openingFlights } from "../src/hooks/battle/fx/lifecycle";

test("a declaration only charges while a choice is pending, then hits the resolved bench target", () => {
  const before = board();
  before.view.players.B.bench = [before.view.players.B.active!];
  const pending = advance(before, attack);
  pending.view.window = "A4";
  pending.prompt = pending.view.prompt = {
    seat: "A",
    kind: "select_target",
    generation: 1,
    max: 1,
    options: ["B:bench:0"],
    targetSeat: "B",
  };
  const charge = planBattleFx(before, pending, "A", {});
  expect(charge.attack).toMatchObject({ owner: "self", kind: "charge" });
  expect(charge.floats).toEqual({});
  const after = advance(pending, { type: "damage", seat: "B", target: "bench", bench: 0, D6: 40 });
  after.view.window = "M";
  after.prompt = after.view.prompt = null;
  after.view.current = "B";
  after.view.turn++;
  const impact = planBattleFx(pending, after, "A", {});
  expect(impact.attack).toMatchObject({ owner: "self", kind: "lunge" });
  expect(Object.keys(impact.floats)).toEqual(["opp:1"]);
  expect(impact.floats["opp:1"]).toMatchObject({ text: "-40", delay: 140 });
});

test("no impact for an effect, a failed coin, a prevented hit, or a stale declaration", () => {
  const before = board();
  const effect = advance(before, attack, { type: "damage", seat: "B", target: "active", D6: 0 });
  expect(planBattleFx(before, effect, "A", {}).attack?.kind).toBe("cast");
  const miss = advance(before, attack, { type: "coinFlipped", seat: "A", flips: [false] });
  expect(planBattleFx(before, miss, "A", {}).attack?.kind).not.toBe("lunge");
  expect(planBattleFx(miss, advance(miss), "A", {}).attack).toBeNull();
  const blocked = advance(before, attack, { type: "effectBlocked", seat: "B", count: 3 });
  const fx = planBattleFx(before, blocked, "A", {});
  expect(fx.floats).toEqual({});
  expect(fx.attack).toBeNull();
  expect(fx.pulses).toContainEqual({ kind: "block", at: "opp:0" });
});

test("opponent multi-target hits are simultaneous and recoil never targets the other side", () => {
  const before = board();
  before.view.players.A.bench = [before.view.players.A.active!, before.view.players.A.active!];
  const after = advance(
    before,
    { ...attack, seat: "B" },
    { type: "damage", seat: "A", target: "active", D6: 70 },
    { type: "damage", seat: "A", target: "bench", bench: 1, D6: 20 },
    { type: "damage", seat: "B", target: "active", D6: 10 },
  );
  const fx = planBattleFx(before, after, "A", {});
  expect(fx.attack).toMatchObject({ kind: "lunge", owner: "opp" });
  expect(fx.floats).toMatchObject({
    "self:0": { text: "-70", delay: 140 },
    "self:2": { text: "-20", delay: 140 },
    "opp:0": { text: "-10", delay: 140 },
  });
  expect(fx.floats["self:1"]).toBeUndefined();
  const self = advance(before, attack, { type: "damage", seat: "A", target: "active", D6: 30 });
  const recoil = planBattleFx(before, self, "A", {});
  expect(recoil.attack).toBeNull();
  expect(Object.keys(recoil.floats)).toEqual(["self:0"]);
});

test("a solo auto-switch compares public event cursors and a seat toggle alone replays nothing", () => {
  const before = board();
  before.recentEvents.push({ type: "cardsInspected", seat: "A", prints: ["hidden"] });
  const after = advance(before, attack, { type: "damage", seat: "B", target: "active", D6: 20 });
  after.observerRole = { role: "player", seat: "B" };
  after.recentEvents = after.recentEvents.filter((e) => e.type !== "cardsInspected");
  const impact = planBattleFx(before, after, "B", {});
  expect(impact.attack).toMatchObject({ kind: "lunge", owner: "opp" });
  expect(impact.floats["self:0"]?.text).toBe("-20");
  const toggle = advance(after, { type: "cardsInspected", seat: "A", prints: ["hidden"] });
  toggle.observerRole = { role: "player", seat: "A" };
  const repeat = planBattleFx(after, toggle, "A", {});
  expect(repeat.attack).toBeNull();
  expect(repeat.floats).toEqual({});
  expect(JSON.stringify(repeat)).not.toContain("hidden");
});

test("the public forms, energy cards, tools and ability names animate on the host only", () => {
  const before = board();
  const added = advance(before);
  added.view.players.A.bench.push(live(before));
  expect(planBattleFx(before, added, "A", {}).pulses).toContainEqual({
    kind: "enter",
    at: "self:1",
  });
  const evolved = advance(added);
  const entity = live(added);
  entity.forms.push(["evolution"]);
  entity.print = "evolution";
  entity.maxHp += 60;
  entity.hp += 60;
  entity.usedAbilityNames = ["准备"];
  entity.attachments.push("energy", "energy", "tool");
  entity.roles.push("basic_energy", "basic_energy", "pokemon_tool");
  entity.energyUnits.push([5], [5]);
  entity.attachmentEnergyUnits.push(1, 1, 0);
  evolved.view.players.A.bench = [entity];
  const changes = planBattleFx(added, evolved, "A", {});
  expect(changes.pulses).toEqual(
    expect.arrayContaining([
      { kind: "evolve", at: "self:1" },
      { kind: "ability", at: "self:1", text: "准备" },
    ]),
  );
  expect(changes.floats).toEqual({});
  expect(changes.flights.filter((f) => f.kind === "energy")).toMatchObject([
    { code: 5, to: "self:1" },
    { code: 5, to: "self:1" },
  ]);
  expect(changes.flights).toContainEqual(
    expect.objectContaining({ kind: "tool", print: "tool", to: "self:1" }),
  );
});

test("a switch preserves damage and a bench KO never shakes the card sliding into its slot", () => {
  const before = board();
  const reserve = live(before, "B");
  reserve.print = "reserve";
  reserve.forms = [["reserve"]];
  reserve.hp -= 20;
  const spare = { ...reserve, print: "spare", forms: [["spare"]] };
  before.view.players.B.bench = [reserve, spare];
  const switched = advance(before, { type: "switched", seat: "B" });
  const p = switched.view.players.B;
  [p.active, p.bench[0]] = [p.bench[0]!, p.active!];
  const swap = planBattleFx(before, switched, "A", {});
  expect(swap.moves).toEqual([
    { from: "opp:1", to: "opp:0" },
    { from: "opp:0", to: "opp:1" },
  ]);
  expect(swap.floats).toEqual({});

  const ko = advance(
    before,
    attack,
    { type: "damage", seat: "B", target: "bench", bench: 0, D6: 160 },
    { type: "cardsDiscarded", seat: "B", prints: ["reserve"] },
  );
  ko.view.players.B.bench.shift();
  ko.view.players.B.discard.push("reserve");
  const fx = planBattleFx(before, ko, "A", {});
  expect(fx.floats).toEqual({});
  expect(fx.flights).toMatchObject([
    {
      kind: "knockout",
      print: "reserve",
      from: "opp:1",
      to: "opp:discard",
      impact: { text: "-160", delay: 140 },
    },
  ]);
});

test("shuffles coalesce per seat, draws stagger, and rotated hand references are not new cards", () => {
  const before = board();
  const after = advance(
    before,
    { type: "deckShuffled", seat: "A" },
    { type: "deckShuffled", seat: "A" },
    { type: "deckShuffled", seat: "B" },
  );
  for (const p of Object.values(after.view.players)) {
    p.handCount += 7;
    p.deck -= 7;
    p.hand?.forEach((card) => {
      card.ref += "-rotated";
    });
    for (let i = 0; i < 7; i++) p.hand?.push({ print: "drawn", ref: "new-" + i });
  }
  const fx = planBattleFx(before, after, "A", {});
  expect(fx.pulses.filter((p) => p.kind === "shuffle").map((p) => p.at)).toEqual([
    "self:deck",
    "opp:deck",
  ]);
  expect(fx.flights).toHaveLength(14);
  expect(fx.flights.slice(0, 7).map((f) => f.delay)).toEqual([0, 50, 100, 150, 200, 250, 300]);
  expect(fx.flights.filter((f) => f.owner === "opp").every((f) => !f.print)).toBe(true);
  expect(
    planBattleFx(after, advance(after, { type: "deckShuffled", seat: "A" }), "A", {}).flights,
  ).toEqual([]);
});

test("a prize is only turned face up for a viewer who can see the incoming card", () => {
  const before = board();
  const after = advance(before);
  for (const p of Object.values(after.view.players)) {
    p.prizes[2] = false;
    p.handCount++;
    p.hand?.push({ print: "awarded", ref: "award" });
  }
  const fx = planBattleFx(before, after, "A", {});
  expect(fx.flights).toMatchObject([
    { kind: "prize", from: "self:prize2", print: "awarded" },
    { kind: "prize", from: "opp:prize2" },
  ]);
  expect(fx.flights[1]?.print).toBeUndefined();
  const publicReveal = advance(before);
  publicReveal.view.players.B.faceUpPrizes[1] = "visible";
  expect(planBattleFx(before, publicReveal, "A", {}).flights).toMatchObject([
    { kind: "reveal", from: "opp:prize1", print: "visible" },
  ]);
});

test("a revealed prize stays on the board even when the picker was on another seat", () => {
  const before = board();
  const after = advance(before);
  after.observerRole = { role: "player", seat: "B" };
  after.view.players.A.faceUpPrizes[0] = "visible";
  const fx = planBattleFx(before, after, "B", {});
  expect(fx.flights).toMatchObject([
    { kind: "reveal", from: "opp:prize0", to: "opp:prize0", print: "visible" },
  ]);
  expect(fx.flights[0]?.previous).toBeFalsy();
});

test("counter transfers follow the healing source, while confusion only hits its own card", () => {
  const before = board();
  const source = live(before);
  source.hp -= 20;
  before.view.players.A.bench = [source];
  const after = advance(before, { type: "damageCountersMoved", seat: "B", count: 2 });
  after.view.players.A.bench = [live(before)];
  const damaged = live(before, "B");
  damaged.hp -= 20;
  after.view.players.B.active = damaged;
  const move = planBattleFx(before, after, "A", {});
  expect(move.flights).toMatchObject([{ kind: "counter", from: "self:1", to: "opp:0" }]);
  expect(move.floats["opp:0"]).toMatchObject({ text: "-20", delay: 340, shake: false });
  expect(move.floats["self:1"]).toMatchObject({ text: "+20", heal: true });
  const confused = live(before);
  confused.statuses.push("confusion");
  before.view.players.A.active = confused;
  const self = advance(before, { type: "damageCountersPlaced", seat: "A", count: 3 });
  self.view.players.A.active = { ...confused, hp: confused.hp - 30 };
  const fx = planBattleFx(before, self, "A", {});
  expect(fx.floats["self:0"]).toMatchObject({ text: "-30" });
  expect(fx.flights).toEqual([]);
  expect(fx.attack).toBeNull();
});

test("a shield follows a selected bench slot and a prompt suppresses the turn sweep", () => {
  const before = board();
  before.view.players.B.bench = [live(before, "B")];
  before.view.window = "A5";
  before.prompt = before.view.prompt = {
    kind: "select_target",
    seat: "A",
    generation: 1,
    targetSeat: "B",
    options: ["B:active:0", "B:bench:0"],
    max: 1,
  };
  const after = advance(before, { type: "effectBlocked", seat: "B", count: 1 });
  after.view.turn++;
  after.view.current = "B";
  const result = planBattleFx(
    before,
    after,
    "A",
    {},
    { kind: "select_target", target: "B:bench:0" },
  );
  expect(result.pulses).toContainEqual({ kind: "block", at: "opp:1" });
  expect(result.turn).toBe(false);
  after.prompt = after.view.prompt = null;
  expect(planBattleFx(before, after, "A", {}).turn).toBe(true);
});

test("a live opening only flips public field cards and a finish needs the last prize or deck out", () => {
  const { view } = board();
  view.turn = 1;
  view.players.B.bench = [view.players.B.active!];
  expect(openingFlights(view, "B").map(({ from, to }) => [from, to])).toEqual([
    ["opp:0", "opp:0"],
    ["self:0", "self:0"],
    ["self:1", "self:1"],
  ]);
  view.turn = 2;
  expect(openingFlights(view, "A")).toEqual([]);
  expect(closingLabel(view)).toBeNull();
  view.result = { winner: "A", reason: "ordinary" };
  expect(closingLabel(view)).toBeNull();
  view.players.A.prizes.fill(false);
  expect(closingLabel(view)).toContain("奖赏卡");
  view.result.reason = "deck_out";
  expect(closingLabel(view)).toContain("牌库");
  expect(battleSpeed("standard")).toBe(1);
  expect(battleSpeed("fast")).toBe(0.45);
});
