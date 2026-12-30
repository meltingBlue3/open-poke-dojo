import { expect, it } from "vitest";
import {
  readMatch,
  restoreMatch,
  type MatchState,
  type CardDefinition,
} from "@open-poke-dojo/engine";
import { basic, observers } from "./duel.js";
import {
  attach,
  check,
  dummy,
  G,
  host,
  hit,
  notPlayable,
  opt,
  pass,
  pick,
  play,
  prompt,
  source,
  special,
  testGame,
} from "./m71-fixture.js";
import type { ScenarioGame } from "./table-scenarios.js";

const a = basic("W3 test attacker", { hp: 600 });
const b = basic("W3 test benched one", { hp: 200 });
const c = basic("W3 test benched two", { hp: 200 });
const stage1 = basic("W3 stage1", { basic: false, stage: "stage1", evolvesFrom: b.name });
const printed = (s: MatchState, g: ScenarioGame, id: string) =>
  g.config.content.prints[s.instances[id]!.printId]!.gameplayId;
const privatePrompt = () =>
  check((s, g) => {
    const chooser = readMatch(s, observers[0], g.scripts);
    if (!("viewing" in chooser)) throw Error("owner view absent");
    expect(chooser.prompt?.candidates?.length).toBeGreaterThan(0);
    for (const observer of observers.slice(1)) {
      const view = readMatch(s, observer, g.scripts);
      expect(view).toMatchObject({ viewing: null, prompt: null });
      expect(JSON.stringify(view)).not.toContain("searchRef");
    }
  });
const redactedEvents = check((s, g) => {
  for (const o of observers.slice(1)) {
    const v = readMatch(s, o, g.scripts);
    if (!("events" in v)) throw Error("missing observer events");
    expect(v.events.some((e) => e.type === "cardsInspected")).toBe(false);
    expect(JSON.stringify(v)).not.toContain("searchRef");
  }
});
const pickDef = (d: CardDefinition) =>
  prompt((p, g) => {
    const card = p.candidates?.find(
      (x) =>
        p.options.includes(x.searchRef) &&
        g.config.content.prints[x.print]!.gameplayId === d.gameplayId,
    );
    if (!card) throw Error("missing target");
    return { kind: "select_cards", cards: [card.searchRef] };
  });
