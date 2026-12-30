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
function setup(a: string[], b = ["cn:209"], shuffles: number[] = []) {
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
    ) as { revisions: { definition: CardDefinition }[]; prints: { printId: string }[] };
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
const legal = (s: MatchState, id: string) =>
  actions(s).some((a) => a.kind === "trainer" && a.cards.includes(ref(s, id)));
const target = (s: MatchState, i: number) =>
  answer(s, { kind: "select_target", target: String(currentPrompt(s).options[i]) });
const handCards = (s: MatchState, id: string) =>
  handRefs(s, s.current).filter(
    (_, i) => s.instances[s.players[s.current].hand[i]!]!.printId === id,
  );
const tail = (c: ReturnType<typeof setup>, ...cards: string[]) => {
  c.decks.A.splice(14, cards.length, ...cards);
  return c;
};

it("Welder requires an attachable Fire card, attaches one or two to ONE host, then draws three without consuming the turn attachment", () => {
  expect(legal(cycle(opening(setup(["cn:209", "cn:1914", "cn:30002"]))), "cn:1914")).toBe(false);
  for (const count of [1, 2]) {
    let s = cycle(
      opening(setup(["cn:209", "cn:1914", "cn:2", "cn:2", "cn:30002", "cn:9100"]), [5]),
    );
    const deck = s.players.A.deck.length;
    s = cold(use(s, "cn:1914"));
    expect(privatePrints(s)).toEqual(["cn:2", "cn:2"]);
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
  const c = tail(
    setup(["cn:209", "cn:224", "cn:2", "cn:2", "cn:3454", "cn:30002"], ["cn:209"], [46]),
    "cn:2",
    "cn:2",
    "cn:2",
    "cn:2",
    "cn:30002",
  );
  let s = opening(c);
  expect(legal(s, "cn:3454")).toBe(false);
  const source = ref(s, "cn:224");
  s = use(s, "cn:224");
  rejected(s, [source, opts(s)[0]!]);
  rejected(s, [opts(s)[0]!]);
  s = cold(choose(s, ...handCards(s, "cn:2")));
  expect(prints(s, s.players.A.discard)).toEqual(["cn:2", "cn:2"]);
  expect(privatePrints(s)).toEqual(["cn:2", "cn:2", "cn:2", "cn:2"]);
  expect(currentPrompt(s)).toMatchObject({ min: 0, max: 4 });
  expect(readMatch(s, { role: "spectator" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({ prompt: null });
  s = cold(choose(s));
  s = cold(use(s, "cn:3454"));
  expect(privatePrints(s)).toEqual(["cn:2", "cn:2"]);
  expect(currentPrompt(s).exact).toBe(2);
  rejected(s, opts(s).slice(0, 1));
  s = cold(choose(s, ...opts(s)));
  expect(handCards(s, "cn:2")).toHaveLength(2);
  expect(prints(s, s.players.A.discard)).toEqual(["cn:224", "cn:3454"]);
});

it("Rescue Stretcher is unavailable with no Pokémon in discard, and branches to one to hand or all available up to three to deck", () => {
  for (const option of [0, 1]) {
    let s = opening(
      setup(["cn:209", "cn:224", "cn:557", "cn:9100", "cn:9101"], ["cn:209"], [46, 48]),
    );
    expect(legal(s, "cn:557")).toBe(false);
    s = use(s, "cn:224");
    s = choose(s, ref(s, "cn:9100"), ref(s, "cn:9101"));
    s = choose(s);
    s = use(s, "cn:557");
    expect(currentPrompt(s).reason).toBe("recover_hand_or_deck");
    s = cold(answer(s, { kind: "choose_option", option }));
    expect(currentPrompt(s).exact).toBe(option ? 2 : 1);
    if (option) rejected(s, opts(s).slice(0, 1));
    s = cold(choose(s, ...opts(s).slice(0, option ? 2 : 1)));
    if (option)
      expect(prints(s, s.players.A.deck)).toEqual(expect.arrayContaining(["cn:9100", "cn:9101"]));
    else expect(prints(s, s.players.A.hand)).toContain("cn:9100");
  }
});

it("Scoop Up Net filters all V variants and GX, returns modern ex or Prism Star, and discards its attachments", () => {
  const c = setup(["cn:209", "cn:5226", "cn:9100", "cn:9101", "cn:9102", "cn:9103", "cn:30021"]);
  lookup(c.content, "cn:209").ruleTags = ["GX", "tag_team"];
  lookup(c.content, "cn:9100").ruleTags = ["VSTAR"];
  lookup(c.content, "cn:9101").ruleTags = ["VMAX"];
  lookup(c.content, "cn:9102").ruleTags = ["ex"];
  lookup(c.content, "cn:9103").ruleTags = ["prism_star"];
  let s = opening(c, [2, 3, 4, 5]);
  s = act(s, { kind: "tool", card: ref(s, "cn:30021"), target: 3 });
  s = cold(use(s, "cn:5226"));
  expect(opts(s).map((x) => x.split("-").at(-1))).toEqual(["3", "4"]);
  s = cold(target(s, 0));
  expect(prints(s, s.players.A.hand)).toContain("cn:9102");
  expect(prints(s, s.players.A.discard)).toEqual(["cn:30021", "cn:5226"]);
  const no = setup(["cn:209", "cn:5226"]);
  lookup(no.content, "cn:209").ruleTags = ["V"];
  expect(legal(opening(no), "cn:5226")).toBe(false);
  s = cold(target(use(opening(setup(["cn:209", "cn:5226"])), "cn:5226"), 0));
  expect(s.result?.winner).toBe("B");
  expect(s.events.some((e) => e.type === "knockout" || e.type === "prize")).toBe(false);
});

it("Metal Saucer attaches Metal from discard to a chosen benched Metal Pokémon, never to the active or to any non-Metal", () => {
  const c = setup(
    ["cn:209", "cn:4348", "cn:224", "cn:8", "cn:30002", "cn:9100", "cn:9101"],
    ["cn:209"],
    [46],
  );
  for (const id of ["cn:209", "cn:9101"]) {
    const mon = lookup(c.content, id);
    if (mon.category === "pokemon") mon.attribute = 8;
  }
  let s = opening(c, [5, 6]);
  expect(legal(s, "cn:4348")).toBe(false);
  s = use(s, "cn:224");
  s = choose(s, ref(s, "cn:8"), ref(s, "cn:30002"));
  s = choose(s);
  s = cold(use(s, "cn:4348"));
  expect(privatePrints(s)).toEqual(["cn:8"]);
  s = cold(choose(s, ...opts(s)));
  expect(opts(s).map((x) => x.split("-").at(-1))).toEqual(["2"]);
  s = cold(target(s, 0));
  expect(
    prints(
      s,
      s.players.A.bench[1]!.attachments.map((a) => a.card),
    ),
  ).toEqual(["cn:8"]);
  expect(s.players.A.attached).toBe(false);
});

it("Acro Bike keeps one private top card and discards the other via Prism replacement; it can draw the only remaining card", () => {
  const c = tail(setup(["cn:209", "cn:879"]), "cn:2", "cn:30018", "cn:8");
  let s = cold(use(opening(c), "cn:879"));
  expect(currentPrompt(s)).toMatchObject({ exact: 1, filterDesc: "look_discard" });
  expect(privatePrints(s)).toEqual(["cn:2", "cn:30018"]);
  expect(readMatch(s, { role: "spectator" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({ prompt: null });
  s = cold(choose(s, opts(s)[0]!));
  expect(handCards(s, "cn:2")).toHaveLength(1);
  expect(prints(s, s.players.A.lostZone)).toEqual(["cn:30018"]);
  expect(prints(s, s.players.A.deck).at(0)).toBe("cn:8");
  const single = setup(["cn:209", "cn:879", "cn:30016"]);
  const draw = lookup(single.content, "cn:30016");
  if (draw.category === "trainer") draw.effect = [{ kind: "draw_cards", count: 45 }];
  s = use(opening(single), "cn:30016");
  expect(s.players.A.deck).toHaveLength(1);
  s = use(s, "cn:879");
  s = cold(choose(s, ...opts(s)));
  expect(s.players.A.deck).toHaveLength(0);
});

it("Cherish Ball finds GX and TAG TEAM GX but not V, old EX, or modern ex; it reveals the picked card and shuffles", () => {
  const c = tail(
    setup(["cn:209", "cn:2851"], ["cn:209"], [45]),
    "cn:9100",
    "cn:9101",
    "cn:9102",
    "cn:9103",
    "cn:30003",
  );
  for (const [id, tags] of [
    ["cn:9100", ["GX"]],
    ["cn:9101", ["GX", "tag_team"]],
    ["cn:9102", ["EX"]],
    ["cn:9103", ["ex"]],
    ["cn:30003", ["V"]],
  ] as const)
    lookup(c.content, id).ruleTags = [...tags];
  let s = use(opening(c), "cn:2851");
  expect(privatePrints(s)).toEqual(["cn:9100", "cn:9101"]);
  s = cold(choose(s, opts(s)[1]!));
  expect(handCards(s, "cn:9101")).toHaveLength(1);
  expect(
    s.events.some((e) => e.type === "cardsRevealed" && prints(s, e.cards)[0] === "cn:9101"),
  ).toBe(true);
  expect(s.events.some((e) => e.type === "deckShuffled")).toBe(true);
});

it("Energy Spinner allows three only on the second player's first personal turn", () => {
  const original = opening(setup(["cn:209", "cn:550"], ["cn:209", "cn:550"], [43]));
  expect(currentPrompt(use(original, "cn:550")).max).toBe(1);
  expect(currentPrompt(use(cycle(original), "cn:550")).max).toBe(1);
  const second = pass(original);
  expect(currentPrompt(use(cycle(second), "cn:550")).max).toBe(1);
  let s = use(second, "cn:550");
  expect(currentPrompt(s)).toMatchObject({ max: 3, min: 0 });
  s = cold(choose(s, ...opts(s).slice(0, 3)));
  expect(s.players.B.deck).toHaveLength(43);
});

it("Energy Switch moves a chosen physical basic Energy between different own Pokémon, never Special Energy", () => {
  let s = opening(setup(["cn:209", "cn:22014", "cn:9100", "cn:30002", "cn:8"]), [2]);
  s = attach(s, "cn:30002");
  expect(legal(s, "cn:22014")).toBe(false);
  s = attach(cycle(s), "cn:8");
  s = cold(use(s, "cn:22014"));
  expect(privatePrints(s)).toEqual(["cn:8"]);
  s = cold(choose(s, ...opts(s)));
  expect(opts(s).map((x) => x.split("-").at(-1))).toEqual(["1"]);
  s = cold(target(s, 0));
  expect(
    prints(
      s,
      s.players.A.active!.attachments.map((a) => a.card),
    ),
  ).toEqual(["cn:30002"]);
  expect(
    prints(
      s,
      s.players.A.bench[0]!.attachments.map((a) => a.card),
    ),
  ).toEqual(["cn:8"]);
  expect(s.players.A.attached).toBe(true);
});

it("Field Blower can target Heat Factory alone without removing it; a second tool is removed independently, while normal Stadiums are discarded", () => {
  for (const id of ["cn:248", "cn:31040"]) {
    const start = opening(setup(["cn:209", "cn:226", id, "cn:30021"]));
    expect(legal(start, "cn:226")).toBe(false);
    const on = stadium(start, id);
    let s = use(on, "cn:226");
    expect(privatePrints(s)).toEqual([id]);
    s = cold(choose(s, ...opts(s)));
    expect(Boolean(s.stadium)).toBe(id === "cn:248");
    s = cold(use(tool(on, "cn:30021"), "cn:226"));
    expect(currentPrompt(s)).toMatchObject({ min: 1, max: 2 });
    const options = opts(s);
    rejected(s, [options[0]!, options[0]!]);
    s = cold(choose(s, ...options));
    expect(s.players.A.active!.attachments).toHaveLength(0);
    expect(Boolean(s.stadium)).toBe(id === "cn:248");
    expect(prints(s, s.players.A.discard)).toContain("cn:30021");
    expect(prints(s, s.players.A.lostZone)).toEqual([]);
  }
});

it("Great Catcher checks opponents' bench before charging, requires two distinct other cards, and switches only GX or uppercase EX", () => {
  const c = setup(
    ["cn:209", "cn:3451", "cn:2", "cn:8"],
    ["cn:209", "cn:9100", "cn:9101", "cn:9102", "cn:9103"],
  );
  for (const [id, tag] of [
    ["cn:9100", "V"],
    ["cn:9101", "ex"],
    ["cn:9102", "EX"],
    ["cn:9103", "GX"],
  ] as const)
    lookup(c.content, id).ruleTags = [tag];
  expect(legal(opening(c, [], [1, 2]), "cn:3451")).toBe(false);
  let s = use(opening(c, [], [1, 2, 3, 4]), "cn:3451");
  rejected(s, [opts(s)[0]!]);
  s = cold(choose(s, ref(s, "cn:2"), ref(s, "cn:8")));
  expect(opts(s).map((x) => x.split("-").at(-1))).toEqual(["3", "4"]);
  s = cold(target(s, 0));
  expect(s.instances[s.players.B.active!.layers[0]!.card]!.printId).toBe("cn:9102");
  expect(prints(s, s.players.A.discard)).toEqual(["cn:2", "cn:8", "cn:3451"]);
});
