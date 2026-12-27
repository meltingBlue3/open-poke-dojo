import {
  Energy,
  other,
  effectiveMaxHP,
  type CardDefinition,
  type CardScript,
  type EffectNode,
} from "@open-poke-dojo/engine";
import { expect, test } from "vitest";
import { basic, duel, identity, observers, order, slot } from "./duel.js";
import { readMatch } from "@open-poke-dojo/engine";

const attack = { kind: "attack", attack: "hit" } as const;
const move = { id: "hit", name: "Hit", cost: [], damage: 100 };
const step = (script: CardScript): EffectNode => ({ kind: "behavior", id: script.id });
const recoil: CardScript = {
  id: "test.recoil-on-success",
  effectExecute({ s, seat, result, ops }) {
    const rival = other(seat);
    const marked = ops.board.knockOut({ seat: rival, id: s.players[rival].active!.id });
    const actual = marked
      ? ops.board.dealAttackDamage({ seat, id: s.players[seat].active!.id }, 200)
      : 0;
    ops.flow.complete(result(actual));
  },
};

test.each([
  { label: "ordinary", protect: false, reduce: 0, shield: false, hp: 230, damage: 200 },
  { label: "effect protected", protect: true, reduce: 0, shield: false, hp: 230, damage: 0 },
  { label: "reduce recoil", protect: false, reduce: 30, shield: false, hp: 230, damage: 170 },
  { label: "prevent recoil", protect: false, reduce: 0, shield: true, hp: 230, damage: 0 },
  { label: "double knockout", protect: false, reduce: 0, shield: false, hp: 200, damage: 200 },
])("conditional attack recoil: $label", ({ protect, reduce, shield, hp, damage }) => {
  const user = basic("user", {
    hp,
    weakness: { attribute: Energy.Psychic, factor: 2 },
    resistance: { attribute: Energy.Psychic, amount: 30 },
    protections: { preventAttackDamage: shield },
    staticModifiers: [
      { kind: "damage_in", scope: "self", delta: -reduce },
      { kind: "damage_out", scope: "self", amount: 40 },
    ],
    attacks: [{ ...move, damage: 0, prizeBonus: { count: 2 }, a5Effect: [step(recoil)] }],
  });
  const rival = basic("target", { protections: { preventAttackEffects: protect } });
  const g = duel({ A: [user], B: [rival], scripts: [recoil] });
  g.act(attack);
  const hits = g.s.events.filter((e) => e.type === "damage");
  expect(hits).toHaveLength(damage ? 1 : 0);
  if (damage)
    expect(hits[0]).toMatchObject({
      seat: "A",
      lethal: damage >= hp,
      trace: { D1: 200, D2: 200, D3: null, D4: null, D5: damage, D6: damage },
    });
  const kos = g.s.events.filter((e) => e.type === "knockout");
  expect(kos).toHaveLength(protect ? 0 : damage >= hp ? 2 : 1);
  if (!protect) expect(kos.find((e) => e.seat === "B")).toMatchObject({ prizes: 1 });
  if (damage >= hp)
    expect(kos.find((e) => e.seat === "A")).toMatchObject({ prizes: 1, byAttackDamage: true });
  else expect(g.s.players.A.active?.damageCounters).toBe(damage / 10);
  expect(g.s.events.find((e) => e.type === "attackDamageRecipients")).toMatchObject({
    targets: [],
  });
  g.audit();
});

const storm: CardScript = {
  id: "test.discard-stadium",
  effectPrompt: ({ s, prompt }) => (s.stadium ? prompt.choose({ values: [0, 1] }) : null),
  effectExecute({ ops, answer, result }) {
    const discard = !answer || (answer.kind === "option" && answer.option === 1);
    ops.flow.complete(result(Number(discard && ops.board.discardStadium())));
  },
};
const stadium: CardDefinition = {
  ...identity("boost HP"),
  category: "trainer",
  subtype: "stadium",
  requires: "none",
  effect: [],
  staticModifiers: [{ kind: "max_hp", scope: "both_boards", delta: 50 }],
};
test.each(["own", "rival", "decline", "absent"])("pre-damage stadium count: %s", (mode) => {
  const user = basic("storm", {
    attacks: [{ ...move, preDamageEffect: [step(storm)], preDamageCount: { step: 0, per: 120 } }],
  });
  const g = duel({
    A: [user, stadium],
    B: [basic("defender", { hp: 300 }), stadium],
    scripts: [storm],
  });
  const owner = mode === "rival" ? "B" : "A";
  if (owner === "B") g.act({ kind: "pass" });
  if (mode !== "absent") {
    g.act({ kind: "stadium", card: g.hand(0) });
    expect(effectiveMaxHP(g.s, g.s.players.B.active!)).toBe(350);
  }
  if (owner === "B") g.act({ kind: "pass" });
  const card = g.s.stadium?.card;
  g.act(attack);
  if (card) {
    expect(g.s.window).toBe("A4");
    g.audit();
    g.decide("A", { kind: "choose_option", option: mode === "decline" ? 0 : 1 });
  }
  const removed = mode === "rival" || mode === "own";
  expect(g.s.players.B.active!.damageCounters).toBe(removed ? 22 : 10);
  expect(!!g.s.stadium).toBe(mode === "decline");
  expect(g.s.players[owner].discard).toEqual(removed ? [card] : []);
  expect(g.s.events.filter((e) => e.type === "cardsDiscarded")).toHaveLength(removed ? 1 : 0);
  expect(g.s.events.find((e) => e.type === "damage")?.maxHP).toBe(mode === "decline" ? 350 : 300);
  g.audit();
});

