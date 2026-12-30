import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { advanceMatch, readMatch, type MatchState as S } from "@open-poke-dojo/engine";
import { answer, hand, input } from "./match.js";
import {
  actions,
  active,
  attack,
  attach,
  can,
  cycle,
  evolve,
  hosts,
  invoke,
  moves,
  outside,
  pass,
  play,
  prompt,
  resume,
  target,
} from "./batch-fixture.js";
import { choose, lastDamage, start } from "./batch-c-fixture.js";

const hasTool = (s: S) => actions(s).some((a) => a.kind === "tool");
const hasCandy = (s: S) => actions(s).some((a) => a.kind === "evolve" && a.candy);
test("Frillish locks Items only. Active Jellicent locks both Items and Tools until switched out by Boss", () => {
  const initial = attach(
    start(["cn:22830", "cn:22831", "cn:21850", "cn:21850", "cn:21850", "cn:21850", "cn:13951"], {
      benchA: [6],
      B: ["cn:17534", "cn:629", "cn:17606", "cn:16424", "cn:21090", "cn:19934", "cn:9432"],
    }),
    "cn:21850",
  );
  const ready = cycle(initial);
  const short = resume(attack(ready, "E0958"));
  expect(active(short, "B").damageCounters).toBe(2);
  expect(can(short, "cn:16424")).toBe(false);
  expect(hasCandy(short)).toBe(false);
  expect(hasTool(short)).toBe(true);
  expect(hasCandy(cycle(short))).toBe(true);
  const evolved = evolve(ready, "cn:22831");
  const locked = resume(pass(evolved));
  expect([can(locked, "cn:16424"), hasCandy(locked), hasTool(locked)]).toEqual([
    false,
    false,
    false,
  ]);
  expect(can(locked, "cn:9432")).toBe(true);
  expect(actions(locked).some((a) => a.kind === "stadium")).toBe(true);
  const forged = input(locked, "B", {
    type: "action",
    action: { kind: "tool", card: hand(locked, "B", "cn:21090"), target: 0 },
  });
  expect(advanceMatch(locked, forged, DEFAULT_RULE_SCRIPTS).status).toBe("rejected");
  const freed = resume(target(play(locked, "cn:9432"), 0));
  expect([can(freed, "cn:16424"), hasCandy(freed), hasTool(freed)]).toEqual([true, true, true]);
});

test("Power Press compares the actual energy surplus to its two-unit attack requirement", () => {
  let s = evolve(
    cycle(
      attach(
        start(["cn:22830", "cn:22831", "cn:21850", "cn:21850", "cn:21850", "cn:21850"]),
        "cn:21850",
      ),
    ),
    "cn:22831",
  );
  expect(moves(s)).toEqual([]);
  for (const expected of [80, 80, 160, 160]) {
    s = attach(s, active(s).attachments.length === 4 ? "cn:16129" : "cn:21850");
    expect(lastDamage(resume(attack(s, "E1598")))?.D1).toBe(expected);
    s = cycle(s);
  }
});

