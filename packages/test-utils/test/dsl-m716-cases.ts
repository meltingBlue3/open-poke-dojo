import { expect, test } from "vitest";
import {
  advanceMatch,
  createMatch,
  handRefs,
  isSelfKnockoutAbility,
  legalActions,
  other,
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
import {
  catalogFor,
  checkState,
  drive,
  energy,
  mon,
  trainer,
} from "./dsl-composability-fixture.js";

const id = "probe.m716";
const probe: CardScript = {
  id,
  benchSuppression: true,
  validateParams: (p) => !!p && ["damp", "move", "stadium", "damage"].includes(String(p.mode)),
  onQuerySuppression: ({ slot, s, params }) =>
    params?.mode === "damp" && isSelfKnockoutAbility(slot, s.behaviors),
  onQueryDamage: ({ params, step }) =>
    params?.mode === "move" && step === "D2" ? { delta: 10 } : undefined,
  effectPrompt({ s, seat, prompt }, p) {
    if (p?.mode === "stadium") return s.stadium ? prompt.choose({ values: [0, 1] }) : null;
    return s.players[other(seat)].bench.length
      ? prompt.selectEntities({ seat: other(seat), zone: "bench", reason: "damage_target" })
      : null;
  },
  effectExecute({ ops, seat, result, answer }) {
    let count = 0;
    if (answer?.kind === "option" && answer.option) count = Number(ops.board.discardStadium());
    if (answer?.kind === "entity")
      count = ops.board.dealAttackDamage({ seat: other(seat), id: answer.entity }, 30);
    ops.flow.complete(result(count));
  },
};
const scripts = createRulesScriptSet([probe]);
const ref = (mode: string) => ({ id, params: { mode } });
function configuration(bench: string[]): MatchConfig {
  const defs = [
    {
      ...mon("user"),
      abilities: [
        {
          id: "bomb",
          name: "bomb",
          quota: "entity",
          activation: {
            trigger: "manual",
            effect: [{ kind: "optional", nodes: [{ kind: "behavior", id: "knockout.source" }] }],
          },
        },
      ],
      attacks: [
        {
          id: "move",
          name: "move",
          cost: [],
          damage: 30,
          script: ref("move"),
          preDamageEffect: [{ kind: "behavior", ...ref("stadium") }],
          preDamageCount: { step: 0, per: 30 },
          a5Effect: [
            { kind: "behavior", ...ref("damage") },
            {
              kind: "dependent",
              step: 0,
              nodes: [{ kind: "optional", nodes: [{ kind: "draw_cards", count: 1 }] }],
            },
          ],
        },
      ],
    },
    { ...mon("source"), abilities: [{ id: "field", name: "field", script: ref("damp") }] },
    trainer("field", [], "suppress_energy"),
    mon("defender"),
    mon("ordinary"),
    { ...mon("protected"), ruleTags: ["tera"] },
    energy("basic"),
  ].map((d) => definition.parse(d));
  const deck = (head: string[]) => [...head, ...Array<string>(60 - head.length).fill("cn:7")];
  const config: MatchConfig = {
    matchId: "dsl-m716",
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
    decks: { A: deck(["cn:1", "cn:2", "cn:3"]), B: deck(["cn:4", ...bench]) },
    random: { version: "scripted-tape-v1", tape: [true, permutation(), permutation()] },
  };
  expect(auditContentBundle(config.content, catalogFor(defs), [], config.rules, scripts)).toEqual({
    ok: true,
    errors: [],
    blockedPairs: [],
  });
  return config;
}

// A4 offers two paths only when a stadium exists. A5 opens a further optional branch
// exactly when the selected target actually took damage, even across a cold continuation.
test.each([
  { label: "empty", bench: [], stadium: false, paths: 1 },
  { label: "Tera", bench: ["cn:6"], stadium: true, paths: 2 },
  { label: "ordinary", bench: ["cn:5"], stadium: true, paths: 4 },
  { label: "mixed", bench: ["cn:6", "cn:5"], stadium: true, paths: 6 },
])(
  "M7.16 P1-P4: Bench suppression, parameterized A4 and dependent A5 ($label)",
  ({ bench, stadium, paths }) => {
    let s = createMatch(configuration(bench), scripts).state;
    function apply(seat: SeatId, intent: Action | Decision) {
      const result = advanceMatch(s, command(s, seat, intent), scripts);
      if (result.status !== "candidate") throw Error(result.status + " " + intent.kind);
      s = result.state;
    }
    apply("A", { kind: "order", choice: "first" });
    for (const seat of ["A", "B"] as const) {
      const refs = handRefs(s, seat);
      apply(seat, {
        kind: "placement",
        active: refs[0]!,
        bench: refs.slice(1, seat === "A" ? 2 : 1 + bench.length),
      });
    }
    if (stadium) apply("A", { kind: "stadium", card: handRefs(s, "A")[0]! });
    s = checkState(s, scripts);
    expect(legalActions(s, "A", scripts)).not.toContainEqual({
      kind: "ability",
      target: 0,
      slot: "bomb",
    });
    apply("A", { kind: "attack", attack: "move" });
    expect(drive(s, scripts)).toBe(paths);
  },
);