const pay: CardScript = {
  id: "test.pay-three",
  effectPrompt({ s, seat, frame, prompt }) {
    const host = s.players[seat].active!;
    if (
      host.attachments.filter((a) => a.role === "basic_energy").length < 3 ||
      !s.players[other(seat)].bench.length
    )
      return null;
    if (!frame.stepState) return prompt.choose({ values: [0, 1] });
    return prompt.selectAttachments({
      seat,
      host: host.id,
      reason: "shuffle_energy",
      min: 3,
      max: 3,
      filter: (a) => a.role === "basic_energy",
    });
  },
  effectValidateStepState: (_s, _f, data) => data.pay === true && Object.keys(data).length === 1,
  effectExecute({ seat, answer, ops, result }) {
    if (answer?.kind === "option" && answer.option) return ops.flow.setStepState({ pay: true });
    let paid = 0;
    if (answer?.kind === "attachments")
      for (const card of answer.cards)
        paid += ops.board.detach({ seat, id: answer.host }, card, "deck_shuffle");
    ops.flow.complete(result(paid === 3 ? paid : 0));
  },
};
const snipe: CardScript = {
  id: "test.snipe",
  effectPrompt: ({ seat, prompt }) =>
    prompt.selectEntities({ seat: other(seat), zone: "bench", reason: "damage_target" }),
  effectExecute({ answer, seat, ops, result }) {
    if (answer?.kind !== "entity") throw Error("missing paid target");
    const actual = ops.board.dealAttackDamage({ seat: other(seat), id: answer.entity }, 120);
    ops.flow.complete(result(actual));
  },
};
const respond: CardScript = {
  id: "test.bench-response",
  didTakeAttackDamage: ({ host, target }) => host === target,
  effectExecute({ ops, seat, result, s }) {
    expect(s.window).toBe("A6");
    ops.flow.complete(result(ops.zones.draw(seat, 1)));
  },
};
const pierce: CardScript = {
  id: "test.bench-pierce",
  onQueryDamagePierce: ({ zone, bench }) => zone === "attack" && bench,
};
function pump(mode: string) {
  const prevention = mode === "modifier" || mode === "pierce";
  const a5Effect: EffectNode[] = [
    {
      kind: "modifier",
      side: "opponent",
      modifier: {
        kind: prevention ? "prevent_attack_damage" : "retaliate_counters",
        scope: "bench",
        duration: "until_attack_end",
        value: 2,
      },
    },
    step(pay),
    {
      kind: "dependent",
      step: 1,
      nodes: [
        step(snipe),
        // Keep A5 open so the pending recipients, response queue and actual D6 can be audited.
        { kind: "optional", nodes: [{ kind: "draw_cards", count: 1 }] },
      ],
    },
  ];
  const user = basic("pump", {
    hp: 300,
    attacks: [
      {
        ...move,
        a5Effect,
        prizeBonus: { count: 1 },
        ...(mode === "pierce" ? { script: pierce.id } : {}),
      },
    ],
  });
  const guard = mode === "guard" || mode === "pierce";
  const active = basic("active", {
    hp: 300,
    abilities: guard ? [slot("protect_bench_damage")] : [],
  });
  const reserve = basic("bench", {
    hp: mode === "lethal" ? 120 : 150,
    abilities: [slot(respond.id)],
    ruleTags: mode === "tera" ? ["tera"] : [],
    weakness: { attribute: Energy.Psychic, factor: 2 },
    resistance: { attribute: Energy.Psychic, amount: 30 },
  });
  const g = duel({
    A: [user],
    B: [active, reserve],
    bench: { B: [1] },
    scripts: [pay, snipe, respond, pierce],
    tape: [order(45), order(46), order(47)],
  });
  for (let i = 0; i < 3; i++) {
    if (i) {
      g.act({ kind: "pass" });
      g.act({ kind: "pass" });
    }
    if (i < 2 || mode !== "short") g.act({ kind: "attach", card: g.hand(0), target: 0 });
  }
  return g;
}

