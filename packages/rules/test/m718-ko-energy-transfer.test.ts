import {
  Energy,
  attachmentUnits,
  checkInvariants,
  findScriptResolutionErrors,
  queryEffectiveRetreat,
  readMatch,
  type CardDefinition,
  type CardInstanceId,
  type CardScript,
  type RuleContext,
  type ScriptPromptContext,
} from "@open-poke-dojo/engine";
import { expect, test } from "vitest";
import { basic, duel, identity, observers, slot } from "./duel.js";

const water: CardDefinition = {
  ...identity("water"),
  category: "energy",
  basic: true,
  provides: [Energy.Water],
};
const special: CardDefinition = {
  ...identity("special"),
  category: "energy",
  basic: false,
  provides: [Energy.Water, Energy.Water],
  script: "test.boomerang",
};
const tool = (script: string): CardDefinition => ({
  ...identity(script),
  category: "trainer",
  subtype: "pokemon_tool",
  script,
  requires: "none",
  effect: [],
});
const victim = basic("victim", { retreat: 4, attribute: Energy.Water });
const bench = basic("bench");
const hit = { id: "hit", name: "Hit", damage: 100, cost: [] };
const play = { kind: "attack", attack: hit.id } as const;
const pass = { kind: "pass" } as const;

const share: CardScript = {
  id: "test.share",
  onKnockoutEnergy: ({ s, seat, target, host }) =>
    host !== target &&
    target === s.players[seat].active &&
    target.attachments.some((a) => a.role === "basic_energy"),
  effectPrompt(ctx) {
    return ctx.prompt.selectAttachments({
      seat: ctx.seat,
      host: ctx.knockoutEnergy!.target.id,
      reason: "move_basic_energy",
      min: 0,
      filter: (a) => a.role === "basic_energy",
    });
  },
  effectExecute({ seat, knockoutEnergy, answer, ops, result }) {
    const card = answer?.kind === "attachments" && answer.cards[0];
    const moved =
      card &&
      ops.board.transfer({ seat, id: answer.host }, { seat, id: knockoutEnergy!.host.id }, card);
    ops.flow.complete(result(Number(!!moved)));
  },
};
const baton: CardScript = {
  id: "test.baton",
  onKnockoutEnergy: ({ s, seat, host, target, params }) =>
    host === target &&
    target === s.players[seat].active &&
    s.players[seat].bench.length > 0 &&
    (params?.exact
      ? queryEffectiveRetreat(s, target) === 4
      : queryEffectiveRetreat(s, target) >= 4),
  effectPrompt(ctx) {
    const { seat, frame, prompt } = ctx;
    if (frame.stepState)
      return prompt.selectEntities({ seat, zone: "bench", reason: "attach_energy" });
    return prompt.selectAttachments({
      seat,
      host: ctx.knockoutEnergy!.target.id,
      min: 0,
      max: 3,
      reason: "move_basic_energy",
      filter: (a) => a.role === "basic_energy",
    });
  },
  effectValidateStepState(s, frame, { cards, moved = 0 }) {
    const source = s.players[frame.controller].active!;
    return (
      Array.isArray(cards) &&
      cards.length > 0 &&
      typeof moved === "number" &&
      Number.isSafeInteger(moved) &&
      moved >= 0 &&
      cards.length + moved <= 3 &&
      new Set(cards).size === cards.length &&
      cards.every((card) =>
        source.attachments.some((a) => a.role === "basic_energy" && a.card === card),
      )
    );
  },
  effectExecute(ctx) {
    const { answer, ops, frame, result, seat } = ctx;
    if (answer?.kind === "attachments" && answer.cards.length)
      return ops.flow.setStepState({ cards: answer.cards });
    if (answer?.kind !== "entity" || frame.stepState?.kind !== "behavior")
      return ops.flow.complete(result(0));
    const [card, ...rest] = frame.stepState.data.cards as CardInstanceId[];
    const movedBefore = Number(frame.stepState.data.moved ?? 0);
    const moved = ops.board.transfer(
      { seat, id: ctx.knockoutEnergy!.target.id },
      { seat, id: answer.entity },
      card!,
    );
    if (rest.length)
      return ops.flow.setStepState({ cards: rest, moved: movedBefore + Number(moved) });
    ops.flow.complete(result(movedBefore + Number(moved)));
  },
};
function waterCards(ctx: RuleContext | ScriptPromptContext) {
  const e = ctx.knockoutEnergy!.target;
  return e.attachments.filter((a) =>
    attachmentUnits(ctx.s, e, a).some((unit) => unit.includes(Energy.Water)),
  );
}
const rescue: CardScript = {
  id: "test.rescue",
  onKnockoutEnergy: ({ s, seat, host, target }) =>
    target === s.players[seat].active && host !== target,
  effectPrompt(ctx) {
    return waterCards(ctx).length ? ctx.prompt.choose({ values: [0, 1] }) : null;
  },
  effectExecute(ctx) {
    const { seat, answer, ops, result } = ctx;
    let count = 0;
    if (answer?.kind === "option" && answer.option)
      for (const { card } of waterCards(ctx))
        count += ops.board.detach({ seat, id: ctx.knockoutEnergy!.target.id }, card, "hand");
    ops.flow.complete(result(count));
  },
};
const rescueHost = basic("rescue", { abilities: [slot(rescue.id)] });
const silence: CardScript = {
  id: "test.silence",
  onQuerySuppression: ({ slot }) => slot.id === rescue.id,
};
const scripts: CardScript[] = [
  share,
  baton,
  rescue,
  silence,
  {
    id: "test.boomerang",
    didDetach: () => {
      throw Error("must not visit the discard response");
    },
  },
];

