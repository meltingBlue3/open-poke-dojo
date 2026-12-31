import { describe, expect, it, vi } from "vitest";
import { Rooms } from "../src/matchmaking/rooms.js";
import { Queue } from "../src/matchmaking/queue.js";
import type { Platform } from "../src/persistence/platform.js";
import type { Coordinator } from "../src/rooms/coordinator.js";

function member(id: string) {
  return {
    user: { userId: id, trainerId: "#OPD-" + id.repeat(4), nickname: id, guest: true },
    deckId: "deck-" + id,
  };
}
function fixture() {
  const playable = vi.fn(
    async (user: ReturnType<typeof member>["user"], deckId: string, format: string) => ({
      user,
      deckId,
      format,
    }),
  );
  const start = vi.fn(async (..._args: unknown[]) => "match");
  const store = { playable } as unknown as Platform;
  const game = {
    start,
    repo: { activeRoom: async () => null, listActiveMatchesForUser: async () => [] },
  } as unknown as Coordinator;
  return { rooms: new Rooms(store, game), queue: new Queue(store, game), playable, start };
}
const host = () => member("A");
const guest = () => member("B");
describe("friend room membership and readiness", () => {
  it("does not seat a disconnected pending join, and immediately admits another guest", async () => {
    const { rooms, playable } = fixture();
    const { roomCode } = await rooms.create(host(), "standard", false);
    const gate = Promise.withResolvers<void>();
    let alive = true;
    playable.mockImplementationOnce(async (user, deckId, format) => {
      await gate.promise;
      return { user, deckId, format };
    });
    const joining = rooms.join(roomCode, guest(), () => alive);
    alive = false;
    rooms.disconnect(guest().user.trainerId);
    gate.resolve();
    await expect(joining).rejects.toThrow();
    expect(rooms.getRoom(roomCode).guest).toBeNull();
    expect((await rooms.join(roomCode, member("C"))).guest).toBe("#OPD-CCCC");
  });
  it.each(["playable", "start"])(
    "broadcasts rolled-back readiness when %s fails; a retry starts once",
    async (failure) => {
      const { rooms, playable, start } = fixture();
      const { roomCode } = await rooms.create(host(), "standard", false);
      await rooms.join(roomCode, guest());
      await rooms.setReady(roomCode, host().user.trainerId, true);
      (failure === "start" ? start : playable).mockRejectedValueOnce(Error("cannot start"));
      const broadcast = vi.fn();
      await expect(
        rooms.setReady(roomCode, guest().user.trainerId, true, broadcast),
      ).rejects.toThrow("cannot start");
      expect(broadcast).toHaveBeenCalledWith(
        expect.objectContaining({
          host: host().user.trainerId,
          guest: guest().user.trainerId,
          ready: [],
          matchId: null,
        }),
      );
      expect(rooms.getRoom(roomCode).ready).toEqual([]);
      await rooms.setReady(roomCode, guest().user.trainerId, true);
      expect((await rooms.setReady(roomCode, host().user.trainerId, true)).matchId).toBe("match");
    },
  );
  it("updates the server deck, clears readiness, rejects a stale ready and conceals both private deck IDs from public lookup", async () => {
    const { rooms, start } = fixture();
    const { roomCode } = await rooms.create(host(), "standard", true);
    await rooms.join(roomCode, guest());
    await rooms.setReady(roomCode, host().user.trainerId, true);
    const changed = await rooms.changeDeck(roomCode, host().user.trainerId, "new-deck", vi.fn());
    expect(changed.ready).toEqual([]);
    expect(rooms.getRoom(roomCode, host().user.trainerId).ownDeckId).toBe("new-deck");
    expect(rooms.getRoom(roomCode, guest().user.trainerId).ownDeckId).toBe(guest().deckId);
    expect(JSON.stringify(rooms.getRoom(roomCode))).not.toMatch(/new-deck|deck-B|ownDeckId/);
    await expect(
      rooms.setReady(roomCode, host().user.trainerId, true, vi.fn(), host().deckId),
    ).rejects.toThrow();
    await rooms.setReady(roomCode, guest().user.trainerId, true);
    await rooms.setReady(roomCode, host().user.trainerId, true, vi.fn(), "new-deck");
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({ deckId: "new-deck" }),
      expect.objectContaining({ deckId: "deck-B" }),
      expect.anything(),
    );
  });
});
it("expanded pairs while a standard precheck is suspended; a superseded join cannot steal the player back", async () => {
  const { queue, playable, start } = fixture();
  const gate = Promise.withResolvers<void>(),
    entered = Promise.withResolvers<void>();
  playable.mockImplementationOnce(async (user, deckId, format) => {
    entered.resolve();
    await gate.promise;
    return { user, deckId, format };
  });
  const A = { ...host(), socket: "a", alive: () => true },
    B = { ...guest(), socket: "b", alive: () => true };
  const slow = queue.join(A, "standard");
  await entered.promise;
  try {
    await queue.join(A, "expanded");
    expect(await queue.join(B, "expanded")).toMatchObject({
      format: "expanded",
      matchId: "match",
      connected: true,
    });
  } finally {
    gate.resolve();
  }
  expect(await slow).toBeUndefined();
  expect(start).toHaveBeenCalledTimes(1);
});
