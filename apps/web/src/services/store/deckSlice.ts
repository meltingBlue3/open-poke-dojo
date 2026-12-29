import { type DeckCardEntry, type Format } from "@open-poke-dojo/cards/client";
import { ApiError, apiClient } from "../apiClient";
import {
  buildDuplicateDeckName,
  defaultPublicFormat,
  sanitizeDeckName,
} from "../../utils/deckBuilderUtils";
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
    } catch {
      // ignore transient sync failure
    }
  };
}

function createSetEditingDeckId({ set }: StoreContext): DojoStoreState["setEditingDeckId"] {
  return (editingDeckId) =>
    set((state) => ({
      editingDeckId,
      unsavedDeckDraft: editingDeckId ? null : state.unsavedDeckDraft,
    }));
}

function createStartNewDeckDraft({ set }: StoreContext): DojoStoreState["startNewDeckDraft"] {
  return (format) =>
    set({
      unsavedDeckDraft: {
        name: "新建卡组",
        format: format ?? defaultPublicFormat(),
      },
      editingDeckId: "",
      deckSyncStatus: "idle",
      deckSyncError: null,
      route: "builder",
      profileEntry: null,
    });
}

function createUpdateNewDeckDraft({ set }: StoreContext): DojoStoreState["updateNewDeckDraft"] {
  return (patch) =>
    set((state) => {
      if (!state.unsavedDeckDraft) return state;
      return {
        unsavedDeckDraft: {
          ...state.unsavedDeckDraft,
          ...patch,
        },
      };
    });
}

function createClearNewDeckDraft({ set }: StoreContext): DojoStoreState["clearNewDeckDraft"] {
  return () => set({ unsavedDeckDraft: null });
}

