import { damageResponseTarget } from "../modifiers/active.js";
import type { CardInstanceId } from "../domain/identity.js";
import type { ResolutionFrame } from "../resolution/frame.js";
import { other } from "../domain/content.js";
import { canonical, type MatchState } from "../state/model.js";
import { definition } from "../state/queries.js";

export function validFrameController(s: MatchState, frame: ResolutionFrame) {
  return frame.controller === (s.window === "A6" ? other(s.current) : s.current);
}

function validResponseSource(s: MatchState, card: CardInstanceId) {
  const attack = s.events.findLastIndex((event) => event.type === "attack");
  return (
    attack >= 0 &&
    s.instances[card]?.owner === other(s.current) &&
    !!definition(s, card).onActiveAttackDamage?.length &&
    s.events
      .slice(attack + 1)
      .some(
        (event) =>
          event.type === "damage" &&
          event.seat !== s.current &&
          event.bench === undefined &&
          event.trace.D6 > 0 &&
          event.responseTools?.includes(card),
      )
  );
}

export function validDamageResponseQueue(s: MatchState) {
  const queue = s.progress.damageResponses;
  return (
    !queue ||
    (["A5", "A6"].includes(s.window) &&
      queue.length > 0 &&
      new Set(queue).size === queue.length &&
      queue.every((card) => validResponseSource(s, card)))
  );
}

export function validAttackFrameTarget(s: MatchState, frame: ResolutionFrame) {
  if (s.window === "A4") return frame.returnTarget === "A4";
  if (s.window === "A5") return frame.returnTarget === "A6";
  return s.window === "A6" && validDamageResponseFrame(s, frame);
}

function validDamageResponseFrame(s: MatchState, frame: ResolutionFrame) {
  return (
    frame.returnTarget === "A7" &&
    frame.sourceCards.length === 1 &&
    validResponseSource(s, frame.sourceCards[0]!) &&
    canonical(frame.nodes) ===
      canonical(definition(s, frame.sourceCards[0]!).onActiveAttackDamage) &&
    frame.iterationTarget === damageResponseTarget(s, frame.sourceCards[0]!)
  );
}
