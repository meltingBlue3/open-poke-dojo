import { isDeepStrictEqual as equal } from "node:util";
import { and, eq, isNull, sql, inArray, asc, or } from "drizzle-orm";
import type { DojoDatabase } from "../client.js";
import { decks, trainerProfiles, matches } from "../schema.js";
import { appendMatchEvents } from "../matchRepository.js";
import { lockSelection, type SelectionPin } from "../release/reader.js";
import type { ReleaseTx } from "../release/authority.js";
import {
  matchStartRequests as requests,
  matchContentBindings as bindings,
  type FrozenDeck,
  type StartIntent,
  type StartKey,
  type StartRecord,
  type InitialMaterial,
  type StartFailure,
  type OpeningBinding,
} from "./tables.js";

type Selection = { pin: SelectionPin; checkedAt: string };
type Candidate = {
  match: typeof matches.$inferInsert;
  events: Parameters<typeof appendMatchEvents>[3];
  bind: (admittedAt: string) => OpeningBinding;
};
function assertIntent(key: StartKey, row: StartRecord) {
  if (row.intentDigest !== key.intentDigest || !equal(row.intent, key.intent))
    throw Error("START_CONFLICT");
  return row;
}
async function locked(tx: ReleaseTx, key: StartKey) {
  const [row] = await tx
    .select()
    .from(requests)
    .where(eq(requests.creationKey, key.creationKey))
    .for("update");
  return row && assertIntent(key, row);
}
async function terminate(tx: ReleaseTx, key: StartKey, failure: StartFailure) {
  const [row] = await tx
    .update(requests)
    .set({ status: "terminated", failure })
    .where(and(eq(requests.creationKey, key.creationKey), eq(requests.status, "pending")))
    .returning();
  return row!;
}
async function participants(tx: ReleaseTx, intent: StartIntent, requestKey?: string) {
  const refs = [intent.A, intent.B];
  const ids = [...new Set(refs.map((r) => r.userId))];
  if (requestKey) {
    const { rows } = await tx.execute(
      sql`select opd_lock_start_participants(${requestKey}) as held`,
    );
    if (rows[0]?.held !== true) return;
    if (intent.mode === "friend_room" || intent.mode === "online_matchmaking") {
      const [busy] = await tx
        .select({ id: matches.id })
        .from(matches)
        .where(
          and(
            eq(matches.bindingKind, "approved"),
            inArray(matches.status, ["active", "paused_unresolved"]),
            or(inArray(matches.seatAUserId, ids), inArray(matches.seatBUserId, ids)),
          ),
        )
        .limit(1);
      if (busy) return;
    }
  }
  const query = tx
    .select({
      deck: decks,
      profile: { trainerId: trainerProfiles.trainerId, nickname: trainerProfiles.nickname },
    })
    .from(decks)
    .innerJoin(trainerProfiles, eq(decks.ownerUserId, trainerProfiles.userId))
    .where(
      inArray(
        decks.id,
        refs.map((r) => r.deckId),
      ),
    )
    .orderBy(asc(decks.id));
  const rows = await query;
  function seat(ref: StartIntent["A"]): FrozenDeck | undefined {
    const item = rows.find(
      ({ deck: d }) =>
        d.id === ref.deckId && d.ownerUserId === ref.userId && d.revision === ref.revision,
    );
    if (!item) return;
    const { deck, profile } = item;
    if (
      deck.format !== intent.format ||
      !equal(deck.catalogRef, intent.expectedCatalog ?? null) ||
      deck.ownerTrainerId !== profile.trainerId ||
      !deck.catalogNamespace.startsWith("source/")
    )
      return;
    return {
      ...ref,
      trainerId: profile.trainerId,
      nickname: profile.nickname,
      name: deck.name,
      catalogNamespace: deck.catalogNamespace,
      cards: deck.cards,
    };
  }
  const A = seat(intent.A),
    B = seat(intent.B);
  if (A && B) return { A, B };
}

