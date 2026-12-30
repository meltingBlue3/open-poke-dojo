import {
  collectDefinitionScripts,
  findScriptResolutionErrors,
  openMatch,
  readMatch,
  scriptId,
  scriptParams,
  type CardScript,
  type ScriptParams,
  type ScriptRef,
} from "@open-poke-dojo/engine";
import { expect, test } from "vitest";
import { createRulesScriptSet, materialize } from "../src/index.js";
import { basic, duel, observers, scenario, slot } from "./duel.js";
import { source } from "./m71-fixture.js";

const id = "test.bind";
const bind = (params: ScriptParams) => ({ id, params });
const script: CardScript = {
  id,
  validateParams(params) {
    if (!params) return true;
    expect(Object.isFrozen(params)).toBe(true);
    expect(() => {
      params.bonus = 900;
    }).toThrow();
    return params.bonus === undefined || (typeof params.bonus === "number" && params.bonus > 0);
  },
  onQueryDamage({ params, step, seat, s }) {
    if (step !== "D2" || seat !== s.current) return;
    if (params) expect(Object.isFrozen(params)).toBe(true);
    if (params)
      expect(() => {
        params.bonus = 999;
      }).toThrow();
    return { delta: Number(params?.bonus ?? 10) };
  },
  onQueryCanAttack: ({ params, move, zone }) =>
    params?.lock === move.id || (zone === "attack" && params?.blocked) ? false : undefined,
  onQuerySuppression: ({ params, slot }) => slot.id === params?.suppress,
  didMoveToActive: ({ params }) =>
    params?.draw
      ? {
          kind: "effects",
          nodes: [
            { kind: "optional", nodes: [{ kind: "draw_cards", count: Number(params.draw) }] },
          ],
        }
      : undefined,
};
const hit = { id: "hit", name: "Hit", damage: 10, cost: [] };
const attack = { kind: "attack", attack: "hit" } as const;

function equipped(cardRef: ScriptRef, abilityRef: ScriptRef, attackRef: ScriptRef) {
  return basic("equipped", {
    script: cardRef,
    abilities: [{ ...slot("entry"), script: abilityRef }],
    attacks: [
      { ...hit, script: attackRef },
      { ...hit, id: "locked", script: bind({ blocked: true }) },
    ],
  });
}

test("audit and opening validate every binding before deduplicating its registered ID", () => {
  const scripts = createRulesScriptSet([script]);
  const bad = bind({ bonus: -10 });
  const card = equipped(bad, bad, bad);
  const config = scenario({ A: [card], B: [basic("other")] });
  const { requirements, errors } = collectDefinitionScripts(card, scripts);
  expect(requirements).toEqual([{ id, requiresEffectExecute: false }]);
  expect(errors).toHaveLength(3);
  expect(errors.every((e) => e.includes("invalid script parameters: " + id))).toBe(true);
  expect(findScriptResolutionErrors(config.content, undefined, scripts)).toEqual(errors);
  expect(materialize(config.content, config.rules, config.decks, scripts)).toBeNull();
  expect(
    openMatch({ ...config, rules: { ...config.rules, strictCombinationAdmission: true } }, scripts)
      .status,
  ).toBe("unresolved_ruling");
});

test.each(["GC-001524", "GC-001700"])(
  "passive %s must supply required parameters even in shorthand",
  (key) => {
    const scripts = createRulesScriptSet();
    const card = source(key);
    const id = scriptId(card.script)!;
    expect(collectDefinitionScripts(card, scripts).errors).toEqual([]);
    for (const ref of [id, { id }]) {
      const config = scenario({
        A: [basic("host"), { ...card, script: ref }],
        B: [basic("other")],
      });
      expect(findScriptResolutionErrors(config.content, undefined, scripts)).toEqual([
        expect.stringContaining("invalid script parameters: " + id),
      ]);
      expect(materialize(config.content, config.rules, config.decks, scripts)).toBeNull();
      expect(
        openMatch(
          { ...config, rules: { ...config.rules, strictCombinationAdmission: true } },
          scripts,
        ).status,
      ).toBe("unresolved_ruling");
    }
  },
);