type Game = ReturnType<typeof duel>;
function start({
  active = victim,
  benches = [bench],
  tools = [],
  energies = [water],
  stadium,
}: {
  active?: typeof victim;
  benches?: (typeof bench)[];
  tools?: [CardDefinition, number][];
  energies?: CardDefinition[];
  stadium?: CardDefinition;
} = {}) {
  const g = duel({
    A: [active, ...benches, ...tools.map(([t]) => t), ...energies],
    B: [basic("attacker", { attacks: [hit] }), ...(stadium ? [stadium] : [])],
    bench: { A: benches.map((_, i) => i + 1) },
    scripts,
  });
  for (const [, index] of tools) g.act({ kind: "tool", card: g.hand(0), target: index });
  for (let i = 0; i < energies.length; i++) {
    if (i) {
      g.act(pass);
      g.act(pass);
    }
    g.act({ kind: "attach", card: g.hand(0), target: 0 });
  }
  g.act(pass);
  if (stadium) g.act({ kind: "stadium", card: g.hand(0) });
  return g;
}
function waiting(g: Game, kind: string) {
  expect(g.s.window).toBe("K");
  expect(g.s.pendingPrizes).toEqual([]);
  expect(g.prompt("A").kind).toBe(kind);
  expect(Object.keys(g.s.instances)).toHaveLength(120);
  for (const observer of observers) {
    const view = readMatch(g.s, observer, g.scripts);
    if (view.role === "verifier") throw Error("unexpected verifier");
    expect(JSON.stringify(view)).not.toMatch(/"[AB]:\d+"|attachment:|entity:|test\.baton/);
    if (observer.role !== "player" || observer.seat !== "A") {
      expect(view.players.A.hand).toBeNull();
      expect(view.prompt).toBeNull();
      expect(view.promptMeta).toBeNull();
      expect(view.actions).toEqual([]);
    }
  }
  g.audit();
  return g.prompt("A");
}
function select(g: Game, count: number) {
  const p = waiting(g, "select_cards");
  g.decide("A", {
    kind: "select_cards",
    cards: p.candidates!.slice(0, count).map((c) => c.searchRef),
  });
}
function settled(g: Game, kept: CardInstanceId[] = []) {
  expect(g.s.players.A.active).toBeNull();
  expect(g.prompt("B").kind).toBe("prize");
  expect(g.s.events.filter((e) => e.type === "knockout")).toHaveLength(1);
  for (const card of kept) {
    expect(g.s.players.A.discard).not.toContain(card);
    expect(g.s.events.some((e) => e.type === "cardsDiscarded" && e.cards.includes(card))).toBe(
      false,
    );
  }
  expect(g.s.events.some((e) => e.type === "reattachmentScheduled")).toBe(false);
  g.audit();
}

test.each([0, 1])("bench tool takes %i basic energy before removal", (count) => {
  const g = start({ tools: [[tool(share.id), 1]], energies: [water, special] });
  const [energy, unused] = g.s.players.A.active!.attachments;
  g.act(play);
  expect(g.prompt("A")).toMatchObject({ zone: "attachment", min: 0, max: 1 });
  expect(g.prompt("A").options).toHaveLength(1);
  select(g, count);
  const host = g.s.players.A.bench[0]!;
  expect(host.attachments).toHaveLength(count + 1);
  expect(g.s.players.A.discard).toContain(unused!.card);
  if (count) {
    expect(host.attachments[1]).toMatchObject({ card: energy!.card, host: host.id });
    expect(host.attachments[1]!.id).not.toBe(energy!.id);
    expect(g.s.events).toContainEqual(
      expect.objectContaining({ type: "attached", originZone: "attachment", card: energy!.card }),
    );
  } else expect(g.s.players.A.discard).toContain(energy!.card);
  settled(g, count ? [energy!.card] : []);
  g.decide("B", { kind: "prize", slot: 0 });
  g.decide("A", { kind: "promote", bench: 0 });
  expect(g.s.players.A.active!.id).toBe(host.id);
  g.audit();
});

