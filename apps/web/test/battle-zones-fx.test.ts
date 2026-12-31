import { expect, test } from "vitest";
import { advance, board, live } from "./battle-fx-fixture";
import { planBattleFx } from "../src/hooks/useBattleEventFx";

test("a stadium leaving for the Lost Zone flies once, and its replacement pulses on activation", () => {
  const before = board();
  before.view.stadium = { print: "old", owner: "B", toolsSuppressed: false };
  const next = advance(before, { type: "cardsLost", seat: "B", prints: ["old"] });
  next.view.players.B.lostZone.push("old");
  next.view.stadium = { print: "new", owner: "A", toolsSuppressed: false };
  const fx = planBattleFx(before, next, "A", {});
  expect(fx.flights).toMatchObject([{ from: "stadium", to: "opp:lost", print: "old" }]);
  expect(fx.pulses).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: "stadium", at: "stadium" }),
      expect.objectContaining({ kind: "lost", at: "opp:lost" }),
    ]),
  );
  const used = advance(next);
  used.view.players.A.stadiumUsed = true;
  expect(planBattleFx(next, used, "A", {}).pulses).toMatchObject([
    { kind: "ability", at: "stadium" },
  ]);
});

test("the public return path differs from a KO and swapping with deck top never shows private faces", () => {
  const before = board();
  const returned = live(before, "B");
  before.view.players.B.bench = [returned];
  const next = advance(
    before,
    { type: "returned", seat: "B", print: returned.print },
    { type: "handDeckTopSwapped", seat: "B" },
  );
  next.view.players.B.bench = [];
  next.view.players.B.handCount++;
  const fx = planBattleFx(before, next, "A", {});
  expect(fx.flights).toMatchObject([
    { kind: "return", from: "opp:1", to: "opp:hand" },
    { kind: "swap", from: "opp:hand", to: "opp:deck" },
    { kind: "swap", from: "opp:deck", to: "opp:hand" },
  ]);
  expect(fx.flights.slice(1).every((f) => !f.print)).toBe(true);
});

test("a discarded copy leaves its host even if another identical attachment remains", () => {
  const before = board();
  const active = live(before);
  before.view.players.A.active = { ...active, attachments: ["same", "same"] };
  const next = advance(before, { type: "cardsDiscarded", seat: "A", prints: ["same"] });
  next.view.players.A.active = { ...active, attachments: ["same"] };
  expect(planBattleFx(before, next, "A", {}).flights).toMatchObject([
    { kind: "discard", from: "self:0", to: "self:discard" },
  ]);
});

test("all seven draws follow a discard and redraw even when the same prints reappear", () => {
  const before = board();
  const prints = Array<string>(6).fill("same");
  for (const player of Object.values(before.view.players)) player.handCount = 7;
  before.view.players.A.hand = ["supporter", ...prints].map((print, i) => ({
    ref: "old" + i,
    print,
  }));
  const after = advance(
    before,
    { type: "trainerUsed", seat: "A", prints: ["supporter"] },
    { type: "cardsDiscarded", seat: "A", prints },
    { type: "trainerUsed", seat: "B", prints: ["supporter"] },
    { type: "cardsDiscarded", seat: "B", prints },
  );
  for (const player of Object.values(after.view.players)) {
    player.deck -= 7;
    player.discard.push(...prints, "supporter");
  }
  after.view.players.A.hand = [...prints, "last"].map((print, i) => ({ ref: "new" + i, print }));
  const draws = planBattleFx(before, after, "A", {}).flights.filter((f) => f.kind === "draw");
  expect(draws).toHaveLength(14);
  expect(draws.slice(0, 7).map((f) => f.print)).toEqual([...prints, "last"]);
  expect(draws.slice(7).every((f) => !f.print)).toBe(true);
});

test("the turn draw reveals only the incoming observer's newly authorized card", () => {
  const before = board();
  const after = advance(before);
  after.observerRole = { role: "player", seat: "B" };
  after.view.current = "B";
  after.view.turn++;
  after.view.players.A.hand = null;
  const player = after.view.players.B;
  player.deck--;
  player.hand = Array.from({ length: player.handCount }, (_, i) => ({
    ref: "ref" + i,
    print: "other",
  }));
  player.hand.push({ ref: "new", print: "drawn" });
  player.handCount++;
  expect(planBattleFx(before, after, "B", {}).flights).toMatchObject([
    { kind: "draw", owner: "self", print: "drawn", to: "self:hand" + (player.handCount - 1) },
  ]);
  after.view.players.B.hand = null;
  after.observerRole = { role: "spectator" };
  expect(planBattleFx(before, after, "A", {}).flights[0]?.print).toBeUndefined();
});

