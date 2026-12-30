import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { lookup, validateDeck, type MatchState, type EffectNode } from "@open-poke-dojo/engine";
import { definition } from "../../cards/src/package/definition.js";
import { opening, currentPrompt } from "../src/index.js";
import { config, attach, answer, active, pass, evolve, use, stadium } from "./scenarios.js";
import { checkState } from "./dsl-composability-fixture.js";

const cards = ["GC-000079", "GC-000082", "GC-001834"].map((id) => {
  const raw = JSON.parse(
    readFileSync(new URL("../../../content/source/cards/" + id + ".json", import.meta.url), "utf8"),
  );
  return {
    printId: raw.prints[0].printId as string,
    parsed: definition.parse(raw.revisions[0].definition),
  };
});
const [clefairy, clefable, turbo] = cards.map((c) => c.printId) as [string, string, string];

function fixture(...args: Parameters<typeof config>) {
  const c = config(...args);
  for (const { printId, parsed } of structuredClone(cards)) {
    c.content.prints[printId] = { printId, gameplayId: parsed.gameplayId };
    c.content.definitions[parsed.gameplayId] = parsed;
  }
  expect(validateDeck(c.decks.A, c.content, c.rules)).toBe(true);
  return c;
}

function pickAttachment(s: MatchState, print: string) {
  const prompt = currentPrompt(s);
  expect(prompt.filterDesc).toBe("discard_opponent_energy");
  const ref = prompt.candidates?.find((c) => c.print === print)?.searchRef;
  expect(ref).toBeDefined();
  return answer(s, { kind: "select_cards", cards: [ref!] });
}

test("GC-000082 triggers with empty deck, replaces no discard, and opponent draws the exact detached card", () => {
  const c = fixture(
    [clefairy, clefable, "cn:30016"],
    ["cn:9100", "cn:1"],
    [],
    [{ kind: "draw_cards", count: 60 }],
  );
  let s = pass(attach(pass(opening(c)), "cn:1"));
  s = use(s);
  expect(s.players.A.deck).toEqual([]);
  const attachment = active(s, "B").attachments[0]!.card;
  const epoch = s.players.B.deckEpoch;
  s = checkState(evolve(s, clefable));
  expect(currentPrompt(s).kind).toBe("choose_option");
  s = checkState(answer(s, { kind: "choose_option", option: 1 }));
  s = checkState(pickAttachment(s, "cn:1"));
  expect(active(s, "B").attachments).toEqual([]);
  expect(s.players.B.discard).not.toContain(attachment);
  expect(s.players.B.deck[0]).toBe(attachment);
  expect(s.players.B.deckEpoch).toBe(epoch + 1);
  s = checkState(pass(s));
  expect(s.players.B.hand).toContain(attachment);
});

test("GC-000082 skips optional prompt without opposing energy", () => {
  const c = fixture(
    [clefairy, clefable, "cn:30016"],
    ["cn:9100"],
    [],
    [{ kind: "draw_cards", count: 60 }],
  );
  let s = use(pass(pass(opening(c))));
  s = checkState(evolve(s, clefable));
  expect(s.next.type).toBe("action");
});

test.each([true, false])("GC-001834 hand attach draws only on Lightning (%s)", (lightning) => {
  const c = fixture([lightning ? "cn:16257" : "cn:9100", turbo]);
  const s = opening(c);
  const next = checkState(attach(s, turbo));
  expect(s.players.A.deck.length - next.players.A.deck.length).toBe(lightning ? 2 : 0);
  expect(active(next).attachments).toHaveLength(1);
});

test("GC-001834 effect attach from hand does not count as manual attachment", () => {
  const c = fixture(
    ["cn:16257", turbo, "cn:30016"],
    ["cn:9100"],
    [],
    [
      {
        kind: "attach_effect_energy",
        zone: "hand",
        max: 1,
        target: "board",
        anyEnergy: true,
      },
    ],
  );
  let s = opening(c);
  const count = s.players.A.deck.length;
  s = checkState(use(s));
  const prompt = currentPrompt(s);
  const ref = prompt.candidates?.find((c) => c.print === turbo)?.searchRef;
  expect(ref).toBeDefined();
  s = checkState(answer(s, { kind: "select_cards", cards: [ref!] }));
  if (s.next.type === "decision")
    s = checkState(
      answer(s, { kind: "select_target", target: String(currentPrompt(s).options[0]) }),
    );
  expect(active(s).attachments).toHaveLength(1);
  expect(s.players.A.deck).toHaveLength(count);
});

test.each(["deck", "discard"] as const)("GC-001834 attach from %s does not draw", (zone) => {
  const nodes: EffectNode[] =
    zone === "deck"
      ? [{ kind: "attach_deck_energy", max: 1, anyEnergy: true }]
      : [
          { kind: "move_hand", destination: "discard", count: "all" },
          { kind: "attach_effect_energy", zone, target: "board", max: 1, anyEnergy: true },
        ];
  const c = fixture(
    zone === "deck" ? ["cn:16257", "cn:30016"] : ["cn:16257", turbo, "cn:30016"],
    ["cn:9100"],
    [],
    nodes,
  );
  if (zone === "deck") c.decks.A[18] = turbo;
  let s = opening(c);
  const count = s.players.A.deck.length;
  s = checkState(use(s));
  const selected = currentPrompt(s).candidates?.find((c) => c.print === turbo)?.searchRef;
  expect(selected).toBeDefined();
  s = checkState(answer(s, { kind: "select_cards", cards: [selected!] }));
  if (s.next.type === "decision")
    s = checkState(
      answer(s, { kind: "select_target", target: String(currentPrompt(s).options[0]) }),
    );
  expect(active(s).attachments).toHaveLength(1);
  expect(s.players.A.deck).toHaveLength(count - Number(zone === "deck"));
});

test("GC-001834 suppressed by Stadium draws no cards", () => {
  const c = fixture(["cn:16257", turbo, "cn:9632"]);
  const s = stadium(opening(c), "cn:9632");
  const next = checkState(attach(s, turbo));
  expect(next.players.A.deck).toHaveLength(s.players.A.deck.length);
});

test.each([{ effect: [] }, { effect: [{ kind: "pay_discard_cost", count: 1 }] }])(
  "GC-001834 rejects impossible or payment-bearing onHandAttach: %j",
  (onHandAttach) => {
    const c = fixture(["cn:16257", turbo]);
    const d = lookup(c.content, turbo);
    const invalid = { ...d, energyProfile: { ...d.energyProfile!, onHandAttach } };
    expect(definition.safeParse(invalid).success).toBe(false);
    Object.assign(d, invalid);
    expect(validateDeck(c.decks.A, c.content, c.rules)).toBe(false);
  },
);

test("GC-001834 rejects capture text combined with onHandAttach", () => {
  const c = fixture(["cn:16257", turbo]);
  const d = lookup(c.content, turbo);
  d.script = "energy.capture";
  expect(definition.safeParse(d).success).toBe(false);
  expect(validateDeck(c.decks.A, c.content, c.rules)).toBe(false);
});
