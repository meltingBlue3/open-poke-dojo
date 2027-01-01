import { randomInt, randomUUID } from "node:crypto";
import { openMatch, splitMixSeed } from "@open-poke-dojo/engine";
import { expandDeck } from "@open-poke-dojo/cards";
import { materialize, DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import type * as P from "@open-poke-dojo/protocol";
import type { Difficulty } from "@open-poke-dojo/simulator";
import { digest, requireProfile } from "../content.js";
import type { Identity } from "../sessions/auth.js";
import { fail } from "../sessions/failure.js";
import { sessionFrom } from "./engine-session.js";
import { publicEvents } from "./summary.js";
import { openingChecksum } from "./recovery.js";
import type { RoomLifecycle } from "./room-lifecycle.js";
type Player = { user: Identity; deck: P.DeckRecord };
type StartOptions = {
  mode: P.MatchMode;
  creationKey?: string;
  intent?: unknown;
  canStart?: () => boolean;
  roomCode?: string;
  spectators?: boolean;
  difficulty?: Difficulty;
  seed?: number;
  opponent?: P.DeckRecord;
};
function roomMetadata(
  runtime: RoomLifecycle,
  id: string,
  a: Player,
  b: Player | null,
  op: StartOptions,
  opponent: P.DeckRecord,
) {
  return {
    id,
    contentVersion: runtime.provider.catalog.contentVersion,
    contentDigest: runtime.provider.digest,
    creationKey: runtime.creationKey(
      op.mode,
      a.user.userId,
      b?.user.userId ?? null,
      op.creationKey ?? id,
    ),
    mode: op.mode,
    format: a.deck.format,
    roomCode: op.roomCode ?? null,
    allowSpectators: op.spectators ?? true,
    seatAUserId: a.user.userId,
    seatATrainerId: a.user.trainerId,
    seatAName: a.user.nickname,
    seatADeckName: a.deck.name,
    seatBUserId: b?.user.userId ?? null,
    seatBTrainerId: b?.user.trainerId ?? "AI",
    seatBName: b?.user.nickname ?? "AI",
    seatBDeckName: opponent.name,
    aiDifficulty: b ? null : (op.difficulty ?? "tactical"),
  };
}
export async function startRoom(
  runtime: RoomLifecycle,
  a: Player,
  b: Player | null,
  op: StartOptions,
) {
  const id = randomUUID(),
    format = a.deck.format,
    opponent = b?.deck ?? op.opponent ?? a.deck;
  if (op.seed !== undefined && runtime.catalogNamespace !== "verification") fail(400);
  const entries = [a, b ?? { user: a.user, deck: opponent }];
  const participants = entries.map(({ user, deck }) => {
    if (
      deck.catalogNamespace !== runtime.catalogNamespace ||
      deck.contentVersion !== runtime.provider.catalog.contentVersion ||
      deck.format !== format
    )
      fail(409);
    return {
      id: deck.id,
      owner: user.userId,
      namespace: runtime.catalogNamespace,
      revision: deck.revision,
    };
  });
  const profile = requireProfile(runtime.provider, format);
  const material =
    materialize(
      profile.content,
      profile.rules,
      {
        A: expandDeck(a.deck.cards),
        B: expandDeck(opponent.cards),
      },
      DEFAULT_RULE_SCRIPTS,
    ) ?? fail(409);
  const config = {
    matchId: id,
    content: material.content,
    rules: { ...material.rules, skipDecidedPromotion: true },
    decks: material.rosters,
    random: {
      version: "xoshiro128ss-v1" as const,
      seed: splitMixSeed(op.seed ?? runtime.options.nextMatchSeed?.() ?? randomInt(2 ** 32)),
    },
  };
  const opening = openMatch(config, DEFAULT_RULE_SCRIPTS);
  if (opening.status !== "candidate") fail(409);
  const { state } = opening,
    initial = runtime.options.timerConfig?.initialTimerSec ?? 900;
  const events = publicEvents(opening);
  const metadata = roomMetadata(runtime, id, a, b, op, opponent);
  const frozen = {
    config: opening.context.config,
    faces: Object.fromEntries(
      Object.keys(material.content.prints).map((id) => [
        id,
        profile.face ? profile.face(id)! : profile.catalog[id]!,
      ]),
    ),
    timerSeconds: initial,
    intentDigest: digest(
      op.intent ?? {
        participants,
        format,
        roomCode: metadata.roomCode,
        spectators: metadata.allowSpectators,
      },
    ),
  };
  const row = await runtime.repo.createMatchRecord({
    ...(op.canStart ? { canStart: op.canStart } : {}),
    participants,
    match: {
      ...metadata,
      openingSnapshot: { ...frozen, checksum: openingChecksum(metadata, frozen) },
      status: "active",
      commitVersion: state.commitVersion,
      writerLease: randomUUID(),
      versionManifest: opening.context.manifest,
      stateSnapshot: state,
      timers: { A: initial, B: initial },
    },
    ruleEvents: opening.events,
    presentationEvents: events,
  });
  if (row.id !== id) return row.id;
  await runtime.activate(row, sessionFrom(opening), events);
  return id;
}
