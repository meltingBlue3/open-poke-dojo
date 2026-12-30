import { rulesPosition } from "@open-poke-dojo/rules";
import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import {
  advanceMatch,
  legalActions,
  readMatch,
  queryAttackDamageModifiers,
  type MatchState,
} from "@open-poke-dojo/engine";
import {
  active,
  attach,
  attack,
  can,
  cycle,
  outside,
  play,
  prints,
  prompt,
  reject,
  resume,
  select,
} from "./batch-fixture.js";
import { act, hand, input } from "./match.js";
import { start } from "./m51a-fixture.js";

const chuck = "cn:13125",
  riolu = "cn:13103",
  fighting = "cn:12656",
  psychic = "cn:12655",
  foe = "cn:13100";

function recovery(s: MatchState) {
  return legalActions(s, s.current, DEFAULT_RULE_SCRIPTS).filter((a) => a.kind === "card_action");
}

function opened() {
  let s = start([riolu, chuck, chuck, fighting, fighting, psychic, psychic], {
    B: [foe, foe],
    benchB: [1],
  });
  s = attach(s, fighting);
  return attach(cycle(s), fighting);
}

test("Chuck's recovery is an exact private cost, independently of Supporter usage", () => {
  let s = opened();
  expect(recovery(s)).toEqual([]);
  s = play(s, chuck);
  const source = s.players.A.discard[0]!;
  expect(prints(s, [source])).toEqual([chuck]);
  expect(s.players.A.supporterUsed).toBe(true);
  expect(recovery(s)).toEqual([
    {
      kind: "card_action",
      scriptId: "discard.recover",
      sourceRef: "discard-A-" + s.commitVersion + "-0",
    },
  ]);
  expect(legalActions(s, "B", DEFAULT_RULE_SCRIPTS)).not.toContainEqual(recovery(s)[0]);
  expect(
    advanceMatch(
      s,
      input(s, "A", {
        type: "action",
        action: {
          kind: "card_action",
          scriptId: "discard.recover",
          sourceRef: "discard-A-" + s.commitVersion + "-1",
        },
      }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  s = act(s, recovery(s)[0]!);
  expect(s.players.A.discard).toContain(source);
  const p = prompt(s);
  expect(p).toMatchObject({
    kind: "select_cards",
    zone: "hand",
    filterDesc: "discard_cost",
    exact: 2,
  });
  const sameName = hand(s, "A", chuck),
    cost = String(p.options[0]);
  expect(p.options).not.toContain(sameName);
  reject(s, [sameName, cost]);
  reject(s, [cost, cost]);
  reject(s, [cost]);
  expect(
    advanceMatch(
      s,
      input(s, "B", {
        type: "decision",
        decision: {
          kind: "select_cards",
          cards: p.options.slice(0, 2).map(String),
        },
      }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  for (const observer of outside) {
    const view = readMatch(s, observer, DEFAULT_RULE_SCRIPTS);
    if ("prompt" in view) {
      expect(view.prompt).toBeNull();
      expect(view.players.A.hand).toBeNull();
      expect(view.promptMeta).toBeNull();
    }
  }
  const restored = resume(s);
  s = select(s, psychic, psychic);
  expect(s).toEqual(select(restored, psychic, psychic));
  expect(s.players.A.hand).toContain(source);
  expect(prints(s, s.players.A.discard)).toEqual([psychic, psychic]);
  expect(s.players.A.supporterUsed).toBe(true);
  expect(can(s, chuck)).toBe(false);
  for (const observer of outside) {
    const view = readMatch(s, observer, DEFAULT_RULE_SCRIPTS);
    if ("events" in view)
      expect(view.events).toContainEqual({
        type: "cardsRevealed",
        seat: "A",
        prints: [chuck],
      });
  }
  resume(s);
});

test("recovering before Supporter play leaves the turn allowance and ordinary damage effect intact", () => {
  let s = play(opened(), chuck);
  s = cycle(s);
  expect(s.players.A.supporterUsed).toBe(false);
  s = act(s, recovery(s)[0]!);
  s = select(s, psychic, psychic);
  expect(s.players.A.supporterUsed).toBe(false);
  expect(can(s, chuck)).toBe(true);
  s = play(s, chuck);
  expect(s.players.A.supporterUsed).toBe(true);
  expect(queryAttackDamageModifiers(rulesPosition(s), active(s), active(s, "B")).attacker).toBe(30);
  expect(
    queryAttackDamageModifiers(rulesPosition(s), active(s), s.players.B.bench[0]!).attacker,
  ).toBe(0);
  s = attack(s, "D1110");
  expect(s.events.findLast((e) => e.type === "damage")?.trace.D2).toBe(80);
  expect(active(s, "B").damageCounters).toBe(8);
  resume(s);
});

test("non-Fighting attackers never receive the ordinary Supporter damage modifier", () => {
  let s = start(["cn:13094", chuck, psychic], { B: [foe] });
  s = play(cycle(attach(s, psychic)), chuck);
  expect(queryAttackDamageModifiers(rulesPosition(s), active(s), active(s, "B")).attacker).toBe(0);
  s = attack(s, "D1158");
  expect(s.events.findLast((e) => e.type === "damage")?.trace.D2).toBe(10);
  resume(s);
});
