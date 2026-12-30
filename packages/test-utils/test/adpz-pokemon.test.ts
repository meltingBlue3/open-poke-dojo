import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import {
  advanceMatch,
  lookup,
  readMatch,
  top,
  type MatchState,
  type AttackSlotDefinition,
} from "@open-poke-dojo/engine";
import { definition } from "../../cards/src/package/definition.js";
import { command, currentPrompt, opening } from "../src/index.js";
import {
  act,
  actions,
  active,
  answer,
  attack,
  attach,
  cold,
  config,
  cycle,
  pass,
  ref,
  use,
} from "./scenarios.js";

const [zac, adp, maw, helm] = [4491, 3442, 3438, 1458] as const;
function setup(...args: Parameters<typeof config>) {
  const c = config(...args);
  for (const id of ["GC-001809", "GC-001779", "GC-001778", "GC-001226"]) {
    const record = JSON.parse(
      readFileSync(
        new URL("../../../content/source/cards/" + id + ".json", import.meta.url),
        "utf8",
      ),
    );
    const d = definition.parse(record.revisions[0].definition),
      print = record.prints[0].printId;
    c.content.prints[print] = { gameplayId: d.gameplayId, printId: print };
    c.content.definitions[d.gameplayId] = d;
  }
  return c;
}
function mon(c: ReturnType<typeof config>, print: number) {
  const d = lookup(c.content, print);
  if (d.category !== "pokemon") throw Error("expected Pokémon");
  return d;
}
const target = (s: MatchState, slot: number) =>
  answer(s, {
    kind: "select_target",
    target: String(currentPrompt(s).options.find((o) => String(o).endsWith("-" + slot))),
  });
const choose = (s: MatchState, refs: string[]) => answer(s, { kind: "select_cards", cards: refs });
const select = (s: MatchState, ...prints: number[]) => {
  const p = currentPrompt(s),
    refs: string[] = [];
  for (const print of prints) {
    const card = p.candidates!.find(
      (c) => c.print === print && p.options.includes(c.searchRef) && !refs.includes(c.searchRef),
    );
    if (!card) throw Error("missing legal candidate: " + print);
    refs.push(card.searchRef);
  }
  return choose(s, refs);
};
const play = (s: MatchState, print: number) => act(s, { kind: "play", card: ref(s, print) });
const prints = (s: MatchState, cards: string[]) => cards.map((id) => s.instances[id]!.printId);
const unable = (s: MatchState, id: string) =>
  !actions(s).some((a) => a.kind === "attack" && a.attack === id);
const noViewerPrompt = (s: MatchState) => {
  for (const observer of [
    { role: "spectator" },
    { role: "public_replay" },
    { role: "player", seat: "B" },
  ] as const)
    expect(readMatch(s, observer, DEFAULT_RULE_SCRIPTS)).toMatchObject({ prompt: null });
};

it("Intrepid Sword privately inspects only the top three, selects any Metal subset for the source itself and ends the turn", () => {
  for (const n of [0, 1, 2]) {
    const c = setup([9100, zac]);
    c.decks.A.splice(14, 4, 8, 3, 8, 8);
    const s = opening(c, [1]);
    const mid = cold(act(s, { kind: "ability", target: 1, slot: "F0087" }));
    const p = currentPrompt(mid);
    expect(p.candidates?.map((c) => c.print)).toEqual([8, 3, 8]);
    expect(p.options).toHaveLength(2);
    noViewerPrompt(mid);
    const bad = p.candidates![1]!.searchRef;
    expect(
      advanceMatch(
        mid,
        command(mid, "A", { kind: "select_cards", cards: [bad] }),
        DEFAULT_RULE_SCRIPTS,
      ).status,
    ).toBe("rejected");
    const done = cold(choose(mid, p.options.slice(0, n).map(String)));
    expect(done.current).toBe("B");
    expect(done.players.A.bench[0]!.attachments).toHaveLength(n);
    expect(active(done).attachments).toHaveLength(0);
    expect(done.players.A.deck).toEqual(s.players.A.deck.slice(3));
    expect(done.players.A.hand.length - s.players.A.hand.length).toBe(3 - n);
    expect(done.players.A.deckEpoch).toBe(s.players.A.deckEpoch);
  }
});

