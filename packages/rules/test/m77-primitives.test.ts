import { expect, it } from "vitest";
import {
  scriptId,
  queryEffectiveAbilities,
  findScriptResolutionErrors,
  checkInvariants,
  readMatch,
  type CardScript,
  type CardDefinition,
} from "@open-poke-dojo/engine";
import { rulesPosition } from "../src/index.js";
import { definition } from "../../cards/src/package/definition.js";
import type { ScenarioStep } from "./table-scenarios.js";
import { basic, identity, observers, order, slot } from "./duel.js";
import {
  testGame,
  dummy,
  play,
  check,
  pass,
  hit,
  cardIndex,
  opt,
  attach,
  G,
  source,
} from "./m71-fixture.js";

it.each([0, 1, 2, 3])("only the selected %i cards are shuffled to the bottom", (count) => {
  const id = "probe.private-shuffle";
  const t: CardDefinition = {
    ...identity(id),
    category: "trainer",
    subtype: "item",
    requires: "none",
    effect: [{ kind: "behavior", id }],
  };
  const before: string[] = [];
  let epoch = 0;
  const g = testGame(
    [dummy, t],
    [
      check((s) => {
        before.push(...s.players.A.deck);
        epoch = s.players.A.deckEpoch;
      }),
      play(t),
    ],
    {
      scripts: [
        {
          id,
          effectExecute: ({ s, seat, ops, result }) =>
            ops.flow.complete(
              result(
                ops.zones.move({
                  from: "deck",
                  to: "deck",
                  seat,
                  cards: s.players[seat].deck.slice(1, 1 + count),
                  position: "shuffle_bottom",
                  reveal: "none",
                }),
              ),
            ),
        },
      ],
      tape: count >= 2 ? [Array.from({ length: count }, (_, i) => count - i - 1)] : [],
    },
  );
  expect(g.s.players.A.deck).toEqual([
    before[0],
    ...before.slice(1 + count),
    ...before.slice(1, 1 + count).reverse(),
  ]);
  expect(g.s.players.A.deckEpoch).toBe(epoch + Number(count >= 2));
  expect(g.s.random.records.filter((r) => r.purpose === "shuffle-subset-A")).toHaveLength(
    Number(count >= 2),
  );
  for (const role of observers)
    expect(JSON.stringify(readMatch(g.s, role, g.scripts))).not.toMatch(
      /deckSubsetShuffled|shuffle-subset|A:1[456]/,
    );
});
const tool = (c: CardDefinition, target = 0): ScenarioStep => ({
  handAct: (h, g) => ({ kind: "tool", card: h(cardIndex(g, c)), target }),
});
const fixtureTool = (script: string): CardDefinition => ({
  ...identity(script),
  category: "trainer",
  subtype: "pokemon_tool",
  requires: "none",
  effect: [],
  script,
});
const weak = basic("weak", { hp: 10 });
const blind = fixtureTool("probe.blind");
const response: CardScript = {
  id: scriptId(blind.script)!,
  onHostKnockout: () => true,
  effectPrompt({ prompt, s }) {
    return prompt.choose({ values: order(s.players[s.current].hand.length), reason: "blind_hand" });
  },
  effectExecute({ answer, ops, result }) {
    ops.flow.complete(
      result(answer?.kind === "option" ? ops.zones.discardBlindHandCard(answer.option) : 0),
    );
  },
};
it("K keeps the victim and trigger in play until a blind decision is settled by the victim", () => {
  const g = testGame(
    [weak, dummy, blind],
    [
      tool(blind),
      pass,
      hit("hit"),
      check((s, g) => {
        expect(s.window).toBe("K");
        expect(s.players.A.active!.attachments).toHaveLength(1);
        expect(s.pendingPrizes).toEqual([]);
        expect(g.prompt("A")).toMatchObject({ kind: "choose_option", options: order(7) });
        const forged = structuredClone(s);
        forged.stack[0]!.sourceCards = [];
        expect(checkInvariants(forged, g.scripts)).not.toEqual([]);
      }),
      opt(0),
    ],
    { bench: { A: [1] }, scripts: [response], tape: [order(7).reverse()] },
  );
  expect(g.s.players.B.discard).toEqual(["B:13"]);
  expect(g.s.players.A.active).toBeNull();
  expect(g.prompt("B").kind).toBe("prize");
  expect(g.s.events.filter((e) => e.type === "cardsInspected")).toEqual([]);
});
it("an ordered pair of K responses resumes each step once before prize settlement", () => {
  const other = fixtureTool("probe.order");
  const victim = basic("two tools", {
    hp: 10,
    staticModifiers: [{ kind: "tool_limit", scope: "self", limit: 2 }],
  });
  const g = testGame(
    [victim, dummy, blind, other],
    [
      tool(blind),
      tool(other),
      pass,
      hit("hit"),
      { decide: ["A", { kind: "choose_order", order: [1, 0] }] },
      opt(1),
      opt(1),
    ],
    {
      bench: { A: [1] },
      scripts: [response, { ...response, id: scriptId(other.script)! }],
      tape: [order(7), order(6)],
    },
  );
  expect(g.s.players.B.discard).toEqual(["B:2", "B:3"]);
  expect(g.s.events.filter((e) => e.type === "knockout")).toHaveLength(1);
});
it("interactive Z resumes expiry and checkup exactly once", () => {
  const t = fixtureTool("probe.end");
  const g = testGame(
    [dummy, t],
    [tool(t), pass, check((s) => expect(s.window).toBe("Z")), opt(1)],
    {
      scripts: [
        {
          id: scriptId(t.script)!,
          onHostTurnEnd: () => true,
          effectPrompt: ({ prompt }) => prompt.choose({ values: [0, 1], reason: "draw_optional" }),
          effectExecute: ({ seat, frame, ops, answer, result, s }) => {
            expect(frame.iterationTarget).toEqual(s.players[seat].active!.id);
            ops.flow.complete(
              result(ops.zones.draw(seat, answer?.kind === "option" ? answer.option : 0)),
            );
          },
        },
      ],
    },
  );
  expect(g.s.current).toBe("B");
  expect(g.s.players.A.hand).toContain("A:14");
  expect(g.s.events.filter((e) => e.type === "window" && e.window === "Z")).toHaveLength(1);
});
it("once-per-match KO reward is shared by the player's sources and backed by I09", () => {
  const id = "probe.limit";
  const energy: CardDefinition = {
    ...identity(id),
    category: "energy",
    basic: false,
    script: id,
    energyProfile: { units: [[11]] },
  };
  const g = testGame(
    [weak, weak, dummy, energy, energy],
    [
      attach(energy),
      pass,
      hit("hit"),
      { decide: ["A", { kind: "promote", bench: 0 }] },
      attach(energy),
      pass,
      hit("hit"),
    ],
    {
      bench: { A: [1, 2] },
      scripts: [
        {
          id,
          wouldKnockOut: ({ host, target, byAttackDamage }) =>
            host === target && byAttackDamage ? { prizeDelta: -1, oncePerMatch: true } : undefined,
        },
      ],
    },
  );
  expect(g.s.events.filter((e) => e.type === "knockout").map((e) => e.prizes)).toEqual([0, 1]);
  expect(g.s.players.A.knockoutEffectsUsed).toEqual([id]);
  const restored = structuredClone(g.s);
  delete restored.players.A.knockoutEffectsUsed;
  expect(JSON.stringify(checkInvariants(restored, g.scripts))).toContain("I09");
});
const field = (c: CardDefinition): ScenarioStep => ({
  handAct: (hand, g) => ({ kind: "stadium", card: hand(cardIndex(g, c)) }),
});
const fixtureStadium = (script: string): CardDefinition => ({
  ...fixtureTool(script),
  category: "trainer",
  subtype: "stadium",
  requires: "none",
  effect: [],
});
it("admission requires a response executor even when the only reference is an attachment script", () => {
  const g = testGame([dummy, blind], [], { scripts: [response] });
  const content = g.config.content;
  const broken = { id: response.id, onHostKnockout: () => true };
  const other = testGame([dummy], [], { scripts: [broken] });
  expect(findScriptResolutionErrors(content, undefined, other.scripts).join(" ")).toContain(
    "missing effectExecute",
  );
});
it.each([false, true])("condition recovery is explicitly opted in, cureExisting=%s", (cure) => {
  const status: CardDefinition = {
    ...identity("status"),
    category: "trainer",
    subtype: "item",
    requires: "none",
    effect: [
      { kind: "condition", side: "self", spec: { kind: "poison" } },
      { kind: "condition", side: "self", spec: { kind: "confusion" } },
    ],
  };
  const t: CardDefinition = {
    ...identity("immunity"),
    category: "trainer",
    subtype: "pokemon_tool",
    requires: "none",
    effect: [],
    staticModifiers: [
      {
        kind: "immune_conditions",
        scope: "self",
        conditions: ["poison"],
        ...(cure ? { cureExisting: true } : {}),
      },
    ],
  };
  expect(definition.safeParse({ ...t, definitionId: "probe.v1" }).success).toBe(true);
  const g = testGame([dummy, t, status, status], [play(status), tool(t), play(status)]);
  const conditions = g.s.players.A.active!.conditions;
  expect(!!conditions.poison).toBe(!cure);
  expect(conditions.exclusive?.kind).toBe("confusion");
});
it("a stadium receives opposing hand attachments and identifies the actual bench host", () => {
  const t = fixtureStadium("probe.snow");
  const g = testGame([dummy, t], [field(t), pass, attach(G, 1)], {
    B: [dummy, weak, G],
    bench: { B: [1] },
    scripts: [
      {
        id: scriptId(t.script)!,
        didAttachFromHand: ({ seat, target, trigger }) => {
          expect(seat).toEqual("A");
          expect(target.id).toEqual(trigger.entityId);
          return { kind: "host_counters", count: 1, source: "trainer" };
        },
      },
    ],
  });
  expect(g.s.players.B.bench).toEqual([]);
  expect(g.s.pendingPrizes[0]?.seat).toBe("A");
});
it("only the affected host is protected from opposing attack effects, including conditions", () => {
  const t = fixtureTool("probe.protection");
  const foe = basic("attack-effect", {
    attacks: [
      {
        id: "hit",
        name: "hit",
        damage: 20,
        cost: [],
        a5Effect: [{ kind: "condition", spec: { kind: "confusion" }, side: "opponent" }],
      },
    ],
  });
  const g = testGame([dummy, t], [tool(t), pass, hit("hit")], {
    B: [foe],
    scripts: [
      {
        id: scriptId(t.script)!,
        onQueryAttackEffectProtection: ({ host, target }) => host === target,
      },
    ],
  });
  expect(g.s.players.A.active!.damageCounters).toBe(2);
  expect(g.s.players.A.active!.conditions.exclusive).toBeNull();
  expect(g.s.events.some((e) => e.type === "effectBlocked")).toBe(true);
});
it("stadium suppression covers granted slots and removes active suppressors as sources", () => {
  const t = fixtureStadium("probe.field");
  const a = basic("suppressor", { abilities: [slot("probe.suppress")], ruleTags: ["V"] });
  const b = basic("victim", { abilities: [slot("probe.passive")] });
  const grant: CardDefinition = {
    ...identity("grant"),
    category: "trainer",
    subtype: "pokemon_tool",
    effect: [],
    requires: "none",
    grant: slot("probe.passive"),
  };
  const counts = (x: number, y: number) =>
    check((s, g) => {
      const pos = rulesPosition(s, g.scripts);
      expect(queryEffectiveAbilities(pos, s.players.A.active!)).toHaveLength(x);
      expect(queryEffectiveAbilities(pos, s.players.B.active!)).toHaveLength(y);
    });
  testGame(
    [a, t, grant],
    [
      tool(grant),
      counts(2, 0),
      field(t),
      counts(0, 1),
      pass,
      field(source("GC-001592")),
      counts(1, 0),
    ],
    {
      B: [b, source("GC-001592")],
      scripts: [
        { id: scriptId(t.script)!, onQuerySuppression: ({ targetSeat }) => targetSeat === "A" },
        { id: "probe.suppress", onQuerySuppression: () => true },
        { id: "probe.passive" },
      ],
    },
  );
});
it("a restricted special Energy must match both the trait and the current form predicate", () => {
  const e: CardDefinition = {
    ...identity("host-filter"),
    category: "energy",
    basic: false,
    energyProfile: {
      units: [[11]],
      hostTrait: "ancient",
      hostPredicate: { kind: "namePrefix", value: "allowed-" },
    },
  };
  expect(definition.safeParse({ ...e, definitionId: "probe.v1" }).success).toBe(true);
  expect(definition.safeParse({ ...e, definitionId: "probe.v1", basic: true }).success).toBe(false);
  const good = basic("allowed-host", { ruleTags: ["ancient"] });
  const next = basic("new-host", {
    basic: false,
    evolvesFrom: good.name,
    stage: "stage1",
    ruleTags: ["ancient"],
  });
  const g = testGame(
    [good, e, basic("allowed-no-trait"), basic("wrong", { ruleTags: ["ancient"] }), next],
    [
      check((s, g) => {
        expect(
          g.actions().filter((a) => a.kind === "attach" && a.card === g.hand(cardIndex(g, e))),
        ).toEqual([{ kind: "attach", card: g.hand(cardIndex(g, e)), target: 0 }]);
      }),
      attach(e),
      pass,
      pass,
      { handAct: (hand, g) => ({ kind: "evolve", card: hand(cardIndex(g, next)), target: 0 }) },
    ],
    { bench: { A: [2, 3] } },
  );
  expect(g.s.players.A.discard).toContain("A:1");
});
