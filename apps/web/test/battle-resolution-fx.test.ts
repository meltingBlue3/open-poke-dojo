import { expect, test } from "vitest";
import { advance, attack, board, live } from "./battle-fx-fixture";
import { planBattleFx } from "../src/hooks/useBattleEventFx";
import { CONTACT_MS } from "../src/hooks/battle/fx/combat";
import { closingLabel } from "../src/hooks/battle/fx/lifecycle";
import { movementFrames, type Box } from "../src/components/battle/fx/geometry";

test.each([1, 390 / 800, 375 / 800])(
  "exchange paths separate at the midpoint and land on both slots at zoom %f",
  (zoom) => {
    const active = { x: 480 * zoom, y: 440 * zoom, width: 104 * zoom, height: 145 * zoom };
    const bench = { x: 284 * zoom, y: 586 * zoom, width: 82 * zoom, height: 115 * zoom };
    const travel = (from: Box, to: Box) => {
      const frames = movementFrames(from, to, zoom, true);
      expect(frames.length).toBeGreaterThan(2);
      const centers = frames.map(({ translate, scale }) => {
        const [dx, dy] = translate.split(" ").map(parseFloat);
        return { x: to.x + dx! * zoom, y: to.y + dy! * zoom, width: to.width * Number(scale) };
      });
      const start = centers[0]!;
      expect(start.x).toBeCloseTo(from.x);
      expect(start.y).toBeCloseTo(from.y);
      expect(start.width).toBeCloseTo(from.width);
      expect(centers.at(-1)).toMatchObject({ x: to.x, y: to.y, width: to.width });
      return centers[Math.floor(centers.length / 2)]!;
    };
    const a = travel(active, bench);
    const b = travel(bench, active);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan((a.width + b.width) / 2);
    expect(a.x + b.x).toBeCloseTo(active.x + bench.x);
    expect(a.y + b.y).toBeCloseTo(active.y + bench.y);
    expect(movementFrames(bench, active, zoom, false)).toHaveLength(2);
  },
);

test("a lethal spread hit follows its own copy when an identical survivor slides left", () => {
  const before = board();
  const reserve = live(before, "B");
  before.view.players.B.bench = [reserve, reserve, reserve];
  const ko = advance(
    before,
    attack,
    { type: "damage", seat: "B", target: "bench", bench: 0, D6: reserve.hp },
    { type: "damage", seat: "B", target: "bench", bench: 1, D6: 10 },
    { type: "damage", seat: "B", target: "bench", bench: 2, D6: 20 },
    { type: "cardsDiscarded", seat: "B", prints: [reserve.print] },
  );
  ko.view.players.B.bench = [
    { ...reserve, hp: reserve.hp - 10 },
    { ...reserve, hp: reserve.hp - 20 },
  ];
  ko.view.players.B.discard.push(reserve.print);
  const fx = planBattleFx(before, ko, "A", {});
  expect(fx.flights).toMatchObject([
    { kind: "knockout", from: "opp:1", impact: { text: "-" + reserve.hp, delay: 140 } },
  ]);
  expect(fx.floats["opp:1"]).toMatchObject({ text: "-10", delay: 140 });
  expect(fx.floats["opp:2"]).toMatchObject({ text: "-20", delay: 140 });
  expect(fx.floats["opp:3"]).toBeUndefined();
  expect(fx.floats["opp:0"]).toBeUndefined();
});

test("damage before switching stays on the outgoing card and damage after switching hits the new active", () => {
  const before = board();
  const active = live(before, "B");
  const bench = { ...active, print: "switch", forms: [["switch"]] };
  before.view.players.B.bench = [bench];
  const hit = { type: "damage", seat: "B", target: "active", D6: 10 } as const;
  const swap = { type: "switched", seat: "B" } as const;
  for (const first of [true, false]) {
    const next = advance(before, attack, ...(first ? [swap, hit] : [hit, swap]));
    next.view.players.B.active = { ...bench, hp: bench.hp - (first ? 10 : 0) };
    next.view.players.B.bench = [{ ...active, hp: active.hp - (first ? 0 : 10) }];
    const fx = planBattleFx(before, next, "A", {});
    expect(Object.keys(fx.floats)).toEqual([first ? "opp:0" : "opp:1"]);
    expect(Object.values(fx.floats)[0]).toMatchObject({ text: "-10", delay: 140 });
  }
});

