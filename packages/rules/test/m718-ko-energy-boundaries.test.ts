import {
  Energy,
  attachmentUnits,
  pokemon,
  other,
  type AttackSlotDefinition,
  type CardDefinition,
  type CardScript,
  type EffectNode,
  type ScriptPromptContext,
  type RuleContext,
} from "@open-poke-dojo/engine";
import { expect, test } from "vitest";
import { basic, duel, identity, slot } from "./duel.js";

const attack = { kind: "attack", attack: "hit" } as const;
const pass = { kind: "pass" } as const;
const hit = { id: "hit", name: "Hit", cost: [], damage: 100 };
const water: CardDefinition = {
  ...identity("water"),
  category: "energy",
  basic: true,
  provides: [Energy.Water],
};
const two: CardDefinition = {
  ...identity("two water"),
  category: "energy",
  basic: false,
  provides: [Energy.Water, Energy.Water],
};
const probe: CardScript = {
  id: "test.must-not-reserve",
  onKnockoutEnergy() {
    throw Error("incorrect K2 energy reservation");
  },
  effectExecute() {
    throw Error("incorrect K2 response");
  },
};
const prevent: CardScript = {
  id: "test.prevent",
  wouldSurviveLethalHit: ({ host, target, full }) => host === target && full,
};
const counters: CardScript = {
  id: "test.counters",
  effectExecute({ seat, s, ops, result }) {
    const rival = other(seat);
    ops.flow.complete(
      result(ops.board.dealEffectCounters({ seat: rival, id: s.players[rival].active!.id }, 1)),
    );
  },
};
const bench = basic("observer", { abilities: [slot(probe.id)] });
function negative(move: AttackSlotDefinition, active = basic("victim"), self = false) {
  const user = basic("user", { attacks: [move] });
  const g = duel({
    A: [self ? user : active, bench, water],
    B: [self ? active : user],
    bench: { A: [1] },
    scripts: [probe, prevent, counters],
    tape: [false],
  });
  g.act({ kind: "attach", card: g.hand(0), target: 0 });
  if (!self) g.act(pass);
  g.act(attack);
  g.audit();
  return g;
}
const effectCases: [string, number, EffectNode][] = [
  ["direct knockout", 0, { kind: "behavior", id: "knockout.defender" }],
  ["nonlethal D6 plus counters", 90, { kind: "behavior", id: counters.id }],
  ["poison checkup", 90, { kind: "condition", side: "opponent", spec: { kind: "poison" } }],
  ["burn checkup", 80, { kind: "condition", side: "opponent", spec: { kind: "burn" } }],
];
test.each(effectCases)("does not reserve an energy response on %s", (_, damage, effect) => {
  const g = negative({ ...hit, damage, a5Effect: [effect] });
  expect(g.s.players.A.active).toBeNull();
  const ko = g.s.events.find((e) => e.type === "knockout");
  expect(ko).toMatchObject({
    seat: "A",
    origin: effect.kind === "condition" ? "checkup" : "attack",
  });
  expect(ko?.byAttackDamage).toBeUndefined();
  expect(g.prompt("B").kind).toBe("prize");
});
test("lethal self recoil is not damage by an opponent", () => {
  const g = negative({ ...hit, damage: 10, recoil: { user: 100 } }, basic("rival"), true);
  expect(g.s.events.find((e) => e.type === "knockout")).toMatchObject({
    seat: "A",
    byAttackDamage: true,
  });
  expect(g.prompt("B").kind).toBe("prize");
});
test("K2 survival precedes all energy reservations", () => {
  const g = negative(hit, basic("sturdy", { abilities: [slot(prevent.id)] }));
  expect(g.s.players.A.active?.damageCounters).toBe(9);
  expect(g.s.events.some((e) => e.type === "survival")).toBe(true);
  expect(g.s.events.some((e) => e.type === "knockout")).toBe(false);
});

function basicWater(ctx: RuleContext | ScriptPromptContext) {
  const target = ctx.knockoutEnergy!.target;
  return target.attachments.filter(
    (a) =>
      a.role === "basic_energy" &&
      attachmentUnits(ctx.s, target, a).some((u) => u.includes(Energy.Water)),
  );
}
const recover: CardScript = {
  id: "test.recover-basic",
  onKnockoutEnergy: ({ s, target }) => pokemon(s, target).attribute === Energy.Water,
  effectPrompt(ctx) {
    return basicWater(ctx).length ? ctx.prompt.choose({ values: [0, 1] }) : null;
  },
  effectExecute(ctx) {
    const { ops, answer, seat, result } = ctx;
    let n = 0;
    if (answer?.kind === "option" && answer.option)
      for (const a of basicWater(ctx))
        n += ops.board.detach({ seat, id: ctx.knockoutEnergy!.target.id }, a.card, "hand");
    ops.flow.complete(result(n));
  },
};
const watcher = basic("watcher", { abilities: [slot(recover.id)], hp: 200 });
const victim = basic("water host", { attribute: Energy.Water });
const spread = basic("spread", { attacks: [{ ...hit, targets: { all: true, benchDamage: 100 } }] });
test("one ability resolves once per lethal Water recipient, including the Bench, in controller order", () => {
  const g = duel({
    A: [victim, victim, watcher, water, water, two],
    B: [spread],
    bench: { A: [1, 2] },
    scripts: [recover],
  });
  for (const target of [0, 1, 0]) {
    g.act({ kind: "attach", card: g.hand(0), target });
    g.act(pass);
    if (g.s.players.A.active!.attachments.length < 2) g.act(pass);
  }
  const [active, special] = g.s.players.A.active!.attachments.map((a) => a.card);
  const benched = g.s.players.A.bench[0]!.attachments[0]!.card;
  g.act(attack);
  expect(g.prompt("A").options).toEqual([0, 1]);
  g.audit();
  g.decide("A", { kind: "choose_order", order: [1, 0] });
  g.audit();
  g.decide("A", { kind: "choose_option", option: 1 });
  expect(g.s.players.A.hand).toContain(benched);
  expect(g.s.players.A.hand).not.toContain(active);
  expect(g.s.players.A.discard).toEqual([]);
  g.audit();
  g.decide("A", { kind: "choose_option", option: 1 });
  expect(g.s.players.A.hand.slice(-2)).toEqual([benched, active]);
  expect(g.s.players.A.discard).toContain(special);
  expect(g.s.pendingPrizes).toHaveLength(2);
  expect(g.s.events.filter((e) => e.type === "returned")).toHaveLength(2);
  g.audit();
});

