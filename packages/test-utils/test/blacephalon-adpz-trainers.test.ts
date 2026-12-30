import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  advanceMatch,
  handRefs,
  lookup,
  readMatch,
  type CardDefinition,
  type MatchState,
} from "@open-poke-dojo/engine";
import { command, currentPrompt, opening, permutation } from "../src/index.js";
import {
  act,
  actions,
  answer,
  attach,
  cold,
  config,
  cycle,
  pass,
  ref,
  stadium,
  tool,
  use,
} from "./scenarios.js";

const files =
  "GC-001743 GC-001744 GC-001825 GC-001781 GC-001873 GC-001804 GC-001590 GC-001751 GC-001856 GC-001725 GC-001748 GC-001780 GC-001811".split(
    " ",
  );
function setup(a: number[], b = [209], shuffles: number[] = []) {
  const c = config(
    a,
    b,
    shuffles.map((n) => permutation().slice(0, n)),
  );
  c.rules.granular = false;
  for (const id of files) {
    const file = JSON.parse(
      readFileSync(
        new URL("../../../content/source/cards/" + id + ".json", import.meta.url),
        "utf8",
      ),
    ) as { revisions: { definition: CardDefinition }[]; prints: { printId: number }[] };
    const d = file.revisions[0]!.definition;
    c.content.definitions[d.gameplayId] = d;
    for (const { printId } of file.prints)
      c.content.prints[printId] = { printId, gameplayId: d.gameplayId };
  }
  return c;
}
const choose = (s: MatchState, ...cards: string[]) => answer(s, { kind: "select_cards", cards });
const opts = (s: MatchState) => currentPrompt(s).options.map(String);
const prints = (s: MatchState, cards: readonly string[]) =>
  cards.map((id) => s.instances[id]!.printId);
const privatePrints = (s: MatchState) =>
  currentPrompt(s)
    .candidates!.filter((c) => opts(s).includes(c.searchRef))
    .map((c) => c.print);
const rejected = (s: MatchState, cards: string[]) =>
  expect(
    advanceMatch(s, command(s, s.current, { kind: "select_cards", cards }), DEFAULT_RULE_SCRIPTS)
      .status,
  ).toBe("rejected");
const legal = (s: MatchState, id: number) =>
  actions(s).some((a) => a.kind === "trainer" && a.cards.includes(ref(s, id)));
const target = (s: MatchState, i: number) =>
  answer(s, { kind: "select_target", target: String(currentPrompt(s).options[i]) });
const handCards = (s: MatchState, id: number) =>
  handRefs(s, s.current).filter(
    (_, i) => s.instances[s.players[s.current].hand[i]!]!.printId === id,
  );
const tail = (c: ReturnType<typeof setup>, ...cards: number[]) => {
  c.decks.A.splice(14, cards.length, ...cards);
  return c;
};

it("Welder requires an attachable Fire card, attaches one or two to ONE host, then draws three without consuming the turn attachment", () => {
  expect(legal(cycle(opening(setup([209, 1914, 30002]))), 1914)).toBe(false);
  for (const count of [1, 2]) {
    let s = cycle(opening(setup([209, 1914, 2, 2, 30002, 9100]), [5]));
    const deck = s.players.A.deck.length;
    s = cold(use(s, 1914));
    expect(privatePrints(s)).toEqual([2, 2]);
    expect(currentPrompt(s)).toMatchObject({ min: 1, max: 2 });
    rejected(s, []);
    s = cold(choose(s, ...opts(s).slice(0, count)));
    expect(opts(s)).toHaveLength(2);
    s = cold(target(s, 1));
    expect(s.players.A.bench[0]!.attachments).toHaveLength(count);
    expect(s.players.A.active!.attachments).toHaveLength(0);
    expect(s.players.A.deck.length).toBe(deck - 3);
    expect(s.players.A.supporterUsed).toBe(true);
    expect(s.players.A.attached).toBe(false);
  }
});