test("Iono bottom-deck redraws animate staggered flights without deckShuffled when out <= 0", () => {
  const before = board();
  before.view.players.A.hand = ["iono", "a1", "a2", "a3", "a4", "a5", "a6"].map((print, i) => ({
    ref: "a-" + i,
    print,
  }));
  before.view.players.A.handCount = 7;
  before.view.players.B.handCount = 7;
  const after = advance(
    before,
    { type: "trainerUsed", seat: "A", prints: ["iono"] },
    { type: "cardsDiscarded", seat: "A", prints: ["iono"] },
  );
  after.view.players.A.deck += 4;
  after.view.players.A.handCount = 2;
  after.view.players.A.hand = [
    { ref: "n-0", print: "new-a" },
    { ref: "n-1", print: "new-b" },
  ];
  after.view.players.A.discard.push("iono");
  after.view.players.B.deck += 5;
  after.view.players.B.handCount = 2;

  const fx = planBattleFx(before, after, "A", {});
  const selfDraws = fx.flights.filter((f) => f.kind === "draw" && f.owner === "self");
  const oppDraws = fx.flights.filter((f) => f.kind === "draw" && f.owner === "opp");
  expect(fx.pulses.filter((p) => p.kind === "shuffle")).toEqual([]);
  expect(selfDraws).toMatchObject([
    { from: "self:deck", to: "self:hand0", print: "new-a", delay: 0 },
    { from: "self:deck", to: "self:hand1", print: "new-b", delay: 50 },
  ]);
  expect(oppDraws).toMatchObject([
    { from: "opp:deck", to: "opp:hand", delay: 0 },
    { from: "opp:deck", to: "opp:hand", delay: 50 },
  ]);
  expect(oppDraws.every((f) => f.print === undefined)).toBe(true);

  // Self Iono 4 -> 4 (out === 0, without deckShuffled)
  const sameBefore = board();
  sameBefore.view.players.A.hand = ["iono", "o1", "o2", "o3", "o4"].map((print, i) => ({
    ref: "s-" + i,
    print,
  }));
  sameBefore.view.players.A.handCount = 5;
  const sameAfter = advance(
    sameBefore,
    { type: "trainerUsed", seat: "A", prints: ["iono"] },
    { type: "cardsDiscarded", seat: "A", prints: ["iono"] },
  );
  sameAfter.view.players.A.handCount = 4;
  sameAfter.view.players.A.hand = ["n1", "n2", "n3", "n4"].map((print, i) => ({
    ref: "sn-" + i,
    print,
  }));
  sameAfter.view.players.A.discard.push("iono");
  const sameDraws = planBattleFx(sameBefore, sameAfter, "A", {}).flights.filter(
    (f) => f.kind === "draw" && f.owner === "self",
  );
  expect(sameDraws.map((f) => f.print)).toEqual(["n1", "n2", "n3", "n4"]);
  expect(sameDraws.map((f) => f.delay)).toEqual([0, 50, 100, 150]);
});

