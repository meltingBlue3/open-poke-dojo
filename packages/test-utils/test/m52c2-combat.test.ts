import { expect, test } from "vitest";
import { lookup, top, type MatchState } from "@open-poke-dojo/engine";
import { active, answer, attack } from "./scenarios.js";
import {
  checked,
  choose,
  clearDeck,
  currentPrompt,
  decisionRejected,
  formal,
  neutralDefender,
  player,
  printIds,
  readFormal,
  pickTarget,
  onlyActorInspected,
  assertPrivatePrompt,
} from "./m52c2-fixture.js";

function discardReady(empty: boolean) {
  const c = neutralDefender(
    formal(
      ["cn:5217", "cn:5218", "cn:1", "cn:1", "cn:1", "cn:30016"],
      ["cn:31030"],
      [{ kind: "behavior", id: "mill.deck", params: { side: "self", count: 60 } }],
    ),
  );
  let s = player(c, "cn:5218", ["cn:1", "cn:1", "cn:1"]);
  if (empty) s = clearDeck(s);
  return s;
}
test.each([0, 4, 6])(
  "GC-001102 discards exactly %i chosen cards and counts damage P1-P4",
  (count) => {
    const ready = discardReady(false);
    const before = ready.players.A.deck.slice(0, count);
    const s = checked(attack(ready, "E4079"));
    expect(currentPrompt(s)).toMatchObject({
      kind: "choose_option",
      reason: "discard_top_count",
      options: [0, 1, 2, 3, 4, 5, 6],
    });
    assertPrivatePrompt(s);
    const done = choose(s, count);
    expect(done.players.A.deck).toEqual(ready.players.A.deck.slice(count));
    expect(done.players.A.discard).toEqual(expect.arrayContaining(before));
    expect(active(done, "B").damageCounters).toBe(count * 3);
  },
);
test("GC-001102 empty deck resolves for zero without an empty decision", () => {
  const ready = discardReady(true);
  expect(ready.players.A.deck).toHaveLength(0);
  const done = checked(attack(ready, "E4079"));
  expect(active(done, "B").damageCounters).toBe(0);
  expect(done.next.type).toBe("action");
});
test.each([false, true])(
  "GC-000559 inspects hand, condition tracks energy=%s and inspection stays private",
  (energy) => {
    const foe = energy
      ? ["cn:31030"]
      : ["cn:31030", "cn:209", "cn:9100", "cn:30016", "cn:881", "cn:31004", "cn:31031"];
    const c = neutralDefender(formal(["cn:5198", "cn:5199", "cn:4", "cn:1", "cn:1"], foe));
    if (!energy) c.decks.B.splice(13, 3, "cn:209", "cn:881", "cn:31004");
    const ready = player(c, "cn:5199", ["cn:4", "cn:1", "cn:1"]);
    const done = checked(attack(ready, "E4438"));
    expect(active(done, "B").damageCounters).toBe(9);
    expect(active(done, "B").conditions.exclusive?.kind === "paralysis").toBe(energy);
    onlyActorInspected(done);
  },
);
function shuffleReady(bench: boolean, protectedBench: boolean) {
  const c = neutralDefender(
    formal(["cn:5215", "cn:5216", "cn:209", "cn:1", "cn:1", "cn:1"], ["cn:31030", "cn:9100"]),
  );
  const victim = lookup(c.content, "cn:9100");
  if (victim.category !== "pokemon") throw Error("fixture");
  if (protectedBench) victim.protections = { preventAttackEffects: true };
  return player(c, "cn:5216", ["cn:1", "cn:1", "cn:1"], [2], bench ? [1] : []);
}
test("GC-000553 without rival Bench fails and does not shuffle itself", () => {
  const ready = shuffleReady(false, false);
  const self = active(ready),
    deck = ready.players.A.deck;
  const done = checked(attack(ready, "E3416"));
  expect(active(done).id).toBe(self.id);
  expect(done.players.A.deck).toEqual(deck);
});
test.each([false, true])(
  "GC-000553 shuffles its whole entity; rival protection=%s",
  (protectedBench) => {
    const ready = shuffleReady(true, protectedBench);
    const self = active(ready);
    const rival = ready.players.B.bench[0]!;
    let s: MatchState = checked(attack(ready, "E3416"));
    expect(currentPrompt(s)).toMatchObject({ kind: "select_target", targetSeat: "B" });
    s = pickTarget(s);
    expect(s.players.A.deck).toEqual(
      expect.arrayContaining([
        ...self.layers.map((l) => l.card),
        ...self.attachments.map((a) => a.card),
      ]),
    );
    expect(s.players.B.deck.includes(top(rival))).toBe(!protectedBench);
    expect(s.events.filter((e) => e.type === "effectBlocked")).toEqual(
      protectedBench ? [{ type: "effectBlocked", seat: "B", target: rival.id, count: 1 }] : [],
    );
    expect(s.players.B.bench.some((e) => e.id === rival.id)).toBe(protectedBench);
    if (s.next.type === "decision" && currentPrompt(s).kind === "promote") {
      s = checked(answer(s, { kind: "promote", bench: 0 }));
    }
    expect(printIds(s, [top(active(s))])).toEqual(["cn:209"]);
  },
);

test("GC-001102 caps available choices at the last two deck cards", () => {
  const c = neutralDefender(
    formal(
      ["cn:5217", "cn:5218", "cn:1", "cn:1", "cn:1", "cn:30016"],
      ["cn:31030"],
      [{ kind: "behavior", id: "mill.deck", params: { side: "self", count: 42 } }],
    ),
  );
  const ready = clearDeck(player(c, "cn:5218", ["cn:1", "cn:1", "cn:1"]));
  expect(ready.players.A.deck).toHaveLength(2);
  const prompt = checked(attack(ready, "E4079"));
  expect(currentPrompt(prompt).options).toEqual([0, 1, 2]);
  decisionRejected(prompt, { kind: "choose_option", option: 3 });
  expect(active(choose(prompt, 2), "B").damageCounters).toBe(6);
});
test("GC-000559 energy variants change only the actor's inspection view", () => {
  const resolve = (energy: string) =>
    checked(
      attack(
        player(
          neutralDefender(
            formal(["cn:5198", "cn:5199", "cn:4", "cn:1", "cn:1"], ["cn:31030", energy]),
          ),
          "cn:5199",
          ["cn:4", "cn:1", "cn:1"],
        ),
        "E4438",
      ),
    );
  const a = resolve("cn:2"),
    b = resolve("cn:3");
  expect(readFormal(a, { role: "player", seat: "A" })).not.toEqual(
    readFormal(b, { role: "player", seat: "A" }),
  );
  for (const role of ["spectator", "public_replay"] as const)
    expect(readFormal(a, { role })).toEqual(readFormal(b, { role }));
});
