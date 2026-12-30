import { Energy, readMatch, restoreMatch, type CardDefinition } from "@open-poke-dojo/engine";
import { expect, test } from "vitest";
import { basic, identity, observers, order } from "./duel.js";
import {
  attach,
  check,
  dummy,
  F,
  G,
  host,
  L,
  notPlayable,
  pass,
  pay,
  pick,
  play,
  source,
  special,
  testGame,
} from "./m71-fixture.js";
import { equip, field, opening, pad, paired } from "./m710-fixture.js";

const reboot = source("GC-001523"),
  search = source("GC-001610"),
  switcher = source("GC-001614"),
  blender = source("GC-001617"),
  blower = source("GC-001622");
const futureA = basic("Future A", { ruleTags: ["future"] });
const futureB = basic("Future B", { ruleTags: ["future"] });

function roles(cards: readonly { role: string }[]) {
  return cards.map((a) => a.role);
}

test("Reboot Pod requires Future Pokemon and available basic energy in discard", () => {
  testGame([futureA, reboot], [notPlayable(reboot)]);
  const seed = pay(1);
  testGame([dummy, reboot, seed, G], [play(seed), pick(), notPlayable(reboot)]);
  testGame([futureA, reboot, seed, special], [play(seed), pick(), notPlayable(reboot)]);
});

test.each([1, 2])(
  "Reboot Pod attaches exactly one basic Energy to each of %i selected Future hosts",
  (count) => {
    const seed = pay(count);
    const g = testGame(
      [futureA, futureB, dummy, reboot, seed, G, F],
      [
        play(seed),
        pick(count),
        play(reboot),
        check((_, g) =>
          expect(g.prompt("A")).toMatchObject({ zone: "discard", min: count, max: count }),
        ),
        pick(count),
        host(),
        ...(count === 2
          ? [
              check((s, g) => {
                expect(g.prompt("A").options).toHaveLength(1);
                const forged = structuredClone(s);
                const step = forged.stack.at(-1)?.stepState;
                if (step?.kind !== "behavior") throw Error("missing attachment plan");
                step.data.used = [s.players.A.bench[1]!.id];
                expect(restoreMatch(forged, g.config, g.scripts).status).toBe("invalid");
              }),
              host(),
            ]
          : []),
      ],
      { bench: { A: [1, 2] } },
    );
    expect(roles(g.s.players.A.active!.attachments)).toEqual(["basic_energy"]);
    expect(roles(g.s.players.A.bench[0]!.attachments)).toEqual(count === 2 ? ["basic_energy"] : []);
    expect(g.s.players.A.bench[1]!.attachments).toEqual([]);
  },
);

const hidden = check((s, g) => {
  expect(g.prompt("A").zone).toBe("deck");
  for (const observer of observers.slice(1)) {
    const view = readMatch(s, observer, g.scripts);
    expect(view).toMatchObject({ viewing: null, prompt: null });
    expect(JSON.stringify(view)).not.toContain("searchRef");
  }
});

test("Energy Search PRO permits at most one basic card of each type and rejects special Energy", () => {
  const g = testGame(
    [...pad([dummy, search]), G, G, L, special],
    [
      play(search),
      hidden,
      pick(),
      hidden,
      check((s, game) => {
        const forged = structuredClone(s);
        const step = forged.stack.at(-1)?.stepState;
        if (step?.kind !== "behavior" || !Array.isArray(step.data.cards))
          throw Error("missing search plan");
        step.data.cards = [step.data.cards[0], step.data.cards[0]];
        expect(restoreMatch(forged, game.config, game.scripts).status).toBe("invalid");
        const p = game.prompt("A");
        const chosen = p.candidates!.filter((x) => p.options.includes(x.searchRef));
        const defs = chosen.map(
          (x) => game.config.content.definitions[game.config.content.prints[x.print]!.gameplayId]!,
        );
        expect(
          defs.every(
            (d) => d.category === "energy" && d.basic && !d.provides?.includes(Energy.Grass),
          ),
        ).toBe(true);
      }),
      pick(),
      hidden,
      pick(0),
    ],
    { tape: [order(44)] },
  );
  expect(g.s.players.A.deck).toHaveLength(44);
  expect(g.s.players.A.deckEpoch).toBe(2);
});

test("Energy Search PRO can inspect then take zero without leaking private card identity", () => {
  paired((swap) => ({
    A: [...pad([dummy, search, L, F]), ...(swap ? [L, F] : [F, L])],
    steps: [play(search), hidden, pick(0)],
    tape: [order(46)],
  }));
});

