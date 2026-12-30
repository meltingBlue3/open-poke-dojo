import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import {
  advanceMatch,
  attackBaseDamage,
  pokemon,
  handRefs,
  readMatch,
  top,
  type Decision,
  type MatchState,
  type SeatId,
} from "@open-poke-dojo/engine";
import {
  active,
  attack,
  attach,
  can,
  cycle,
  evolve,
  outside,
  pass,
  play,
  prints,
  prompt,
  reject,
  resume,
  select,
  target,
} from "./batch-fixture.js";
import { answer, input } from "./match.js";
import { start } from "./m51a-fixture.js";

const sidney = "cn:13123",
  serena = "cn:13126",
  tool = "cn:13122",
  stadium = "cn:13128",
  specialEnergy = "cn:13129",
  psychic = "cn:12655",
  fighting = "cn:12656",
  machamp = "cn:13100",
  raichu = "cn:13086",
  meow = "cn:13094",
  supporter = "cn:13124",
  item = "cn:13121";

function inspect(variant = psychic) {
  return play(
    cycle(
      start([meow, sidney], {
        B: [machamp, tool, stadium, specialEnergy, supporter, item, variant],
      }),
    ),
    sidney,
  );
}

function candidateRefs(s: MatchState, ids: string[]) {
  return ids.map((id) => prompt(s).candidates!.find((c) => c.print === id)!.searchRef);
}

function rejectDecision(s: MatchState, decision: Decision, seat: SeatId = s.current) {
  const trial = advanceMatch(
    s,
    input(s, seat, { type: "decision", decision }),
    DEFAULT_RULE_SCRIPTS,
  );
  expect(trial).toMatchObject({ status: "rejected", events: [] });
}
function showEvents(s: MatchState, role: (typeof outside)[number] | { role: "player"; seat: "A" }) {
  const view = readMatch(s, role, DEFAULT_RULE_SCRIPTS);
  if (!("events" in view)) throw Error("expected projected events");
  return view.events;
}

test("G18 inspects entire opposing hand privately, filters cross-category and discards only the two chosen cards", () => {
  const pending = inspect();
  const variant = inspect(fighting);
  const p = prompt(pending);
  expect(p).toMatchObject({ zone: "hand", targetSeat: "B", min: 0, max: 2 });
  expect(p.candidates?.map((c) => c.print)).toEqual(prints(pending, pending.players.B.hand));
  expect(p.options).toEqual(candidateRefs(pending, [tool, stadium, specialEnergy]));
  expect(prompt(variant).candidates).not.toEqual(p.candidates);
  for (const observer of outside) {
    const view = readMatch(pending, observer, DEFAULT_RULE_SCRIPTS);
    expect(view).toMatchObject({ prompt: null, promptMeta: null, viewing: null });
    for (const c of p.candidates!) expect(JSON.stringify(view)).not.toContain(c.searchRef);
    if (observer.role !== "player")
      expect(view).toEqual(readMatch(variant, observer, DEFAULT_RULE_SCRIPTS));
    expect(showEvents(pending, observer).filter((e) => e.type === "cardsInspected")).toHaveLength(
      0,
    );
  }
  expect(
    showEvents(pending, { role: "player", seat: "A" }).filter((e) => e.type === "cardsInspected"),
  ).toHaveLength(0);
  reject(pending, candidateRefs(pending, [tool, stadium, specialEnergy]));
  reject(pending, candidateRefs(pending, [item]));
  reject(pending, candidateRefs(pending, [supporter]));
  reject(pending, candidateRefs(pending, [psychic]));
  rejectDecision(pending, { kind: "select_cards", cards: candidateRefs(pending, [tool]) }, "B");
  reject(pending, [handRefs(pending, "B")[0]!]);
  const done = resume(select(resume(pending), tool, specialEnergy));
  expect(prints(done, done.players.B.discard)).toEqual([tool, specialEnergy]);
  expect(prints(done, done.players.B.hand)).toContain(stadium);
  expect(
    showEvents(done, { role: "player", seat: "A" }).filter((e) => e.type === "cardsInspected"),
  ).toEqual([
    { type: "cardsInspected", seat: "A", prints: prints(pending, pending.players.B.hand) },
  ]);
  for (const observer of outside) {
    expect(showEvents(done, observer).filter((e) => e.type === "cardsInspected")).toHaveLength(0);
    expect(
      showEvents(done, observer).filter((e) => e.type === "cardsDiscarded" && e.seat === "B"),
    ).toMatchObject([{ type: "cardsDiscarded", seat: "B", prints: [tool, specialEnergy] }]);
  }
});

