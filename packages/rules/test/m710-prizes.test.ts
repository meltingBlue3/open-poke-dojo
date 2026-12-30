import { expect, test } from "vitest";
import { fitsCardSelection, readMatch, restoreMatch } from "@open-poke-dojo/engine";
import { basic, observers, order } from "./duel.js";
import {
  G,
  L,
  check,
  drain,
  dummy,
  hit,
  notPlayable,
  opt,
  pass,
  play,
  prompt,
  source,
  testGame,
} from "./m71-fixture.js";
import { draw, item, opening, pad, paired, prize, promote, secret } from "./m710-fixture.js";

const ticket = source("GC-001680"),
  daisy = source("GC-001466");
const reveal = { kind: "behavior", id: "resource.reveal_prize", params: { attribute: 1 } } as const;
const expose = item("expose", reveal);
const privateChoice = check((s, g) => {
  for (const o of observers.slice(1)) {
    const view = readMatch(s, o, g.scripts);
    expect(view).toMatchObject({ viewing: null, prompt: null });
    expect(JSON.stringify(view)).not.toContain("searchRef");
  }
});
const invalidOrder = check((s, g) => {
  for (const order of [[5, 5], [6], ["2"], [0, 1, 2, 3, 4, 5], []]) {
    const save = structuredClone(s),
      step = save.stack.at(-1)!.stepState;
    if (step?.kind !== "behavior") throw Error("missing order");
    step.data.order = order;
    expect(restoreMatch(save, g.config, g.scripts).status).not.toBe("restored");
  }
});
const confirm = (count: number) =>
  prompt((p, g) => {
    const hidden = g.s.players.A.prizes.filter((s) => s.card && !s.faceUp);
    expect(p).toMatchObject({ zone: "prizes", min: 0, max: 0 });
    expect(fitsCardSelection(p, [])).toBe(true);
    expect(fitsCardSelection(p, [String(p.options[0])])).toBe(false);
    expect(p.candidates).toHaveLength(count);
    expect(p.candidates!.map((c) => c.print)).toEqual(
      hidden.map((s) => g.s.instances[s.card!]!.printId),
    );
    return { kind: "select_cards", cards: [] };
  });

test("Daisy draws first and inspects only face-down slots without moving them", () => {
  const g = paired((swap) => ({
    A: [...pad([dummy, daisy, G, L, expose], 7), ...secret(swap), G, L, G, L],
    steps: [
      notPlayable(daisy),
      ...opening,
      play(expose),
      opt(4),
      play(daisy),
      privateChoice,
      check((s) => expect(s.players.A.hand.slice(-2)).toEqual(["A:15", "A:16"])),
      confirm(5),
    ],
  }));
  const prizes = g.s.players.A.prizes;
  expect(prizes.map((p) => p.card)).toEqual(order(6).map((i) => "A:" + (i + 7)));
  expect(prizes.filter((p) => p.faceUp).map((p) => p.slot)).toEqual([4]);
});
test("Daisy can inspect a reduced set even without a draw pile", () => {
  const empty = drain("self");
  const g = testGame(
    [dummy, daisy, empty],
    [hit("hit"), prize("A", 2), promote("B"), pass, play(empty), play(daisy), confirm(5)],
    { B: [basic("weak", { hp: 10 }), dummy], bench: { B: [1] } },
  );
  expect(g.s.players.A.prizes[2]!.card).toBeNull();
});
test.each([true, false])("Daisy with all prizes exposed, deck empty=%s", (depleted) => {
  const empty = drain("self"),
    all = item("all", ...order(6).map(() => reveal));
  const g = testGame(
    [dummy, daisy, empty, all],
    [
      ...opening,
      play(all),
      ...order(6).map(opt),
      ...(depleted ? [play(empty), notPlayable(daisy)] : [play(daisy)]),
    ],
  );
  expect(g.s.players.A.deck).toHaveLength(depleted ? 0 : 43);
  expect(g.s.players.A.prizes.every((p) => p.faceUp)).toBe(true);
});

