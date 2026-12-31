import { randomInt, randomUUID } from "node:crypto";
import type { Format } from "@open-poke-dojo/protocol";
import { FriendRoomSchema } from "@open-poke-dojo/protocol";
import { fail, type Identity } from "../sessions/auth.js";
import type { Platform } from "../persistence/platform.js";
import type { Coordinator } from "../rooms/coordinator.js";
type Member = { user: Identity; deckId: string; changing?: symbol };
type Lobby = {
  host: Member;
  guest: Member | null;
  ready: Set<string>;
  spectators: boolean;
  format: Format;
  matchId: string | null;
  starting: symbol | null;
  key: string;
};
export class Rooms {
  private rooms = new Map<string, Lobby>();
  constructor(
    private store: Platform,
    private game: Coordinator,
  ) {}
  getRoom(roomCode: string, viewer?: string) {
    const r = this.rooms.get(roomCode) ?? fail(404);
    return FriendRoomSchema.parse({
      roomCode,
      ...(viewer === r.host.user.trainerId
        ? { ownDeckId: r.host.deckId }
        : viewer && viewer === r.guest?.user.trainerId
          ? { ownDeckId: r.guest.deckId }
          : {}),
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
      starting: null,
      key: randomUUID(),
    });
    return this.getRoom(code);
  }
  async join(code: string, guest: Member, alive: () => boolean = () => true) {
    const r = this.rooms.get(code) ?? fail(404);
    await this.store.playable(guest.user, guest.deckId, r.format);
    if (
      !alive() ||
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
  async changeDeck(
    code: string,
    id: string,
    deckId: string,
    broadcast: (room: ReturnType<Rooms["getRoom"]>) => void,
  ) {
    const r = this.member(code, id);
    const member = r.host.user.trainerId === id ? r.host : r.guest!;
    const ticket = Symbol();
    member.changing = ticket;
    r.ready.delete(id);
    broadcast(this.getRoom(code));
    try {
      await this.store.playable(member.user, deckId, r.format);
      if (
        this.rooms.get(code) !== r ||
        (member !== r.host && member !== r.guest) ||
        member.changing !== ticket
      )
        fail(409);
      member.deckId = deckId;
    } finally {
      if (member.changing === ticket) delete member.changing;
    }
    return this.getRoom(code);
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
      r.starting = null;
      const changed = this.leave(code, id);
      if (changed) updates.push(changed);
    }
    return updates;
  }
  async setReady(
    code: string,
    id: string,
    ready: boolean,
    onRollback: (room: ReturnType<Rooms["getRoom"]>) => void = () => {},
    expectedDeck?: string,
  ) {
    const r = this.member(code, id);
    const member = r.host.user.trainerId === id ? r.host : r.guest!;
    if (
      ready &&
      (member.changing || (expectedDeck !== undefined && member.deckId !== expectedDeck))
    )
      fail(409);
    if (ready) r.ready.add(id);
    else r.ready.delete(id);
    if (r.ready.size === 2 && r.guest) {
      const attempt = Symbol();
      r.starting = attempt;
      try {
        const guest = r.guest;
        const valid = () =>
          this.rooms.get(code) === r &&
          r.starting === attempt &&
          r.guest === guest &&
          r.ready.size === 2;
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
      } catch (error) {
        if (this.rooms.get(code) === r && r.starting === attempt) {
          r.ready.clear();
          onRollback(this.getRoom(code));
        }
        throw error;
      } finally {
        if (r.starting === attempt) r.starting = null;
      }
    }
    return this.getRoom(code);
  }
}