test("host tool assigns three distinct cards, allowing repeated destinations and cold resume", () => {
  const g = start({
    benches: [bench, bench],
    tools: [[tool(baton.id), 0]],
    energies: [water, water, water, water],
  });
  const [bat, ...cards] = g.s.players.A.active!.attachments.map((a) => a.card);
  g.act(play);
  expect(g.prompt("A")).toMatchObject({ min: 0, max: 3 });
  select(g, 3);
  for (const i of [1, 0, 1]) {
    const p = waiting(g, "select_target");
    g.decide("A", { kind: "select_target", target: String(p.options[i]) });
  }
  expect(g.s.players.A.bench.map((b) => b.attachments.map((a) => a.card))).toEqual([
    [cards[1]],
    [cards[0], cards[2]],
  ]);
  expect(g.s.players.A.discard).toEqual(expect.arrayContaining([bat, cards[3]]));
  settled(g, cards.slice(0, 3));
});

test.each([false, true])("water return is optional, direct and by physical card (%s)", (accept) => {
  const g = start({ benches: [rescueHost], energies: [water, special] });
  const cards = g.s.players.A.active!.attachments.map((a) => a.card);
  g.act(play);
  waiting(g, "choose_option");
  g.decide("A", { kind: "choose_option", option: Number(accept) });
  expect(g.s.players.A.hand.filter((c) => cards.includes(c))).toEqual(accept ? cards : []);
  if (!accept) expect(g.s.players.A.discard).toEqual(expect.arrayContaining(cards));
  settled(g, accept ? cards : []);
});

test.each([1, 2])("two observers share a shrinking pool of %i", (count) => {
  const g = start({
    benches: [bench, bench],
    tools: [
      [tool(share.id), 1],
      [tool(share.id), 2],
    ],
    energies: Array(count).fill(water),
  });
  g.act(play);
  waiting(g, "choose_order");
  g.decide("A", { kind: "choose_order", order: [1, 0] });
  expect(g.prompt("A").options).toHaveLength(count);
  select(g, 1);
  expect(g.s.players.A.bench[1]!.attachments).toHaveLength(2);
  if (count === 2) {
    expect(g.prompt("A").options).toHaveLength(1);
    select(g, 1);
  }
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(count);
  settled(g);
});

test("bindings reject a missing executor and a corrupted victim", () => {
  const g = start({ tools: [[tool(share.id), 1]] });
  const broken = {
    ...g.scripts,
    get: (id: string) =>
      id === share.id ? { id, onKnockoutEnergy: () => true } : g.scripts.get(id),
  };
  expect(findScriptResolutionErrors(g.config.content, undefined, broken).join()).toContain(
    "missing effectExecute",
  );
  g.act(play);
  const bad = structuredClone(g.s);
  bad.stack.at(-1)!.remainingIterationTargets = [bad.players.B.active!.id];
  expect(checkInvariants(bad, g.scripts).some((x) => x.code === "I06")).toBe(true);
});

test.each(["bench tool", "host tool", "ability"])("suppression excludes the %s", (mode) => {
  const stadium: CardDefinition = {
    ...identity("silence"),
    category: "trainer",
    subtype: "stadium",
    requires: "none",
    effect: [],
    ...(mode === "ability" ? { script: silence.id } : { stadiumRule: "suppress_tools" }),
  };
  const g = start({
    stadium,
    benches: [mode === "ability" ? rescueHost : bench],
    tools:
      mode === "ability"
        ? []
        : mode === "bench tool"
          ? [[tool(share.id), 1]]
          : [[tool(baton.id), 0]],
  });
  g.act(play);
  settled(g);
});

test.each([
  [3, false, false],
  [4, true, true],
  [5, true, false],
  [5, false, true],
] as const)("effective retreat %i exact %s qualifies %s", (cost, exact, qualifies) => {
  const held = { ...tool(baton.id), script: { id: baton.id, params: { exact } } };
  const active = basic("changed", {
    retreat: 4,
    staticModifiers: [{ kind: "retreat_delta", scope: "self", delta: cost - 4 }],
  });
  const g = start({ active, tools: [[held, 0]] });
  g.act(play);
  if (qualifies) select(g, 0);
  settled(g);
});

test("host and observer take in the chosen order; the last basic card belongs to one host", () => {
  const g = start({
    benches: [bench, bench],
    tools: [
      [tool(baton.id), 0],
      [tool(share.id), 1],
    ],
    energies: [water, water],
  });
  g.act(play);
  waiting(g, "choose_order");
  g.decide("A", { kind: "choose_order", order: [1, 0] });
  select(g, 1);
  expect(g.prompt("A").options).toHaveLength(1);
  select(g, 1);
  const p = waiting(g, "select_target");
  g.decide("A", { kind: "select_target", target: String(p.options[1]) });
  expect(
    g.s.players.A.bench.map((h) => h.attachments.filter((a) => a.role === "basic_energy").length),
  ).toEqual([1, 1]);
  settled(g);
});
