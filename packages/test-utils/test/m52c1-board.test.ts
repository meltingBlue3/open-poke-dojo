import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  lookup,
  queryEffectiveAbilities,
  scriptId,
  top,
  type CardDefinition,
  type MatchState,
} from "@open-poke-dojo/engine";
import { definition as cardDefinition } from "../../cards/src/package/definition.js";
import { checkState } from "./dsl-composability-fixture.js";
import { currentPrompt, opening, permutation } from "../src/index.js";
import {
  act,
  actions,
  active,
  answer,
  attach,
  attack,
  config,
  cycle,
  evolve,
  pass,
  ref,
  use,
} from "./scenarios.js";

function setup(a: string[], b = ["cn:209"], tape: (number[] | boolean)[] = []) {
  const c = config(a, b, tape);
  c.rules.granular = false;
  for (const id of [
    "GC-000079",
    "GC-000082",
    "GC-000481",
    "GC-001820",
    "GC-001276",
    "GC-001284",
    "GC-001255",
    "GC-001257",
    "GC-001259",
    "GC-001831",
  ]) {
    const row = JSON.parse(
      readFileSync(
        new URL("../../../content/source/cards/" + id + ".json", import.meta.url),
        "utf8",
      ),
    ) as { prints: { printId: string }[]; revisions: { definition: CardDefinition }[] };
    const d = cardDefinition.parse(row.revisions[0]!.definition);
    c.content.definitions[d.gameplayId] = d;
    for (const { printId } of row.prints)
      c.content.prints[printId] = { printId, gameplayId: d.gameplayId };
  }
  return c;
}
function cold(s: MatchState) {
  return checkState(s);
}
const select = (s: MatchState, ...cards: string[]) => answer(s, { kind: "select_cards", cards });
const choose = (s: MatchState, option = 1) => answer(s, { kind: "choose_option", option });
const target = (s: MatchState, i = 0) =>
  answer(s, { kind: "select_target", target: String(currentPrompt(s).options[i]) });
const search = (s: MatchState, print: string) =>
  currentPrompt(s).candidates!.find(
    (c) => c.print === print && currentPrompt(s).options.includes(c.searchRef),
  )!.searchRef;
const prints = (s: MatchState, cards: string[]) => cards.map((id) => s.instances[id]!.printId);
const ability = { kind: "ability", target: 0, slot: "F0534" } as const;
const legalTrainer = (s: MatchState, print: string) =>
  actions(s).some((a) => a.kind === "trainer" && a.cards.includes(ref(s, print)));

it.each([true, false])(
  "GC-001284 only allows Basic opposing Bench targets and respects coin %s",
  (heads) => {
    const c = setup(["cn:5190", "cn:5192"], ["cn:209", "cn:5190", "cn:5192", "cn:209"], [heads]);
    let s = opening(c, [], [1, 3]);
    s = evolve(cycle(s), "cn:5192");
    s = pass(s);
    s = evolve(s, "cn:5192", 1);
    s = pass(s);
    expect(actions(s)).toContainEqual(ability);
    s = cold(act(s, ability));
    if (heads) {
      expect(currentPrompt(s).options.map((x) => String(x).split("-").at(-1))).toEqual(["2"]);
      const incoming = top(s.players.B.bench[1]!);
      s = cold(target(s));
      expect(top(active(s, "B"))).toBe(incoming);
      expect(s.players.B.bench[1]!.layers[0]!.card).not.toBe(s.players.B.active!.layers[0]!.card);
    } else expect(s.next.type).toBe("action");
  },
);
it("GC-001284 cannot activate if only opposing evolved Bench exists", () => {
  let s = opening(setup(["cn:5190", "cn:5192"], ["cn:209", "cn:5190", "cn:5192"]), [], [1]);
  s = evolve(cycle(s), "cn:5192");
  s = pass(s);
  s = evolve(s, "cn:5192", 1);
  s = pass(s);
  checkState(s);
  expect(actions(s)).not.toContainEqual(ability);
});