test("an accepted retreat disambiguates identical cards while a menu click alone never moves them", () => {
  const before = board();
  before.view.players.A.bench = [live(before), live(before)];
  const next = advance(before);
  const choice = { kind: "retreat", bench: 1, discard: [] } as const;
  expect(planBattleFx(before, next, "A", {}, { ...choice, discard: [] }).moves).toEqual([]);
  next.view.players.A.retreated = true;
  expect(planBattleFx(before, next, "A", {}, { ...choice, discard: [] }).moves).toEqual([
    { from: "self:2", to: "self:0" },
    { from: "self:0", to: "self:2" },
  ]);
});

test("the selected bench anchor follows a blocked or successful switch across seat changes", () => {
  const before = board();
  before.view.players.B.bench = [live(before, "B"), live(before, "B")];
  before.prompt = before.view.prompt = {
    kind: "select_target",
    seat: "A",
    generation: 1,
    targetSeat: "B",
    options: ["B:bench:0", "B:bench:1"],
    max: 1,
  };
  const command = { kind: "select_target", target: "B:bench:1" } as const;
  for (const blocked of [true, false]) {
    const after = advance(
      before,
      blocked ? { type: "effectBlocked", seat: "B", count: 1 } : { type: "switched", seat: "B" },
    );
    after.observerRole = { role: "player", seat: "B" };
    after.prompt = after.view.prompt = null;
    after.view.players.A.hand = null;
    const fx = planBattleFx(before, after, "B", {}, command);
    if (blocked) {
      expect(fx.pulses).toContainEqual({ kind: "block", at: "self:2" });
      expect(fx.moves).toEqual([]);
    } else
      expect(fx.moves).toEqual([
        { from: "self:2", to: "self:0" },
        { from: "self:0", to: "self:2" },
      ]);
  }
});

test("a rescued bench copy slides into the vacant active slot when the other seat takes over", () => {
  const before = board();
  const mon = live(before);
  before.view.players.A.bench = [mon, mon];
  before.view.players.A.active = null;
  const after = advance(before);
  after.view.players.A.bench = [mon];
  after.view.players.A.active = mon;
  after.observerRole = { role: "player", seat: "B" };
  const fx = planBattleFx(before, after, "B", {}, { kind: "promote", bench: 0 });
  expect(fx.moves).toEqual([
    { from: "opp:1", to: "opp:0" },
    { from: "opp:2", to: "opp:1" },
  ]);
});

test("auto-switch keeps public confusion damage but never flies the former seat's private hand", () => {
  const before = board();
  const active = live(before);
  active.statuses.push("confusion");
  before.view.players.A.active = active;
  const after = advance(
    before,
    { type: "coinFlipped", seat: "A", flips: [false] },
    { type: "damageCountersPlaced", seat: "A", count: 3 },
  );
  after.view.players.A.active = { ...active, hp: active.hp - 30 };
  after.view.players.A.hand = null;
  after.view.current = "B";
  after.view.turn++;
  after.observerRole = { role: "player", seat: "B" };
  const fx = planBattleFx(before, after, "B", {});
  expect(fx.floats["opp:0"]).toMatchObject({ text: "-30" });
  expect(fx.flights).toEqual([]);
  expect(fx.attack).toBeNull();
});

test("counter damage to a departing Pokémon follows every visible source and lands before the KO", () => {
  const before = board();
  const first = live(before);
  const second = live(before);
  const target = live(before, "B");
  before.view.players.A.active = { ...first, hp: first.hp - 10 };
  before.view.players.A.bench = [{ ...second, hp: second.hp - 20 }];
  before.view.players.B.active = { ...target, hp: 30 };
  const next = advance(
    before,
    { type: "damageCountersMoved", seat: "B", count: 1 },
    { type: "damageCountersMoved", seat: "B", count: 2 },
    { type: "cardsDiscarded", seat: "B", prints: [target.print] },
  );
  next.view.players.A.active = first;
  next.view.players.A.bench = [second];
  next.view.players.B.active = null;
  next.view.players.B.discard.push(target.print);
  const fx = planBattleFx(before, next, "A", {});
  expect(fx.attack).toBeNull();
  expect(fx.flights.filter((f) => f.kind === "counter")).toMatchObject([
    { from: "self:0", to: "opp:0" },
    { from: "self:1", to: "opp:0" },
  ]);
  expect(fx.flights.find((f) => f.kind === "knockout")).toMatchObject({
    from: "opp:0",
    impact: { text: "-30", shake: false, delay: 340 },
  });
});