test("the same ID has independent card, ability and attack parameters through a cold decision", () => {
  const card = equipped(
    bind({ bonus: 10 }),
    bind({ draw: 2, bonus: 20, suppress: "stop" }),
    bind({ bonus: 30, label: "secret-param" }),
  );
  const rival = basic("other", { abilities: [{ ...slot("stop"), script: bind({ lock: "hit" }) }] });
  const g = duel({
    A: [basic("lead", { retreat: 0 }), card],
    B: [rival],
    bench: { A: [1] },
    scripts: [script],
  });
  const opening = openMatch(JSON.parse(JSON.stringify(g.config)), g.scripts);
  const frozen = opening.context.config.content.definitions.equipped!;
  expect(frozen).toEqual(card);
  expect(Object.isFrozen(scriptParams(frozen.script))).toBe(true);
  expect(scriptId(frozen.script)).toBe(id);
  expect(g.rejected(attack)).toBe("rejected");
  const deck = g.s.players.A.deck.length;
  g.act({ kind: "retreat", bench: 0, discard: [] });
  expect(g.prompt("A").kind).toBe("choose_option");
  g.audit();
  g.decide("A", { kind: "choose_option", option: 1 });
  expect(g.s.players.A.deck).toHaveLength(deck - 2);
  expect(g.rejected({ kind: "attack", attack: "locked" })).toBe("rejected");
  g.act(attack);
  expect(g.s.players.B.active!.damageCounters).toBe(7);
  for (const observer of observers)
    expect(JSON.stringify(readMatch(g.s, observer, g.scripts))).not.toContain("secret-param");
  g.audit();
});

test("bare IDs and objects with no params use the same default hooks", () => {
  for (const ref of [id, { id }]) {
    expect(scriptId(ref)).toBe(id);
    expect(scriptParams(ref)).toBeUndefined();
    const g = duel({ A: [equipped(ref, ref, ref)], B: [basic("other")], scripts: [script] });
    g.act(attack);
    expect(g.s.players.B.active!.damageCounters).toBe(4);
    g.audit();
  }
});

test("a shared card_action ID resolves the binding that offered the action and spends its quota", () => {
  const use: CardScript = {
    id: "test.bound-action",
    legalMainActions: ({ params, action }) => (params?.enabled ? [action()] : []),
    effectExecute({ ops, seat, result }, params) {
      ops.flow.complete(result(ops.zones.draw(seat, Number(params?.draw))));
    },
  };
  const lead = basic("dual", {
    script: { id: use.id, params: { enabled: false, draw: 1 } },
    abilities: [
      { ...slot("once", "entity"), script: { id: use.id, params: { enabled: true, draw: 2 } } },
    ],
  });
  const g = duel({ A: [lead], B: [basic("rival")], scripts: [use] });
  const before = g.s.players.A.deck.length;
  const offers = () => g.actions().filter((a) => a.kind === "card_action");
  expect(offers()).toHaveLength(1);
  g.act(offers()[0]!);
  expect(g.s.players.A.deck.length).toBe(before - 2);
  expect(offers()).toEqual([]);
  g.audit();
  const ambiguous = duel({
    A: [lead],
    B: [basic("rival")],
    scripts: [{ ...use, legalMainActions: ({ action }) => [action()] }],
  });
  const shared = ambiguous.actions().find((a) => a.kind === "card_action")!;
  expect(ambiguous.rejected(shared)).toBe("unresolved_ruling");
  expect(ambiguous.s.players.A.deck.length).toBe(before);
  ambiguous.audit();
});

test("the declaration hook gets the attack binding even when the card uses the same ID", () => {
  const declare: CardScript = {
    id: "test.declare",
    didDeclareAttack({ params, ops, seat }) {
      expect(Object.isFrozen(params)).toBe(true);
      ops.zones.draw(seat, Number(params?.draw));
    },
  };
  const user = basic("declare", {
    script: { id: declare.id, params: { draw: 1 } },
    attacks: [{ ...hit, script: { id: declare.id, params: { draw: 2 } } }],
  });
  const g = duel({ A: [user], B: [basic("rival")], scripts: [declare] });
  const before = g.s.players.A.deck.length;
  g.act(attack);
  expect(g.s.players.A.deck.length).toBe(before - 2);
  g.audit();
});

test("A6 orders two bindings on one source and restores the right parameters after each prompt", () => {
  const response: CardScript = {
    id: "test.bound-response",
    didTakeAttackDamage: ({ host, target, params }) => host === target && !!params?.draw,
    effectPrompt: ({ prompt }, p) => prompt.choose({ values: [0, Number(p?.draw)] }),
    effectExecute({ ops, seat, result, answer }, p) {
      const draw = answer?.kind === "option" && answer.option === p?.draw ? Number(p.draw) : 0;
      ops.flow.complete(result(ops.zones.draw(seat, draw)));
    },
  };
  const binding = (draw: number) => ({ id: response.id, params: { draw } });
  const defender = basic("respond", {
    script: binding(1),
    abilities: [{ ...slot("second"), script: binding(2) }],
  });
  const g = duel({ A: [basic("user")], B: [defender], scripts: [response] });
  const before = g.s.players.B.deck.length;
  g.act(attack);
  expect(g.prompt("B").kind).toBe("choose_order");
  g.audit();
  g.decide("B", { kind: "choose_order", order: [1, 0] });
  for (const option of [2, 1]) {
    expect(g.prompt("B").options).toEqual([0, option]);
    g.audit();
    g.decide("B", { kind: "choose_option", option });
  }
  expect(g.s.players.B.deck.length).toBe(before - 4);
  g.audit();
});