it("Brave Blade locks all attacks for this Zacian on its next turn, but benching it removes the lock", () => {
  const c = setup(
    [zac, 9100, 30016, 30016],
    [31020],
    [],
    [{ kind: "switch_active", side: "self", target: "active" }],
  );
  mon(c, 31020).hp = 500;
  mon(c, 31020).weakness = null;
  mon(c, 31020).resistance = null;
  c.decks.A.splice(14, 3, 8, 8, 8);
  lookup(c.content, 30016).ruleTags = []; // Two ordinary Switch test items.
  const opened = act(opening(c, [1]), { kind: "ability", target: 0, slot: "F0087" });
  const after = cold(attack(pass(select(opened, 8, 8, 8)), "E0357"));
  expect(active(after, "B").damageCounters).toBe(23);
  const next = pass(after);
  expect(unable(next, "E0357")).toBe(true);
  expect(unable(cycle(next), "E0357")).toBe(false);
  const reset = target(use(target(use(next), 1)), 1);
  expect(unable(cold(reset), "E0357")).toBe(false);
});

it("Ultimate Ray allocates up to three basic Energies to any allied Pokémon in any split, then shuffles", () => {
  const c = setup([adp, zac, 3, 8, 30001], [31020], [Array.from({ length: 41 }, (_, i) => i)]);
  mon(c, 31020).hp = 450;
  let s = attach(opening(c, [1]), 3);
  s = attach(cycle(s), 8);
  s = attach(cycle(s), 30001);
  s = attack(s, "E0762");
  noViewerPrompt(s);
  expect(currentPrompt(s)).toMatchObject({ min: 0, max: 3, allowZero: true });
  let mid = cold(select(s, 1, 1, 1));
  for (const i of [0, 1, 1]) mid = cold(target(mid, i));
  expect(active(mid).attachments).toHaveLength(4);
  expect(mid.players.A.bench[0]!.attachments).toHaveLength(2);
  expect(mid.players.A.deckEpoch).toBe(2);
});

it("Altered Creation survives ADP leaving, affects later attackers before weakness, and adds a prize only to an Active damage knockout", () => {
  for (const enhanced of [false, true]) {
    const c = setup(
      [adp, 31020, 8, 3, 30016, helm],
      [9100, 209, 31011],
      [],
      [{ kind: "return_pokemon" }],
    );
    const attacker = mon(c, 31020);
    attacker.attribute = 8;
    attacker.attacks = [
      { id: "area", name: "测试", cost: [], damage: 30, targets: { benchDamage: 30 } },
    ];
    const defender = mon(c, 9100);
    defender.hp = 140;
    defender.weakness = { attribute: 8, factor: 2 };
    defender.resistance = null;
    defender.prizes = 1;
    const bystander = mon(c, 209);
    bystander.hp = 30;
    bystander.prizes = 1;
    let s = cycle(attach(opening(c, [], [1, 2]), 8));
    if (enhanced) s = attach(s, 3);
    s = cold(attack(s, "E0783"));
    expect(active(s, "B").damageCounters).toBe(0);
    s = play(play(pass(s), 31020), helm);
    s = target(use(s), 0);
    s = answer(s, { kind: "promote", bench: 0 });
    expect(active(s).layers.map((l) => s.instances[l.card]!.printId)).toEqual([31020]);
    expect(prints(s, s.players.A.hand)).toContain(adp);
    s = attack(s, "area");
    expect(currentPrompt(s).kind).toBe("select_target");
    s = cold(target(s, 1));
    expect(
      s.events
        .filter((e) => e.type === "damage")
        .slice(-2)
        .map((e) => e.trace.D6),
    ).toEqual([140, 30]);
    expect(s.events.filter((e) => e.type === "knockout").map((e) => e.prizes)).toEqual([
      enhanced ? 2 : 1,
      1,
    ]);
  }
});

