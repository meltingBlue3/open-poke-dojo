import "./catalog-fixture";
import { describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { parseDeckList, type CardCatalogEntry } from "@open-poke-dojo/cards/client";
import { PRESET_DECKS } from "@open-poke-dojo/test-utils/verification";
import { cardsForFormat } from "../src/services/catalog";
import * as facade from "../src/services/dojoStore";
import type { DojoStoreState } from "../src/services/dojoStore";
import { StoreRuntime } from "../src/services/store/runtime";
import { RemoteBattle } from "../src/services/store/remoteBattle";
import { createDeckSlice } from "../src/services/store/deckSlice";
import { apiClient, ApiError } from "../src/services/apiClient";
import {
  applyCardQuantityChange,
  buildDuplicateDeckName,
  checkCanAddCard,
  formatDeckListText,
  groupAndSortDeckEntries,
  isPublicFormat,
  MAX_DECK_NAME_LENGTH,
  publicFormats,
  sanitizeDeckName,
  trimExcessDeckCards,
} from "../src/utils/deckBuilderUtils";

const standardFaces = cardsForFormat("standard");

function makeFace(
  overrides: Partial<CardCatalogEntry> & { printId: string; name: string },
): CardCatalogEntry {
  return {
    gameplayId: `card-${overrides.printId}`,
    category: "pokemon",
    formats: ["standard"],
    ruleTags: [],
    setCode: "SV1",
    collectorNumber: "001",
    attacksSummary: [],
    abilitiesSummary: [],
    accentHex: "#2F80ED",
    ...overrides,
  };
}

describe("Deck builder rules, sorting, text export, and draft sync", () => {
  it("clamps deck names and duplicate suffixes within 64 characters", () => {
    expect(sanitizeDeckName("   ", "默认名")).toBe("默认名");
    expect(sanitizeDeckName("A".repeat(80)).length).toBe(MAX_DECK_NAME_LENGTH);

    const longName = "极长卡组名称测试".repeat(12);
    const dup = buildDuplicateDeckName(longName);
    expect(dup.length).toBeLessThanOrEqual(MAX_DECK_NAME_LENGTH);
    expect(dup.endsWith(" (副本)")).toBe(true);
    expect(buildDuplicateDeckName("普通卡组")).toBe("普通卡组 (副本)");
  });

  it("enforces same-name 4-copy, Radiant 1-copy, ACE SPEC 1-copy, Prism Star 1-copy, and unlimited basic energy", () => {
    const monA1 = makeFace({
      printId: "cn:101",
      name: "喷火龙ex",
      category: "pokemon",
      stage: "stage2",
    });
    const monA2 = makeFace({
      printId: "cn:102",
      name: "喷火龙ex",
      category: "pokemon",
      stage: "stage2",
    });
    const rad1 = makeFace({ printId: "cn:201", name: "光辉甲贺忍蛙", ruleTags: ["radiant"] });
    const rad2 = makeFace({ printId: "cn:202", name: "光辉喷火龙", ruleTags: ["radiant"] });
    const ace1 = makeFace({
      printId: "cn:301",
      name: "首选捕捉器",
      category: "trainer",
      ruleTags: ["ace_spec"],
    });
    const ace2 = makeFace({
      printId: "cn:302",
      name: "英雄披风",
      category: "trainer",
      ruleTags: ["ace_spec"],
    });
    const prism = makeFace({
      printId: "cn:401",
      name: "火力工厂◇",
      category: "trainer",
      ruleTags: ["prism_star"],
    });
    const basicE = makeFace({
      printId: "cn:501",
      name: "基本火能量",
      category: "energy",
      basic: true,
    });
    const faces = {
      "cn:101": monA1,
      "cn:102": monA2,
      "cn:201": rad1,
      "cn:202": rad2,
      "cn:301": ace1,
      "cn:302": ace2,
      "cn:401": prism,
      "cn:501": basicE,
    };

    // 4 copies across two different printIds of the same name block a 5th copy
    expect(
      checkCanAddCard(
        [
          { printId: "cn:101", count: 2 },
          { printId: "cn:102", count: 2 },
        ],
        monA2,
        faces,
      ),
    ).toMatchObject({ allowed: false, limitKind: "copy_limit" });

    // Radiant limit is deck-wide (even different Radiant Pokémon)
    expect(checkCanAddCard([{ printId: "cn:201", count: 1 }], rad2, faces)).toMatchObject({
      allowed: false,
      limitKind: "radiant",
    });

    // ACE SPEC limit is deck-wide
    expect(checkCanAddCard([{ printId: "cn:301", count: 1 }], ace2, faces)).toMatchObject({
      allowed: false,
      limitKind: "ace_spec",
    });

    // Prism Star limit is 1 per name
    expect(checkCanAddCard([{ printId: "cn:401", count: 1 }], prism, faces)).toMatchObject({
      allowed: false,
      limitKind: "prism_star",
    });

    // Total size is enforced at save time, not during editing
    expect(checkCanAddCard([{ printId: "cn:501", count: 12 }], basicE, faces)).toEqual({
      allowed: true,
    });
    expect(checkCanAddCard([{ printId: "cn:501", count: 60 }], basicE, faces)).toMatchObject({
      allowed: true,
    });
    expect(
      applyCardQuantityChange([{ printId: "cn:501", count: 60 }], "cn:501", 61)[0]?.count,
    ).toBe(61);
  });

  it("updates card quantities in-place and keeps default structure order stable on +/- edits", () => {
    const initial = [
      { printId: "cn:10", count: 2 },
      { printId: "cn:20", count: 3 },
      { printId: "cn:30", count: 1 },
    ];
    const updated = applyCardQuantityChange(initial, "cn:10", 3);
    expect(updated.map((e) => e.printId)).toEqual(["cn:10", "cn:20", "cn:30"]);
    expect(updated[0]?.count).toBe(3);

    const preset = PRESET_DECKS[0]!;
    const before = groupAndSortDeckEntries(preset.cards, "standard", "structure");
    const firstPoke = before.sections[0]!.entries[0]!;
    const mutated = applyCardQuantityChange(preset.cards, firstPoke.printId, firstPoke.count + 1);
    const after = groupAndSortDeckEntries(mutated, "standard", "structure");
    expect(after.sections[0]!.entries.map((e) => e.printId)).toEqual(
      before.sections[0]!.entries.map((e) => e.printId),
    );
  });

  it("trims excess copy violations back to legal caps", () => {
    const preset = PRESET_DECKS[0]!;
    const nonBasic = preset.cards.find((c) => {
      const f = standardFaces[c.printId];
      return f && !(f.category === "energy" && f.basic);
    })!;
    const overflowed = applyCardQuantityChange(preset.cards, nonBasic.printId, 6);
    const trimmed = trimExcessDeckCards(overflowed, "standard");
    expect(trimmed.find((c) => c.printId === nonBasic.printId)?.count).toBe(4);
  });

  it("exports readable text deck lists that round-trip with parseDeckList", () => {
    const preset = PRESET_DECKS[0]!;
    const text = formatDeckListText(preset.cards, "standard");
    expect(text).toContain("# 宝可梦");
    expect(text).toContain("# 训练家");
    expect(text).toContain("# 能量");
    const parsed = parseDeckList(text, standardFaces, "standard");
    expect(parsed.cards.reduce((s, c) => s + c.count, 0)).toBe(60);
  });

  it("supports deferred unsaved drafts, tracks deckSyncStatus, and syncs defaultDeckId on delete", async () => {
    const store = createStore<DojoStoreState>(() => facade.useDojoStore.getInitialState());
    const runtime = new StoreRuntime(store.setState, store.getState);
    const battle = new RemoteBattle(store.setState, store.getState, runtime);
    const ctx = { set: store.setState, get: store.getState, runtime, battle };
    store.setState({ ...createDeckSlice(ctx), serverOnline: true, authToken: "token" });

    const createSpy = vi.spyOn(apiClient, "createDeck").mockImplementation(async (body) => ({
      catalogNamespace: "verification",
      contentVersion: "verification",
      owner: "#OPD-TEST",
      id: `srv-${body.name}`,
      revision: 1,
      name: body.name,
      format: body.format,
      cards: body.cards,
    }));
    const patchSpy = vi.spyOn(apiClient, "patchProfile").mockResolvedValue({
      trainerId: "#OPD-TEST",
      nickname: "Trainer",
      avatar: "fire",
      guest: false,
      onboarded: true,
      cosmetics: facade.DEFAULT_COSMETICS,
      settings: facade.toServerSettings(facade.DEFAULT_SETTINGS),
      defaultDeckId: null,
    });
    const updateSpy = vi.spyOn(apiClient, "updateDeck").mockRejectedValue(new ApiError(400, "bad"));
    const deleteSpy = vi.spyOn(apiClient, "deleteDeck").mockResolvedValue({ deleted: true });
    const listSpy = vi.spyOn(apiClient, "listDecks").mockResolvedValue([]);

    try {
      // Starting a draft enters builder without creating a server deck
      store.getState().startNewDeckDraft("standard");
      expect(store.getState().route).toBe("builder");
      expect(store.getState().unsavedDeckDraft).toEqual({ name: "新建卡组", format: "standard" });
      expect(createSpy).not.toHaveBeenCalled();

      // Materializing a deck clears the unsaved draft and transitions sync status -> saved
      const first = store.getState().createDeck("一号", "standard", []);
      expect(store.getState().unsavedDeckDraft).toBeNull();
      const second = store.getState().createDeck("二号", "standard", []);
      await runtime.deckSyncQueue;
      await runtime.profilePatchQueue;
      expect(store.getState().deckSyncStatus).toBe("saved");

      // Empty name update is ignored locally (never fires a 400 PATCH)
      store.getState().updateDeck(first.id, { name: "   " });
      expect(updateSpy).not.toHaveBeenCalled();

      // Deleting the active default deck syncs fallback defaultDeckId to profile
      const activeId = store.getState().account.defaultDeckId;
      const fallbackId = store.getState().decks.find((d) => d.id !== activeId)!.id;
      patchSpy.mockClear();
      store.getState().deleteDeck(activeId);
      await runtime.deckSyncQueue;
      await runtime.profilePatchQueue;
      expect(deleteSpy).toHaveBeenCalledWith(activeId);
      expect(patchSpy).toHaveBeenCalledWith({ defaultDeckId: fallbackId });
      expect(second.id).toBeTruthy();

      // Failed update sets deckSyncStatus to error
      store.getState().updateDeck(fallbackId, { name: "改名" });
      await runtime.deckSyncQueue;
      expect(store.getState().deckSyncStatus).toBe("error");
      expect(listSpy).toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("filters out internal formats via isPublicFormat and publicFormats", () => {
    const manifest: Parameters<typeof publicFormats>[0] = {
      catalogNamespace: "verification",
      contentVersion: "1",
      formats: ["standard", "expanded", "era-sv", "internal-qa"],
      formatMeta: {
        standard: { id: "standard", name: "标准赛制" },
        expanded: { id: "expanded", name: "开放赛制" },
        "era-sv": { id: "era-sv", name: "朱紫环境", eraId: "SV" },
        "internal-qa": { id: "internal-qa", name: "跨时代验金", audience: "internal" },
      },
      formatRevisions: {},
    };
    expect(isPublicFormat("standard", manifest)).toBe(true);
    expect(isPublicFormat("internal-qa", manifest)).toBe(false);
    expect(publicFormats(manifest)).toEqual(["standard", "expanded", "era-sv"]);
  });
});
