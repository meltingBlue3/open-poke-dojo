import { expect, test } from "vitest";
import type { PublicCatalog } from "@open-poke-dojo/protocol";
import { displayCards, drawHand, keepSelection, choiceKey } from "../src/rehearsal/catalog";
import { buildHudFromProjectedEntity } from "../src/utils/battleHud";

const catalog: PublicCatalog = {
  ref: {
    protocolVersion: 2,
    mode: "solo_mirror",
    format: "standard",
    catalogNamespace: "rehearsal/" + "c".repeat(32),
    catalogRevision: 3,
    displayRevision: "e".repeat(32),
  },
  cards: [
    {
      printId: 209,
      category: "pokemon",
      available: true,
      name: "伊布",
      attribute: 11,
      stage: "basic",
      hp: 70,
      retreat: 2,
      attacks: [{ id: "hit", name: "测试", damage: 30, cost: [11] }],
    },
    { printId: 1, category: "energy", attribute: 4, available: true, name: "基本雷能量" },
  ],
};
test("CP52 different revisions with the same print numbers keep separate card faces, HUD and hand eligibility", () => {
  const first = displayCards(catalog);
  const next = structuredClone(catalog);
  next.ref.catalogRevision++;
  const mon = next.cards[0]!;
  if (mon.category !== "pokemon") throw Error();
  mon.hp = 80;
  mon.attacks[0]!.damage = 40;
  const second = displayCards(next);
  expect(first[209]?.attacksSummary[0]?.damage).toBe(30);
  expect(second[209]?.attacksSummary[0]?.damage).toBe(40);
  const entity = {
    print: 209,
    hp: 50,
    statuses: [],
    roles: ["basic_energy"],
    forms: [[209]],
    attachments: [1],
  };
  expect(buildHudFromProjectedEntity(first, entity)).toMatchObject({ maxHp: 70, energyCodes: [4] });
  expect(buildHudFromProjectedEntity(second, entity)).toMatchObject({ maxHp: 80 });
  expect(first[9001]).toBeUndefined();
  const deck = [
    { printId: 209, count: 4 },
    { printId: 1, count: 56 },
  ];
  const sample = drawHand(catalog, deck);
  expect(sample.hand).toHaveLength(7);
  expect(sample.prizes).toHaveLength(6);
  expect(
    [...sample.hand, ...sample.prizes, ...sample.remainingDeck].filter((p) => p === 209),
  ).toHaveLength(4);
  expect(sample.isMulligan).toBe(!sample.hand.includes(209));
  expect(() => drawHand(catalog, [{ printId: 9001, count: 60 }])).toThrow();
  mon.available = false;
  expect(() => drawHand(next, deck)).toThrow();
});

test("CP52 a chosen seat is cleared on revision change or deletion, even when another deck is legal", () => {
  const deck = { id: "one", deckRevision: 3 };
  const second = { id: "two", deckRevision: 2 };
  const selected = choiceKey(deck);
  expect(keepSelection(selected, [second, deck])).toBe(selected);
  expect(keepSelection(selected, [{ ...deck, deckRevision: 4 }])).toBe("");
  expect(keepSelection(selected, [second])).toBe("");
  expect(keepSelection("", [second])).toBe("");
});
