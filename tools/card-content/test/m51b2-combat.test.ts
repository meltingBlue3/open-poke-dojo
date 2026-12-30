import { rulesPosition } from "@open-poke-dojo/rules";
import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import {
  handRefs,
  queryEffectiveAttackCost,
  pokemon,
  readMatch,
  type MatchState,
} from "@open-poke-dojo/engine";
import { act, answer, hand } from "./match.js";
import {
  actions,
  active,
  attach,
  attack,
  evolve,
  moves,
  pass,
  prompt,
  resume,
} from "./batch-fixture.js";
import { start } from "./m51a-fixture.js";

const grass = "cn:12651",
  psychic = "cn:12655",
  shelmet = "cn:13079",
  accelgor = "cn:13080",
  swablu = "cn:13112",
  drampa = "cn:13113",
  mask = "cn:13122",
  defender = "cn:13100";

function cost(s: MatchState) {
  const host = active(s),
    move = pokemon(s, host).attacks.find((a) => a.id === "E1018")!;
  return queryEffectiveAttackCost(rulesPosition(s), host, move);
}
test.each([true, false])(
  "敏捷虫: 挪到战斗场并进化顺序不改变条件费用（先进化=%s）",
  (firstEvolve) => {
    let s = start([swablu, shelmet, accelgor, grass, psychic], { B: [defender], benchA: [1] });
    s = pass(attach(s, grass, 1));
    s = pass(s);
    if (firstEvolve) s = evolve(s, accelgor, 1);
    s = attach(s, psychic);
    const retreat = actions(s).find((a) => a.kind === "retreat" && a.bench === 0)!;
    expect(retreat).toBeDefined();
    s = act(s, retreat);
    if (!firstEvolve) s = evolve(s, accelgor);
    expect(cost(s)).toEqual([1]);
    expect(moves(s)).toContain("E1018");
    const damaged = attack(resume(s), "E1018");
    expect(active(damaged, "B").damageCounters).toBe(12);
    resume(damaged);
    const next = pass(pass(s));
    expect(cost(next)).toEqual([1, 11, 11]);
    expect(moves(next)).not.toContain("E1018");
    resume(next);
  },
);

test.each([0, 3])("青绵鸟: %i 次正面后首次反面结束并按 20 倍数计伤", (heads) => {
  let s = start([swablu, psychic], {
    B: [defender],
    tape: [...Array<boolean>(heads).fill(true), false],
  });
  s = pass(attach(s, psychic));
  s = pass(s);
  const hit = attack(resume(s), "E0800");
  expect(active(hit, "B").damageCounters).toBe(heads * 2);
  expect(hit.events.findLast((event) => event.type === "coinFlipped")?.flips).toEqual([
    ...Array<boolean>(heads).fill(true),
    false,
  ]);
  resume(hit);
});

test.each([0, 2])("老翁龙: 基础 30 加 %i 次正面 ×30", (heads) => {
  let s = start([drampa, psychic, psychic], {
    B: [defender],
    tape: [...Array<boolean>(heads).fill(true), false],
  });
  s = pass(attach(s, psychic));
  s = pass(s);
  s = attach(s, psychic);
  const hit = attack(resume(s), "E1329");
  expect(active(hit, "B").damageCounters).toBe(3 + heads * 3);
  resume(hit);
});

test("灵界面具: 对手招式受伤后由攻击方自己选弃，手牌私密、冷恢复和回放一致", () => {
  let s = start([swablu, psychic, grass], { B: [defender, mask], tape: [true, false] });
  s = pass(attach(s, psychic));
  s = act(s, { kind: "tool", card: hand(s, "B", mask), target: 0 });
  s = pass(s);
  const hit = attack(s, "E0800");
  expect(hit.window).toBe("A6");
  expect(active(hit, "B").damageCounters).toBe(2);
  const p = prompt(hit, "A");
  expect(p).toMatchObject({ kind: "select_cards", seat: "A", zone: "hand", exact: 1 });
  expect(p.options).toEqual(handRefs(hit, "A"));
  for (const observer of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const)
    expect(readMatch(hit, observer, DEFAULT_RULE_SCRIPTS)).toMatchObject({
      prompt: null,
      promptMeta: null,
      players: { A: { hand: null } },
    });
  const decision = { kind: "select_cards" as const, cards: [hand(hit, "A", grass)] };
  const resolved = answer(resume(hit), "A", decision);
  expect(resolved).toEqual(answer(hit, "A", decision));
  expect(resolved.players.A.discard.map((id) => resolved.instances[id]!.printId)).toContain(grass);
  expect(resolved.players.B.discard).toEqual([]);
  resume(resolved);
});
