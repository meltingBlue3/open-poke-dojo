import { expect, it } from "vitest";
import { type EffectNode, type CardDefinition } from "@open-poke-dojo/engine";
import { materialize, DEFAULT_RULE_SCRIPTS, standardRuleset } from "../src/index.js";
import { basic, order, scenario } from "./duel.js";
import { G, source, play, check, notPlayable, testGame, hit, pass } from "./m71-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";

const stamp = source("GC-001564"),
  catcher = source("GC-001520"),
  active = basic("low HP", { hp: 10 }),
  backup = basic("backup");
const loss: ScenarioStep[] = [
  pass,
  hit("ko"),
  { decide: ["B", { kind: "prize", slot: 0 }] },
  { decide: ["A", { kind: "promote", bench: 0 }] },
];
const striker = (effects: EffectNode[] = []) =>
  basic("opponent", {
    attacks: [{ id: "ko", name: "knockout", damage: 20, cost: [], a5Effect: effects }],
  });
it("Unfair Stamp cannot be played before an opposing-turn knockout", () => {
  testGame([active, stamp], [notPlayable(stamp), pass, pass, notPlayable(stamp)]);
});
it("Unfair Stamp reshuffles both hands then deals exactly 5 and 2", () => {
  testGame(
    [active, backup, stamp],
    [
      ...loss,
      play(stamp),
      check((s) => {
        expect(s.players.A.hand).toHaveLength(5);
        expect(s.players.B.hand).toHaveLength(2);
        expect(s.random.requests).toBe(5);
      }),
    ],
    { B: [striker()], bench: { A: [1] }, tape: [order(51), order(54)] },
  );
});
it("Unfair Stamp shuffles the now-empty hand and draws only available cards on both sides", () => {
  const move: EffectNode[] = [
    { kind: "draw_cards", side: "opponent", count: 44 },
    { kind: "move_hand", side: "opponent", destination: "discard", count: "all" },
    { kind: "draw_cards", side: "self", count: 46 },
    { kind: "move_hand", side: "self", destination: "discard", count: "all" },
  ];
  testGame(
    [active, backup, ...Array<CardDefinition>(56).fill(G), stamp, G],
    [
      ...loss,
      check((s) => expect(s.players.A.hand).toHaveLength(1)),
      play(stamp),
      check((s) => {
        expect(s.players.A.hand).toHaveLength(1);
        expect(s.players.B.hand).toHaveLength(1);
        expect(s.players.A.deck).toHaveLength(0);
        expect(s.players.B.deck).toHaveLength(0);
        expect(s.random.requests).toBe(5);
      }),
    ],
    { B: [striker(move)], bench: { A: [1] }, tape: [order(1), order(1)] },
  );
});
it("ACE SPEC admission rejects duplicate stamps and Stamp with Prime Catcher", () => {
  const config = scenario({ A: [active, stamp, catcher, G], B: [active] });
  const content = config.content,
    rules = { ...standardRuleset, format: "standard" as const };
  const id = (c: CardDefinition) =>
    Object.values(content.prints).find((p) => p.gameplayId === c.gameplayId)!.printId;
  for (const p of Object.values(content.prints)) p.formats = ["standard"];
  const one = [id(active), id(stamp), ...Array<string>(58).fill(id(G))];
  const allowed = (roster: string[]) =>
    materialize(content, rules, { A: roster, B: one }, DEFAULT_RULE_SCRIPTS);
  expect(allowed(one)).not.toBeNull();
  expect(allowed([id(stamp), ...one.slice(0, 59)])).toBeNull();
  expect(allowed([id(catcher), ...one.slice(0, 59)])).toBeNull();
});