test("Ticket's chosen placement, old prize shuffle and both sets of identities remain private", () => {
  const g = paired(
    (swap) => ({
      A: [
        ...pad([dummy, ticket, G, L, expose], 7),
        ...secret(swap),
        G,
        L,
        G,
        L,
        G,
        ...secret(!swap),
      ],
      steps: [
        play(expose),
        opt(3),
        play(ticket),
        privateChoice,
        opt(5),
        invalidOrder,
        prompt((p) => {
          expect(p.options).toEqual([0, 1, 2, 3, 4]);
          return { kind: "choose_option", option: 0 };
        }),
        opt(4),
        opt(1),
        opt(3),
      ],
      tape: [order(6).reverse()],
    }),
    [],
  );
  const { prizes, deck, hand } = g.s.players.A;
  expect(prizes.some((p) => p.faceUp)).toBe(false);
  expect(prizes.map((p) => p.card)).toEqual(["A:15", "A:17", "A:19", "A:18", "A:16", "A:14"]);
  expect(deck).toHaveLength(46);
  expect(deck.slice(0, 2)).toEqual(["A:20", "A:21"]);
  expect(deck.slice(-6)).toEqual(["A:7", "A:12", "A:8", "A:11", "A:9", "A:10"]);
  expect(hand).toHaveLength(5);
  for (const o of observers) {
    const v = readMatch(g.s, o, g.scripts);
    if (!("events" in v)) throw Error("missing events");
    const publicLog = JSON.stringify(v.events);
    for (const detail of ["prizeDeckTopSwapped", "randomIndex", "A:14", "A:7"])
      expect(publicLog).not.toContain(detail);
  }
});
test("the Ticket placement order itself is private", () => {
  paired((swap) => ({
    A: [dummy, ticket],
    steps: [play(ticket), ...(swap ? [5, 4, 3, 2, 1] : order(5)).map(opt)],
    tape: [order(6)],
  }));
});
test("one remaining prize is replaced directly without an empty or redundant prompt", () => {
  const g = testGame(
    [dummy, ticket],
    [
      hit("hit"),
      { decide: ["A", { kind: "prize", slots: [0, 1, 2, 4, 5] }] },
      promote("B"),
      pass,
      play(ticket),
    ],
    { B: [basic("last prize", { hp: 10, prizes: 5 }), dummy], bench: { B: [1] }, tape: [[0]] },
  );
  expect(g.s.players.A.prizes.map((p) => p.card)).toEqual([null, null, null, "A:15", null, null]);
  expect(g.s.players.A.deck.at(-1)).toBe("A:10");
  expect(g.s.next.type).not.toBe("decision");
});
test("Ticket preserves a previously taken slot and counts only the remaining prizes", () => {
  const g = testGame(
    [dummy, ticket],
    [
      hit("hit"),
      prize("A", 1),
      promote("B"),
      pass,
      play(ticket),
      prompt((p) => {
        expect(p.options).toEqual([0, 2, 3, 4, 5]);
        return { kind: "choose_option", option: 0 };
      }),
      opt(2),
      opt(3),
      opt(4),
    ],
    { B: [basic("weak", { hp: 10 }), dummy], bench: { B: [1] }, tape: [order(5)] },
  );
  const { prizes, deck, hand } = g.s.players.A;
  expect(prizes.map((p) => p.card)).toEqual(["A:15", null, "A:16", "A:17", "A:18", "A:19"]);
  expect(deck.slice(-5)).toEqual(["A:7", "A:9", "A:10", "A:11", "A:12"]);
  expect(hand).toContain("A:8");
});
test.each([0, 1, 2, 5, 6])(
  "Ticket draws through the shuffled remainder with %i cards left",
  (n) => {
    const thin = draw(46 - n);
    const g = testGame([dummy, ticket, thin], [play(thin), play(ticket), ...order(5).map(opt)], {
      tape: [order(6).reverse()],
    });
    const { prizes, deck } = g.s.players.A;
    const combined = [
      ...order(n).map((i) => "A:" + (60 - n + i)),
      ...order(6).map((i) => "A:" + (12 - i)),
    ];
    expect([...prizes.map((p) => p.card), ...deck]).toEqual(combined);
  },
);