test.each(["normal", "tera", "guard", "modifier", "pierce", "lethal", "decline", "short"])(
  "A5 pay three energy, then deal real bench damage: %s",
  (mode) => {
    const g = pump(mode);
    const { active, bench } = g.s.players.B;
    const before = g.s.players.B.deck.length;
    const energy = g.s.players.A.active!.attachments.map((a) => a.card);
    const paid = mode !== "decline" && mode !== "short";
    const hit = ["normal", "lethal", "pierce"].includes(mode);
    const recipients = hit ? [active!.id, bench[0]!.id] : [active!.id];
    g.act(attack);
    expect(g.s.players.B.active!.damageCounters).toBe(10);
    if (mode !== "short") {
      expect(g.s.window).toBe("A5");
      expect(g.s.attackDamaged).toEqual([active!.id]);
      g.audit();
      g.decide("A", { kind: "choose_option", option: paid ? 1 : 0 });
    }
    if (paid) {
      const prompt = g.prompt("A");
      expect(prompt).toMatchObject({ kind: "select_cards", zone: "attachment", exact: 3 });
      g.audit();
      g.decide("A", { kind: "select_cards", cards: prompt.options.map(String) });
      expect(g.s.players.A.deck).toEqual(expect.arrayContaining(energy));
      expect(g.s.players.A.active!.attachments).toHaveLength(0);
      expect(g.s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(3);
      const target = g.prompt("A");
      expect(target.options).toHaveLength(1);
      g.audit();
      g.decide("A", { kind: "select_target", target: String(target.options[0]) });
      expect(g.s.attackDamaged).toEqual(recipients);
      expect(g.s.stack.at(-1)!.locals[0]!.actualCount).toBe(hit ? 120 : 0);
      expect(g.s.players.B.bench[0]!.damageCounters).toBe(hit ? 12 : 0);
      expect(g.s.progress.damageResponses?.map((r) => r.script) ?? []).toEqual(
        hit ? [respond.id] : [],
      );
      expect(g.s.progress.strike?.retaliationCounters).toBe(hit && mode !== "pierce" ? 2 : 0);
      expect(g.s.progress.attackPrizeBonus ?? []).toEqual(
        mode === "lethal" ? [{ target: bench[0]!.id, count: 1 }] : [],
      );
      for (const observer of observers.slice(1))
        expect(readMatch(g.s, observer, g.scripts)).toMatchObject({
          prompt: null,
          players: { A: { hand: null } },
        });
      g.audit();
      g.decide("A", { kind: "choose_option", option: 0 });
    } else expect(g.s.players.A.active!.attachments).toHaveLength(energy.length);
    const hits = g.s.events.filter((e) => e.type === "damage");
    expect(hits).toHaveLength(hit ? 2 : 1);
    if (hit)
      expect(hits[1]).toMatchObject({
        bench: 0,
        trace: { input: { bench: true }, D1: 120, D3: null, D4: null, D6: 120 },
      });
    expect(g.s.events.find((e) => e.type === "attackDamageRecipients")).toMatchObject({
      targets: recipients,
    });
    expect(g.s.players.A.active!.damageCounters).toBe(hit && mode !== "pierce" ? 2 : 0);
    if (mode === "lethal") {
      expect(g.prompt("A")).toMatchObject({ kind: "prize", exact: 2 });
      g.audit();
      g.decide("A", { kind: "prize", slots: [0, 1] });
    }
    expect(g.s.players.B.deck).toHaveLength(before - (hit ? 2 : 1));
    g.audit();
  },
);

test.each(["pre-damage", "illegal amount", "switch", "leave"])(
  "A5 damage requires a live strike by the same Active attacker: %s",
  (mode) => {
    const probe: CardScript = {
      id: "test.damage-guard",
      effectExecute({ s, seat, ops, result }) {
        const target = { seat: other(seat), id: s.players[other(seat)].active!.id };
        const user = s.players[seat];
        if (mode === "pre-damage") {
          expect(() => ops.board.dealAttackDamage(target, 10)).toThrow(/A5/);
        } else if (mode === "illegal amount") {
          for (const amount of [0, 1, -10, 11.5, NaN, Infinity, 1e20])
            expect(() => ops.board.dealAttackDamage(target, amount)).toThrow(
              /invalid attack damage/,
            );
        } else {
          if (mode === "switch")
            expect(ops.board.switchActive({ seat, id: user.bench[0]!.id }, "active")).toBe(true);
          else ops.board.leavePlay({ seat, id: user.active!.id }, "hand");
          expect(ops.board.dealAttackDamage(target, 10)).toBe(0);
        }
        ops.flow.complete(result(0));
      },
    };
    const effect =
      mode === "pre-damage" ? { preDamageEffect: [step(probe)] } : { a5Effect: [step(probe)] };
    const user = basic("guard", { attacks: [{ ...move, damage: 10, ...effect }] });
    const g = duel({
      A: [user, basic("reserve")],
      B: [basic("target")],
      bench: { A: [1] },
      scripts: [probe],
    });
    g.act(attack);
    expect(g.s.players.B.active!.damageCounters).toBe(1);
    expect(g.s.events.filter((e) => e.type === "damage")).toHaveLength(1);
    g.audit();
    if (mode === "leave") {
      g.decide("A", { kind: "promote", bench: 0 });
      g.audit();
    }
  },
);
