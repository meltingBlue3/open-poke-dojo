import { randomBytes, randomUUID } from "node:crypto";
import { isDeepStrictEqual as equal } from "node:util";
import { z } from "zod";
import { createMatch, type Seed } from "@open-poke-dojo/engine";
import { CatalogRefSchema } from "@open-poke-dojo/protocol";
import { publicCatalog } from "./catalog.js";
import {
  openingRepository,
  type DojoDatabase,
  type Registry,
  type StartKey,
  type StartRecord,
  type MatchRow,
  type FrozenStart,
  type StartIntent,
} from "@open-poke-dojo/database";
import { publicEvents } from "../rooms/summary.js";
import { versionSource } from "./index.js";
import { assemble, digest } from "./material.js";

const id = z.string().min(1).max(200);
const deck = z.strictObject({
  userId: id,
  deckId: id,
  revision: z.number().int().positive().safe(),
});
const schema = z.strictObject({
  requestId: id,
  expectedCatalog: CatalogRefSchema.optional(),
  mode: z.enum(["solo_mirror", "ai_practice", "online_matchmaking", "friend_room"]),
  format: z.enum(["standard", "expanded"]),
  A: deck,
  B: deck,
  spectators: z.boolean(),
  roomCode: id.nullable(),
  difficulty: z.enum(["beginner", "tactical"]).nullable(),
});
export type OpeningRequest = z.infer<typeof schema>;
export interface OpeningHooks {
  afterReserve?: () => unknown;
  afterInitialize?: () => unknown;
  afterSnapshot?: () => unknown;
  afterCommit?: () => unknown;
}
function keyFor(registry: Registry, creator: string, input: OpeningRequest): StartKey {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw Error("INVALID_START");
  const { requestId, expectedCatalog, ...options } = parsed.data;
  const { mode, A, B, difficulty, roomCode } = options;
  const paired = mode === "friend_room" || mode === "online_matchmaking";
  if (
    creator !== A.userId ||
    (expectedCatalog &&
      (expectedCatalog.mode !== mode || expectedCatalog.format !== options.format)) ||
    paired !== (A.userId !== B.userId) ||
    (mode === "ai_practice") !== (difficulty !== null) ||
    (mode === "friend_room") !== (roomCode !== null)
  )
    throw Error("INVALID_START");
  const intent: StartIntent = {
    ...registry,
    ...options,
    ...(expectedCatalog ? { expectedCatalog } : {}),
    creator,
    region: "CN",
    language: "zh-CN",
  };
  return {
    creationKey: "bound.v1:" + digest([registry.realm, registry.registryId, creator, requestId]),
    intent,
    intentDigest: digest(intent),
  };
}
function entropy(): Seed {
  const bytes = randomBytes(16);
  const seed: Seed = [
    bytes.readUInt32LE(0),
    bytes.readUInt32LE(4),
    bytes.readUInt32LE(8),
    bytes.readUInt32LE(12),
  ];
  return seed.every((x) => x === 0) ? entropy() : seed;
}
function metadata(intent: StartIntent, { decks: { A, B } }: FrozenStart) {
  const ai = intent.mode === "ai_practice";
  return {
    mode: intent.mode,
    format: intent.format,
    roomCode: intent.roomCode,
    allowSpectators: intent.spectators,
    seatAUserId: A.userId,
    seatATrainerId: A.trainerId,
    seatAName: A.nickname,
    seatADeckName: A.name,
    seatBUserId: ai ? null : B.userId,
    seatBTrainerId: ai ? "AI" : B.trainerId,
    seatBName: ai ? "AI" : B.nickname,
    seatBDeckName: B.name,
    aiDifficulty: intent.difficulty,
  };
}
function outcome(row: StartRecord) {
  if (row.status === "created" && row.matchId) return row.matchId;
  throw Error(row.failure ?? "START_UNCONFIRMED");
}

