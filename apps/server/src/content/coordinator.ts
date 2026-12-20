import type { DojoDatabase, Registry } from "@open-poke-dojo/database";
import type { SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope, MatchResultSummary } from "@open-poke-dojo/protocol";
import { coordinator, type Options } from "../rooms/coordinator.js";
import { verify } from "../rooms/recovery.js";
import { fail } from "../sessions/failure.js";
import { boundOpenings, type OpeningHooks, type OpeningRequest } from "./opening.js";

interface RehearsalOptions extends Options {
  requireCatalog?: boolean;
  openingHooks?: OpeningHooks;
  view?: (id: string, seat: SeatId | null, envelope: BattleViewEnvelope) => void;
  end?: (id: string, summary: MatchResultSummary) => void;
  pause?: (id: string) => void;
}

// Never return SQL parameters, a private deck, a seed or a pair diagnostic
// in a failed start. Unknown outcomes are resolved with the original key.
const startErrors = new Set([
  "INVALID_START",
  "START_CONFLICT",
  "START_STALE",
  "START_CANCELLED",
  "PAIR_UNAVAILABLE",
  "NO_APPROVED_CONTENT",
  "REGISTRY_UNAVAILABLE",
  "CONTENT_INCOMPATIBLE",
  "RELEASE_INTEGRITY",
  "OUTSIDE_EFFECTIVE_INTERVAL",
]);
async function attempt<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof Error && startErrors.has(error.message)) throw Error(error.message);
    throw Error("START_UNCONFIRMED");
  }
}

// The host binds the principal and each observation to a single seat.
// Its callbacks never receive a row, binding or seed.
export function createRehearsalCoordinator(
  db: DojoDatabase,
  registry: Registry,
  options: RehearsalOptions = {},
) {
  if (registry.realm !== "rehearsal") throw Error("REHEARSAL_REQUIRED");
  const openings = boundOpenings(
    db,
    registry,
    options.timerConfig?.initialTimerSec,
    options.openingHooks,
    options.requireCatalog,
  );
  const game = coordinator(
    db,
    options,
    {
      view: (row, seat, envelope) => options.view?.(row.id, seat, envelope),
      end: (row, summary) => options.end?.(row.id, summary),
      pause: (row) => options.pause?.(row.id),
    },
    openings,
  );
  async function authorize(id: string, user: string, seat: SeatId) {
    const row = await game.repo.getMatchRecord(id);
    if (
      !row ||
      !user ||
      (seat !== "A" && seat !== "B") ||
      (seat === "A" ? row.seatAUserId : row.seatBUserId) !== user
    )
      fail(403);
    return row;
  }
  async function view(id: string, user: string, seat: SeatId) {
    const row = await authorize(id, user, seat);
    return game.view(id, user, false, row.mode === "solo_mirror" ? seat : undefined);
  }
  return {
    async start(creator: string, request: OpeningRequest) {
      return attempt(async () => {
        const matchId = await game.startBound(creator, request);
        return { matchId, ...(await view(matchId, creator, "A")) };
      });
    },
    cancel: (creator: string, input: OpeningRequest) =>
      attempt(() => openings.cancel(creator, input)),
    list: game.repo.listCatalogMatchesForUser,
    view,
    spectate: (id: string, user: string) => game.view(id, user, true),
    async submit(id: string, user: string, seat: SeatId, command: unknown) {
      await authorize(id, user, seat);
      return game.submitCommand(id, seat, command);
    },
    async concede(id: string, user: string, seat: SeatId) {
      await authorize(id, user, seat);
      return game.concede(id, seat);
    },
    async replay(id: string, user: string) {
      await game.authorize(id, user, true);
      const evidence = await game.repo.getMatchReplay(id);
      if (!evidence.match || !evidence.result) fail(404);
      try {
        const { config, catalog } = await openings.trustedContent(evidence.match);
        verify(evidence.match, evidence, config);
        return {
          ...(catalog ? { catalog } : {}),
          result: evidence.result.summary,
          events: evidence.presentationEvents.map((e) => e.event),
        };
      } catch {
        fail(409);
      }
    },
    recoverAllActive: game.recoverAllActive,
    resume: game.resumeBound,
    close: game.close,
  };
}
