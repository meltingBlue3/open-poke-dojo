import { expect, test } from "vitest";
import {
  advanceMatch,
  createMatch,
  handRefs,
  type Action,
  type CardScript,
  type Decision,
  type MatchConfig,
  type SeatId,
} from "@open-poke-dojo/engine";
import { createRulesScriptSet } from "@open-poke-dojo/rules";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { definition } from "../../cards/src/package/definition.js";
import { command, permutation } from "../src/index.js";
import { catalogFor, checkState, drive, energy, mon } from "./dsl-composability-fixture.js";

const id = "probe.m718";
const probe: CardScript = {
  id,
  validateParams: (p) => p?.from === "active",
  onKnockoutEnergy: ({ s, seat, host, target, params }) =>
    params?.from === "active" && host !== target && target === s.players[seat].active,
  effectPrompt({ knockoutEnergy, prompt, seat }) {
    return prompt.selectAttachments({
      seat,
      host: knockoutEnergy!.target.id,
      min: 0,
      max: 1,
      reason: "move_basic_energy",
      filter: (a) => a.role === "basic_energy",
    });
  },
  effectExecute({ knockoutEnergy, seat, answer, ops, result }) {
    const card = answer?.kind === "attachments" && answer.cards[0];
    const moved =
      card &&
      ops.board.transfer({ seat, id: answer.host }, { seat, id: knockoutEnergy!.host.id }, card);
    ops.flow.complete(result(Number(!!moved)));
  },
};
const scripts = createRulesScriptSet([probe]);
function setup(): MatchConfig {
  const defs = [
    mon("victim"),
    {
      ...mon("ally"),
      abilities: [{ id: "rescue", name: "rescue", script: { id, params: { from: "active" } } }],
    },
    {
      ...mon("attacker"),
      attacks: [
        {
          id: "hit",
          name: "hit",
          cost: [],
          damage: 100,
          a5Effect: [{ kind: "sequence", nodes: [{ kind: "draw_cards", side: "self", count: 1 }] }],
        },
      ],
    },
    energy("basic"),
  ].map((d) => definition.parse(d));
  const deck = (head: string[]) => [...head, ...Array<string>(60 - head.length).fill("cn:4")];
  const config: MatchConfig = {
    matchId: "dsl-m718",
    rules: {
      version: "probe",
      benchSize: 5,
      deckSize: 60,
      prizeCount: 6,
      copyLimit: 4,
      firstTurn: { attack: true, supporter: false },
      granular: true,
    },
    content: {
      version: "probe",
      definitions: Object.fromEntries(defs.map((d) => [d.gameplayId, d])),
      prints: Object.fromEntries(
        defs.map((d, i) => [
          "cn:" + (i + 1),
          { printId: "cn:" + (i + 1), gameplayId: d.gameplayId, formats: ["probe"] },
        ]),
      ),
    },
    decks: { A: deck(["cn:1", "cn:2"]), B: deck(["cn:3"]) },
    random: { version: "scripted-tape-v1", tape: [true, permutation(), permutation()] },
  };
  expect(auditContentBundle(config.content, catalogFor(defs), [], config.rules, scripts)).toEqual({
    ok: true,
    errors: [],
    blockedPairs: [],
  });
  return config;
}
test("M7.18 P1: an observer ability requires a registered executor and valid parameters", () => {
  const { content, rules } = setup();
  const catalog = catalogFor(Object.values(content.definitions));
  for (const bad of [
    { ...probe, validateParams: () => false },
    { id, onKnockoutEnergy: probe.onKnockoutEnergy! },
  ]) {
    const audit = auditContentBundle(content, catalog, [], rules, createRulesScriptSet([bad]));
    expect(audit.ok).toBe(false);
  }
});
test.each([false, true])(
  "M7.18 P1-P4: A5 sequence, K2 optional transfer, prize and promotion (energy %s)",
  (attached) => {
    let s = createMatch(setup(), scripts).state;
    function apply(seat: SeatId, intent: Action | Decision) {
      const next = advanceMatch(s, command(s, seat, intent), scripts);
      if (next.status !== "candidate") throw Error(intent.kind + " " + next.status);
      s = next.state;
    }
    apply("A", { kind: "order", choice: "first" });
    for (const seat of ["A", "B"] as const) {
      const hand = handRefs(s, seat);
      apply(seat, { kind: "placement", active: hand[0]!, bench: seat === "A" ? [hand[1]!] : [] });
    }
    if (attached) apply("A", { kind: "attach", card: handRefs(s, "A")[0]!, target: 0 });
    apply("A", { kind: "pass" });
    s = checkState(s, scripts);
    apply("B", { kind: "attack", attack: "hit" });
    expect(drive(s, scripts)).toBe(attached ? 12 : 6);
  },
  30000,
);
