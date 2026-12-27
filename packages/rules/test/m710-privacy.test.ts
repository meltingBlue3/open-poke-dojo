import { expect, test } from "vitest";
import {
  advanceMatch,
  canonical,
  fitsCardSelection,
  restoreMatch,
  type CardDefinition,
  type Decision,
  type SeatId,
} from "@open-poke-dojo/engine";
import { basic, order } from "./duel.js";
import {
  G,
  L,
  attach,
  dummy,
  hit,
  opt,
  pass,
  play,
  prompt,
  source,
  special,
} from "./m71-fixture.js";
import { draw, equip, field, opening, pad, paired, secret, use } from "./m710-fixture.js";
import type { ScenarioGame } from "./table-scenarios.js";

// Exchange a hidden Prize with a searchable card. Anchor the common filler before
// both positions so its fixture print number stays identical when Larry discards it.
const thin = draw(43);
function pool(head: CardDefinition[], candidate: CardDefinition, present: boolean) {
  const deck = [...pad([...head, thin], 57), special, special, special];
  deck[7] = special;
  deck[8] = special;
  deck[present ? 58 : 8] = candidate;
  return deck;
}

function decline(present: boolean, seat: SeatId = "A") {
  return prompt((p) => {
    expect(p).toMatchObject({ zone: "deck", min: 0 });
    expect(p.options).toHaveLength(Number(present));
    expect(fitsCardSelection(p, [])).toBe(true);
    return { kind: "select_cards", cards: [] };
  }, seat);
}

const rocket = basic("火箭队的伙伴");
const evolution = basic("火箭队的进化", {
  basic: false,
  stage: "stage1",
  evolvesFrom: dummy.name,
});

const filtered = [
  { card: source("Y1260"), candidate: rocket, tape: [] },
  { card: source("Y1621"), candidate: source("Y458"), tape: [] },
  { card: source("Y1613"), candidate: source("Y1623"), tape: [] },
  { card: source("Y1611"), candidate: rocket, tape: [false] },
  { card: source("Y1611"), candidate: evolution, tape: [true] },
  { card: source("Y1566"), candidate: rocket, tape: [] },
  { card: source("Y1420"), candidate: evolution, tape: [] },
];

test.each(filtered)(
  "$card.name hides absent versus declined $candidate.name at every wait",
  ({ card, candidate, tape }) => {
    const g = paired((present) => ({
      A: pool([dummy, card], candidate, present),
      steps: [...opening, play(thin), play(card), decline(present)],
      tape: [...tape, order(2).reverse()],
    }));
    expect(g.s.players.A.deck[0]).toBe("A:59");
    expect(g.s.events.some((e) => e.type === "cardsRevealed")).toBe(false);
  },
);

test("a second-player Bell search has the same hidden failure path", () => {
  const bell = source("Y1518");
  paired(
    (present) => ({
      A: [dummy],
      B: pool([dummy, bell], source("Y1623"), present),
      steps: [pass, play(thin), play(bell), decline(present, "B")],
      tape: [order(3)],
    }),
    ["B"],
  );
});

test("Mesagoza on heads cannot signal whether a Pokémon was available", () => {
  const town = source("Y1217");
  paired((present) => ({
    A: pool([dummy, town], rocket, present),
    steps: [play(thin), field(town), use, decline(present)],
    tape: [true, order(3)],
  }));
});

test("Turbo's optional attachment stays private even with no Basic Energy in the deck", () => {
  const turbo = source("Y1320");
  paired((present) => ({
    A: pool([dummy, dummy, G, turbo], G, present),
    bench: { A: [1] },
    steps: [play(thin), equip(turbo), attach(G), hit("Y1320.turbo"), decline(present)],
    tape: [order(3)],
  }));
});

function denied(g: ScenarioGame, actorSeat: SeatId, decision: Decision, stale = false) {
  const before = canonical(g.s);
  const attempt = advanceMatch(
    g.s,
    {
      actorSeat,
      commandId: "invalid-private-answer",
      expectedPromptGeneration: g.s.observerPromptSeq[actorSeat] - Number(stale),
      payload: { type: "decision", decision },
    },
    g.scripts,
  );
  expect(attempt.status).toBe(stale ? "stale" : "rejected");
  expect(attempt.receipt).toBeNull();
  expect(attempt.events).toEqual([]);
  expect(canonical(attempt.state)).toBe(before);
  expect(canonical(g.s)).toBe(before);
}

test("Ortega transfers only the draw choice and rejects a forged continuation", () => {
  const ortega = source("Y1322");
  paired(
    (swap) => ({
      A: [dummy, ortega, G, L],
      B: [dummy, ...secret(swap)],
      steps: [
        ...opening,
        play(ortega),
        prompt((p, g) => {
          const select = { kind: "select_cards" as const, cards: [String(p.options[0])] };
          denied(g, "B", select);
          denied(g, "A", select, true);
          denied(g, "A", { kind: "select_cards", cards: [] });
          denied(g, "A", { kind: "select_cards", cards: [g.s.players.B.hand[0]!] });
          return select;
        }),
        prompt((_, g) => {
          const draw = { kind: "choose_option" as const, option: 1 };
          denied(g, "A", draw);
          denied(g, "B", { kind: "choose_option", option: 2 });
          const save = structuredClone(g.s);
          const step = save.stack.at(-1)!.stepState;
          if (step?.kind !== "behavior") throw Error("missing optional draw");
          step.data.bottomed = false;
          expect(restoreMatch(save, g.config, g.scripts).status).toBe("invalid");
          return draw;
        }, "B"),
      ],
    }),
    ["A", "B"],
  );
});

test("Kofu rotates hand references between the two ordered choices", () => {
  const kofu = source("Y1488");
  paired((swap) => {
    let refs: string[] = [];
    return {
      A: [dummy, kofu, G, L, ...secret(swap)],
      steps: [
        ...opening,
        play(kofu),
        prompt((p) => {
          refs = p.options.map(String);
          return { kind: "select_cards", cards: refs.slice(0, 1) };
        }),
        prompt((p, g) => {
          expect(p.options.some((ref) => refs.includes(String(ref)))).toBe(false);
          denied(g, "A", { kind: "select_cards", cards: refs.slice(1, 2) });
          return { kind: "select_cards", cards: [String(p.options[0])] };
        }),
      ],
    };
  });
});

test("Ticket refuses repeated slots, wrong actors and stale decisions before consuming randomness", () => {
  const ticket = source("Y1607");
  const g = paired(
    (swap) => ({
      A: [...pad([dummy, ticket, G, L], 14), ...secret(swap)],
      steps: [
        play(ticket),
        opt(4),
        prompt((p, g) => {
          expect(p.options).not.toContain(4);
          const next = { kind: "choose_option" as const, option: 1 };
          denied(g, "A", { kind: "choose_option", option: 4 });
          denied(g, "A", next, true);
          denied(g, "B", next);
          expect(g.s.random.requests).toBe(3);
          return next;
        }),
        opt(0),
        opt(2),
        opt(3),
      ],
      tape: [order(6)],
    }),
    [],
  );
  expect(g.s.random.requests).toBe(4);
});
