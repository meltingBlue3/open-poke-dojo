import { type DeckCardEntry, type Format } from "@open-poke-dojo/cards/client";
import { apiClient } from "../apiClient";
import { type UserDeck, type DojoStoreState, type StoreContext } from "./types";
import { normalizeServerDeckId, mapServerDeck, computeDeckAccent } from "./profileMappers";

function createRefreshDecks({ set, get, runtime }: StoreContext): DojoStoreState["refreshDecks"] {
  return async () => {
    const { serverOnline, authToken } = get();
    if (!serverOnline || !authToken) return;
    const gen = runtime.sessionGeneration;
    try {
      const remoteDecks = await apiClient.listDecks();
      if (!runtime.isSessionCurrent(gen, authToken)) return;
      {
        const mapped = remoteDecks.map(mapServerDeck);
        set((state) => ({
          decks: mapped,
          deckRevision: state.deckRevision + 1,
          editingDeckId: mapped.some((d) => d.id === state.editingDeckId)
            ? state.editingDeckId
            : (mapped[0]?.id ?? ""),
          account: {
            ...state.account,
            defaultDeckId: mapped.some((d) => d.id === state.account.defaultDeckId)
              ? state.account.defaultDeckId
              : (mapped[0]?.id ?? ""),
          },
        }));
      }
    } catch {
      // ignore transient sync failure
    }
  };
}

function createSetEditingDeckId({ set }: StoreContext): DojoStoreState["setEditingDeckId"] {
  return (editingDeckId) => set({ editingDeckId });
}

function createCreateDeck({ set, get, runtime }: StoreContext): DojoStoreState["createDeck"] {
  return (name, format, cards = []) => {
    const tempId = `deck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const deck: UserDeck = {
      id: tempId,
      revision: 1,
      name: name.trim() || "新建卡组",
      format,
      accentHex: cards.length ? computeDeckAccent(cards, format) : "#2F80ED",
      cards: cards.map((c) => ({ ...c })),
      updatedAt: "刚刚",
    };
    set((state) => ({
      decks: [deck, ...state.decks],
      deckRevision: state.deckRevision + 1,
      editingDeckId: deck.id,
      account: {
        ...state.account,
        defaultDeckId: state.account.defaultDeckId || deck.id,
      },
    }));

    const { serverOnline, authToken } = get();
    if (serverOnline && authToken) {
      const gen = runtime.sessionGeneration;
      runtime.enqueueDeckSync(async () => {
        const created = await apiClient.createDeck({
          name: deck.name,
          format: deck.format,
          cards: deck.cards,
        });
        if (!runtime.isSessionCurrent(gen, authToken)) return;
        const realId = normalizeServerDeckId(created.id);
        runtime.deckIdAliasMap.set(tempId, realId);
        let syncDefaultDeck = false;
        set((state) => {
          const promoteDefault =
            state.account.defaultDeckId === tempId || !state.account.defaultDeckId;
          if (promoteDefault) syncDefaultDeck = true;
          return {
            deckRevision: state.deckRevision + 1,
            decks: state.decks.map((d) =>
              d.id === tempId ? { ...d, id: realId, updatedAt: "已同步" } : d,
            ),
            editingDeckId: state.editingDeckId === tempId ? realId : state.editingDeckId,
            account: {
              ...state.account,
              defaultDeckId: promoteDefault ? realId : state.account.defaultDeckId,
            },
          };
        });
        if (syncDefaultDeck) {
          runtime.enqueueProfileSync(() => apiClient.patchProfile({ defaultDeckId: realId }));
        }
      });
    }

    return deck;
  };
}

function createUpdateDeck({ set, get, runtime }: StoreContext): DojoStoreState["updateDeck"] {
  return (deckId, patch) => {
    const previous = get().decks.find((d) => d.id === deckId);
    if (!previous) return;
    const expectedRevision = previous.revision;
    const persisted =
      patch.name !== undefined || patch.format !== undefined || patch.cards !== undefined;
    set((state) => ({
      deckRevision: state.deckRevision + 1,
      decks: state.decks.map((d) => {
        if (d.id !== deckId) return d;
        const nextCards = patch.cards ? patch.cards.map((c) => ({ ...c })) : d.cards;
        return {
          ...d,
          ...patch,
          revision: persisted ? expectedRevision + 1 : expectedRevision,
          cards: nextCards,
          accentHex:
            patch.accentHex ??
            (patch.cards || patch.format
              ? computeDeckAccent(nextCards, patch.format ?? d.format)
              : d.accentHex),
          updatedAt: "刚刚",
        };
      }),
    }));

    const { serverOnline, authToken } = get();
    if (serverOnline && authToken) {
      runtime.enqueueDeckSync(async () => {
        const targetId = runtime.resolveRemoteDeckId(deckId);
        const payload: Partial<{ name: string; format: Format; cards: DeckCardEntry[] }> = {};
        if (patch.name !== undefined) payload.name = patch.name;
        if (patch.format !== undefined) payload.format = patch.format;
        if (patch.cards !== undefined) payload.cards = patch.cards;
        if (Object.keys(payload).length > 0) {
          await apiClient.updateDeck(targetId, { ...payload, expectedRevision });
        }
      });
    }
  };
}

function createDuplicateDeck({ get }: StoreContext): DojoStoreState["duplicateDeck"] {
  return (deckId) => {
    const src = get().decks.find((d) => d.id === deckId);
    if (!src) return null;
    return get().createDeck(`${src.name} (副本)`, src.format, src.cards);
  };
}

function createDeleteDeck({ set, get, runtime }: StoreContext): DojoStoreState["deleteDeck"] {
  return (deckId) => {
    set((state) => {
      if (!state.decks.some((d) => d.id === deckId)) return state;
      const next = state.decks.filter((d) => d.id !== deckId);
      const fallbackId = next[0]?.id ?? "";
      return {
        decks: next,
        deckRevision: state.deckRevision + 1,
        editingDeckId: state.editingDeckId === deckId ? fallbackId : state.editingDeckId,
        account: {
          ...state.account,
          defaultDeckId:
            state.account.defaultDeckId === deckId ? fallbackId : state.account.defaultDeckId,
        },
      };
    });

    const { serverOnline, authToken } = get();
    if (serverOnline && authToken) {
      runtime.enqueueDeckSync(async () => {
        await apiClient.deleteDeck(runtime.resolveRemoteDeckId(deckId));
      });
    }
  };
}

export function createDeckSlice(ctx: StoreContext) {
  return {
    refreshDecks: createRefreshDecks(ctx),
    setEditingDeckId: createSetEditingDeckId(ctx),
    createDeck: createCreateDeck(ctx),
    updateDeck: createUpdateDeck(ctx),
    duplicateDeck: createDuplicateDeck(ctx),
    deleteDeck: createDeleteDeck(ctx),
  };
}