test("a public mill leaves the deck, while payment comes from hand and a staged trainer leaves center", () => {
  const before = board();
  const mill = advance(before, { type: "cardsDiscarded", seat: "B", prints: ["one", "two"] });
  mill.view.players.B.deck -= 2;
  mill.view.players.B.discard.push("one", "two");
  expect(planBattleFx(before, mill, "A", {}).flights).toMatchObject([
    { kind: "discard", from: "opp:deck", to: "opp:discard", print: "one" },
    { kind: "discard", from: "opp:deck", to: "opp:discard", print: "two" },
  ]);
  const payment = advance(
    mill,
    { type: "trainerUsed", seat: "A", prints: ["trainer"] },
    { type: "cardsDiscarded", seat: "A", prints: ["cost"] },
  );
  payment.view.staging = [{ seat: "A", print: "trainer" }];
  payment.view.players.A.handCount -= 2;
  payment.view.players.A.discard.push("cost");
  expect(planBattleFx(mill, payment, "A", {}).flights).toMatchObject([
    { kind: "trainer", from: "self:hand", to: "center" },
    { kind: "discard", from: "self:hand", to: "self:discard" },
  ]);
  const dispose = advance(payment, { type: "cardsDiscarded", seat: "A", prints: ["trainer"] });
  dispose.view.staging = [];
  dispose.view.players.A.discard.push("trainer");
  expect(planBattleFx(payment, dispose, "A", {}).flights).toMatchObject([
    { kind: "discard", from: "center", to: "self:discard" },
  ]);
});

test("a same-depth form change on a stationary card flashes once and preserves its counters", () => {
  const before = board();
  const entity = live(before);
  before.view.players.A.active = {
    ...entity,
    forms: [["base"], ["old"]],
    print: "old",
    hp: entity.hp - 20,
  };
  const after = advance(before);
  after.view.players.A.active = {
    ...entity,
    forms: [["base"], ["new"]],
    print: "new",
    maxHp: entity.maxHp + 30,
    hp: entity.hp + 10,
  };
  const fx = planBattleFx(before, after, "A", {});
  expect(fx.pulses).toEqual([{ kind: "evolve", at: "self:0" }]);
  expect(fx.floats).toEqual({});
  expect(fx.flights).toEqual([]);
});

test("a role changing its energy output highlights the pips without inventing a hand payment", () => {
  const before = board();
  const card = live(before);
  card.attachments = ["special"];
  card.roles = ["special_energy"];
  card.attachmentEnergyUnits = [1];
  card.energyUnits = [[1]];
  before.view.players.B.active = card;
  const after = advance(before);
  after.view.players.B.active = { ...card, attachmentEnergyUnits: [2], energyUnits: [[1], [1]] };
  const fx = planBattleFx(before, after, "A", {});
  expect(fx.pulses).toMatchObject([{ kind: "energy", at: "opp:0" }]);
  expect(fx.flights).toEqual([]);
});

test.each(["sleep", "paralysis", "confusion", "poison", "burn"] as const)(
  "new %s and opponent ability pulse only on first appearance",
  (status) => {
    const before = board();
    const applied = advance(before);
    applied.view.players.B.active = {
      ...live(before, "B"),
      statuses: [status],
      usedAbilityNames: ["一次"],
    };
    const fx = planBattleFx(before, applied, "A", {});
    expect(fx.pulses).toEqual([
      { kind: "ability", at: "opp:0", text: "一次" },
      { kind: "status", at: "opp:0" },
    ]);
    expect(planBattleFx(applied, advance(applied), "A", {}).pulses).toEqual([]);
  },
);

test.each(["poison", "burn"] as const)(
  "%s between turns pulses locally with no counter flight from the other player",
  (status) => {
    const before = board();
    const target = live(before, "B");
    target.statuses = [status];
    before.view.players.B.active = target;
    const after = advance(before, { type: "damageCountersPlaced", seat: "B", count: 2 });
    after.view.players.B.active = { ...target, hp: target.hp - 20 };
    after.view.turn++;
    after.view.current = "B";
    const fx = planBattleFx(before, after, "A", {});
    expect(fx.attack).toBeNull();
    expect(fx.pulses).toEqual([{ kind: "status", at: "opp:0" }]);
    expect(fx.flights).toEqual([]);
    expect(fx.floats["opp:0"]).toMatchObject({ text: "-20", shake: false });
  },
);