test("an opposing active ability suppresses the watching ability", () => {
  const block: CardScript = {
    id: "test.block",
    onQuerySuppression: ({ slot }) => slot.id === recover.id,
  };
  const g = duel({
    A: [victim, watcher, water],
    B: [basic("suppressor", { attacks: [hit], abilities: [slot(block.id)] })],
    bench: { A: [1] },
    scripts: [recover, block],
  });
  g.act({ kind: "attach", card: g.hand(0), target: 0 });
  g.act(pass);
  g.act(attack);
  expect(g.prompt("B").kind).toBe("prize");
  expect(g.s.events.some((e) => e.type === "returned")).toBe(false);
  g.audit();
});

test("a non-water victim with water energy is ineligible", () => {
  const g = duel({
    A: [basic("other"), watcher, water],
    B: [spread],
    bench: { A: [1] },
    scripts: [recover],
  });
  g.act({ kind: "attach", card: g.hand(0), target: 0 });
  g.act(pass);
  g.act(attack);
  expect(g.prompt("B").kind).toBe("prize");
  g.audit();
});

const share: CardScript = {
  id: "test.share-protected",
  onKnockoutEnergy: ({ target }) => target.attachments.some((a) => a.role === "basic_energy"),
  effectPrompt({ prompt, seat, knockoutEnergy }) {
    return prompt.selectAttachments({
      seat,
      host: knockoutEnergy!.target.id,
      reason: "move_basic_energy",
      filter: (a) => a.role === "basic_energy",
    });
  },
  effectExecute({ seat, answer, knockoutEnergy, ops, result }) {
    if (answer?.kind !== "attachments") throw Error("exhausted response executed");
    const moved = ops.board.transfer(
      { seat, id: answer.host },
      { seat, id: knockoutEnergy!.host.id },
      answer.cards[0]!,
    );
    ops.flow.complete(result(Number(moved)));
  },
};
test.each([true, false])(
  "mixed sources use the current effect's protection, ability first %s",
  (abilityFirst) => {
    const tool: CardDefinition = {
      ...identity("sharing"),
      category: "trainer",
      subtype: "pokemon_tool",
      requires: "none",
      effect: [],
      script: share.id,
    };
    const protectedHost = { ...victim, protections: { preventTrainerEffects: true } };
    const g = duel({
      A: [protectedHost, watcher, tool, water, two],
      B: [basic("attacker", { attacks: [hit] })],
      bench: { A: [1] },
      scripts: [recover, share],
    });
    g.act({ kind: "tool", card: g.hand(0), target: 1 });
    g.act({ kind: "attach", card: g.hand(0), target: 0 });
    g.act(pass);
    g.act(pass);
    g.act({ kind: "attach", card: g.hand(0), target: 0 });
    const [first, second] = g.s.players.A.active!.attachments.map((a) => a.card);
    g.act(pass);
    g.act(attack);
    g.audit();
    g.decide("A", { kind: "choose_order", order: abilityFirst ? [0, 1] : [1, 0] });
    if (!abilityFirst) {
      const p = g.prompt("A");
      expect(p.kind).toBe("select_cards");
      g.decide("A", { kind: "select_cards", cards: [p.candidates![0]!.searchRef] });
      expect(g.s.players.A.active?.attachments).toHaveLength(2);
    }
    g.audit();
    g.decide("A", { kind: "choose_option", option: 1 });
    expect(g.s.players.A.hand).toContain(first);
    expect(g.s.players.A.discard).toContain(second);
    expect(g.s.players.A.bench[0]!.attachments).toHaveLength(1);
    expect(g.prompt("B").kind).toBe("prize");
    g.audit();
  },
);

test("printed scripts, non-tool attachments and the attacking side cannot respond", () => {
  const g = duel({
    A: [{ ...victim, script: probe.id }, basic("bench"), { ...two, script: probe.id }],
    B: [basic("attacker", { attacks: [hit], abilities: [slot(probe.id)] })],
    bench: { A: [1] },
    scripts: [probe],
  });
  g.act({ kind: "attach", card: g.hand(0), target: 0 });
  g.act(pass);
  g.act(attack);
  expect(g.prompt("B").kind).toBe("prize");
  g.audit();
});