test("Judge and Marnie shuffle-redraws animate when drawing fewer or equal (4 -> 4) cards", () => {
  const before = board();
  before.view.players.A.hand = ["judge", "old-1", "old-2", "old-3", "old-4"].map((print, i) => ({
    ref: "a-" + i,
    print,
  }));
  before.view.players.A.handCount = 5;
  before.view.players.B.handCount = 4;

  // Equal 4 -> 4 (out === 0 for both players)
  const equal = advance(
    before,
    { type: "trainerUsed", seat: "A", prints: ["judge"] },
    { type: "deckShuffled", seat: "A" },
    { type: "deckShuffled", seat: "B" },
    { type: "cardsDiscarded", seat: "A", prints: ["judge"] },
  );
  equal.view.players.A.handCount = 4;
  equal.view.players.A.hand = ["d1", "d2", "d3", "d4"].map((print, i) => ({
    ref: "new-" + i,
    print,
  }));
  equal.view.players.A.discard.push("judge");
  const equalFx = planBattleFx(before, equal, "A", {});
  const selfEqual = equalFx.flights.filter((f) => f.kind === "draw" && f.owner === "self");
  const oppEqual = equalFx.flights.filter((f) => f.kind === "draw" && f.owner === "opp");
  expect(selfEqual.map((f) => f.print)).toEqual(["d1", "d2", "d3", "d4"]);
  expect(selfEqual.map((f) => f.delay)).toEqual([0, 50, 100, 150]);
  expect(oppEqual).toHaveLength(4);
  expect(oppEqual.map((f) => f.delay)).toEqual([0, 50, 100, 150]);
  expect(oppEqual.every((f) => f.print === undefined)).toBe(true);

  // Fewer 6 -> 4 for opp (out === -2)
  const fewerBefore = board();
  fewerBefore.view.players.B.handCount = 6;
  const fewer = advance(
    fewerBefore,
    { type: "trainerUsed", seat: "A", prints: ["marnie"] },
    { type: "deckShuffled", seat: "A" },
    { type: "deckShuffled", seat: "B" },
  );
  fewer.view.players.B.deck += 2;
  fewer.view.players.B.handCount = 4;
  const fewerOpp = planBattleFx(fewerBefore, fewer, "A", {}).flights.filter(
    (f) => f.kind === "draw" && f.owner === "opp",
  );
  expect(fewerOpp).toHaveLength(4);
  expect(fewerOpp.every((f) => f.print === undefined)).toBe(true);
});

test("discard-1-draw-2 and Ultra Ball count every draw on both self duplicate prints and opp", () => {
  const before = board();
  before.view.players.A.hand = ["energy", "k1", "k2", "k3"].map((print, i) => ({
    ref: "a-" + i,
    print,
  }));
  before.view.players.A.handCount = 4;
  before.view.players.B.handCount = 4;

  const refine = advance(
    before,
    { type: "cardsDiscarded", seat: "A", prints: ["energy"] },
    { type: "cardsDiscarded", seat: "B", prints: ["energy"] },
  );
  refine.view.players.A.deck -= 2;
  refine.view.players.A.handCount = 5;
  refine.view.players.A.hand = ["k1", "k2", "k3", "energy", "fresh"].map((print, i) => ({
    ref: "n-" + i,
    print,
  }));
  refine.view.players.A.discard.push("energy");
  refine.view.players.B.deck -= 2;
  refine.view.players.B.handCount = 5;
  refine.view.players.B.discard.push("energy");

  const fx = planBattleFx(before, refine, "A", {});
  expect(fx.flights.filter((f) => f.kind === "draw" && f.owner === "self")).toMatchObject([
    { from: "self:deck", to: "self:hand3", print: "energy" },
    { from: "self:deck", to: "self:hand4", print: "fresh" },
  ]);
  expect(fx.flights.filter((f) => f.kind === "draw" && f.owner === "opp")).toHaveLength(2);
  expect(fx.flights.filter((f) => f.kind === "discard")).toMatchObject([
    { owner: "self", from: "self:hand", to: "self:discard", print: "energy" },
    { owner: "opp", from: "opp:hand", to: "opp:discard", print: "energy" },
  ]);

  // Ultra Ball: discard 2 from hand + search 1 from deck -> 1 draw on both self and opp
  const ballBefore = board();
  ballBefore.view.players.A.hand = ["ultra", "c1", "c2", "keep"].map((print, i) => ({
    ref: "u-" + i,
    print,
  }));
  ballBefore.view.players.A.handCount = 4;
  ballBefore.view.players.B.handCount = 4;
  const ballAfter = advance(
    ballBefore,
    { type: "trainerUsed", seat: "A", prints: ["ultra"] },
    { type: "cardsDiscarded", seat: "A", prints: ["c1", "c2", "ultra"] },
    { type: "deckShuffled", seat: "A" },
    { type: "trainerUsed", seat: "B", prints: ["ultra"] },
    { type: "cardsDiscarded", seat: "B", prints: ["c1", "c2", "ultra"] },
    { type: "deckShuffled", seat: "B" },
  );
  ballAfter.view.players.A.deck -= 1;
  ballAfter.view.players.A.handCount = 2;
  ballAfter.view.players.A.hand = [
    { ref: "u-3", print: "keep" },
    { ref: "u-new", print: "c1" },
  ];
  ballAfter.view.players.A.discard.push("c1", "c2", "ultra");
  ballAfter.view.players.B.deck -= 1;
  ballAfter.view.players.B.handCount = 2;
  ballAfter.view.players.B.discard.push("c1", "c2", "ultra");

  const ballFx = planBattleFx(ballBefore, ballAfter, "A", {});
  expect(ballFx.flights.filter((f) => f.kind === "draw" && f.owner === "self")).toMatchObject([
    { from: "self:deck", to: "self:hand1", print: "c1" },
  ]);
  expect(ballFx.flights.filter((f) => f.kind === "draw" && f.owner === "opp")).toHaveLength(1);
});

