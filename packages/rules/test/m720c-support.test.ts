import {
  Energy,
  definition,
  type Action,
  readMatch,
  type CardDefinition,
  type CardScript,
  type EffectNode,
} from "@open-poke-dojo/engine";
import { expect, test } from "vitest";
import { basic, identity, observers, slot } from "./duel.js";
import {
  attach,
  cardIndex,
  check,
  G,
  hit,
  notPlayable,
  pass,
  pay,
  pick,
  play,
  prompt,
  source,
  testGame,
} from "./m71-fixture.js";
import type { ScenarioGame, ScenarioStep } from "./table-scenarios.js";

const mela = source("GC-001484");
const fire = source("GC-001785");
const castle = source("GC-001700");
const grass = source("GC-001616");
const low = basic("low HP", { hp: 20 });
const spare = basic("spare", { hp: 400 });
const bench = basic("reserve", { hp: 400 });
const rival = basic("rival", { hp: 400 });
const strike = (damage = 20, effect: EffectNode[] = []) =>
  basic("striker", { attacks: [{ id: "ko", name: "KO", cost: [], damage, a5Effect: effect }] });
const loss: ScenarioStep[] = [
  pass,
  hit("ko"),
  { decide: ["B", { kind: "prize", slots: [0] }] },
  { decide: ["A", { kind: "promote", bench: 0 }] },
];
const target = (side: "A" | "B", index: number) =>
  prompt((p) => ({ kind: "select_target", target: String(p.options[index]) }), side);
function playStadium(c: CardDefinition): ScenarioStep {
  return { handAct: (hand, g) => ({ kind: "stadium", card: hand(cardIndex(g, c)) }) };
}
const retreat: Action = { kind: "retreat", bench: 0, discard: [] };

function printOf(g: ScenarioGame, d: CardDefinition) {
  return Object.values(g.config.content.prints).find((p) => p.gameplayId === d.gameplayId)!.printId;
}

function hiddenPrompt(g: ScenarioGame, actor: "A" | "B") {
  for (const o of observers) {
    if (o.role === "player" && o.seat === actor) continue;
    const view = readMatch(g.s, o, g.scripts);
    if (view.role === "verifier") throw Error("expected a public observer projection");
    expect(view.prompt).toBeNull();
    expect(view.promptMeta).toBeNull();
    expect(view.players[actor].hand).toBeNull();
  }
}

test("Mela requires an opposing-turn knockout plus a basic Fire in discard, then attaches and draws to six", () => {
  const seed = pay(1);
  const g = testGame(
    [low, spare, bench, mela, fire, G, seed],
    [
      notPlayable(mela),
      attach(fire),
      play(seed),
      prompt((p, game) => ({
        kind: "select_cards",
        cards: [String(game.hand(cardIndex(game, G)))],
      })),
      ...loss,
      play(mela),
      check((_, game) => {
        const p = game.prompt("A");
        expect(p).toMatchObject({ zone: "discard", min: 1, max: 1 });
        expect(p.candidates?.map((c) => c.print)).toEqual([printOf(game, fire)]);
        hiddenPrompt(game, "A");
      }),
      pick(),
      check((_, game) => hiddenPrompt(game, "A")),
      target("A", 1),
    ],
    { B: [strike()], bench: { A: [1, 2] } },
  );
  expect(g.s.players.A.hand).toHaveLength(6);
  expect(g.s.players.A.active!.attachments).toHaveLength(0);
  expect(g.s.players.A.bench[0]!.attachments.map((a) => g.s.instances[a.card]!.printId)).toEqual([
    printOf(g, fire),
  ]);
  expect(g.s.players.A.discard.some((c) => g.s.instances[c]!.printId === printOf(g, G))).toBe(true);
  expect(g.s.players.A.supporterUsed).toBe(true);
});

test("Mela is unavailable after a rival-turn knockout without a discarded basic Fire", () => {
  testGame([low, spare, mela, G], [attach(G), ...loss, notPlayable(mela)], {
    B: [strike()],
    bench: { A: [1] },
  });
});

test("Mela does not treat checkup poison knockout as an opposing-turn knockout", () => {
  testGame([low, spare, mela, fire], [attach(fire), ...loss, notPlayable(mela)], {
    B: [
      strike(10, [{ kind: "condition", side: "opponent", spec: { kind: "poison", counters: 1 } }]),
    ],
    bench: { A: [1] },
  });
});