it("extra Water cannot be replaced by a second Metal; direct knockout and damage counters do not create extra prizes", () => {
  const probes: [number, Pick<AttackSlotDefinition, "damage" | "a5Effect">][] = [
    [8, { damage: 200 }],
    [3, { damage: 0, a5Effect: [{ kind: "behavior", id: "knockout.defender" }] }],
    [3, { damage: 10, a5Effect: [{ kind: "allocate_damage_counters", total: 8, zone: "board" }] }],
  ];
  for (const [extra, move] of probes) {
    const c = setup([adp, 8, extra], [9100, 31020]);
    const d = mon(c, adp);
    d.attacks.push({
      id: "probe",
      name: "测试",
      cost: [],
      ...move,
    });
    const rival = mon(c, 9100);
    rival.hp = 100;
    rival.weakness = null;
    rival.resistance = null;
    rival.prizes = 1;
    const before = attach(cycle(attach(opening(c, [], [1]), 8)), extra);
    let s = pass(cold(attack(before, "E0783")));
    expect(unable(s, "E0783")).toBe(true);
    s = attack(s, "probe");
    if (move.a5Effect?.[0]?.kind === "allocate_damage_counters")
      s = answer(s, { kind: "allocate_counters", allocations: [8, 0] });
    expect(
      cold(s)
        .events.filter((e) => e.type === "knockout")
        .map((e) => e.prizes),
    ).toEqual([1]);
  }
});

