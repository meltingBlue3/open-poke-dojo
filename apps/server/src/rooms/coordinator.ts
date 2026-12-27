import {
  and,
  eq,
  matches,
  sql,
  type DojoDatabase,
  type MatchRepository,
  type MatchRow,
} from "@open-poke-dojo/database";
import type { SeatId } from "@open-poke-dojo/engine";
import type * as P from "@open-poke-dojo/protocol";
import { digest, type ContentProvider } from "../content.js";
import { fail } from "../sessions/failure.js";
import { acting } from "./timers.js";
import { meta, seatFor } from "./summary.js";
import { visibleFaces } from "./faces.js";
import { RoomLifecycle } from "./room-lifecycle.js";
import { isCompatibleVersionManifest } from "./recovery.js";
import { startRoom } from "./start-room.js";
import type { Delivery, Options } from "./runtime-types.js";
export type { Delivery, Options } from "./runtime-types.js";

type StartArgs = Parameters<typeof startRoom> extends [RoomLifecycle, ...infer Rest] ? Rest : never;

export interface Coordinator {
  repo: MatchRepository;
  submitCommand(id: string, seat: SeatId, raw: unknown): Promise<P.BattleAck>;
  recoverAllActive(): Promise<void>;
  recoverMatch(id: string): Promise<MatchRow>;
  findCreation(
    mode: P.MatchMode,
    user: string,
    key: string,
    intent: unknown,
  ): Promise<string | undefined>;
  resume(id: string): Promise<void>;
  start(...args: StartArgs): Promise<string>;
  authorize(
    id: string,
    user: string,
    allowWatch?: boolean,
    mirrorSeat?: SeatId,
  ): Promise<SeatId | null>;
  view(
    id: string,
    user: string,
    spectate?: boolean,
    mirrorSeat?: SeatId,
  ): Promise<{
    matchMeta: ReturnType<typeof meta> & { seat: SeatId | null };
    faces: P.PublicCardFaces;
    envelope: P.BattleViewEnvelope;
    result?: P.MatchResultSummary;
  }>;
  publish(id: string): Promise<void>;
  concede(
    id: string,
    seat: SeatId,
  ): Promise<{ result: P.MatchResultSummary; faces: P.PublicCardFaces }>;
  close(): Promise<void>;
}

export function coordinator(
  database: DojoDatabase,
  options: Options,
  send: Delivery,
  provider: ContentProvider,
): Coordinator {
  const runtime = new RoomLifecycle(database, options, send, provider);
  return {
    repo: runtime.repo,
    submitCommand: runtime.submitCommand.bind(runtime),
    async recoverAllActive() {
      // The scoped repository list returns IDs only. Preflight the batch without loading snapshots.
      const ids = (await runtime.repo.listAllActiveMatches()).map(({ id }) => id);
      if (!ids.length) return;
      const rows = await database.db
        .select({ id: matches.id, versionManifest: matches.versionManifest })
        .from(matches)
        .where(
          and(eq(matches.status, "active"), sql`${matches.id} = any(${sql.param(ids)}::text[])`),
        );
      for (const row of rows) {
        if (!isCompatibleVersionManifest(row.versionManifest)) {
          const version = row.versionManifest?.stateSchemaVersion;
          console.warn(
            JSON.stringify({
              level: 40,
              msg: "skip_incompatible_match_recovery",
              stateSchemaVersion:
                typeof version === "string" && /^\d{1,8}$/u.test(version) ? version : "unknown",
            }),
          );
          continue;
        }
        try {
          await runtime.enqueue(row.id, async () => {
            const existing = runtime.rooms.get(row.id);
            if (existing) runtime.fenced(existing);
            return runtime.recover(row.id);
          });
        } catch (error) {
          const latest = await runtime.repo.getMatchRecord(row.id);
          if (latest?.status === "active") throw error;
        }
      }
    },
    recoverMatch: (id: string) =>
      runtime.enqueue(id, async () => {
        const old = runtime.rooms.get(id);
        if (old) runtime.fenced(old);
        return (await runtime.recover(id)).row;
      }),
    findCreation(mode: P.MatchMode, user: string, key: string, intent: unknown) {
      return runtime.repo.findCreation(
        runtime.creationKey(mode, user, mode === "solo_mirror" ? user : null, key),
        digest(intent),
      );
    },
    async resume(id: string) {
      return runtime.enqueue(id, async () => {
        const row = (await runtime.repo.getMatchRecord(id)) ?? fail(404);
        if (row.status !== "paused_unresolved" || row.pauseReason !== "invalid_snapshot") fail(409);
        await runtime.checked(row, false);
        const resumed = (await runtime.repo.resumeVerified(runtime.guard(row))) ?? fail(409);
        await runtime.checked(resumed, true);
      });
    },
    start: startRoom.bind(undefined, runtime),
    async authorize(id: string, user: string, allowWatch = false, mirrorSeat?: SeatId) {
      const row = runtime.rooms.get(id)?.row ?? (await runtime.repo.getSummary(id)) ?? fail(404);
      const seat = seatFor(row, user, mirrorSeat);
      if (!seat && (!allowWatch || !row.allowSpectators)) fail(403);
      return seat;
    },
    view(id: string, user: string, spectate = false, mirrorSeat?: SeatId) {
      return runtime.enqueue(id, async () => {
        const row = runtime.rooms.get(id)?.row ?? (await runtime.repo.getSummary(id)) ?? fail(404);
        let seat = spectate ? null : seatFor(row, user, mirrorSeat);
        if (!seat && !row.allowSpectators) fail(403);
        const r = await runtime.read(id);
        if (
          seat &&
          !mirrorSeat &&
          row.mode === "solo_mirror" &&
          row.seatAUserId === user &&
          row.seatBUserId === user
        )
          seat = acting(r.row.stateSnapshot)[0] ?? seat;
        const projected = runtime.envelope(r, seat);
        return {
          matchMeta: { ...meta(r.row, user), seat },
          faces: {
            ...(r.summary ? visibleFaces(r.row.openingSnapshot.faces, r.summary) : {}),
            ...visibleFaces(r.row.openingSnapshot.faces, projected.view),
          },
          envelope: projected,
          ...(r.summary ? { result: r.summary } : {}),
        };
      });
    },
    publish: (id: string) =>
      runtime.enqueue(id, async () => runtime.broadcast(await runtime.read(id))),
    concede: (id: string, seat: SeatId) =>
      runtime.enqueue(id, async () => {
        const r = await runtime.load(id);
        if (r.row.status !== "active" || (await runtime.expired(r))) fail(409);
        return runtime.finish(r, seat, "concede");
      }),
    async close() {
      runtime.closed = true;
      for (const r of runtime.rooms.values()) runtime.stop(r);
      await Promise.allSettled(runtime.queues.values());
      for (const r of runtime.rooms.values()) runtime.stop(r);
      runtime.rooms.clear();
      runtime.readTokens.clear();
    },
  };
}