test("deck mill, discard-to-deck recovery, and deck-to-bench search never invent draws", () => {
  const before = board();
  // Great Tusk mills 5 from opp deck to discard
  const milled = ["m1", "m2", "m3", "m4", "m5"];
  const mill = advance(before, { type: "cardsDiscarded", seat: "B", prints: milled });
  mill.view.players.B.deck -= 5;
  mill.view.players.B.discard.push(...milled);
  const millFx = planBattleFx(before, mill, "A", {});
  expect(millFx.flights.filter((f) => f.kind === "draw")).toEqual([]);
  expect(millFx.flights.filter((f) => f.kind === "discard")).toHaveLength(5);
  expect(millFx.flights.every((f) => f.from === "opp:deck" && f.to === "opp:discard")).toBe(true);

  // Self mill 5 produces 0 draws even when a milled print also exists in self hand
  const selfMillBefore = board();
  selfMillBefore.view.players.A.hand = ["m1", "keep1", "keep2"].map((print, i) => ({
    ref: "sm-" + i,
    print,
  }));
  selfMillBefore.view.players.A.handCount = 3;
  const selfMill = advance(selfMillBefore, { type: "cardsDiscarded", seat: "A", prints: milled });
  selfMill.view.players.A.deck -= 5;
  selfMill.view.players.A.discard.push(...milled);
  const selfMillFx = planBattleFx(selfMillBefore, selfMill, "A", {});
  expect(selfMillFx.flights.filter((f) => f.kind === "draw")).toEqual([]);
  expect(selfMillFx.flights.filter((f) => f.kind === "discard")).toHaveLength(5);
  expect(selfMillFx.flights.every((f) => f.from === "self:deck" && f.to === "self:discard")).toBe(
    true,
  );

  // Super Rod recovers 3 from discard to deck and shuffles
  const rodBefore = board();
  rodBefore.view.players.A.discard = ["r1", "r2", "r3"];
  rodBefore.view.players.A.hand = ["rod", "h1", "h2"].map((print, i) => ({
    ref: "r-" + i,
    print,
  }));
  rodBefore.view.players.A.handCount = 3;
  const rodAfter = advance(
    rodBefore,
    { type: "trainerUsed", seat: "A", prints: ["rod"] },
    { type: "deckShuffled", seat: "A" },
    { type: "cardsDiscarded", seat: "A", prints: ["rod"] },
  );
  rodAfter.view.players.A.discard = ["rod"];
  rodAfter.view.players.A.deck += 3;
  rodAfter.view.players.A.handCount = 2;
  rodAfter.view.players.A.hand = ["h1", "h2"].map((print, i) => ({ ref: "r2-" + i, print }));
  expect(
    planBattleFx(rodBefore, rodAfter, "A", {}).flights.filter((f) => f.kind === "draw"),
  ).toEqual([]);

  // Nest Ball searches 1 basic from deck directly to bench
  const nestBefore = board();
  nestBefore.view.players.A.hand = ["nest", "h1"].map((print, i) => ({ ref: "n-" + i, print }));
  nestBefore.view.players.A.handCount = 2;
  const nestAfter = advance(
    nestBefore,
    { type: "trainerUsed", seat: "A", prints: ["nest"] },
    { type: "deckShuffled", seat: "A" },
    { type: "cardsDiscarded", seat: "A", prints: ["nest"] },
  );
  nestAfter.view.players.A.deck -= 1;
  nestAfter.view.players.A.handCount = 1;
  nestAfter.view.players.A.hand = [{ ref: "n-1", print: "h1" }];
  nestAfter.view.players.A.bench.push(live(nestBefore, "A"));
  nestAfter.view.players.A.discard.push("nest");
  expect(
    planBattleFx(nestBefore, nestAfter, "A", {}).flights.filter((f) => f.kind === "draw"),
  ).toEqual([]);
});