const tamper = check((s, g) => {
  const copy = structuredClone(s);
  const step = copy.stack.at(-1)!.stepState;
  if (step?.kind !== "behavior") throw Error("missing persisted state");
  step.data.spoof = true;
  expect(restoreMatch(copy, g.config, g.scripts).status).not.toBe("restored");
});
it("Grabber privately inspects the whole opposing hand, returning only Pokémon to deck bottom", () => {
  const t = source("GC-001387");
  testGame(
    [dummy, t],
    [
      play(t),
      privatePrompt(),
      prompt((p) => {
        expect(p.min).toBe(1);
        expect(p.max).toBe(1);
        expect(p.options).toHaveLength(2);
        expect(p.candidates!.length).toBeGreaterThan(2);
        return { kind: "select_cards", cards: [String(p.options[1])] };
      }),
      check((s, g) => expect(printed(s, g, s.players.B.deck.at(-1)!)).toBe(stage1.gameplayId)),
      redactedEvents,
    ],
    { B: [dummy, b, stage1, G] },
  );
  testGame([dummy, t], [play(t), privatePrompt(), pick(0)], { B: [dummy, G] });
});
it("Penny returns a basic and all attachments, promotes a remaining Pokémon and never removes last Pokémon", () => {
  const t = source("GC-001394");
  testGame([dummy, t], [pass, pass, notPlayable(t)]);
  testGame(
    [a, t, G, b],
    [
      attach(G),
      pass,
      pass,
      play(t),
      host(),
      { decide: ["A", { kind: "promote", bench: 0 }] },
      check((s, g) => {
        expect(s.players.A.active?.layers.length).toBe(1);
        const cards = s.players.A.hand.map((id) => printed(s, g, id));
        expect(cards).toContain(a.gameplayId);
        expect(cards).toContain(G.gameplayId);
        expect(s.players.A.discard).toHaveLength(1);
      }),
    ],
    { bench: { A: [3] } },
  );
});
it("Saguaro refuses full health and heals exactly up to 50 from damaged selected hosts", () => {
  const t = source("GC-001420");
  const enemy = basic("saguaro attack", {
    hp: 600,
    attacks: [{ id: "hit", name: "Hit", damage: 80, cost: [] }],
  });
  testGame([a, t, b], [pass, pass, notPlayable(t)], { B: [enemy], bench: { A: [2] } });
  testGame(
    [a, t, b],
    [
      pass,
      hit("hit"),
      play(t),
      pick(),
      check((s) => {
        expect(s.players.A.active!.damageCounters).toBe(3);
        expect(s.players.A.bench[0]!.damageCounters).toBe(0);
      }),
    ],
    { B: [enemy], bench: { A: [2] } },
  );
});
it("Giacomo chooses one special per opposing host; no basic energy or extra special on a host is discarded", () => {
  const t = source("GC-001444");
  testGame([a, t], [pass, pass, notPlayable(t)]);
  testGame(
    [a, t],
    [
      pass,
      attach(special),
      pass,
      pass,
      attach(special),
      pass,
      pass,
      attach(special, 1),
      pass,
      pass,
      attach(G, 1),
      pass,
      play(t),
      prompt((p) => {
        expect(p.options).toHaveLength(2);
        return { kind: "select_cards", cards: [String(p.options[1])] };
      }),
      tamper,
      prompt((p) => {
        expect(p.options).toHaveLength(1);
        return { kind: "select_cards", cards: [String(p.options[0])] };
      }),
      check((s) => {
        expect(s.players.B.active!.attachments).toHaveLength(1);
        expect(s.players.B.bench[0]!.attachments.map((x) => x.role)).toEqual(["basic_energy"]);
        expect(s.players.B.discard).toHaveLength(2);
      }),
    ],
    { B: [dummy, b, special, special, special, G], bench: { B: [1] } },
  );
});
it("N's Plan transfers two energy cards from different bench hosts, not the active host", () => {
  const t = source("GC-001717");
  testGame([a, t, b], [pass, pass, notPlayable(t)], { bench: { A: [2] } });
  testGame(
    [a, t, b, c, G, special],
    [
      attach(G, 1),
      pass,
      pass,
      attach(special, 2),
      play(t),
      prompt((p) => {
        expect(p.options).toHaveLength(2);
        expect(p.max).toBe(2);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
      check((s) => {
        expect(s.players.A.active!.attachments).toHaveLength(2);
        expect(s.players.A.bench.every((h) => h.attachments.length === 0)).toBe(true);
      }),
    ],
    { bench: { A: [2, 3] } },
  );
});
it("GC-001468 deck reorder inspects just five, supports zero discards, rejects forged state and preserves arbitrary order", () => {
  const t = source("GC-001468");
  const previous: string[][] = [];
  testGame(
    [a, t, ...Array<CardDefinition>(13).fill(G), b, c, stage1],
    [
      pass,
      pass,
      play(t),
      privatePrompt(),
      check((s) => previous.push(s.players.A.deck.slice(0, 5))),
      prompt((p) => {
        expect(p.candidates).toHaveLength(5);
        return { kind: "select_cards", cards: [] };
      }),
      tamper,
      ...Array.from({ length: 5 }, () =>
        prompt((p) => ({ kind: "select_cards", cards: [String(p.options.at(-1)!)] })),
      ),
      check((s) => expect(s.players.A.deck.slice(0, 5)).toEqual([...previous[0]!].reverse())),
      redactedEvents,
    ],
  );
  testGame(
    [a, t],
    [pass, pass, play(t), pick(5), check((s) => expect(s.players.A.discard).toHaveLength(6))],
  );
});
it("Erika privately inspects the opponent hand, benches only a basic and swaps that exact host", () => {
  const t = source("GC-001416");
  testGame(
    [a, t],
    [
      pass,
      pass,
      play(t),
      privatePrompt(),
      pickDef(b),
      redactedEvents,
      check((s, g) => {
        expect(printed(s, g, s.players.B.active!.layers[0]!.card)).toBe(b.gameplayId);
        expect(printed(s, g, s.players.B.bench[0]!.layers[0]!.card)).toBe(dummy.gameplayId);
      }),
    ],
    { B: [dummy, b, stage1, G] },
  );
  testGame([a, t], [pass, pass, play(t), privatePrompt(), pick(0)], { B: [dummy, stage1, G] });
  testGame([a, t], [pass, pass, notPlayable(t)], {
    B: [dummy, b, c, a, b, c],
    bench: { B: [1, 2, 3, 4, 5] },
  });
});

it.each([1, 2])(
  "Saguaro can choose %i from two damaged hosts and never double-heals a host",
  (n) => {
    const t = source("GC-001420");
    const enemy = basic("saguaro spread", {
      hp: 600,
      attacks: [
        { id: "hit", name: "Hit", damage: 80, cost: [], targets: { benchDamage: 80, all: true } },
      ],
    });
    testGame(
      [a, t, b],
      [
        pass,
        hit("hit"),
        play(t),
        opt(n),
        tamper,
        pick(n),
        check((s) => {
          expect(s.players.A.active!.damageCounters).toBe(3);
          expect(s.players.A.bench[0]!.damageCounters).toBe(n === 2 ? 3 : 8);
        }),
      ],
      { B: [enemy], bench: { A: [2] } },
    );
  },
);
it.each([1, 2])("N's Plan can select %i energies attached to the same bench host", (n) => {
  const t = source("GC-001717");
  testGame(
    [a, t, b, G, special],
    [
      attach(G, 1),
      pass,
      pass,
      attach(special, 1),
      play(t),
      pick(n),
      check((s) => {
        expect(s.players.A.active!.attachments).toHaveLength(n);
        expect(s.players.A.bench[0]!.attachments).toHaveLength(2 - n);
      }),
    ],
    { bench: { A: [2] } },
  );
});
it("N's Plan rejects active-only energy", () => {
  const t = source("GC-001717");
  testGame([a, t, b, G], [attach(G), pass, pass, notPlayable(t)], { bench: { A: [2] } });
});
it("GC-001468 chooses any subset of five to discard and reorders the remaining top cards only", () => {
  const t = source("GC-001468");
  const before: string[][] = [];
  testGame(
    [a, t, ...Array<CardDefinition>(13).fill(G), b, c, stage1],
    [
      pass,
      pass,
      play(t),
      privatePrompt(),
      check((s) => before.push(s.players.A.deck.slice())),
      prompt((p) => ({
        kind: "select_cards",
        cards: [String(p.options[0]), String(p.options[2])],
      })),
      ...Array.from({ length: 3 }, () =>
        prompt((p) => ({ kind: "select_cards", cards: [String(p.options.at(-1)!)] })),
      ),
      check((s) => {
        const old = before[0]!;
        expect(s.players.A.discard).toContain(old[0]);
        expect(s.players.A.discard).toContain(old[2]);
        expect(s.players.A.deck).toEqual([old[4], old[3], old[1], ...old.slice(5)]);
      }),
    ],
  );
});
it("Penny refuses evolved active and only offers the available basic bench Pokémon", () => {
  const t = source("GC-001394");
  testGame(
    [b, t, c, stage1],
    [
      pass,
      pass,
      {
        handAct: (hand, g) => ({
          kind: "evolve",
          card: hand(
            g.s.players.A.hand.findIndex((id) => printed(g.s, g, id) === stage1.gameplayId),
          ),
          target: 0,
        }),
      },
      play(t),
      prompt((p) => {
        expect(p.options).toHaveLength(1);
        return { kind: "select_target", target: String(p.options[0]) };
      }),
      check((s, g) => {
        expect(printed(s, g, s.players.A.active!.layers.at(-1)!.card)).toBe(stage1.gameplayId);
        expect(s.players.A.bench).toHaveLength(0);
        expect(s.players.A.hand.some((id) => printed(s, g, id) === c.gameplayId)).toBe(true);
      }),
    ],
    { bench: { A: [2] } },
  );
});
