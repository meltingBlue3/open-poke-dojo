import "./catalog-fixture";
import { expect, expectTypeOf, test, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import * as facade from "../src/services/dojoStore";
import type {
  AppRoute,
  ResultViewerRole,
  UserDeck,
  TrainerSettings,
  TrainerCosmetics,
  TrainerAccount,
  FriendItem,
  FriendRequestItem,
  IncomingDuelInvite,
  MatchHistoryRecord,
  LastResultMeta,
  StartMatchParams,
  DojoStoreState,
} from "../src/services/dojoStore";
import { StoreRuntime } from "../src/services/store/runtime";
import { RemoteBattle } from "../src/services/store/remoteBattle";
import { battleHandlers } from "../src/services/store/remoteHandlers";
import { createPersistOptions } from "../src/services/store/persistence";
import { createDeckSlice } from "../src/services/store/deckSlice";
import { ApiError, apiClient } from "../src/services/apiClient";
import { opening, example } from "../../../packages/test-utils/src/index.js";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";

function fixture() {
  const store = createStore<DojoStoreState>(() => facade.useDojoStore.getInitialState());
  const runtime = new StoreRuntime(store.setState, store.getState);
  const battle = new RemoteBattle(store.setState, store.getState, runtime);
  return { store, runtime, battle };
}

test("a spectator keeps only the finished public board for the transition after leaving the channel", () => {
  const { store, runtime, battle } = fixture();
  const envelope = buildBattleViewEnvelope(
    opening(example()),
    { role: "spectator" },
    "friend_room",
    () => "token",
  );
  const { matchId } = envelope;
  envelope.view.result = { winner: "B", reason: "deck_out" };
  envelope.view.window = "ended";
  store.setState({ spectatingMatchId: matchId, spectatingRoomCode: "room" });
  battle.applyRemoteBattleView(envelope, null, undefined, {});
  const finalBoard = store.getState().activeMatch;
  expect(finalBoard).toMatchObject({ isSpectator: true, ended: true });
  battle.receiveBattleResult(
    {
      matchId,
      winner: "B",
      prizeScore: { A: 0, B: 0 },
      stats: { totalDamage: 0, knockouts: 0, supportersPlayed: 0, evolutions: 0 },
      keyCardPrintIds: [],
      timeline: [],
    },
    {},
  );
  expect(store.getState()).toMatchObject({
    route: "result",
    lastResultRole: "spectator",
    toastMessage: null,
    spectatingMatchId: null,
    spectatingRoomCode: null,
  });
  expect(runtime.isAuthorizedMatch(matchId, true)).toBe(false);
  const current = store.getState().activeMatch;
  expect(current?.matchId).toBe(matchId);
  expect(current).toBe(finalBoard);
  expect(current?.envelope.view.players.A.hand).toBeNull();
  expect(current?.envelope.view.players.B.hand).toBeNull();
});

test("a spectator clears activeMatch and shows the end toast on concede/timeout while keeping finalBoard on prize or wipeout finish", () => {
  const makeSummary = (matchId: string) => ({
    matchId,
    winner: "B" as const,
    prizeScore: { A: 0, B: 0 },
    stats: { totalDamage: 0, knockouts: 0, supportersPlayed: 0, evolutions: 0 },
    keyCardPrintIds: [],
    timeline: [],
  });

  // Concede / timeout: ordinary finish with prizes & Pokémon remaining -> no closingLabel -> toast shown & activeMatch cleared.
  {
    const { store, battle } = fixture();
    const envelope = buildBattleViewEnvelope(
      opening(example()),
      { role: "spectator" },
      "friend_room",
      () => "token",
    );
    envelope.view.result = { winner: "B", reason: "ordinary" };
    envelope.view.window = "ended";
    store.setState({ spectatingMatchId: envelope.matchId, spectatingRoomCode: "room" });
    battle.applyRemoteBattleView(envelope, null, undefined, {});
    battle.receiveBattleResult(makeSummary(envelope.matchId), {});
    expect(store.getState()).toMatchObject({
      route: "result",
      lastResultRole: "spectator",
      activeMatch: null,
      toastMessage: "观战的对局已结束",
    });
  }

  // Prize claim finish -> retains finalBoard & suppresses toast.
  {
    const { store, battle } = fixture();
    const envelope = buildBattleViewEnvelope(
      opening(example()),
      { role: "spectator" },
      "friend_room",
      () => "token",
    );
    envelope.view.result = { winner: "B", reason: "ordinary" };
    envelope.view.window = "ended";
    envelope.view.players.B.prizes.fill(false);
    store.setState({ spectatingMatchId: envelope.matchId, spectatingRoomCode: "room" });
    battle.applyRemoteBattleView(envelope, null, undefined, {});
    const finalBoard = store.getState().activeMatch;
    battle.receiveBattleResult(makeSummary(envelope.matchId), {});
    expect(store.getState().activeMatch).toBe(finalBoard);
    expect(store.getState().toastMessage).toBeNull();
  }

  // Bench wipeout finish -> retains finalBoard & suppresses toast.
  {
    const { store, battle } = fixture();
    const envelope = buildBattleViewEnvelope(
      opening(example()),
      { role: "spectator" },
      "friend_room",
      () => "token",
    );
    envelope.view.result = { winner: "B", reason: "ordinary" };
    envelope.view.window = "ended";
    envelope.view.players.A.active = null;
    envelope.view.players.A.bench = [];
    store.setState({ spectatingMatchId: envelope.matchId, spectatingRoomCode: "room" });
    battle.applyRemoteBattleView(envelope, null, undefined, {});
    const finalBoard = store.getState().activeMatch;
    battle.receiveBattleResult(makeSummary(envelope.matchId), {});
    expect(store.getState().activeMatch).toBe(finalBoard);
    expect(store.getState().toastMessage).toBeNull();
  }
});

test.each([true, false])("early mirror result with inline final view=%s", async (inline) => {
  const { store, runtime, battle } = fixture();
  const envelope = buildBattleViewEnvelope(
    opening(example()),
    { role: "player", seat: "A" },
    "solo_mirror",
    () => "token",
  );
  const { matchId } = envelope;
  const handlers = battleHandlers({ set: store.setState, get: store.getState, runtime, battle });
  const history = vi.fn(async () => {});
  store.setState({ refreshMatchHistory: history });
  runtime.expectedMatchIds.add(matchId);
  battle.applyRemoteBattleView(envelope, null, undefined, {});
  const summary = {
    matchId,
    winner: "B" as const,
    prizeScore: { A: 0, B: 0 },
    stats: { totalDamage: 0, knockouts: 0, supportersPlayed: 0, evolutions: 0 },
    keyCardPrintIds: [],
    timeline: [],
  };
  const commandId = "pass";
  try {
    const final = structuredClone(envelope);
    final.observerVersion++;
    final.view.result = { winner: "B", reason: "deck_out" };
    final.view.window = "ended";
    vi.spyOn(apiClient, "submitMatchCommand").mockResolvedValue({
      ...(inline
        ? {
            finalView: {
              envelope: final,
              faces: {},
              result: summary,
              matchMeta: {
                matchId,
                mode: "solo_mirror" as const,
                seat: "A" as const,
                format: "standard" as const,
                roomCode: null,
                allowSpectators: false,
                status: "ended",
                contentVersion: "test",
                seatATrainerId: "a",
                seatBTrainerId: "b",
                seatAName: "A",
                seatBName: "B",
                createdAt: "",
                endedAt: null,
              },
            },
          }
        : {}),
      matchId,
      commandId,
      status: "accepted",
    });
    vi.spyOn(apiClient, "getMatchView").mockRejectedValue(Error("offline"));
    const sent = battle.send("A", {
      matchId,
      commandId,
      actionToken: "token",
      payload: { type: "action", action: { kind: "pass" } },
    });
    handlers.onBattleResult?.(summary, {});
    expect(runtime.isAuthorizedMatch(matchId, false)).toBe(true);
    expect(store.getState().lastResult).toBeNull();
    await sent;
    if (inline) {
      expect(apiClient.getMatchView).not.toHaveBeenCalled();
      expect(store.getState().activeMatch?.envelope.view.result).toEqual(final.view.result);
    }
    expect(store.getState()).toMatchObject({
      route: "result",
      commandPending: false,
      lastResult: summary,
    });
    expect(runtime.isAuthorizedMatch(matchId, false)).toBe(false);
    handlers.onBattleResult?.(summary, {});
    expect(history).toHaveBeenCalledTimes(1);
  } finally {
    vi.restoreAllMocks();
  }
});

test("all historical public symbols and domain types remain available at the original facade", () => {
  expect(Object.keys(facade).sort()).toEqual(
    [
      "DEFAULT_SETTINGS",
      "DEFAULT_COSMETICS",
      "DEFAULT_ACCOUNT",
      "INITIAL_DECKS",
      "normalizeServerDeckId",
      "normalizeCosmeticsFromServer",
      "normalizeSettingsFromServer",
      "toServerSettings",
      "formatMatchSeatLabel",
      "formatReplayTimelineHighlights",
      "computeDeckAccent",
      "sanitizePersistedSlice",
      "useDojoStore",
    ].sort(),
  );
  expectTypeOf<DojoStoreState["route"]>().toEqualTypeOf<AppRoute>();
  expectTypeOf<DojoStoreState["lastResultRole"]>().toEqualTypeOf<ResultViewerRole>();
  expectTypeOf<DojoStoreState["decks"]>().toEqualTypeOf<UserDeck[]>();
  expectTypeOf<TrainerAccount["settings"]>().toEqualTypeOf<TrainerSettings>();
  expectTypeOf<TrainerAccount["cosmetics"]>().toEqualTypeOf<TrainerCosmetics>();
  expectTypeOf<DojoStoreState["account"]>().toEqualTypeOf<TrainerAccount>();
  expectTypeOf<DojoStoreState["friends"]>().toEqualTypeOf<FriendItem[]>();
  expectTypeOf<DojoStoreState["friendRequests"]>().toEqualTypeOf<FriendRequestItem[]>();
  expectTypeOf<DojoStoreState["incomingInvite"]>().toEqualTypeOf<IncomingDuelInvite | null>();
  expectTypeOf<DojoStoreState["history"]>().toEqualTypeOf<MatchHistoryRecord[]>();
  expectTypeOf<DojoStoreState["lastResultMeta"]>().toEqualTypeOf<LastResultMeta | null>();
  expectTypeOf<Parameters<DojoStoreState["startMatch"]>[0]>().toEqualTypeOf<StartMatchParams>();
  expect(facade.normalizeServerDeckId("deck-id")).toBe("deck-id");
});

test("authorization and observer version tracking keep unknown and reordered packets out of the battle store", () => {
  const { store, runtime, battle } = fixture();
  const match = opening(example());
  const envelope = buildBattleViewEnvelope(
    match,
    { role: "player", seat: "A" },
    "solo_mirror",
    () => "token",
  );
  const id = envelope.matchId;
  expect(runtime.isAuthorizedMatch(id, false)).toBe(false);
  battle.applyRemoteBattleView(envelope, null, undefined, {});
  expect(store.getState().activeMatch).toBeNull();

  runtime.expectedMatchIds.add(id);
  expect(runtime.isAuthorizedMatch(id, false)).toBe(true);
  battle.applyRemoteBattleView({ ...envelope, observerVersion: 10 }, null, undefined, {});
  expect(store.getState().activeMatch?.envelope.observerVersion).toBe(10);
  battle.applyRemoteBattleView({ ...envelope, observerVersion: 9 }, null, undefined, {});
  expect(store.getState().activeMatch?.envelope.observerVersion).toBe(10);
  expect(runtime.acceptObserverVersion({ ...envelope, observerVersion: 10 })).toBe(true);
  expect(
    runtime.acceptObserverVersion({
      ...envelope,
      observerRole: { role: "player", seat: "B" },
      observerVersion: 1,
    }),
  ).toBe(true);
  expect(runtime.lastObserverVersion.get(id + ":A")).toBe(10);
  expect(runtime.lastObserverVersion.get(id + ":B")).toBe(1);

  store.setState({ onlineMatchId: null, spectatingRoomCode: "123-456", spectatingMatchId: null });
  expect(runtime.isAuthorizedMatch("other", true)).toBe(true);
  expect(runtime.isAuthorizedMatch("other", false)).toBe(false);
  runtime.beginSession();
  expect(runtime.lastObserverVersion.size).toBe(0);
  expect(runtime.expectedMatchIds.size).toBe(0);
  runtime.deckIdAliasMap.set("draft", "server-id");
  expect(runtime.resolveRemoteDeckId("draft")).toBe("server-id");
  expect(runtime.resolveRemoteDeckId("other")).toBe("other");
  runtime.resetSessionRuntime();
  expect(runtime.resolveRemoteDeckId("draft")).toBe("draft");
});

test("old queued callbacks cannot cross a session generation and a stale deck revision invalidates later queued writes", async () => {
  const { store, runtime } = fixture();
  store.setState({ authToken: "same-token" });
  const old = runtime.sessionGeneration;
  const profile = vi.fn(async () => {});
  const deck = vi.fn(async () => {});
  runtime.enqueueProfileSync(profile);
  runtime.enqueueDeckSync(deck);
  runtime.beginSession();
  expect(runtime.isSessionCurrent(old, "same-token")).toBe(false);
  await Promise.all([runtime.profilePatchQueue, runtime.deckSyncQueue]);
  expect(profile).not.toHaveBeenCalled();
  expect(deck).not.toHaveBeenCalled();

  const refreshed = vi.fn(async () => {});
  store.setState({ refreshDecks: refreshed });
  const generation = runtime.deckGeneration;
  runtime.enqueueDeckSync(async () => {
    throw new ApiError(409, "revision changed");
  });
  runtime.enqueueDeckSync(deck);
  await runtime.deckSyncQueue;
  expect(runtime.deckGeneration).toBe(generation + 1);
  expect(refreshed).toHaveBeenCalledOnce();
  expect(deck).not.toHaveBeenCalled();
  expect(store.getState().toastMessage).toContain("正在重新加载");
});

test("persist options keep the same scope and only hydrate trusted account and route with a token", () => {
  const { store } = fixture();
  const state = store.getState();
  const options = createPersistOptions();
  expect(options.name).toBe("open-poke-dojo-client-verification");
  expect(Object.keys(options.partialize(state)).sort()).toEqual(
    [
      "authToken",
      "onlineMatchId",
      "account",
      "soloAutoSwitch",
      "battleAskAttack",
      "battleAimLine",
      "battleSidebarCollapsed",
      "contentVersion",
    ].sort(),
  );
  const persisted = {
    account: { loggedIn: true, onboarded: true, nickname: "  Trainer  " },
    soloAutoSwitch: false,
    battleAskAttack: true,
    battleAimLine: false,
    battleSidebarCollapsed: true,
    onlineMatchId: "persisted-match",
  };
  const guest = options.merge(persisted, state);
  expect(guest).toMatchObject({
    route: "login",
    authToken: null,
    account: state.account,
    onlineMatchId: null,
    soloAutoSwitch: false,
    battleAskAttack: true,
    battleAimLine: false,
    battleSidebarCollapsed: true,
  });
  const restored = options.merge({ ...persisted, authToken: "token" }, state);
  expect(restored).toMatchObject({
    route: "home",
    authToken: "token",
    onlineMatchId: "persisted-match",
    account: { nickname: "  Trainer  ", loggedIn: true, onboarded: true },
  });
  expect(
    options.merge({ authToken: "token", account: { loggedIn: true, onboarded: false } }, state)
      .route,
  ).toBe("onboard");
  expect(options.merge({ authToken: "token", account: { loggedIn: false } }, state).route).toBe(
    "login",
  );
  expect(
    facade.sanitizePersistedSlice({
      decks: [{ id: "x", format: "standard", cards: [] }],
      account: { defaultDeckId: "missing" },
    }).account.defaultDeckId,
  ).toBe("x");
});

test("actual deck slice maps an optimistic ID before queued update and delete, preserving default and editing selection", async () => {
  const { store, runtime, battle } = fixture();
  const ctx = { set: store.setState, get: store.getState, runtime, battle };
  store.setState({ ...createDeckSlice(ctx), serverOnline: true, authToken: "token" });
  const create = vi.spyOn(apiClient, "createDeck").mockResolvedValue({
    catalogNamespace: "verification",
    contentVersion: "verification",
    owner: "#OPD-TEST",
    id: "server-deck",
    revision: 1,
    name: "Deck",
    format: "standard",
    cards: [],
  });
  const patch = vi.spyOn(apiClient, "patchProfile").mockResolvedValue({
    trainerId: "#OPD-TEST",
    nickname: "Trainer",
    avatar: "fire",
    guest: false,
    onboarded: true,
    cosmetics: facade.DEFAULT_COSMETICS,
    settings: facade.toServerSettings(facade.DEFAULT_SETTINGS),
    defaultDeckId: "server-deck",
  });
  const update = vi.spyOn(apiClient, "updateDeck").mockResolvedValue({
    catalogNamespace: "verification",
    contentVersion: "verification",
    owner: "#OPD-TEST",
    id: "server-deck",
    revision: 2,
    name: "Updated",
    format: "standard",
    cards: [],
  });
  const remove = vi.spyOn(apiClient, "deleteDeck").mockResolvedValue({ deleted: true });
  try {
    const added = store.getState().createDeck("Deck", "standard");
    expect(store.getState().account.defaultDeckId).toBe(added.id);
    store.getState().updateDeck(added.id, { name: "Updated" });
    await runtime.deckSyncQueue;
    await runtime.profilePatchQueue;
    expect(create).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith("server-deck", { name: "Updated", expectedRevision: 1 });
    expect(patch).toHaveBeenCalledWith({ defaultDeckId: "server-deck" });
    expect(store.getState()).toMatchObject({
      editingDeckId: "server-deck",
      account: { defaultDeckId: "server-deck" },
      decks: [{ id: "server-deck", name: "Updated", revision: 2 }],
    });
    store.getState().deleteDeck("server-deck");
    await runtime.deckSyncQueue;
    expect(remove).toHaveBeenCalledWith("server-deck");
    expect(store.getState()).toMatchObject({
      decks: [],
      editingDeckId: "",
      account: { defaultDeckId: "" },
    });
  } finally {
    vi.restoreAllMocks();
  }
});

test("facade actions still update local decks and every battle preference", () => {
  const { useDojoStore } = facade;
  const before = useDojoStore.getState();
  try {
    const first = useDojoStore.getState().createDeck("First", "standard");
    useDojoStore
      .getState()
      .updateDeck(first.id, { name: "Changed", cards: [{ printId: "cn:1", count: 2 }] });
    const second = useDojoStore.getState().duplicateDeck(first.id)!;
    expect(second.name).toBe("Changed (副本)");
    expect(second.cards).toEqual([{ printId: "cn:1", count: 2 }]);
    useDojoStore.getState().deleteDeck(first.id);
    expect(useDojoStore.getState().account.defaultDeckId).toBe(second.id);
    useDojoStore.getState().setSoloAutoSwitch(false);
    useDojoStore.getState().setBattleAskAttack(true);
    useDojoStore.getState().setBattleAimLine(false);
    useDojoStore.getState().setBattleSidebarCollapsed(true);
    expect(useDojoStore.getState()).toMatchObject({
      soloAutoSwitch: false,
      battleAskAttack: true,
      battleAimLine: false,
      battleSidebarCollapsed: true,
    });
  } finally {
    useDojoStore.setState(before);
  }
});