test("a trainer going straight to the Lost Zone flies once to self:lost and pulses the Lost Zone", () => {
  const before = board();
  const after = advance(
    before,
    { type: "trainerUsed", seat: "A", prints: ["lost-trainer"] },
    { type: "cardsLost", seat: "A", prints: ["lost-trainer"] },
  );
  after.view.players.A.handCount -= 1;
  after.view.players.A.lostZone.push("lost-trainer");

  const fx = planBattleFx(before, after, "A", {});
  expect(fx.flights).toEqual([
    {
      kind: "trainer",
      owner: "self",
      from: "self:hand",
      to: "self:lost",
      print: "lost-trainer",
    },
  ]);
  expect(fx.pulses).toContainEqual({ kind: "lost", at: "self:lost", delay: 300 });

  // Also works when lostZone grows without a separate cardsLost event
  const zoneOnly = advance(before, { type: "trainerUsed", seat: "A", prints: ["lost-trainer"] });
  zoneOnly.view.players.A.handCount -= 1;
  zoneOnly.view.players.A.lostZone.push("lost-trainer");
  const zoneOnlyFx = planBattleFx(before, zoneOnly, "A", {});
  expect(zoneOnlyFx.flights).toEqual([
    {
      kind: "trainer",
      owner: "self",
      from: "self:hand",
      to: "self:lost",
      print: "lost-trainer",
    },
  ]);
  expect(zoneOnlyFx.pulses).toContainEqual({ kind: "lost", at: "self:lost", delay: 300 });

  // Staged trainer still flies to center without triggering the Lost Zone pulse yet
  const staged = advance(before, { type: "trainerUsed", seat: "A", prints: ["lost-trainer"] });
  staged.view.players.A.handCount -= 1;
  staged.view.staging = [{ seat: "A", print: "lost-trainer" }];
  const stagedFx = planBattleFx(before, staged, "A", {});
  expect(stagedFx.flights).toEqual([
    {
      kind: "trainer",
      owner: "self",
      from: "self:hand",
      to: "center",
      print: "lost-trainer",
    },
  ]);
  expect(stagedFx.pulses.filter((p) => p.kind === "lost")).toEqual([]);
});

test("self returned cards and deck-top swaps land on concrete non-overlapping hand slots", () => {
  const before = board();
  const mon = live(before, "A");
  mon.print = "mon-a";
  mon.forms = [["mon-a"]];
  mon.attachments = ["energy-a"];
  before.view.players.A.bench = [mon];
  before.view.players.A.hand = [{ ref: "h0", print: "keep" }];
  before.view.players.A.handCount = 1;

  const after = advance(
    before,
    { type: "returned", seat: "A", print: "mon-a" },
    { type: "returned", seat: "A", print: "energy-a" },
  );
  after.view.players.A.bench = [];
  after.view.players.A.deck -= 1;
  after.view.players.A.handCount = 4;
  after.view.players.A.hand = [
    { ref: "h0", print: "keep" },
    { ref: "h1", print: "drawn" },
    { ref: "h2", print: "mon-a" },
    { ref: "h3", print: "energy-a" },
  ];

  const fx = planBattleFx(before, after, "A", {});
  expect(fx.flights.filter((f) => f.kind === "draw")).toMatchObject([
    { owner: "self", from: "self:deck", to: "self:hand1", print: "drawn" },
  ]);
  expect(fx.flights.filter((f) => f.kind === "return")).toMatchObject([
    { owner: "self", from: "self:1", to: "self:hand2", print: "mon-a" },
    { owner: "self", from: "self:1", to: "self:hand3", print: "energy-a", delay: 45 },
  ]);

  const swapBefore = board();
  swapBefore.view.players.A.hand = [
    { ref: "s0", print: "keep" },
    { ref: "s1", print: "old-top" },
  ];
  swapBefore.view.players.A.handCount = 2;
  const swapAfter = advance(swapBefore, { type: "handDeckTopSwapped", seat: "A" });
  swapAfter.view.players.A.hand = [
    { ref: "s0", print: "keep" },
    { ref: "s2", print: "new-top" },
  ];
  swapAfter.view.players.A.handCount = 2;
  const swapFx = planBattleFx(swapBefore, swapAfter, "A", {});
  expect(swapFx.flights).toMatchObject([
    { kind: "swap", owner: "self", from: "self:hand", to: "self:deck" },
    { kind: "swap", owner: "self", from: "self:deck", to: "self:hand1", delay: 90 },
  ]);
  expect(swapFx.flights[1]?.print).toBeUndefined();
});
