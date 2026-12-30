import { expect, it } from "vitest";
import { readMatch, restoreMatch, type CardDefinition } from "@open-poke-dojo/engine";
import { basic, observers, order } from "./duel.js";
import { G, source, pass, play, check, pick, prompt, testGame } from "./m71-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";

const jacq = source("GC-001392"),
  brock = source("GC-001692"),
  evo = source("GC-001329");
const first = basic("first basic"),
  second = basic("second basic");
const privateView = check((s, g) => {
  const a = readMatch(s, observers[0], g.scripts);
  if (!("viewing" in a)) throw Error("missing owner view");
  expect(a.prompt?.candidates).toHaveLength(s.players.A.deck.length);
  for (const o of observers.slice(1)) {
    const v = readMatch(s, o, g.scripts);
    expect(v).toMatchObject({ viewing: null, prompt: null });
    expect(JSON.stringify(v)).not.toContain("searchRef");
  }
});
const secondOffer = check((s, g) => {
  const f = s.stack.at(-1)!;
  expect(f.stepState).toMatchObject({ kind: "behavior", data: { stage: "second_basic" } });
  for (const replacement of [
    "foreign",
    s.players.A.active!.layers[0]!.cards[0],
    s.players.A.deck.find(
      (id) => g.config.content.prints[s.instances[id]!.printId]!.gameplayId === evo.gameplayId,
    ),
  ]) {
    const tampered = structuredClone(s);
    const state = tampered.stack.at(-1)!.stepState;
    if (state?.kind !== "behavior") throw Error("missing script state");
    state.data.first = replacement;
    expect(restoreMatch(tampered, g.config, g.scripts).status).not.toBe("restored");
  }
});
function search(
  card: CardDefinition,
  pool: CardDefinition[],
  decisions: ScenarioStep[],
  gained: CardDefinition[],
) {
  testGame(
    [first, card, ...Array<CardDefinition>(14).fill(G), ...pool],
    [
      pass,
      pass,
      play(card),
      ...decisions,
      check((s, g) => {
        expect(s.players.A.deck).toHaveLength(45 - gained.length);
        expect(s.random.requests).toBe(4);
        const taken = gained.length ? s.players.A.hand.slice(-gained.length) : [];
        expect(
          taken.map((id) => g.config.content.prints[s.instances[id]!.printId]!.gameplayId),
        ).toEqual(gained.map((d) => d.gameplayId));
      }),
    ],
    { tape: [order(45 - gained.length)] },
  );
}
it.each([0, 1, 2])("Jacq searches for %i evolution cards and shuffles", (n) => {
  search(jacq, [first, evo, evo], [pick(n)], Array<CardDefinition>(n).fill(evo));
});
it("Brock can stop after seeing the full deck or take one evolution immediately", () => {
  search(brock, [evo, first, second], [privateView, pick(0)], []);
  search(brock, [evo, first, second], [privateView, pick(1)], [evo]);
});
it.each([0, 1])("Brock exposes only the second basic as a candidate and takes %i more", (n) => {
  search(
    brock,
    [first, evo, second],
    [
      privateView,
      pick(),
      privateView,
      secondOffer,
      prompt((p) => {
        expect(p.options).toHaveLength(1);
        return { kind: "select_cards", cards: p.options.slice(0, n).map(String) };
      }),
    ],
    n ? [first, second] : [first],
  );
});
it("Brock skips the second prompt without another basic", () => {
  search(brock, [first, evo], [privateView, pick()], [first]);
});
it("Brock allows inspection and a shuffle with no Pokémon in the deck", () => {
  search(brock, [], [privateView, pick(0)], []);
});

it("Brock cannot select a V-UNION piece as a Basic or Evolution Pokémon", () => {
  const piece = basic("V-UNION piece", { stage: "vunion", basic: false });
  search(
    brock,
    [piece],
    [
      privateView,
      prompt((p) => {
        expect(p.options).toHaveLength(0);
        return { kind: "select_cards", cards: [] };
      }),
    ],
    [],
  );
});