test("G18 allows one or zero and still inspects when no candidate matches", () => {
  const one = resume(select(resume(inspect()), stadium));
  expect(prints(one, one.players.B.discard)).toEqual([stadium]);
  const zero = resume(select(resume(inspect())));
  expect(zero.players.B.discard).toHaveLength(0);
  const none = play(cycle(start([meow, sidney], { B: [machamp] })), sidney);
  expect(prompt(none)).toMatchObject({ min: 0, max: 0, options: [] });
  expect(prompt(none).candidates).not.toHaveLength(0);
  resume(select(resume(none)));
});

function branch(s: MatchState, option: number) {
  return answer(s, s.current, { kind: "choose_option", option });
}

test.each([1, 3])(
  "G20 discard branch allows %i cards, draws only up to five and spends the Supporter quota",
  (count) => {
    const opening = cycle(start([meow, serena, psychic, psychic, psychic, psychic, supporter]));
    expect(can(opening, serena)).toBe(true);
    const chosen = play(opening, serena);
    expect(prompt(chosen).options).toEqual([0]);
    rejectDecision(chosen, { kind: "choose_option", option: 1 });
    const before = resume(branch(resume(chosen), 0));
    const p = prompt(before);
    expect(p).toMatchObject({ min: 1, max: 3, zone: "hand" });
    expect(p.exact).toBeUndefined();
    expect(p.options).toEqual(handRefs(before, "A"));
    reject(before, []);
    reject(before, p.options.slice(0, 4).map(String));
    for (const observer of outside)
      expect(readMatch(before, observer, DEFAULT_RULE_SCRIPTS)).toMatchObject({
        prompt: null,
        promptMeta: null,
        viewing: null,
      });
    const cards = p.options.slice(0, count).map(String);
    const remaining = before.players.A.hand.length - count;
    const done = resume(answer(before, "A", { kind: "select_cards", cards }));
    expect(done.players.A.hand.length).toBe(Math.max(remaining, 5));
    expect(done.players.A.deck.length).toBe(
      before.players.A.deck.length - Math.max(0, 5 - remaining),
    );
    expect(prints(done, done.players.A.discard)).toContain(serena);
    expect(can(done, supporter)).toBe(false);
  },
);

test("G20 preserves branch indices, filters the V target from mixed opposing bench, and rejects a non-V target", () => {
  const s = cycle(
    start([meow, serena], {
      B: [machamp, raichu, meow],
      benchB: [1, 2],
    }),
  );
  const choice = play(s, serena);
  expect(prompt(choice).options).toEqual([0, 1]);
  const targeting = resume(branch(resume(choice), 1));
  expect(prompt(targeting).options).toHaveLength(1);
  const ref = String(prompt(targeting).options[0]);
  rejectDecision(targeting, { kind: "select_target", target: ref.replace(/-1$/, "-2") });
  const done = resume(target(resume(targeting), 0));
  expect(done.instances[top(active(done, "B"))]!.printId).toBe(raichu);
});

test("real Braixen and Delphox count Serena actually played/discarded; not hand or opposing discard", () => {
  const fennekin = "cn:13081",
    braixen = "cn:13082",
    delphox = "cn:13083";
  let s = start([fennekin, braixen, delphox, psychic, psychic, serena, serena], {
    B: [machamp, serena, psychic, meow],
    benchB: [3],
  });
  s = attach(s, psychic);
  s = pass(s);
  s = play(s, serena);
  s = select(branch(s, 0), psychic);
  expect(prints(s, s.players.B.discard)).toContain(serena);
  s = pass(s);
  s = evolve(s, braixen);
  s = attach(s, psychic);
  // Both copies still in A's hand: neither they nor B's discard count.
  expect(prints(s, s.players.A.hand).filter((p) => p === serena)).toHaveLength(2);
  expect(prints(s, s.players.A.discard)).not.toContain(serena);
  const host = active(s),
    move = pokemon(s, host).attacks.find((a) => a.id === "E1389")!;
  expect(attackBaseDamage(s, host, move, move)).toBe(0);
  s = select(branch(play(s, serena), 0), serena);
  expect(prints(s, s.players.A.discard).filter((p) => p === serena)).toHaveLength(2);
  s = attack(resume(s), "E1389");
  expect(s.events.findLast((e) => e.type === "damage")?.trace.D1).toBe(120);
  s = evolve(pass(s), delphox);
  s = attack(resume(s), "E2893");
  expect(s.events.findLast((e) => e.type === "damage")?.trace.D1).toBe(120);
  resume(s);
});
