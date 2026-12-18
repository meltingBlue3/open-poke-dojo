import { randomInt, randomUUID } from "node:crypto";
import type { Format } from "@open-poke-dojo/protocol";
import { FriendRoomSchema } from "@open-poke-dojo/protocol";
import { fail, type Identity } from "../sessions/auth.js";
import type { Platform } from "../persistence/platform.js";
import type { Coordinator } from "../rooms/coordinator.js";
type Member = { user: Identity; deckId: string };
type Lobby = {
  host: Member;
  guest: Member | null;
  ready: Set<string>;
  spectators: boolean;
  format: Format;
  matchId: string | null;
  starting: boolean;
  key: string;
};
export class Rooms {
  private rooms = new Map<string, Lobby>();
  constructor(
    private store: Platform,
    private game: Coordinator,
  ) {}
  getRoom(roomCode: string) {
    const r = this.rooms.get(roomCode) ?? fail(404);
    return FriendRoomSchema.parse({
      roomCode,
      format: r.format,
      host: r.host.user.trainerId,
      guest: r.guest?.user.trainerId ?? null,
      ready: [...r.ready],
      spectators: r.spectators,
      matchId: r.matchId,
    });
  }
  async create(host: Member, format: Format, spectators: boolean) {
    await this.store.playable(host.user, host.deckId, format);
    let code: string;
    do {
      code = randomInt(1000000)
        .toString()
        .padStart(6, "0")
        .replace(/^(...)/, "$1-");
    } while (this.rooms.has(code) || (await this.game.repo.activeRoom(code)));
    this.rooms.set(code, {
      host,
      guest: null,
      format,
      spectators,
      ready: new Set(),
      matchId: null,
      starting: false,
      key: randomUUID(),
    });
    return this.getRoom(code);
  }
  async join(code: string, guest: Member) {
    const r = this.rooms.get(code) ?? fail(404);
    await this.store.playable(guest.user, guest.deckId, r.format);
    if (
      r.guest ||
      r.host.user.userId === guest.user.userId ||
      r.matchId ||
      this.rooms.get(code) !== r
    )
      fail(409);
    r.guest = guest;
    return this.getRoom(code);
  }
  private member(code: string, id: string) {
    const r = this.rooms.get(code) ?? fail(404);
    if (r.host.user.trainerId !== id && r.guest?.user.trainerId !== id) fail(403);
    if (r.starting || r.matchId) fail(409);
    return r;
  }
  leave(code: string, id: string) {
    const r = this.member(code, id);
    r.ready.clear();
    if (r.host.user.trainerId === id) {
      if (!r.guest) {
        this.rooms.delete(code);
        return;
      }
      r.host = r.guest;
    }
    r.guest = null;
    return this.getRoom(code);
  }
  complete(id: string) {
    for (const [code, r] of this.rooms) if (r.matchId === id) this.rooms.delete(code);
  }
  disconnect(id: string) {
    const updates = [];
    for (const [code, r] of this.rooms) {
      if (r.matchId || (r.host.user.trainerId !== id && r.guest?.user.trainerId !== id)) continue;
      r.starting = false;
      const changed = this.leave(code, id);
      if (changed) updates.push(changed);
    }
    return updates;
  }
  async setReady(code: string, id: string, ready: boolean) {
    const r = this.member(code, id);
    if (ready) r.ready.add(id);
    else r.ready.delete(id);
    if (r.ready.size === 2 && r.guest) {
      r.starting = true;
      try {
        const guest = r.guest;
        const valid = () => this.rooms.get(code) === r && r.guest === guest && r.ready.size === 2;
        const a = await this.store.playable(r.host.user, r.host.deckId, r.format),
          b = await this.store.playable(guest.user, guest.deckId, r.format);
        if (!valid()) fail(409);
        r.matchId = await this.game.start(a, b, {
          mode: "friend_room",
          creationKey: r.key,
          canStart: valid,
          roomCode: code,
          spectators: r.spectators,
        });
      } finally {
        r.starting = false;
      }
    }
    return this.getRoom(code);
  }
}