it("Captivating Wink is optional, privately shows the whole hand, and places chosen Basics without triggering the rival’s own entry abilities", () => {
  const c = setup([9100, maw], [9100, maw, 209, 31015, 31020, 31011, 8]);
  const opened = play(opening(c, [], [1, 4, 5]), maw);
  expect(currentPrompt(opened)).toMatchObject({
    kind: "choose_option",
    reason: "optional_inspect_bench",
  });
  const declined = cold(answer(opened, { kind: "choose_option", option: 0 }));
  expect(declined.players.B.bench).toHaveLength(3);
  const mid = cold(answer(opened, { kind: "choose_option", option: 1 }));
  const p = currentPrompt(mid);
  expect(p.candidates?.map((c) => c.print)).toEqual(prints(mid, mid.players.B.hand));
  expect(p.max).toBe(1);
  noViewerPrompt(mid);
  expect(cold(choose(mid, [])).players.B.bench).toHaveLength(3);
  const supporter = p.candidates!.find((c) => c.print === 31015)!;
  expect(
    advanceMatch(
      mid,
      command(mid, "A", { kind: "select_cards", cards: [supporter.searchRef] }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  const done = cold(select(mid, 209));
  expect(done.next.type).toBe("action");
  expect(done.events.filter((e) => e.type === "handPlayed" && e.seat === "B")).toHaveLength(0);
  expect(done.players.B.bench.map((e) => done.instances[top(e)]!.printId)).toEqual([
    maw,
    31020,
    31011,
    209,
  ]);
  const paired = setup([9100, maw], [9100, maw, 209, 31015, 31020, 31011, 8]);
  // The opposite Mawile is in hand this time; placing it causes no chained Wink.
  const trigger = play(opening(paired), maw);
  expect(select(answer(trigger, { kind: "choose_option", option: 1 }), maw).next.type).toBe(
    "action",
  );
  const full = setup([9100, maw], [9100, maw, 209, 31020, 31011, helm, 8]);
  const closed = play(opening(full, [], [1, 2, 3, 4, 5]), maw);
  expect(closed.next.type).toBe("action");
  expect(closed.events.some((e) => e.type === "cardsInspected")).toBe(false);
});

it("Big Eater privately inspects all cards but discards only Supporters; ordinary bite counts only the opposing Bench", () => {
  const c = setup([maw, 8, 30001, zac], [31020, 209, 31015, 31015, 31004, 8]);
  mon(c, 31020).hp = 500;
  mon(c, 31020).weakness = null;
  mon(c, 31020).resistance = null;
  const ready = attach(cycle(attach(opening(c, [3], [1]), 8)), 30001);
  expect(active(cold(attack(ready, "E1147")), "B").damageCounters).toBe(4);
  const mid = cold(attack(ready, "E0961"));
  noViewerPrompt(mid);
  expect(currentPrompt(mid)).toMatchObject({
    min: 0,
    max: 0,
    filterDesc: "inspect_discard_opponent_supporters",
  });
  expect(currentPrompt(mid).candidates?.map((c) => c.print)).toEqual(
    prints(mid, mid.players.B.hand),
  );
  const done = cold(choose(mid, []));
  expect(prints(done, done.players.B.discard)).toEqual([31015, 31015]);
  expect(prints(done, done.players.B.hand)).toContain(31004);
  expect(done.players.A.gxUsed).toBe(true);
  for (const role of ["spectator", "public_replay"] as const) {
    const view = readMatch(done, { role }, DEFAULT_RULE_SCRIPTS);
    expect(view).toMatchObject({ players: { B: { hand: null } } });
    expect(JSON.stringify(view)).not.toContain("cardsInspected");
  }
});

it("Dhelmise is Psychic; stacked Steelworker aids only Metal Active damage; Anchor Shot prevents retreat but permits switching", () => {
  const c = setup(
    [helm, 5, 30001],
    [31020, 209, 30016],
    [],
    [{ kind: "switch_active", side: "self", target: "active" }],
  );
  const defender = mon(c, 31020);
  defender.retreat = 0;
  defender.hp = 500;
  defender.weakness = null;
  defender.resistance = null;
  expect(mon(c, helm).attribute).toBe(5);
  let s = attach(cycle(attach(opening(c, [], [1]), 5)), 30001);
  s = cold(attack(s, "E3605"));
  expect(active(s, "B").damageCounters).toBe(7);
  expect(actions(s).some((a) => a.kind === "retreat")).toBe(false);
  const swapped = target(use(s), 1);
  expect(swapped.instances[top(active(swapped, "B"))]!.printId).toBe(209);
  const stack = setup([maw, helm, helm, 8, 30001], [31020, 209]);
  mon(stack, 31020).hp = 500;
  mon(stack, 31020).weakness = null;
  mon(stack, 31020).resistance = null;
  const ready = attach(cycle(attach(opening(stack, [1, 2], [1]), 8)), 30001);
  expect(active(cold(attack(ready, "E1147")), "B").damageCounters).toBe(6);
});

it("Wink's private hand inspection may return no matches and cannot overflow the opposing Bench or be answered by the other seat", () => {
  const run = (a: number, b: number) => {
    const c = setup([9100, maw], [9100, helm, 209, 31020, 31011, a, b]);
    const start = play(opening(c, [], [1, 2, 3, 4]), maw);
    return cold(answer(start, { kind: "choose_option", option: 1 }));
  };
  const matching = run(zac, maw),
    none = run(8, 3);
  const first = currentPrompt(matching),
    second = currentPrompt(none);
  expect(first.options).toHaveLength(2);
  expect(first.max).toBe(1);
  expect(second.options).toEqual([]);
  expect(second.candidates?.map((c) => c.print)).toEqual([8, 3]);
  expect(
    advanceMatch(
      matching,
      command(matching, "A", { kind: "select_cards", cards: first.options.map(String) }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  expect(
    advanceMatch(
      matching,
      command(matching, "B", { kind: "select_cards", cards: [] }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  expect(choose(none, []).next.type).toBe("action");
  for (const role of ["spectator", "public_replay"] as const) {
    const wire = (s: MatchState) =>
      buildBattleViewEnvelope(s, { role }, "online_matchmaking", () => "opaque");
    expect(wire(matching)).toEqual(wire(none));
    expect(wire(matching).prompt).toBeNull();
  }
  expect(
    buildBattleViewEnvelope(
      matching,
      { role: "player", seat: "A" },
      "online_matchmaking",
      () => "opaque",
    ).prompt?.candidates,
  ).toEqual(first.candidates);
});
