import { randomUUID } from "node:crypto";
import type { Format } from "@open-poke-dojo/protocol";
import { fail, type Identity } from "../sessions/auth.js";
import type { Platform } from "../persistence/platform.js";
import type { Coordinator } from "../rooms/coordinator.js";
type Entry = { user: Identity; deckId: string; socket: string; alive: () => boolean };
export class Queue {
  private waiting = new Map<Format, Entry[]>();
  private generations = new Map<string, symbol>();
  private owners = new Map<string, string>();
  private reservingUsers = new Set<string>();
  private pending = new Map<Format, Promise<void>>();
  constructor(
    private store: Platform,
    private game: Coordinator,
  ) {}
  private pool(format: Format) {
    let list = this.waiting.get(format);
    if (!list) {
      list = [];
      this.waiting.set(format, list);
    }
    return list;
  }
  leave(user: string, socket?: string) {
    if (socket && this.owners.get(user) !== socket) return;
    this.generations.delete(user);
    this.owners.delete(user);
    for (const [format, list] of this.waiting) {
      const next = list.filter((e) => e.user.userId !== user);
      if (next.length) this.waiting.set(format, next);
      else this.waiting.delete(format);
    }
  }
  join(entry: Entry, format: Format) {
    const uid = entry.user.userId;
    if (this.reservingUsers.has(uid)) return Promise.reject(Error("Pairing in progress"));
    this.leave(uid);
    const generation = Symbol();
    this.generations.set(uid, generation);
    this.owners.set(uid, entry.socket);
    const valid = () => this.generations.get(uid) === generation && entry.alive();
    const work = (this.pending.get(format) ?? Promise.resolve()).then(async () => {
      if (!valid()) return;
      const b = await this.store.playable(entry.user, entry.deckId, format);
      if (!valid()) return;
      const active = await this.game.repo.listActiveMatchesForUser(uid);
      if (!valid()) return;
      if (active.length) fail(409);
      // leave()/join() can replace a format's waiting list during any await.
      // Never dequeue from a detached array after a peer changes format.
      let first: Entry | undefined;
      while ((first = this.pool(format).shift())) {
        const candidate = first,
          peer = candidate.user.userId;
        const peerGeneration = this.generations.get(peer);
        const live = () =>
          !!peerGeneration && this.generations.get(peer) === peerGeneration && candidate.alive();
        if (!live() || peer === uid) continue;
        const both = () => valid() && live();
        let restore = true;
        let reserved = false;
        try {
          const a = await this.store
            .playable(candidate.user, candidate.deckId, format)
            .catch(() => null);
          if (!a || !live()) {
            restore = false;
            if (!valid()) return;
            continue;
          }
          if (!valid()) return;
          const busy = await this.game.repo.listActiveMatchesForUser(peer);
          if (busy.length || !live()) {
            restore = false;
            if (!valid()) return;
            continue;
          }
          if (!valid()) return;
          reserved = true;
          this.reservingUsers.add(uid);
          this.reservingUsers.add(peer);
          const matchId = await this.game.start(a, b, {
            mode: "online_matchmaking",
            creationKey: randomUUID(),
            canStart: both,
          });
          restore = false;
          const connected = both();
          this.leave(peer);
          this.leave(uid);
          return {
            matchId,
            format,
            a: candidate.user.trainerId,
            b: entry.user.trainerId,
            connected,
          };
        } finally {
          if (reserved) {
            this.reservingUsers.delete(uid);
            this.reservingUsers.delete(peer);
          }
          if (restore && live()) this.pool(format).unshift(candidate);
        }
      }
      if (valid()) this.pool(format).push(entry);
    });
    const tail = work.then(
      () => {},
      () => {},
    );
    this.pending.set(format, tail);
    void tail.then(() => {
      if (this.pending.get(format) === tail) this.pending.delete(format);
    });
    return work;
  }
}