test("Energy Search PRO keeps a staged private choice concealed until public reveal", () => {
  paired((swap) => ({
    A: [...pad([dummy, search, L, F]), ...(swap ? [L, F] : [F, L])],
    steps: [play(search), hidden, pick(), hidden, pick(0)],
    tape: [order(45)],
  }));
});

test.each([0, 5])("Brilliant Blender may discard %i arbitrary deck cards and shuffles", (count) => {
  const g = testGame([...pad([dummy, blender]), L, dummy], [play(blender), hidden, pick(count)], {
    tape: [order(46 - count)],
  });
  expect(g.s.players.A.discard).toHaveLength(count + 1);
  expect(g.s.players.A.deck).toHaveLength(46 - count);
  expect(g.s.players.A.deckEpoch).toBe(2);
});

test("Brilliant Blender private inspection of differently ordered decks is indistinguishable to others", () => {
  paired((swap) => ({
    A: [...pad([dummy, blender, L, F]), ...(swap ? [L, F] : [F, L])],
    steps: [play(blender), hidden, pick(0)],
    tape: [order(46)],
  }));
});

test("Scramble Switch is illegal without bench and permits switching with no Energy", () => {
  testGame([dummy, switcher], [notPlayable(switcher)]);
  const g = testGame([dummy, futureA, switcher], [play(switcher), host()], {
    bench: { A: [1] },
  });
  expect(g.s.players.A.active!.attachments).toEqual([]);
});

test.each([0, 2])(
  "Scramble Switch transfers %i Energy only from the old Active; other bench Energy is not a candidate",
  (count) => {
    const g = testGame(
      [dummy, futureA, futureB, switcher, G, F, special],
      [
        attach(F, 2),
        ...opening,
        attach(G),
        ...opening,
        attach(special),
        play(switcher),
        host(),
        check((s, game) => {
          const forged = structuredClone(s);
          const frame = forged.stack.at(-1)!;
          const local = frame.locals[frame.stepIndex - 1]!;
          local.selectedTargets![0] = forged.players.A.bench[1]!.id;
          expect(restoreMatch(forged, game.config, game.scripts).status).toBe("invalid");
          const p = game.prompt("A");
          expect(game.s.players.A.active!.attachments).toHaveLength(0);
          expect(game.s.players.A.bench[0]!.attachments).toHaveLength(2);
          expect(p).toMatchObject({ zone: "attachment", min: 0, max: 2 });
          expect(p.options).toHaveLength(2);
        }),
        pick(count),
      ],
      { bench: { A: [1, 2] } },
    );
    expect(roles(g.s.players.A.active!.attachments)).toEqual(
      count === 2 ? ["basic_energy", "special_energy"] : [],
    );
    expect(g.s.players.A.bench[0]!.attachments).toHaveLength(2 - count);
    expect(roles(g.s.players.A.bench[1]!.attachments)).toEqual(["basic_energy"]);
  },
);

const tool: CardDefinition = {
  ...identity("Audit tool"),
  category: "trainer",
  subtype: "pokemon_tool",
  requires: "none",
  effect: [],
};
const stadium: CardDefinition = {
  ...identity("Audit stadium"),
  category: "trainer",
  subtype: "stadium",
  requires: "none",
  effect: [],
};

test("Megaton Blower needs a Stadium or opposing removable attachments", () => {
  testGame([dummy, blower, tool], [equip(tool), notPlayable(blower)]);
});

test("Megaton Blower removes the Stadium even when no other target exists", () => {
  const g = testGame([dummy, blower, stadium], [field(stadium), play(blower)]);
  expect(g.s.stadium).toBeNull();
});

test("Megaton Blower clears opposing Active and bench tools and special Energy, not basic or own attachments", () => {
  const g = testGame(
    [dummy, blower, tool, special, stadium],
    [
      equip(tool),
      attach(special),
      field(stadium),
      pass,
      equip(tool),
      equip(tool, 1),
      attach(special),
      pass,
      pass,
      attach(special, 1),
      pass,
      pass,
      attach(G),
      pass,
      play(blower),
    ],
    { B: [dummy, futureA, tool, tool, special, special, G], bench: { B: [1] } },
  );
  expect(roles(g.s.players.A.active!.attachments)).toEqual(["pokemon_tool", "special_energy"]);
  expect(roles(g.s.players.B.active!.attachments)).toEqual(["basic_energy"]);
  expect(g.s.players.B.bench[0]!.attachments).toEqual([]);
  expect(g.s.stadium).toBeNull();
  expect(g.s.players.B.discard).toHaveLength(4);
});