function chargedMew(B: string[], benchB: number[] = []) {
  const first = attach(
    start(["cn:20703", "cn:21851", "cn:21851", "cn:21851"], { B, benchB }),
    "cn:21851",
  );
  const second = attach(cycle(first), "cn:21851");
  expect(moves(second)).toEqual([]);
  return attach(cycle(second), "cn:21851");
}
test("Genome Hacking copies Phantom Dive without Fire or Psychic. The same declaration survives both prompts", () => {
  const s = start(["cn:20703", "cn:21851", "cn:21851", "cn:21851"], {
    B: ["cn:17534", "cn:17606", "cn:629", "cn:19584", "cn:20703"],
    benchB: [3, 4],
  });
  const two = attach(cycle(attach(s, "cn:21851")), "cn:21851");
  const three = attach(pass(evolve(pass(two), "cn:17606", 0, "cn:629")), "cn:21851");
  const copy = resume(attack(three, "E0071"));
  expect(prompt(copy)).toMatchObject({ reason: "copy_attack", options: ["D1794", "E0631"] });
  expect(lastDamage(resume(choose(copy, 0)))?.D6).toBe(70);
  const mid = resume(choose(copy, 1));
  expect(mid.window).toBe("A5");
  expect(active(mid, "B").damageCounters).toBe(20);
  for (const state of [copy, mid]) {
    for (const observer of outside) {
      const view = readMatch(state, observer, DEFAULT_RULE_SCRIPTS);
      expect("prompt" in view && view.prompt).toBeFalsy();
      expect(JSON.stringify(view)).not.toContain("copied");
    }
  }
  const after = resume(answer(mid, "A", { kind: "allocate_counters", allocations: [2, 4] }));
  expect(after.players.B.bench.map((x) => x.damageCounters)).toEqual([2, 4]);
  expect(after.events.filter((e) => e.type === "attack")).toMatchObject([{ attack: "E0071" }]);
});

test("Genome Hacking binds Blood Moon's attack lock to Mew, copies a zero-cost Item lock, and rejects a cycle", () => {
  const hit = resume(choose(attack(chargedMew(["cn:19584"]), "E0071")));
  expect(lastDamage(hit)?.D6).toBe(240);
  const locked = pass(hit);
  expect(moves(locked)).toEqual([]);
  expect(moves(cycle(locked))).toEqual(["E0071"]);
  const spores = resume(choose(attack(chargedMew(["cn:19600", "cn:16424", "cn:21090"]), "E0071")));
  expect(active(spores, "B").damageCounters).toBe(1);
  expect(can(spores, "cn:16424")).toBe(false);
  expect(hasTool(spores)).toBe(true);
  const mirror = chargedMew(["cn:20703"]);
  expect(moves(mirror)).toEqual([]);
  expect(
    advanceMatch(
      mirror,
      input(mirror, "A", { type: "action", action: { kind: "attack", attack: "E0071" } }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
});

test("each side can move back the same counters using its own live Munkidori and attachment", () => {
  const s = start(["cn:19661", "cn:21958", "cn:16129"], {
    B: ["cn:20705", "cn:21851", "cn:21850"],
  });
  const b = attach(pass(attach(s, "cn:21958")), "cn:21851");
  const hit = attack(attach(pass(b), "cn:16129"), "E0013");
  expect(active(hit, "B").damageCounters).toBe(6);
  function moveThree(s: S) {
    const source = resume(invoke(s, "F0004"));
    const recipient = resume(target(source, 0));
    const count = resume(target(recipient, 0));
    expect(prompt(count).options).toEqual([1, 2, 3]);
    const moved = resume(answer(count, s.current, { kind: "choose_option", option: 3 }));
    expect(hosts(moved, "F0004")).toEqual([]);
    return moved;
  }
  const moved = moveThree(hit);
  expect([active(moved).damageCounters, active(moved, "B").damageCounters]).toEqual([3, 3]);
  const reversed = moveThree(pass(moved));
  expect([active(reversed).damageCounters, active(reversed, "B").damageCounters]).toEqual([0, 6]);
});

test("borrowed Power Press checks the extra units beyond the declared Genome Hacking cost", () => {
  const first = attach(
    start(["cn:20703", "cn:21851", "cn:21851", "cn:21851", "cn:21850", "cn:21850"], {
      B: ["cn:22830", "cn:22831"],
    }),
    "cn:21851",
  );
  const second = attach(cycle(first), "cn:21851");
  const three = attach(pass(evolve(pass(second), "cn:22831")), "cn:21851");
  const four = attach(cycle(three), "cn:21850");
  const five = attach(cycle(four), "cn:21850");
  for (const [state, damage] of [
    [three, 80],
    [four, 80],
    [five, 160],
  ] as const) {
    const chosen = resume(choose(attack(state, "E0071")));
    expect(lastDamage(chosen)?.D1).toBe(damage);
  }
});