test("Mela can attach even when the hand already has at least six cards", () => {
  const draw: CardDefinition = {
    ...identity("draw four"),
    category: "trainer",
    subtype: "item",
    requires: "none",
    effect: [{ kind: "draw_cards", count: 4 }],
  };
  let deck = 0;
  testGame(
    [low, spare, mela, fire, draw],
    [
      attach(fire),
      play(draw),
      ...loss,
      check((s) => {
        expect(s.players.A.hand.length).toBeGreaterThan(6);
        deck = s.players.A.deck.length;
      }),
      play(mela),
      pick(),
      target("A", 0),
      check((s) => {
        expect(s.players.A.deck).toHaveLength(deck);
        expect(s.players.A.active!.attachments).toHaveLength(1);
      }),
    ],
    { B: [strike()], bench: { A: [1] } },
  );
});

test("Mela remains playable with an empty deck after the mandatory turn draw", () => {
  testGame(
    [low, spare, mela, fire],
    [
      attach(fire),
      ...loss,
      check((s) => expect(s.players.A.deck).toHaveLength(0)),
      play(mela),
      pick(),
      target("A", 0),
      check((s) => {
        expect(s.players.A.deck).toHaveLength(0);
        expect(s.players.A.active!.attachments).toHaveLength(1);
      }),
    ],
    {
      B: [strike(20, [{ kind: "draw_cards", side: "opponent", count: 45 }])],
      bench: { A: [1] },
    },
  );
});

test("Mela's actual drawn card differs for its owner but remains hidden from all three other views", () => {
  const hiddenX = source("GC-001786"),
    hiddenY = source("GC-001787");
  function draw(xFirst: boolean) {
    // Both identities occur in the initial hand; the reordered private deck
    // positions therefore leave all public print ids and actions unchanged.
    const roster = [low, spare, mela, fire, hiddenX, hiddenY, ...Array<CardDefinition>(26).fill(G)];
    roster[15] = xFirst ? hiddenX : hiddenY;
    roster[30] = xFirst ? hiddenY : hiddenX;
    const g = testGame(roster, [attach(fire), ...loss, play(mela), pick(), target("A", 0)], {
      B: [strike()],
      bench: { A: [1] },
    });
    return observers.map((o) => readMatch(g.s, o, g.scripts));
  }
  const [owner, ...others] = draw(true);
  const [alternate, ...otherViews] = draw(false);
  expect(owner).not.toEqual(alternate);
  expect(others).toEqual(otherViews);
});

const named = basic("N的测试宝可梦", {
  retreat: 4,
  staticModifiers: [{ kind: "retreat_delta", scope: "self", delta: 3 }],
  abilities: [slot("std.raise-rival-active-retreat")],
});
const replacement: CardDefinition = {
  ...identity("replacement stadium"),
  category: "trainer",
  subtype: "stadium",
  requires: "none",
  effect: [],
};
const free = check((_, g) => expect(g.actions()).toContainEqual(retreat));
const paid = check((_, g) => {
  expect(g.actions()).not.toContainEqual(retreat);
  expect(g.rejected(retreat)).toBe("rejected");
});

test("N's Castle gives both sides' N Pokémon zero retreat despite positive static and script costs", () => {
  testGame(
    [named, bench, castle],
    [paid, playStadium(castle), free, { act: retreat }, pass, free, { act: retreat }, pass, paid],
    { B: [named, spare], bench: { A: [1], B: [1] } },
  );
});

test("N's Castle does not affect ordinary Pokémon and stops immediately when replaced", () => {
  testGame(
    [low, bench, castle],
    [playStadium(castle), paid, pass, free, playStadium(replacement), paid],
    { B: [named, spare, replacement], bench: { A: [1], B: [1] } },
  );
});