test("recoil damage waits for contact on a lunge while pure self-damage stays immediate", () => {
  const before = board();
  const attacker = live(before, "A");
  const defender = live(before, "B");
  const recoilHit = advance(
    before,
    attack,
    { type: "damage", seat: "B", target: "active", D6: 120 },
    { type: "damage", seat: "A", target: "active", D6: 30 },
  );
  recoilHit.view.players.B.active = { ...defender, hp: defender.hp - 120 };
  recoilHit.view.players.A.active = { ...attacker, hp: attacker.hp - 30 };
  const fx = planBattleFx(before, recoilHit, "A", {});
  expect(fx.attack).toMatchObject({ owner: "self", kind: "lunge" });
  expect(fx.floats["opp:0"]).toMatchObject({ text: "-120", delay: CONTACT_MS });
  expect(fx.floats["self:0"]).toMatchObject({ text: "-30", delay: CONTACT_MS });

  const lethalRecoil = advance(
    before,
    attack,
    { type: "damage", seat: "B", target: "active", D6: 80 },
    { type: "damage", seat: "A", target: "active", D6: attacker.hp },
    { type: "cardsDiscarded", seat: "A", prints: [attacker.print] },
  );
  lethalRecoil.view.players.B.active = { ...defender, hp: defender.hp - 80 };
  lethalRecoil.view.players.A.active = null;
  lethalRecoil.view.players.A.discard.push(attacker.print);
  const koFx = planBattleFx(before, lethalRecoil, "A", {});
  expect(koFx.attack).toMatchObject({ owner: "self", kind: "lunge" });
  expect(koFx.flights).toContainEqual(
    expect.objectContaining({
      kind: "knockout",
      owner: "self",
      from: "self:0",
      impact: expect.objectContaining({ text: `-${attacker.hp}`, delay: CONTACT_MS }),
    }),
  );
  expect(Object.keys(koFx.floats)).toEqual(["opp:0"]);

  const selfOnly = advance(before, attack, { type: "damage", seat: "A", target: "active", D6: 30 });
  selfOnly.view.players.A.active = { ...attacker, hp: attacker.hp - 30 };
  const selfFx = planBattleFx(before, selfOnly, "A", {});
  expect(selfFx.attack).toBeNull();
  expect(selfFx.floats["self:0"]).toMatchObject({ text: "-30" });
  expect(selfFx.floats["self:0"]?.delay).toBeUndefined();
});

test("closingLabel reports bench wipeout on ordinary finish and stays null on concede", () => {
  const { view } = board();
  view.result = { winner: "A", reason: "ordinary" };
  expect(closingLabel(view)).toBeNull();
  view.players.B.active = null;
  view.players.B.bench = [];
  expect(closingLabel(view)).toBe("场上已无宝可梦");
});

test("transferFrom fallback follows the prompt controller and rejects empty or undamaged slots", () => {
  const before = board();
  const damagedBench = { ...live(before, "B"), hp: live(before, "B").maxHp - 20 };
  before.view.current = "A";
  before.view.players.B.bench = [damagedBench];
  before.prompt = before.view.prompt = {
    kind: "select_target",
    seat: "B",
    generation: 1,
    targetSeat: "A",
    options: ["A:active:0"],
    max: 1,
  };
  before.view.promptMeta = { transferFrom: 1 };

  const moved = advance(before, { type: "damageCountersMoved", seat: "A", count: 2 });
  moved.prompt = moved.view.prompt = null;
  moved.view.promptMeta = null;
  // Source left play instead of showing a heal delta so counterSources falls back to transferFrom.
  moved.view.players.B.bench = [];
  const target = live(before, "A");
  moved.view.players.A.active = { ...target, hp: target.hp - 20 };
  const crossSeat = planBattleFx(before, moved, "A", {});
  expect(crossSeat.flights).toContainEqual(
    expect.objectContaining({ kind: "counter", from: "opp:1", to: "self:0" }),
  );

  // Undamaged slot on the controller must never emit a bogus transfer arrow.
  const undamaged = structuredClone(before);
  undamaged.view.players.B.bench = [live(before, "B")];
  const undamagedAfter = advance(undamaged, { type: "damageCountersMoved", seat: "A", count: 2 });
  undamagedAfter.prompt = undamagedAfter.view.prompt = null;
  undamagedAfter.view.promptMeta = null;
  undamagedAfter.view.players.B.bench = [];
  undamagedAfter.view.players.A.active = { ...target, hp: target.hp - 20 };
  expect(planBattleFx(undamaged, undamagedAfter, "A", {}).flights).toEqual([]);

  // Empty slot on the controller must never emit a bogus transfer arrow.
  const emptySlot = structuredClone(before);
  emptySlot.view.players.B.bench = [];
  const emptyAfter = advance(emptySlot, { type: "damageCountersMoved", seat: "A", count: 2 });
  emptyAfter.prompt = emptyAfter.view.prompt = null;
  emptyAfter.view.promptMeta = null;
  emptyAfter.view.players.A.active = { ...target, hp: target.hp - 20 };
  expect(planBattleFx(emptySlot, emptyAfter, "A", {}).flights).toEqual([]);
});