it("Flint pays two distinct other cards even when a search fails; Crystal must recover all available Fire up to three", () => {
  const c = tail(setup([209, 224, 2, 2, 3454, 30002], [209], [46]), 2, 2, 2, 2, 30002);
  let s = opening(c);
  expect(legal(s, 3454)).toBe(false);
  const source = ref(s, 224);
  s = use(s, 224);
  rejected(s, [source, opts(s)[0]!]);
  rejected(s, [opts(s)[0]!]);
  s = cold(choose(s, ...handCards(s, 2)));
  expect(prints(s, s.players.A.discard)).toEqual([2, 2]);
  expect(privatePrints(s)).toEqual([2, 2, 2, 2]);
  expect(currentPrompt(s)).toMatchObject({ min: 0, max: 4 });
  expect(readMatch(s, { role: "spectator" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({ prompt: null });
  s = cold(choose(s));
  s = cold(use(s, 3454));
  expect(privatePrints(s)).toEqual([2, 2]);
  expect(currentPrompt(s).exact).toBe(2);
  rejected(s, opts(s).slice(0, 1));
  s = cold(choose(s, ...opts(s)));
  expect(handCards(s, 2)).toHaveLength(2);
  expect(prints(s, s.players.A.discard)).toEqual([224, 3454]);
});

it("Rescue Stretcher is unavailable with no Pokémon in discard, and branches to one to hand or all available up to three to deck", () => {
  for (const option of [0, 1]) {
    let s = opening(setup([209, 224, 557, 9100, 9101], [209], [46, 48]));
    expect(legal(s, 557)).toBe(false);
    s = use(s, 224);
    s = choose(s, ref(s, 9100), ref(s, 9101));
    s = choose(s);
    s = use(s, 557);
    expect(currentPrompt(s).reason).toBe("recover_hand_or_deck");
    s = cold(answer(s, { kind: "choose_option", option }));
    expect(currentPrompt(s).exact).toBe(option ? 2 : 1);
    if (option) rejected(s, opts(s).slice(0, 1));
    s = cold(choose(s, ...opts(s).slice(0, option ? 2 : 1)));
    if (option) expect(prints(s, s.players.A.deck)).toEqual(expect.arrayContaining([9100, 9101]));
    else expect(prints(s, s.players.A.hand)).toContain(9100);
  }
});

it("Scoop Up Net filters all V variants and GX, returns modern ex or Prism Star, and discards its attachments", () => {
  const c = setup([209, 5226, 9100, 9101, 9102, 9103, 30021]);
  lookup(c.content, 209).ruleTags = ["GX", "tag_team"];
  lookup(c.content, 9100).ruleTags = ["VSTAR"];
  lookup(c.content, 9101).ruleTags = ["VMAX"];
  lookup(c.content, 9102).ruleTags = ["ex"];
  lookup(c.content, 9103).ruleTags = ["prism_star"];
  let s = opening(c, [2, 3, 4, 5]);
  s = act(s, { kind: "tool", card: ref(s, 30021), target: 3 });
  s = cold(use(s, 5226));
  expect(opts(s).map((x) => x.split("-").at(-1))).toEqual(["3", "4"]);
  s = cold(target(s, 0));
  expect(prints(s, s.players.A.hand)).toContain(9102);
  expect(prints(s, s.players.A.discard)).toEqual([30021, 5226]);
  const no = setup([209, 5226]);
  lookup(no.content, 209).ruleTags = ["V"];
  expect(legal(opening(no), 5226)).toBe(false);
  s = cold(target(use(opening(setup([209, 5226])), 5226), 0));
  expect(s.result?.winner).toBe("B");
  expect(s.events.some((e) => e.type === "knockout" || e.type === "prize")).toBe(false);
});

it("Metal Saucer attaches Metal from discard to a chosen benched Metal Pokémon, never to the active or to any non-Metal", () => {
  const c = setup([209, 4348, 224, 8, 30002, 9100, 9101], [209], [46]);
  for (const id of [209, 9101]) {
    const mon = lookup(c.content, id);
    if (mon.category === "pokemon") mon.attribute = 8;
  }
  let s = opening(c, [5, 6]);
  expect(legal(s, 4348)).toBe(false);
  s = use(s, 224);
  s = choose(s, ref(s, 8), ref(s, 30002));
  s = choose(s);
  s = cold(use(s, 4348));
  expect(privatePrints(s)).toEqual([8]);
  s = cold(choose(s, ...opts(s)));
  expect(opts(s).map((x) => x.split("-").at(-1))).toEqual(["2"]);
  s = cold(target(s, 0));
  expect(
    prints(
      s,
      s.players.A.bench[1]!.attachments.map((a) => a.card),
    ),
  ).toEqual([8]);
  expect(s.players.A.attached).toBe(false);
});

it("Acro Bike keeps one private top card and discards the other via Prism replacement; it can draw the only remaining card", () => {
  const c = tail(setup([209, 879]), 2, 30018, 8);
  let s = cold(use(opening(c), 879));
  expect(currentPrompt(s)).toMatchObject({ exact: 1, filterDesc: "look_discard" });
  expect(privatePrints(s)).toEqual([2, 30018]);
  expect(readMatch(s, { role: "spectator" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({ prompt: null });
  s = cold(choose(s, opts(s)[0]!));
  expect(handCards(s, 2)).toHaveLength(1);
  expect(prints(s, s.players.A.lostZone)).toEqual([30018]);
  expect(prints(s, s.players.A.deck).at(0)).toBe(8);
  const single = setup([209, 879, 30016]);
  const draw = lookup(single.content, 30016);
  if (draw.category === "trainer") draw.effect = [{ kind: "draw_cards", count: 45 }];
  s = use(opening(single), 30016);
  expect(s.players.A.deck).toHaveLength(1);
  s = use(s, 879);
  s = cold(choose(s, ...opts(s)));
  expect(s.players.A.deck).toHaveLength(0);
});

it("Cherish Ball finds GX and TAG TEAM GX but not V, old EX, or modern ex; it reveals the picked card and shuffles", () => {
  const c = tail(setup([209, 2851], [209], [45]), 9100, 9101, 9102, 9103, 30003);
  for (const [id, tags] of [
    [9100, ["GX"]],
    [9101, ["GX", "tag_team"]],
    [9102, ["EX"]],
    [9103, ["ex"]],
    [30003, ["V"]],
  ] as const)
    lookup(c.content, id).ruleTags = [...tags];
  let s = use(opening(c), 2851);
  expect(privatePrints(s)).toEqual([9100, 9101]);
  s = cold(choose(s, opts(s)[1]!));
  expect(handCards(s, 9101)).toHaveLength(1);
  expect(s.events.some((e) => e.type === "cardsRevealed" && prints(s, e.cards)[0] === 9101)).toBe(
    true,
  );
  expect(s.events.some((e) => e.type === "deckShuffled")).toBe(true);
});

it("Energy Spinner allows three only on the second player's first personal turn", () => {
  const original = opening(setup([209, 550], [209, 550], [43]));
  expect(currentPrompt(use(original, 550)).max).toBe(1);
  expect(currentPrompt(use(cycle(original), 550)).max).toBe(1);
  const second = pass(original);
  expect(currentPrompt(use(cycle(second), 550)).max).toBe(1);
  let s = use(second, 550);
  expect(currentPrompt(s)).toMatchObject({ max: 3, min: 0 });
  s = cold(choose(s, ...opts(s).slice(0, 3)));
  expect(s.players.B.deck).toHaveLength(43);
});

it("Energy Switch moves a chosen physical basic Energy between different own Pokémon, never Special Energy", () => {
  let s = opening(setup([209, 22014, 9100, 30002, 8]), [2]);
  s = attach(s, 30002);
  expect(legal(s, 22014)).toBe(false);
  s = attach(cycle(s), 8);
  s = cold(use(s, 22014));
  expect(privatePrints(s)).toEqual([8]);
  s = cold(choose(s, ...opts(s)));
  expect(opts(s).map((x) => x.split("-").at(-1))).toEqual(["1"]);
  s = cold(target(s, 0));
  expect(
    prints(
      s,
      s.players.A.active!.attachments.map((a) => a.card),
    ),
  ).toEqual([30002]);
  expect(
    prints(
      s,
      s.players.A.bench[0]!.attachments.map((a) => a.card),
    ),
  ).toEqual([8]);
  expect(s.players.A.attached).toBe(true);
});

it("Field Blower can target Heat Factory alone without removing it; a second tool is removed independently, while normal Stadiums are discarded", () => {
  for (const id of [248, 31040]) {
    const start = opening(setup([209, 226, id, 30021]));
    expect(legal(start, 226)).toBe(false);
    const on = stadium(start, id);
    let s = use(on, 226);
    expect(privatePrints(s)).toEqual([id]);
    s = cold(choose(s, ...opts(s)));
    expect(Boolean(s.stadium)).toBe(id === 248);
    s = cold(use(tool(on, 30021), 226));
    expect(currentPrompt(s)).toMatchObject({ min: 1, max: 2 });
    const options = opts(s);
    rejected(s, [options[0]!, options[0]!]);
    s = cold(choose(s, ...options));
    expect(s.players.A.active!.attachments).toHaveLength(0);
    expect(Boolean(s.stadium)).toBe(id === 248);
    expect(prints(s, s.players.A.discard)).toContain(30021);
    expect(prints(s, s.players.A.lostZone)).toEqual([]);
  }
});

it("Great Catcher checks opponents' bench before charging, requires two distinct other cards, and switches only GX or uppercase EX", () => {
  const c = setup([209, 3451, 2, 8], [209, 9100, 9101, 9102, 9103]);
  for (const [id, tag] of [
    [9100, "V"],
    [9101, "ex"],
    [9102, "EX"],
    [9103, "GX"],
  ] as const)
    lookup(c.content, id).ruleTags = [tag];
  expect(legal(opening(c, [], [1, 2]), 3451)).toBe(false);
  let s = use(opening(c, [], [1, 2, 3, 4]), 3451);
  rejected(s, [opts(s)[0]!]);
  s = cold(choose(s, ref(s, 2), ref(s, 8)));
  expect(opts(s).map((x) => x.split("-").at(-1))).toEqual(["3", "4"]);
  s = cold(target(s, 0));
  expect(s.instances[s.players.B.active!.layers[0]!.card]!.printId).toBe(9102);
  expect(prints(s, s.players.A.discard)).toEqual([2, 8, 3451]);
});
