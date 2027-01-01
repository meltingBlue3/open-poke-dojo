import "./catalog-fixture";
import { afterEach, expect, test, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import { opening, example } from "../../../packages/test-utils/src/index.js";
import { type DojoStoreState, useDojoStore } from "../src/services/dojoStore";
import { ApiError, apiClient, type ServerMatchMeta } from "../src/services/apiClient";
import { remoteClient } from "../src/services/remoteClient";
import { RemoteBattle } from "../src/services/store/remoteBattle";
import { battleHandlers } from "../src/services/store/remoteHandlers";
import { StoreRuntime } from "../src/services/store/runtime";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function game(mode: ServerMatchMeta["mode"], watch = false) {
  vi.useFakeTimers();
  const store = createStore<DojoStoreState>(() => useDojoStore.getInitialState());
  const { setState: set, getState: get } = store;
  const runtime = new StoreRuntime(set, get);
  const battle = new RemoteBattle(set, get, runtime);
  const handlers = battleHandlers({ set, get, runtime, battle });
  const initial = buildBattleViewEnvelope(
    opening(example()),
    watch ? { role: "spectator" } : { role: "player", seat: "A" },
    mode,
    () => "token",
  );
  const { matchId } = initial;
  const history = vi.fn(async () => {});
  set({
    refreshMatchHistory: history,
    ...(watch ? { spectatingMatchId: matchId, spectatingRoomCode: "room" } : {}),
  });
  const meta: ServerMatchMeta = {
    mode,
    matchId,
    format: "standard",
    contentVersion: "test",
    seat: watch ? null : "A",
    seatATrainerId: "a",
    seatBTrainerId: "b",
    seatAName: "A",
    seatBName: "B",
    roomCode: null,
    allowSpectators: watch,
    status: "active",
    createdAt: "",
    endedAt: null,
  };
  runtime.expectedMatchIds.add(matchId);
  battle.applyRemoteBattleView(initial, meta, undefined, {});
  const result = {
    matchId,
    winner: "B" as const,
    prizeScore: { A: 1, B: 2 },
    stats: { totalDamage: 0, knockouts: 0, supportersPlayed: 0, evolutions: 0 },
    keyCardPrintIds: [],
    timeline: [],
  };
  const envelope = structuredClone(initial);
  envelope.observerVersion++;
  envelope.view.result = { winner: "B", reason: "deck_out" };
  envelope.view.window = "ended";
  const finalView = { matchMeta: { ...meta, status: "ended" }, envelope, faces: {}, result };
  const ack = { matchId, commandId: "pass", status: "accepted" as const };
  const send = () =>
    battle.send("A", {
      matchId,
      commandId: "pass",
      actionToken: "token",
      payload: { type: "action", action: { kind: "pass" } },
    });
  const post = vi
    .spyOn(apiClient, "submitMatchCommand")
    .mockImplementation(() => new Promise(() => {}));
  const read = vi.spyOn(apiClient, "getMatchView").mockResolvedValue(finalView);
  const end = () => handlers.onBattleResult?.(result, {});
  return { get, set, handlers, history, read, post, finalView, ack, send, end, matchId, runtime };
}

test.each(["hung", "retry", "read"])(
  "a mirror result beats a stalled %s and releases the next game",
  async (phase) => {
    const { send, post, read, end, get, history, ack } = game("solo_mirror");
    if (phase === "retry") post.mockRejectedValueOnce(Error("offline"));
    if (phase === "read") post.mockResolvedValue(ack);
    read.mockImplementation(() => new Promise(() => {}));
    const sent = send();
    await vi.advanceTimersByTimeAsync(10);
    end();
    await vi.advanceTimersByTimeAsync(200);
    end();
    await vi.advanceTimersByTimeAsync(51);
    expect(get()).toMatchObject({
      route: "result",
      lastResult: { winner: "B" },
      commandPending: false,
      matchError: null,
    });
    await sent;
    expect(history).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledTimes(phase === "retry" ? 2 : 1);
    expect(read).toHaveBeenCalledTimes(phase === "read" ? 1 : 0);
    expect(
      phase === "read" ? read.mock.calls[0]?.[2]?.aborted : post.mock.calls.at(-1)?.[3]?.aborted,
    ).toBe(true);
  },
);

test.each(["friend_room", "online_matchmaking", "ai_practice"] as const)(
  "HTTP fallback consumes only the inline final view in %s",
  async (mode) => {
    const { send, post, ack, finalView, read, get } = game(mode);
    post.mockResolvedValue({ ...ack, finalView });
    expect(await send()).toBe(true);
    expect(get()).toMatchObject({
      route: "result",
      lastResult: finalView.result,
      activeMatch: { ended: true },
      commandPending: false,
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(read).not.toHaveBeenCalled();
  },
);

test("an online result cancels a missing socket receipt before the HTTP fallback", async () => {
  const { send, end, read, post, get } = game("online_matchmaking");
  const socket = { connected: true, emit: vi.fn() };
  const original = Reflect.get(remoteClient, "socket");
  try {
    Reflect.set(remoteClient, "socket", socket);
    const sent = send();
    expect(socket.emit).toHaveBeenCalledOnce();
    end();
    expect(get().commandPending).toBe(false);
    await vi.advanceTimersByTimeAsync(9000);
    await sent;
    expect(post).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  } finally {
    Reflect.set(remoteClient, "socket", original);
  }
});

test.each([true, false])(
  "an ended board cannot show the last game's winner, spectator=%s",
  async (watch) => {
    const { set, get, handlers, finalView, read, matchId, end } = game("friend_room", watch);
    set({ lastResult: { ...finalView.result, matchId: "previous", winner: "A" } });
    handlers.onBattleView?.(finalView.envelope, {});
    expect(get().route).toBe("battle");
    if (watch) handlers.onConnect?.();
    await vi.advanceTimersByTimeAsync(700);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0]?.slice(0, 2)).toEqual([matchId, undefined]);
    expect(get()).toMatchObject({
      route: "result",
      lastResult: { matchId, winner: "B" },
      lastResultRole: watch ? "spectator" : "A",
    });
    end();
    expect(read).toHaveBeenCalledTimes(1);
  },
);

test("a spectator who missed both final messages recovers by match ID", async () => {
  const { handlers, get, read, matchId } = game("friend_room", true);
  handlers.onConnect?.();
  await vi.advanceTimersByTimeAsync(1);
  expect(read.mock.calls[0]?.slice(0, 2)).toEqual([matchId, undefined]);
  expect(get().lastResultRole).toBe("spectator");
});

test("a late read from a previous session cannot settle a new game", async () => {
  const { runtime, get, handlers, finalView } = game("friend_room");
  handlers.onBattleView?.(finalView.envelope, {});
  handlers.onConnect?.();
  runtime.beginSession();
  await vi.advanceTimersByTimeAsync(9000);
  expect(get().lastResult).toBeNull();
});

test("a silent network releases the lock without fabricating a result", async () => {
  const { read, get, send } = game("solo_mirror");
  read.mockImplementation(() => new Promise(() => {}));
  const sent = send();
  await vi.advanceTimersByTimeAsync(16001);
  expect(await sent).toBe(false);
  expect(get()).toMatchObject({ lastResult: null, commandPending: false });
  expect(get().matchError).toBeTruthy();
});

test("a spectator ignores a private response and never retries a forbidden read", async () => {
  const { handlers, finalView, read, get } = game("friend_room", true);
  read.mockResolvedValueOnce({
    ...finalView,
    envelope: { ...finalView.envelope, observerRole: { role: "player", seat: "A" } },
  });
  handlers.onConnect?.();
  await vi.advanceTimersByTimeAsync(10);
  expect(get().lastResult).toBeNull();
  expect(get().activeMatch?.isSpectator).toBe(true);
  read.mockRejectedValueOnce(new ApiError(403, "forbidden"));
  handlers.onConnect?.();
  await vi.advanceTimersByTimeAsync(12000);
  expect(read).toHaveBeenCalledTimes(2);
  expect(get().lastResult).toBeNull();
});

test("overlapping reconnects share a read and a socket result cancels it", async () => {
  const { handlers, read, end, history, get, finalView } = game("friend_room");
  read.mockImplementation(() => new Promise(() => {}));
  handlers.onBattleView?.(finalView.envelope, {});
  handlers.onConnect?.();
  handlers.onConnect?.();
  expect(read).toHaveBeenCalledOnce();
  end();
  expect(read.mock.calls[0]?.[2]?.aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(10000);
  expect(read).toHaveBeenCalledOnce();
  expect(history).toHaveBeenCalledOnce();
  expect(get().route).toBe("result");
});

test("a failed terminal read retries without crossing games or fabricating a winner", async () => {
  const { handlers, read, get, finalView, matchId } = game("friend_room");
  read.mockRejectedValueOnce(Error("offline"));
  handlers.onBattleView?.(finalView.envelope, {});
  await vi.advanceTimersByTimeAsync(620);
  expect(get().lastResult).toBeNull();
  await vi.advanceTimersByTimeAsync(4000);
  expect(read).toHaveBeenCalledTimes(2);
  expect(get().lastResult?.matchId).toBe(matchId);
});

test("a delayed result or HTTP projection from a different game is never accepted", async () => {
  const { handlers, read, get, finalView, ack, post, send } = game("ai_practice");
  const old = { ...finalView.result, matchId: "old" };
  handlers.onBattleResult?.(old, {});
  post.mockResolvedValue({ ...ack, finalView: { ...finalView, result: old } });
  expect(await send()).toBe(false);
  expect(get().lastResult).toBeNull();
  expect(get().activeMatch?.ended).toBe(false);
  expect(read).not.toHaveBeenCalled();
});