test("Relaxing Teagrass returns one whole special Energy from opponent's bench only on second opening turn", () => {
  const special: CardDefinition = {
    ...identity("two-unit energy"),
    category: "energy",
    basic: false,
    energyProfile: { units: [[Energy.Colorless], [Energy.Colorless]] },
  };
  const g = testGame(
    [rival, bench, special, G],
    [
      attach(special, 1),
      pass,
      play(grass),
      check((_, game) => {
        expect(game.prompt("B")).toMatchObject({ zone: "attachment", min: 1, max: 1 });
        expect(game.prompt("B").candidates).toEqual([
          expect.objectContaining({ owner: "A", host: 1, print: printOf(game, special) }),
        ]);
        hiddenPrompt(game, "B");
      }),
      prompt((p) => ({ kind: "select_cards", cards: [String(p.options[0])] }), "B"),
      check((s, game) => {
        expect(s.players.A.bench[0]!.attachments).toEqual([]);
        expect(
          s.players.A.hand.some((c) => s.instances[c]!.printId === printOf(game, special)),
        ).toBe(true);
      }),
      pass,
      attach(G),
      pass,
      notPlayable(grass),
    ],
    { B: [spare, grass, grass], bench: { A: [1] } },
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(1);
});

test("Relaxing Teagrass cannot begin without rival attached Energy", () => {
  testGame([rival, grass], [notPlayable(grass), pass, notPlayable(grass)], { B: [spare, grass] });
});

test("Relaxing Teagrass may return the opposing Active's single basic Energy", () => {
  testGame(
    [rival, G],
    [
      attach(G),
      pass,
      play(grass),
      prompt((p) => ({ kind: "select_cards", cards: [String(p.options[0])] }), "B"),
      check((s) => expect(s.players.A.active!.attachments).toHaveLength(0)),
    ],
    { B: [spare, grass] },
  );
});

// Official Q&A: attaching Aurora Energy via either an attack or an ability
// still requires discarding another hand card. Native DSL currently bypasses
// that fee; the guarded SDK attach call refuses a hand attachment with a fee
// even if the calling script has already paid it.
const aurora = source("GC-001799");
const nativeTrial: CardDefinition = {
  ...identity("fee DSL probe"),
  category: "trainer",
  subtype: "item",
  requires: "none",
  effect: [
    { kind: "attach_effect_energy", zone: "hand", target: "board", max: 1, anyEnergy: true },
  ],
};
const sdkTrial: CardScript = {
  id: "probe.hand-attach-paid-fee",
  effectExecute({ s, seat, ops, result }) {
    const host = s.players[seat].active!;
    const card = s.players[seat].hand.find(
      (c) => definition(s, c).gameplayId === aurora.gameplayId,
    )!;
    const payment = s.players[seat].hand.find((c) => definition(s, c).gameplayId === G.gameplayId)!;
    const paid = ops.zones.move({
      seat,
      cards: [payment],
      from: "hand",
      to: "discard",
      cost: true,
    });
    if (paid !== 1) throw Error("fee not paid");
    ops.flow.complete(result(ops.board.attach({ seat, id: host.id }, card, "hand")));
  },
};
const sdkCard: CardDefinition = {
  ...identity("fee SDK probe"),
  category: "trainer",
  subtype: "item",
  requires: "none",
  effect: [{ kind: "behavior", id: sdkTrial.id }],
};

test("GC-001391 gap: native effect attachment of historical Aurora consumes no extra hand-card fee", () => {
  let hand = 0;
  testGame(
    [low, aurora, G, nativeTrial],
    [
      play(nativeTrial),
      check((s) => {
        hand = s.players.A.hand.length;
      }),
      prompt((p, g) => ({
        kind: "select_cards",
        cards: [String(p.options.find((ref) => ref === g.hand(cardIndex(g, aurora))))],
      })),
      target("A", 0),
      check((s) => {
        expect(s.players.A.active!.attachments).toHaveLength(1);
        expect(s.players.A.hand).toHaveLength(hand - 1);
        expect(s.players.A.discard).toHaveLength(1);
      }),
    ],
  );
});

test("GC-001391 gap: SDK refuses fee-bearing hand attachment even with a paid extra fee", () => {
  testGame(
    [low, aurora, G, sdkCard],
    [
      play(sdkCard),
      check((s, g) => {
        expect(s.players.A.active!.attachments).toHaveLength(0);
        expect(s.players.A.hand.some((c) => s.instances[c]!.printId === printOf(g, aurora))).toBe(
          true,
        );
        expect(s.players.A.discard.some((c) => s.instances[c]!.printId === printOf(g, G))).toBe(
          true,
        );
      }),
    ],
    { scripts: [sdkTrial] },
  );
});
