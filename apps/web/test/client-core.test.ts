import "./catalog-fixture";
import { describe, expect, it } from "vitest";
import { expandDeck, simulateTestHand } from "@open-poke-dojo/cards";
import { PRESET_DECKS, standardPlayableContent } from "@open-poke-dojo/cards/verification";
import { buildHudFromProjectedEntity } from "../src/utils/battleHud";
import { CARD_CATALOG as verificationCatalog } from "../src/services/catalog";
import {
  DEFAULT_COSMETICS,
  DEFAULT_SETTINGS,
  sanitizePersistedSlice,
  useDojoStore,
} from "../src/services/dojoStore";
import { checkDeckLegality } from "../src/utils/deckHelpers";

describe("Open Poke Dojo client hardening & engine boundary unit tests", () => {
  it("repairs corrupted or partial localStorage hydration and handles empty decks safely", () => {
    const repaired = sanitizePersistedSlice({
      account: {
        loggedIn: true,
        onboarded: true,
        nickname: "   ",
        avatar: "invalid-type",
        trainerId: "bad-id",
        defaultDeckId: "non-existent-deck",
        cosmetics: { cardBackId: "invalid", playmatId: "polar-starlight" },
        settings: { volume: 999, dragSensitivity: -3, animationSpeed: "fast" },
      },
      decks: [],
      editingDeckId: "missing-deck",
    });

    expect(repaired.decks).toEqual([]);
    expect(repaired.account.defaultDeckId).toBe("");
    expect(repaired.editingDeckId).toBe("");
    expect(repaired.account.nickname).toBe("道馆训练家");
    expect(repaired.account.avatar).toBe("fire");
    expect(repaired.account.trainerId).toBe("#OPD-3K8N");
    expect(repaired.account.cosmetics.cardBackId).toBe(DEFAULT_COSMETICS.cardBackId);
    expect(repaired.account.cosmetics.playmatId).toBe("polar-starlight");
    expect(repaired.account.settings.volume).toBe(DEFAULT_SETTINGS.volume);
    expect(repaired.account.settings.dragSensitivity).toBe(DEFAULT_SETTINGS.dragSensitivity);
    expect(repaired.account.settings.animationSpeed).toBe("fast");
  });

  it("computes accurate boosted max HP and damage counters for 大护符 (+50 HP)", () => {
    // Print 209 = 伊布 (base HP 60), Print 30021 = 大护符 (+50 HP)
    const hudWithCharm = buildHudFromProjectedEntity(verificationCatalog, {
      print: 209,
      hp: 90,
      statuses: [],
      roles: ["pokemon_tool", "basic_energy"],
      forms: [[209]],
      attachments: [30021, 2],
    });
    expect(hudWithCharm.maxHp).toBe(110);
    expect(hudWithCharm.hpBonus).toBe(50);
    expect(hudWithCharm.remainingHp).toBe(90);
    expect(hudWithCharm.maxHp - hudWithCharm.remainingHp).toBe(20);
    expect(hudWithCharm.toolCount).toBe(1);
    expect(hudWithCharm.energyCodes).toEqual([2]);

    // After removing 大护符, remaining HP drops by 50 -> 40/60 (still 20 damage)
    const hudWithoutCharm = buildHudFromProjectedEntity(verificationCatalog, {
      print: 209,
      hp: 40,
      statuses: [],
      roles: ["basic_energy"],
      forms: [[209]],
      attachments: [2],
    });
    expect(hudWithoutCharm.maxHp).toBe(60);
    expect(hudWithoutCharm.hpBonus).toBeUndefined();
    expect(hudWithoutCharm.maxHp - hudWithoutCharm.remainingHp).toBe(20);
  });

  it("synchronizes consecutive edits, revision numbers and test hands", () => {
    const deckId = PRESET_DECKS[0]!.id;
    const rev0 = useDojoStore.getState().deckRevision;

    // 3 consecutive quantity edits on print 2 (基本火能量)
    const adjustFire = (delta: number) => {
      const cur = useDojoStore.getState().decks.find((d) => d.id === deckId)!;
      const nextCards = cur.cards.map((c) =>
        c.printId === 2 ? { ...c, count: c.count + delta } : c,
      );
      useDojoStore.getState().updateDeck(deckId, { cards: nextCards });
    };

    adjustFire(-1);
    expect(useDojoStore.getState().deckRevision).toBe(rev0 + 1);
    expect(
      checkDeckLegality(
        useDojoStore.getState().decks.find((d) => d.id === deckId)!.cards,
        "standard",
      ).legal,
    ).toBe(false);

    adjustFire(-1);
    expect(useDojoStore.getState().deckRevision).toBe(rev0 + 2);
    expect(
      checkDeckLegality(
        useDojoStore.getState().decks.find((d) => d.id === deckId)!.cards,
        "standard",
      ).totalCards,
    ).toBe(58);

    adjustFire(2);
    expect(useDojoStore.getState().deckRevision).toBe(rev0 + 3);
    const restoredDeck = useDojoStore.getState().decks.find((d) => d.id === deckId)!;
    expect(checkDeckLegality(restoredDeck.cards, "standard").legal).toBe(true);

    // Test hand simulation works immediately on updated deck
    const hand = simulateTestHand(expandDeck(restoredDeck.cards), standardPlayableContent, 999);
    expect(hand.hand).toHaveLength(7);
    expect(hand.prizes).toHaveLength(6);

    expect(restoredDeck.revision).toBe(4);
    // Offline clients have no local match authority.
    expect(
      useDojoStore
        .getState()
        .startMatch({ mode: "solo_mirror", format: "standard", deckAId: deckId }),
    ).toBe(false);
    expect(useDojoStore.getState().activeMatch).toBeNull();
  });
});
