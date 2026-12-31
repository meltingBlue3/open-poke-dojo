import {
  buildBattleViewEnvelope,
  type BattleViewEnvelope,
  type ProjectedEvent,
} from "@open-poke-dojo/protocol";
import { example, opening } from "../../../packages/test-utils/src/index.js";

export function board() {
  return buildBattleViewEnvelope(
    opening(example()),
    { role: "player", seat: "A" },
    "solo_mirror",
    () => "token",
  );
}

export function advance(before: BattleViewEnvelope, ...events: ProjectedEvent[]) {
  const next = structuredClone(before);
  next.observerVersion++;
  next.view.observerVersion++;
  next.recentEvents = [...before.recentEvents, ...events];
  next.view.events = next.recentEvents;
  next.view.eventTurns.push(...events.map(() => before.view.turn));
  return next;
}

export const attack = { type: "attack", seat: "A", attack: "test" } as const;

export function live(env: BattleViewEnvelope, seat: "A" | "B" = "A") {
  const entity = env.view.players[seat].active;
  if (!entity || "faceDown" in entity) throw Error("expected live board");
  return structuredClone(entity);
}