// The expected public catalog is a precondition, never a selection.
// Only the host chooses the active version, decks and initial randomness.
export function boundOpenings(
  database: DojoDatabase,
  target: Registry,
  timerSeconds = 900,
  hooks: OpeningHooks = {},
  requireCatalog = false,
) {
  const registry = { registryId: target.registryId, realm: target.realm };
  if (!Number.isSafeInteger(timerSeconds) || timerSeconds < 0) throw Error("INVALID_TIMER");
  const versions = versionSource(database, registry);
  const repo = openingRepository(database);
  async function start(
    creator: string,
    input: OpeningRequest,
    onCreated?: (id: string, lease: string) => Promise<void>,
  ) {
    const key = keyFor(registry, creator, input);
    if (requireCatalog && !key.intent.expectedCatalog) throw Error("INVALID_START");
    let record = await repo.lookup(key);
    if (!record) {
      const version = await versions.resolveForNewMatch(key.intent);
      if (
        version.status !== "ready" ||
        (key.intent.expectedCatalog &&
          !equal(key.intent.expectedCatalog, publicCatalog(version.execution, version.pin).ref))
      ) {
        const prior = await repo.lookup(key);
        if (prior && prior.status !== "pending") return outcome(prior);
        throw Error(version.status === "ready" ? "START_STALE" : version.code);
      }
      record = await repo.reserve(
        key,
        { pin: version.pin, checkedAt: version.checkedAt },
        timerSeconds,
      );
    }
    if (record.status !== "pending") return outcome(record);
    const { frozen } = record;
    if (!frozen) throw Error("BINDING_MISMATCH");
    await hooks.afterReserve?.();
    const current = await versions.resolveForNewMatch(key.intent);
    if (
      current.status === "unavailable" &&
      current.code !== "NO_APPROVED_CONTENT" &&
      current.code !== "OUTSIDE_EFFECTIVE_INTERVAL"
    )
      throw Error(current.code);
    if (current.status !== "ready" || !equal(current.pin, frozen.pin))
      return outcome(await repo.reject(key, "START_STALE"));
    const pair = assemble(current.execution, frozen, frozen.checkedAt);
    if (!pair) return outcome(await repo.reject(key, "PAIR_UNAVAILABLE"));
    if (!record.initial)
      record = await repo.initialize(key, { matchId: randomUUID(), seed: entropy() });
    if (record.status !== "pending" || !record.initial) return outcome(record);
    await hooks.afterInitialize?.();
    const opening = createMatch(pair.config(record.initial));
    if (opening.status !== "candidate") return outcome(await repo.reject(key, "PAIR_UNAVAILABLE"));
    const { state } = opening;
    const id = record.initial.matchId;
    const writerLease = randomUUID();
    const committed = await repo.commit(
      record,
      {
        match: {
          ...metadata(key.intent, frozen),
          id,
          bindingId: id,
          bindingKind: "approved",
          creationKey: key.creationKey,
          writerLease,
          status: "active",
          commitVersion: state.commitVersion,
          versionManifest: state.manifest,
          stateSnapshot: state,
          timers: { A: frozen.timerSeconds, B: frozen.timerSeconds },
        },
        events: { ruleEvents: opening.events, presentationEvents: publicEvents(state, 0) },
        bind: (at) => pair.binding(record, at),
      },
      hooks.afterSnapshot,
    );
    const matchId = outcome(committed);
    await hooks.afterCommit?.();
    await onCreated?.(matchId, writerLease);
    return matchId;
  }
  async function trustedContent(row: MatchRow) {
    const evidence = await repo.evidence(row.id);
    if (!evidence) throw Error("BINDING_MISSING");
    const { request, binding } = evidence;
    const { initial, frozen, intent } = request;
    if (
      !initial ||
      !frozen ||
      request.status !== "created" ||
      request.matchId !== row.id ||
      initial.matchId !== row.id ||
      row.bindingId !== row.id ||
      row.creationKey !== request.creationKey ||
      row.bindingKind !== "approved" ||
      intent.registryId !== registry.registryId ||
      intent.realm !== registry.realm
    )
      throw Error("BINDING_MISMATCH");
    const version = await versions.readHistoricalVersion(frozen.pin);
    if (version.status !== "ready") throw Error(version.code);
    const at = binding.admittedAt.toISOString();
    const pair = assemble(version.execution, frozen, at);
    const expected = metadata(intent, frozen);
    const sealed = row.timers.sealedDisplay;
    const next = row.stateSnapshot.next;
    const simultaneous = next.type === "decision" && next.group.prompts.length > 1;
    if (
      !pair ||
      !equal(binding, pair.binding(request, at)) ||
      Object.entries(expected).some(([k, v]) => row[k as keyof MatchRow] !== v) ||
      !!sealed !== simultaneous ||
      (!!sealed && (sealed.A < row.timers.A || sealed.B < row.timers.B)) ||
      [row.timers.A, row.timers.B, ...(sealed ? [sealed.A, sealed.B] : [])].some(
        (n) => !Number.isSafeInteger(n) || n < 0 || n > frozen.timerSeconds,
      )
    )
      throw Error("BINDING_MISMATCH");
    const catalog = intent.expectedCatalog && publicCatalog(version.execution, version.pin);
    if (catalog && !equal(catalog.ref, intent.expectedCatalog)) throw Error("BINDING_MISMATCH");
    return { config: pair.config(initial), catalog };
  }
  return {
    registry: Object.freeze(registry),
    requireCatalog,
    start,
    trustedContent,
    async cancel(creator: string, input: OpeningRequest) {
      const saved = await repo.cancel(keyFor(registry, creator, input));
      return saved.status === "created"
        ? { status: "created" as const, matchId: saved.matchId! }
        : { status: "terminated" as const };
    },
  };
}
