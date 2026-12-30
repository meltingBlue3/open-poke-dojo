import { simulateTestHand } from "@open-poke-dojo/test-utils/verification";
import "./catalog-fixture";
import { describe, expect, it, test } from "vitest";
import { expandDeck } from "@open-poke-dojo/cards";
import { PRESET_DECKS, standardPlayableContent } from "@open-poke-dojo/test-utils/verification";
import { buildHudFromProjectedEntity } from "../src/utils/battleHud";
import { cardsForFormat } from "../src/services/catalog";
const verificationCatalog = cardsForFormat("expanded");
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
      print: "cn:209",
      hp: 90,
      maxHp: 110,
      energyUnits: [[2]],
      statuses: [],
      roles: ["pokemon_tool", "basic_energy"],
      forms: [["cn:209"]],
      attachments: ["cn:30021", "cn:2"],
    });
    expect(hudWithCharm.maxHp).toBe(110);
    expect(hudWithCharm.hpBonus).toBe(50);
    expect(hudWithCharm.remainingHp).toBe(90);
    expect(hudWithCharm.maxHp - hudWithCharm.remainingHp).toBe(20);
    expect(hudWithCharm.toolCount).toBe(1);
    expect(hudWithCharm.energyCodes).toEqual([2]);

    // After removing 大护符, remaining HP drops by 50 -> 40/60 (still 20 damage)
    const hudWithoutCharm = buildHudFromProjectedEntity(verificationCatalog, {
      print: "cn:209",
      hp: 40,
      maxHp: 60,
      energyUnits: [[2]],
      statuses: [],
      roles: ["basic_energy"],
      forms: [["cn:209"]],
      attachments: ["cn:2"],
    });
    expect(hudWithoutCharm.maxHp).toBe(60);
    expect(hudWithoutCharm.hpBonus).toBeUndefined();
    expect(hudWithoutCharm.maxHp - hudWithoutCharm.remainingHp).toBe(20);
  });

  it("uses effective HP and energy units from the view even with a silenced Tool and one two-unit attachment", () => {
    const units = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const hud = buildHudFromProjectedEntity(verificationCatalog, {
      print: "cn:209",
      hp: 40,
      maxHp: 60,
      energyUnits: [units, units],
      statuses: [],
      roles: ["pokemon_tool", "special_energy"],
      forms: [["cn:209"]],
      attachments: ["cn:30021", "cn:30002"],
    });
    expect(hud.toolCount).toBe(1);
    expect(hud.maxHp).toBe(60);
    expect(hud.hpBonus).toBeUndefined();
    expect(hud.energyCodes).toEqual([units, units]);
  });

  it("starts with zero decks and allows deleting down to zero cleanly", () => {
    const before = useDojoStore.getState();
    try {
      expect(before.decks).toEqual([]);
      expect(before.account.defaultDeckId).toBe("");
      expect(before.editingDeckId).toBe("");

      const first = useDojoStore
        .getState()
        .createDeck("测试卡组一", "standard", PRESET_DECKS[0]!.cards);
      expect(useDojoStore.getState().decks).toHaveLength(1);
      expect(useDojoStore.getState().account.defaultDeckId).toBe(first.id);
      expect(useDojoStore.getState().editingDeckId).toBe(first.id);

      const second = useDojoStore.getState().createDeck("空白草稿", "standard", []);
      expect(useDojoStore.getState().decks).toHaveLength(2);
      expect(useDojoStore.getState().editingDeckId).toBe(second.id);

      useDojoStore.getState().deleteDeck(first.id);
      expect(useDojoStore.getState().decks.map((d) => d.id)).toEqual([second.id]);
      expect(useDojoStore.getState().account.defaultDeckId).toBe(second.id);

      // Deleting the final remaining deck returns cleanly to empty state
      useDojoStore.getState().deleteDeck(second.id);
      expect(useDojoStore.getState().decks).toEqual([]);
      expect(useDojoStore.getState().editingDeckId).toBe("");
      expect(useDojoStore.getState().account.defaultDeckId).toBe("");
    } finally {
      useDojoStore.setState(before);
    }
  });

  it("does not fabricate friend, invitation or sharing results while offline", async () => {
    const before = useDojoStore.getState();
    const request = {
      id: "request-1",
      fromTrainerId: "#OPD-4A9K",
      fromNickname: "对手",
      avatar: "grass",
      note: "",
      status: "pending",
    } as const;
    try {
      const deck = useDojoStore
        .getState()
        .createDeck("离线测试卡组", "standard", PRESET_DECKS[0]!.cards);
      useDojoStore.setState({ serverOnline: false, authToken: null, friendRequests: [request] });
      const store = useDojoStore.getState();
      expect(store.addFriendById(request.fromTrainerId)).toBe(false);
      store.respondFriendRequest(request.id, true);
      expect(await store.shareDeckWithFriend(request.fromTrainerId, deck.id)).toBe(false);
      expect(
        await store.challengeFriend(
          {
            trainerId: request.fromTrainerId,
            nickname: request.fromNickname,
            avatar: request.avatar,
            status: "online",
            favoriteDeckName: "",
            favoriteCardPrints: [],
          },
          deck.id,
          "standard",
        ),
      ).toBe(false);
      expect(useDojoStore.getState()).toMatchObject({
        friends: before.friends,
        friendRequests: [request],
        activeMatch: null,
        incomingInvite: null,
      });
    } finally {
      useDojoStore.setState(before);
    }
  });

  it("does not silently replace an explicitly selected missing opponent deck", () => {
    const before = useDojoStore.getState();
    try {
      const deck = useDojoStore.getState().createDeck("主卡组", "standard", PRESET_DECKS[0]!.cards);
      useDojoStore.setState({ serverOnline: true, authToken: "test" });
      expect(
        useDojoStore.getState().startMatch({
          mode: "solo_mirror",
          format: "standard",
          deckAId: deck.id,
          deckBId: "removed",
        }),
      ).toBe(false);
      expect(useDojoStore.getState().matchError).toContain("对手卡组");
    } finally {
      useDojoStore.setState(before);
    }
  });

  it("synchronizes consecutive edits, revision numbers and test hands", () => {
    const before = useDojoStore.getState();
    try {
      const created = useDojoStore
        .getState()
        .createDeck(PRESET_DECKS[0]!.name, PRESET_DECKS[0]!.format, PRESET_DECKS[0]!.cards);
      const deckId = created.id;
      const rev0 = useDojoStore.getState().deckRevision;

      // 3 consecutive quantity edits on print 2 (基本火能量)
      const adjustFire = (delta: number) => {
        const cur = useDojoStore.getState().decks.find((d) => d.id === deckId)!;
        const nextCards = cur.cards.map((c) =>
          c.printId === "cn:2" ? { ...c, count: c.count + delta } : c,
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
        useDojoStore.getState().startMatch({
          mode: "solo_mirror",
          format: "standard",
          deckAId: deckId,
          deckBId: deckId,
        }),
      ).toBe(false);
      expect(useDojoStore.getState().activeMatch).toBeNull();
    } finally {
      useDojoStore.setState(before);
    }
  });
});

test("hydration preserves a saved deck whose current profile is unavailable", () => {
  const restored = sanitizePersistedSlice({
    decks: [
      {
        id: "archived-deck",
        name: "历史卡组",
        format: "removed-format",
        cards: [{ printId: "cn:12345", count: 2 }],
      },
    ],
  });
  expect(restored.decks).toHaveLength(1);
  expect(restored.decks[0]).toMatchObject({
    format: "removed-format",
    cards: [{ printId: "cn:12345", count: 2 }],
  });
});