it("GC-000481 Awakening directly evolves freshly entered source and activates GC-001820 gas", () => {
  const c = setup(["cn:209"], ["cn:5210", "cn:7"], [permutation().slice(0, 45)]);
  c.decks.B[18] = "cn:5211";
  let s = pass(opening(c));
  s = attach(s, "cn:7");
  s = cold(attack(s, "E2735"));
  expect(currentPrompt(s)).toMatchObject({
    kind: "select_cards",
    zone: "deck",
    min: 0,
    max: 1,
    allowZero: true,
  });
  s = cold(select(s, search(s, "cn:5211")));
  expect(prints(s, [top(active(s, "B"))])).toEqual(["cn:5211"]);
  expect(queryEffectiveAbilities(s, active(s, "B")).some((a) => scriptId(a.script) === "gas")).toBe(
    true,
  );
});

it.each([true, false])(
  "GC-001831 can select Active + Bench; missing second evolution=%s",
  (missing) => {
    const c = setup(
      ["cn:5210", "cn:5210", "cn:5233"],
      ["cn:209"],
      [permutation().slice(0, missing ? 44 : 43)],
    );
    c.decks.A[18] = "cn:5211";
    if (!missing) c.decks.A[19] = "cn:5211";
    let s = opening(c, [1]);
    expect(legalTrainer(s, "cn:5233")).toBe(false);
    s = cycle(s);
    expect(legalTrainer(s, "cn:5233")).toBe(true);
    s = cold(use(s, "cn:5233"));
    expect(currentPrompt(s)).toMatchObject({ kind: "select_cards", zone: "field", min: 1, max: 2 });
    expect(currentPrompt(s).candidates!.map((c) => c.host)).toEqual([0, 1]);
    s = cold(select(s, ...currentPrompt(s).options.map(String)));
    s = cold(select(s, search(s, "cn:5211")));
    if (missing) {
      expect(currentPrompt(s).options).toEqual([]);
      s = cold(select(s));
    } else s = cold(select(s, search(s, "cn:5211")));
    expect(prints(s, [top(active(s)), top(s.players.A.bench[0]!)])).toEqual([
      "cn:5211",
      missing ? "cn:5210" : "cn:5211",
    ]);
    expect(s.players.A.deckEpoch).toBeGreaterThan(1);
  },
);

it("GC-001259 returns the other Pokemon's full evolution stack and attachments, not itself, even with empty deck", () => {
  const c = setup(
    ["cn:5220", "cn:5220", "cn:5221", "cn:5221", "cn:5222", "cn:1", "cn:31004"],
    ["cn:209"],
  );
  // Place draw-to-empty item into next own draw; this is a real legal engine action.
  c.decks.A[15] = "cn:30016";
  const item = lookup(c.content, "cn:30016");
  if (item.category !== "trainer") throw Error("item fixture");
  item.effect = [{ kind: "draw_cards", side: "self", count: 44 }];
  let s = opening(c, [1]);
  s = attach(s, "cn:1", 1);
  s = cycle(s);
  s = evolve(evolve(s, "cn:5221"), "cn:5221", 1);
  s = cycle(s);
  s = act(s, { kind: "tool", card: ref(s, "cn:31004"), target: 1 });
  s = use(s, "cn:30016");
  expect(s.players.A.deck).toHaveLength(0);
  s = cold(evolve(s, "cn:5222"));
  s = cold(choose(s));
  expect(currentPrompt(s).options.map((x) => String(x).split("-").at(-1))).toEqual(["1"]);
  s = cold(target(s));
  expect(s.players.A.bench).toHaveLength(0);
  expect(prints(s, s.players.A.hand)).toEqual(
    expect.arrayContaining(["cn:5220", "cn:5221", "cn:1", "cn:31004"]),
  );
  expect(prints(s, s.players.A.discard)).not.toContain("cn:5221");
});

it("GC-001831 permits one host and excludes a freshly played Basic on a later turn", () => {
  const c = setup(["cn:5210", "cn:5210", "cn:5233"], ["cn:209"], [permutation().slice(0, 44)]);
  c.decks.A[18] = "cn:5211";
  let s = cycle(opening(c));
  s = act(s, { kind: "play", card: ref(s, "cn:5210") });
  s = cold(use(s, "cn:5233"));
  expect(currentPrompt(s).candidates!.map((c) => c.host)).toEqual([0]);
  s = cold(select(s, String(currentPrompt(s).options[0])));
  s = cold(select(s, search(s, "cn:5211")));
  expect(prints(s, [top(active(s)), top(s.players.A.bench[0]!)])).toEqual(["cn:5211", "cn:5210"]);
});
