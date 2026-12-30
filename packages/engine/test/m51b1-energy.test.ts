import { attachmentOps, boardOps, flowOps } from "../src/effects/operations.js";
import { expect, test } from "vitest";
import { initial, instanceId, fixtureTx } from "./mutation-fixture.js";
import { effectPrompt, validEffectChoice } from "../src/choices/effect.js";
import { getEffectHandler } from "../src/effects/handlers/registry.js";
import type { CardDefinition, MatchContentBundle } from "../src/domain/content.js";
import type { CardDefinitionId, GameplayCardId } from "../src/domain/identity.js";
import type { EffectNode, StepResult } from "../src/resolution/frame.js";
import type { Decision, MatchConfig } from "../src/state/model.js";

function fixture(n: EffectNode) {
  const ids = ["pokemon", "lightning", "double", "water", "stadium"] as const;
  const model = (id: (typeof ids)[number]) => ({
    gameplayId: id as GameplayCardId,
    definitionId: id as CardDefinitionId,
    name: id,
  });
  const definitions: Record<string, CardDefinition> = {
    pokemon: {
      ...model("pokemon"),
      category: "pokemon",
      basic: true,
      hp: 100,
      attribute: 4,
      weakness: null,
      resistance: null,
      retreat: 0,
      attacks: [],
      abilities: [],
    },
    lightning: { ...model("lightning"), category: "energy", basic: true, provides: [4] },
    double: {
      ...model("double"),
      category: "energy",
      basic: false,
      energyProfile: { units: [[4, 5], [4]] },
    },
    water: { ...model("water"), category: "energy", basic: true, provides: [3] },
    stadium: {
      ...model("stadium"),
      category: "trainer",
      subtype: "stadium",
      requires: "none",
      effect: [],
      stadiumRule: "suppress_energy",
    },
  };
  const content: MatchContentBundle = {
    version: "m51b1-probe",
    definitions,
    prints: Object.fromEntries(
      ids.map((id, i) => [
        "cn:" + (i + 1),
        { printId: "cn:" + (i + 1), gameplayId: id as GameplayCardId },
      ]),
    ),
  };
  const config: MatchConfig = {
    matchId: "m51b1-unit",
    rules: { version: "probe", deckSize: 60, benchSize: 5, prizeCount: 6, copyLimit: 4 },
    content,
    decks: { A: ["cn:1", "cn:1", "cn:2", "cn:3", "cn:4", "cn:5"], B: ["cn:1"] },
    random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
  };
  const s = initial(config),
    tx = fixtureTx(s);
  const a = (i: number) => instanceId("A", i);
  const [pok1, pok2, lightning, special, water, stadium] = s.players.A.deck.splice(0);
  boardOps.placeOnBench(tx, "A", pok1!);
  boardOps.placeOnBench(tx, "A", pok2!);
  const [first, source] = s.players.A.bench;
  attachmentOps.bind(tx, lightning!, first!, "deck");
  attachmentOps.bind(tx, special!, source!, "deck");
  attachmentOps.bind(tx, water!, source!, "deck");
  flowOps.pushFrame(tx, [n], [a(1)], "A4");
  const frame = s.stack.at(-1)!;
  const result = (actualCount: number, extra?: Partial<StepResult>): StepResult => ({
    actualCount,
    executed: actualCount > 0,
    visibleChange: actualCount > 0,
    blocked: false,
    ...extra,
  });
  function run(answer?: Decision) {
    const prompt = effectPrompt(s);
    const handler = getEffectHandler(n.kind);
    // Test the interpreter's registered handler with the same context and result builder.
    handler.execute(
      {
        s,
        tx,
        frame,
        seat: "A",
        prompt,
        answer,
        result,
        child: () => {
          throw Error("Unexpected nested frame");
        },
      },
      n,
    );
    return frame.locals[0]!;
  }
  return { s, tx, frame, first: first!, source: source!, a, run, stadium: stadium! };
}

test("G04 optional discard lists current effective providers; one two-unit attachment counts once", () => {
  const { s, a, run, first, source } = fixture({
    kind: "discard_attached_energy",
    attribute: 4,
    target: "board",
    count: "any",
  });
  const p = effectPrompt(s)!;
  expect(p).toMatchObject({
    kind: "select_cards",
    zone: "attachment",
    min: 0,
    max: 2,
    allowZero: true,
  });
  expect(p.candidates?.map((c) => c.print)).toEqual(["cn:2", "cn:3"]);
  const cards = [String(p.options[1])];
  expect(validEffectChoice(p, { kind: "select_cards", cards: [cards[0]!, cards[0]!] })).toBe(false);
  expect(run({ kind: "select_cards", cards })).toMatchObject({
    actualCount: 1,
    selectedCards: [a(3)],
  });
  expect(first.attachments.map((x) => x.card)).toEqual([a(2)]);
  expect(source.attachments.map((x) => x.card)).toEqual([a(4)]);
  expect(s.players.A.discard).toEqual([a(3)]);
});

test("G04 suppression changes a formerly Lightning special attachment to Colorless", () => {
  const { s, stadium, a, source, run } = fixture({
    kind: "discard_attached_energy",
    attribute: 4,
    target: "board",
    count: "any",
  });
  s.stadium = { card: stadium, owner: "A", enteredAtCommit: 0 };
  const p = effectPrompt(s)!;
  expect(p.candidates?.map((c) => c.print)).toEqual(["cn:2"]);
  expect(run({ kind: "select_cards", cards: [String(p.options[0])] }).actualCount).toBe(1);
  expect(source.attachments.map((x) => x.card)).toEqual([a(3), a(4)]);
});

test("G04 all discards only the source's matching energy, not every board or energy card", () => {
  const { a, s, first, source, run } = fixture({
    kind: "discard_attached_energy",
    attribute: 4,
    target: "source",
    count: "all",
  });
  expect(effectPrompt(s)).toBeNull();
  expect(run()).toMatchObject({ actualCount: 1, selectedCards: [a(3)] });
  expect(first.attachments.map((x) => x.card)).toEqual([a(2)]);
  expect(source.attachments.map((x) => x.card)).toEqual([a(4)]);
});

test("G08 source counter placement does not select a target or fall back to a different host", () => {
  const { source, first, s, run } = fixture({ kind: "place_counter", target: "source", count: 2 });
  expect(effectPrompt(s)).toBeNull();
  expect(run().actualCount).toBe(2);
  expect(first.damageCounters).toBe(0);
  expect(source.damageCounters).toBe(2);
});

test("G08 exact source lookup also resolves an effect granted by an attachment", () => {
  const { first, source, s, a, frame, run } = fixture({
    kind: "place_counter",
    target: "source",
    count: 2,
  });
  frame.sourceCards = [a(3)];
  expect(effectPrompt(s)).toBeNull();
  expect(run().actualCount).toBe(2);
  expect(first.damageCounters).toBe(0);
  expect(source.damageCounters).toBe(2);
});