function createCreateDeck({ set, get, runtime }: StoreContext): DojoStoreState["createDeck"] {
  return (name, format, cards = []) => {
    const tempId = `deck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const deck: UserDeck = {
      id: tempId,
      revision: 1,
      name: sanitizeDeckName(name, "新建卡组"),
      format,
      accentHex: cards.length ? computeDeckAccent(cards, format) : "#2F80ED",
      cards: cards.map((c) => ({ ...c })),
      updatedAt: "刚刚",
    };
    set((state) => ({
      decks: [deck, ...state.decks],
      deckRevision: state.deckRevision + 1,
      editingDeckId: deck.id,
      unsavedDeckDraft: null,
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

    const cleanPatch: Partial<Pick<UserDeck, "name" | "format" | "cards" | "accentHex">> = {
      ...patch,
    };
    if (cleanPatch.name !== undefined) {
      const normalized = cleanPatch.name.trim().slice(0, 64).trim();
      if (!normalized) return;
      cleanPatch.name = normalized;
    }

    const nameChanged = cleanPatch.name !== undefined && cleanPatch.name !== previous.name;
    const formatChanged = cleanPatch.format !== undefined && cleanPatch.format !== previous.format;
    const cardsChanged = cleanPatch.cards !== undefined;
    const persisted = nameChanged || formatChanged || cardsChanged;
    if (!persisted && cleanPatch.accentHex === undefined) return;

    const expectedRevision = previous.revision;
    set((state) => ({
      deckRevision: state.deckRevision + 1,
      decks: state.decks.map((d) => {
        if (d.id !== deckId) return d;
        const nextCards = cleanPatch.cards ? cleanPatch.cards.map((c) => ({ ...c })) : d.cards;
        return {
          ...d,
          ...cleanPatch,
          revision: persisted ? expectedRevision + 1 : expectedRevision,
          cards: nextCards,
          accentHex:
            cleanPatch.accentHex ??
            (cleanPatch.cards || cleanPatch.format
              ? computeDeckAccent(nextCards, cleanPatch.format ?? d.format)
              : d.accentHex),
          updatedAt: "刚刚",
        };
      }),
    }));

    const { serverOnline, authToken } = get();
    if (serverOnline && authToken && persisted) {
      runtime.enqueueDeckSync(async () => {
        const targetId = runtime.resolveRemoteDeckId(deckId);
        const payload: Partial<{ name: string; format: Format; cards: DeckCardEntry[] }> = {};
        if (nameChanged && cleanPatch.name !== undefined) payload.name = cleanPatch.name;
        if (formatChanged && cleanPatch.format !== undefined) payload.format = cleanPatch.format;
        if (cardsChanged && cleanPatch.cards !== undefined) payload.cards = cleanPatch.cards;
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
    return get().createDeck(buildDuplicateDeckName(src.name), src.format, src.cards);
  };
}

function createDeleteDeck({ set, get, runtime }: StoreContext): DojoStoreState["deleteDeck"] {
  return (deckId) => {
    const before = get();
    if (!before.decks.some((d) => d.id === deckId)) return;
    const next = before.decks.filter((d) => d.id !== deckId);
    const fallbackId = next[0]?.id ?? "";
    const wasDefault = before.account.defaultDeckId === deckId;

    set((state) => ({
      decks: state.decks.filter((d) => d.id !== deckId),
      deckRevision: state.deckRevision + 1,
      editingDeckId: state.editingDeckId === deckId ? fallbackId : state.editingDeckId,
      account: {
        ...state.account,
        defaultDeckId: wasDefault ? fallbackId : state.account.defaultDeckId,
      },
    }));

    const { serverOnline, authToken } = get();
    if (serverOnline && authToken) {
      runtime.enqueueDeckSync(async () => {
        await apiClient.deleteDeck(runtime.resolveRemoteDeckId(deckId));
        if (wasDefault) {
          const currentDefault = get().account.defaultDeckId;
          runtime.enqueueProfileSync(() =>
            apiClient.patchProfile({
              defaultDeckId: currentDefault ? runtime.resolveRemoteDeckId(currentDefault) : null,
            }),
          );
        }
      });
    }
  };
}

function createSaveBuilderDeck({
  get,
  set,
  runtime,
}: StoreContext): DojoStoreState["saveBuilderDeck"] {
  return async ({ id, revision, name, format, cards }) => {
    const { authToken, serverOnline } = get();
    if (!authToken || !serverOnline) throw Error("请连接服务器后再保存。");
    const gen = runtime.sessionGeneration;
    const checkSession = () => {
      if (!runtime.isSessionCurrent(gen, authToken)) throw Error("登录状态已变更。");
    };
    await runtime.deckSyncQueue;
    checkSession();
    const body = { name: name.trim(), format, cards };
    const target = runtime.resolveRemoteDeckId(id);
    const record = await (
      revision === 0
        ? apiClient.createDeck(body)
        : apiClient.updateDeck(target, { ...body, expectedRevision: revision })
    ).catch(async (error) => {
      checkSession();
      if (error instanceof ApiError && error.status === 409) {
        await get().refreshDecks();
        throw Error("卡组已在其他页面修改，请返回后重新编辑。");
      }
      throw Error("保存失败，修改已保留，请重试。");
    });
    checkSession();
    const saved = mapServerDeck(record);
    const promote = !get().account.defaultDeckId;
    set((state) => ({
      decks:
        revision === 0
          ? [saved, ...state.decks]
          : state.decks.map((deck) => (deck.id === target ? saved : deck)),
      deckRevision: state.deckRevision + 1,
      editingDeckId: saved.id,
      unsavedDeckDraft: null,
      account: promote ? { ...state.account, defaultDeckId: saved.id } : state.account,
    }));
    if (promote)
      runtime.enqueueProfileSync(() => apiClient.patchProfile({ defaultDeckId: saved.id }));
    return saved;
  };
}

export function createDeckSlice(ctx: StoreContext) {
  return {
    saveBuilderDeck: createSaveBuilderDeck(ctx),
    editDeckFrom: (id: string, builderOrigin: NonNullable<DojoStoreState["builderOrigin"]>) =>
      ctx.set({
        builderOrigin,
        editingDeckId: id,
        unsavedDeckDraft: null,
        route: "builder",
      }),
    refreshDecks: createRefreshDecks(ctx),
    setEditingDeckId: createSetEditingDeckId(ctx),
    startNewDeckDraft: createStartNewDeckDraft(ctx),
    updateNewDeckDraft: createUpdateNewDeckDraft(ctx),
    clearNewDeckDraft: createClearNewDeckDraft(ctx),
    createDeck: createCreateDeck(ctx),
    updateDeck: createUpdateDeck(ctx),
    duplicateDeck: createDuplicateDeck(ctx),
    deleteDeck: createDeleteDeck(ctx),
  };
}
