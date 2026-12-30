import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, it } from "vitest";
import { advanceMatch, lookup, type AttackSlotDefinition } from "@open-poke-dojo/engine";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import { command, currentPrompt, opening } from "../src/index.js";
import {
  actions,
  active,
  answer,
  attack,
  attach,
  auto,
  cold,
  config,
  pass,
  pick,
  tool,
} from "./scenarios.js";

function setup(native: AttackSlotDefinition[]) {
  const c = config(["cn:30006", "cn:30001"], ["cn:9100", "cn:31004", "cn:209"]);
  const user = lookup(c.content, "cn:30006"),
    defender = lookup(c.content, "cn:9100"),
    grant = lookup(c.content, "cn:31004");
  if (
    user.category !== "pokemon" ||
    defender.category !== "pokemon" ||
    grant.category !== "trainer"
  )
    throw Error("fixture");
  user.attacks = [
    { id: "copy", name: "借用", copy: { from: "opponent" as const }, damage: 0, cost: [11, 11] },
  ];
  user.attribute = 5;
  defender.attacks = native;
  defender.weakness = { attribute: 5, factor: 2 };
  defender.resistance = null;
  defender.hp = 250;
  grant.grantedAttacks = [{ id: "grant", name: "授予", cost: [], damage: 50 }];
  return pass(tool(pass(attach(opening(c, [], [2]), "cn:30001")), "cn:31004"));
}
const aim: AttackSlotDefinition = {
  id: "aim",
  name: "瞄准",
  cost: [1, 1, 1, 1],
  damage: 10,
  targets: { zone: "any_opponent" },
  damageExpr: { kind: "mul", factor: 20, expr: { kind: "bench_count", scope: "both" } },
  a5Effect: [{ kind: "draw_cards", count: 1 }],
};
const copy: AttackSlotDefinition = {
  id: "another",
  name: "转借",
  cost: [],
  damage: 0,
  copy: { from: "opponent" as const },
};

it("resumes one attack through A3 selection and A4 targeting, paying only the declared cost", () => {
  const a = cold(attack(setup([copy, aim]), "copy"));
  expect(a.window).toBe("A3");
  expect(currentPrompt(a)).toMatchObject({
    kind: "resolve",
    reason: "copy_attack",
    options: ["aim"],
  });
  for (const observer of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const)
    expect(
      buildBattleViewEnvelope(a, observer, "online_matchmaking", () => "unused").prompt,
    ).toBeFalsy();
  expect(
    advanceMatch(a, command(a, "A", { kind: "resolve", index: 1 }), DEFAULT_RULE_SCRIPTS).status,
  ).toBe("rejected");
  const q = cold(pick(a));
  expect(currentPrompt(q)).toMatchObject({ reason: "damage_target" });
  const hit = (i: number) =>
    cold(answer(q, { kind: "select_target", target: String(currentPrompt(q).options[i]) }));
  const result = hit(0);
  expect(active(result, "B").damageCounters).toBe(6);
  expect(result.players.A.hand.length).toBe(a.players.A.hand.length + 1);
  expect(result.events.filter((e) => e.type === "attack")).toMatchObject([{ attack: "copy" }]);
  expect(result.events.filter((e) => e.type === "attackCopied")).toMatchObject([
    { seat: "A", attack: "aim" },
  ]);
  const replayView = buildBattleViewEnvelope(
    result,
    { role: "public_replay" },
    "online_matchmaking",
    () => "unused",
  );
  expect(replayView.recentEvents).toEqual(
    expect.arrayContaining([
      { type: "attack", seat: "A", attack: "copy", print: "cn:30006" },
      { type: "attackCopied", seat: "A", attack: "aim", print: "cn:9100" },
    ]),
  );
  expect(replayView.view.eventTurns).toHaveLength(replayView.recentEvents.length);
  expect(JSON.stringify(replayView)).not.toContain(active(result, "A").id);
  expect(JSON.stringify(replayView)).not.toContain(active(result, "B").id);
  expect(result.events.filter((e) => e.type === "window" && e.window === "A2")).toHaveLength(1);
  expect(hit(1).players.B.bench[0]?.damageCounters).toBe(3);
});

it("locks the selected source through a pre-damage switch even after it leaves the Active Spot", () => {
  const move: AttackSlotDefinition = {
    id: "switch",
    name: "切换",
    cost: [],
    damage: 20,
    preDamageSwitch: "self",
  };
  const s = cold(pick(attack(setup([move]), "copy")));
  const q = cold(pick(s));
  expect(q.next.type).toBe("auto_continue");
  expect(active(cold(auto(q)), "B").damageCounters).toBe(2);
});

it("never starts a nested copy chain and never borrows a tool-granted move", () => {
  const s = setup([copy]);
  expect(actions(s)).not.toContainEqual({ kind: "attack", attack: "copy" });
  expect(
    advanceMatch(s, command(s, "A", { kind: "attack", attack: "copy" }), DEFAULT_RULE_SCRIPTS)
      .status,
  ).toBe("rejected");
});