// No engine computation runs while locks are held. The request row is the sole
// arbiter of cancellation, initial entropy and the result of an uncertain commit.
export function openingRepository({ db }: DojoDatabase) {
  async function lookup(key: StartKey) {
    const [row] = await db.select().from(requests).where(eq(requests.creationKey, key.creationKey));
    return row && assertIntent(key, row);
  }
  function reserve(
    key: StartKey,
    selection: Selection | null,
    timerSeconds: number,
    cancel = false,
  ) {
    return db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(1768424201,hashtext(${key.creationKey}))`);
      const prior = await locked(tx, key);
      if (prior)
        return cancel && prior.status === "pending" ? terminate(tx, key, "START_CANCELLED") : prior;
      const decks = selection && !cancel ? await participants(tx, key.intent) : undefined;
      const frozen = selection && decks ? { ...selection, decks, timerSeconds } : null;
      const [row] = await tx
        .insert(requests)
        .values({
          ...key,
          frozen,
          status: frozen ? "pending" : "terminated",
          failure: cancel ? "START_CANCELLED" : frozen ? null : "START_STALE",
        })
        .returning();
      return row!;
    });
  }
  return {
    lookup,
    reserve,
    cancel: (key: StartKey) => reserve(key, null, 0, true),
    reject: (key: StartKey, reason: StartFailure) =>
      db.transaction(async (tx) => {
        const row = await locked(tx, key);
        if (!row) throw Error("START_MISSING");
        return row.status === "pending" ? terminate(tx, key, reason) : row;
      }),
    async initialize(key: StartKey, initial: InitialMaterial) {
      const [row] = await db
        .update(requests)
        .set({ initial })
        .where(
          and(
            eq(requests.creationKey, key.creationKey),
            eq(requests.intentDigest, key.intentDigest),
            eq(requests.status, "pending"),
            isNull(requests.initial),
          ),
        )
        .returning();
      const saved = row ?? (await lookup(key));
      if (!saved) throw Error("START_MISSING");
      return assertIntent(key, saved);
    },
    async commit(expected: StartRecord, candidate: Candidate, afterSnapshot?: () => unknown) {
      return db.transaction(async (tx) => {
        const row = await locked(tx, expected);
        if (!row) throw Error("START_MISSING");
        if (row.status !== "pending") return row;
        if (!row.initial || !row.frozen || !equal(row, expected)) throw Error("START_CONFLICT");
        const { pin, decks } = row.frozen;
        let at: string;
        try {
          at = await lockSelection(tx, pin, async () => {
            if (!equal(decks, await participants(tx, row.intent, row.creationKey)))
              throw Error("START_STALE");
          });
        } catch (e) {
          if (
            e instanceof Error &&
            ["START_STALE", "SELECTION_STALE", "OUTSIDE_EFFECTIVE_INTERVAL"].includes(e.message)
          )
            return terminate(tx, row, "START_STALE");
          throw e;
        }
        const { match, events } = candidate;
        const id = row.initial.matchId;
        if (
          match.id !== id ||
          match.bindingId !== id ||
          match.bindingKind !== "approved" ||
          match.creationKey !== row.creationKey ||
          match.commitVersion !== 0 ||
          match.versionManifest.cardSetVersion !== pin.candidateDigest ||
          match.stateSnapshot.config.matchId !== id ||
          match.mode !== pin.mode ||
          match.format !== pin.format
        )
          throw Error("BINDING_MISMATCH");
        await tx.insert(matches).values(match);
        await afterSnapshot?.();
        await tx.insert(bindings).values(candidate.bind(at));
        await appendMatchEvents(tx, id, 0, events);
        const [saved] = await tx
          .update(requests)
          .set({ status: "created", matchId: id })
          .where(eq(requests.creationKey, row.creationKey))
          .returning();
        return saved!;
      });
    },
    async evidence(matchId: string) {
      const [row] = await db
        .select({ binding: bindings, request: requests })
        .from(bindings)
        .innerJoin(requests, eq(requests.creationKey, bindings.creationKey))
        .where(eq(bindings.matchId, matchId));
      return row;
    },
  };
}
