import { expect, it } from "vitest";
import { readMatch, restoreMatch } from "@open-poke-dojo/engine";
import { observers, order } from "./duel.js";
import {
  source,
  testGame,
  R,
  S,
  G,
  L,
  O,
  pass,
  check,
  play,
  notPlayable,
  pick,
  host,
  opt,
  pay,
  drain,
  prompt,
} from "./m71-fixture.js";
const crispin = source("GC-001628"),
  sada = source("GC-001499");
const hidden = check((s, g) => {
  const owner = readMatch(s, observers[0], g.scripts);
  if (!("prompt" in owner)) throw Error("wrong observer");
  expect(owner.prompt).not.toBeNull();
  for (const o of observers.slice(1)) {
    const v = readMatch(s, o, g.scripts);
    if (!("prompt" in v)) throw Error("wrong observer");
    expect(v.prompt).toBeNull();
    expect(v.viewing).toBeNull();
    expect(JSON.stringify(v)).not.toContain("searchRef");
  }
  const state = structuredClone(s);
  const f = state.stack.at(-1);
  if (f?.stepState?.kind === "behavior") {
    f.stepState.data.first = "not-a-card";
    expect(restoreMatch(state, g.config, g.scripts).status).not.toBe("restored");
  }
});
it.each([0, 1])("Crispin with one type selects %i, shows only to actor, and shuffles", (count) => {
  testGame(
    [R, crispin],
    [
      pass,
      pass,
      play(crispin),
      hidden,
      pick(count),
      check((s) => {
        expect(s.players.A.deck.length).toBe(45 - count);
        expect(s.players.A.active!.attachments).toHaveLength(0);
        expect(s.random.requests).toBe(4);
      }),
    ],
    { tape: [order(45 - count)] },
  );
});
it.each([false, true])(
  "Crispin distinct types can stop after first or choose which to attach (%s)",
  (both) => {
    const prefix = [R, crispin, ...Array(14).fill(G), L];
    testGame(
      prefix,
      [
        pass,
        pass,
        play(crispin),
        hidden,
        pick(),
        hidden,
        pick(Number(both)),
        ...(both
          ? [
              hidden,
              prompt((p) => {
                expect(p.options.length).toBe(2);
                return { kind: "select_cards", cards: [String(p.options[1])] };
              }),
              hidden,
              host(),
            ]
          : []),
        check((s) => {
          const a = s.players.A;
          expect(a.active!.attachments).toHaveLength(Number(both));
          expect(a.deck).toHaveLength(45 - (both ? 2 : 1));
          expect(s.random.requests).toBe(4);
          if (both)
            expect(
              s.config.content.prints[s.instances[a.active!.attachments[0]!.card]!.printId]!
                .gameplayId,
            ).toBe(G.gameplayId);
        }),
      ],
      { tape: [order(45 - (both ? 2 : 1))] },
    );
  },
);
it("Sada rejects no Ancient or no basic energy in discard", () => {
  const setup = pay(1);
  testGame([O, sada, setup], [play(setup), pick(), pass, pass, notPlayable(sada)]);
  testGame([R, sada], [pass, pass, notPlayable(sada)]);
});
it.each(["one", "decline", "both"] as const)(
  "Sada %s: distinct hosts and draw after final attachment",
  (mode) => {
    const single = mode === "one",
      setup = pay(2);
    testGame(
      [R, sada, setup, S],
      [
        play(setup),
        pick(2),
        pass,
        pass,
        play(sada),
        host(),
        pick(),
        ...(single ? [] : [opt(Number(mode === "both"))]),
        ...(mode === "both"
          ? [
              prompt((p) => {
                expect(p.options).toHaveLength(1);
                return { kind: "select_target", target: String(p.options[0]) };
              }),
              pick(),
            ]
          : []),
        check((s) => {
          expect(s.players.A.active!.attachments.length).toBe(1);
          expect(s.players.A.bench[0]?.attachments.length ?? 0).toBe(Number(mode === "both"));
          expect(s.players.A.deck).toHaveLength(42);
        }),
      ],
      { bench: { A: single ? [] : [3] } },
    );
  },
);
it("Sada still completes when no cards remain to draw", () => {
  const setup = pay(1),
    out = drain("self");
  testGame(
    [R, sada, setup, out],
    [
      play(setup),
      pick(),
      pass,
      pass,
      play(out),
      play(sada),
      host(),
      pick(),
      check((s) => {
        expect(s.players.A.deck).toHaveLength(0);
        expect(s.players.A.active!.attachments).toHaveLength(1);
      }),
    ],
  );
});
