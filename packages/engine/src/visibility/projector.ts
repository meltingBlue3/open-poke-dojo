import type { ObserverRole, SeatId } from "../domain/content.js";
import { clone, type MatchState, type InPlayEntityRecord } from "../state/model.js";
import { ref, remainingHP, top } from "../state/queries.js";
import { legalActions } from "../legality/queries.js";
export function project(s: MatchState, o: ObserverRole) {
  if (o.role === "verifier") return clone({ role: o.role, state: s });
  const seat = o.role === "player" ? o.seat : null;
  const print = (id: string) => s.instances[id]!.printId;
  function entity(e: InPlayEntityRecord) {
    return s.turn
      ? {
          print: print(top(e)),
          hp: Math.max(0, remainingHP(s, e)),
          statuses: e.statuses,
          attachments: e.attachments.map((x) => print(x.card)),
        }
      : { faceDown: true };
  }
  function player(a: SeatId) {
    const p = s.players[a];
    return {
      deck: p.deck.length,
      handCount: p.hand.length,
      hand: seat === a ? p.hand.map((id, i) => ({ ref: ref(s, a, i), print: print(id) })) : null,
      active: p.active ? entity(p.active) : null,
      bench: p.bench.map(entity),
      prizes: p.prizes.map((x) => !!x.card),
      discard: p.discard.map(print),
      lostZone: p.lostZone.map(print),
      supporterUsed: p.supporterUsed,
      personalTurns: p.personalTurns,
    };
  }
  const group = s.next.type === "decision" ? s.next.group : null;
  const prompt =
    seat && group && !group.sealed[seat]
      ? (group.prompts.find((p) => p.seat === seat) ?? null)
      : null;
  return clone({
    role: o.role,
    choiceHolder: s.choiceHolder,
    firstPlayer: s.first,
    first: s.first,
    turn: s.turn,
    current: s.turn ? s.current : null,
    window: s.window,
    result: s.result,
    players: { A: player("A"), B: player("B") },
    prompt,
    waiting: group && !prompt ? true : false,
    staging: s.staging
      .filter((x) => x.purpose === "in_use_trainer")
      .map((x) => ({ seat: x.owner, print: print(x.card) })),
    events: s.events
      .map((e) => {
        switch (e.type) {
          case "attack":
            return { type: e.type, seat: e.seat, attack: e.attack };
          case "damage":
            return { type: e.type, seat: e.seat, target: "active" as const, D6: e.trace.D6 };
          case "cardsRevealed":
          case "cardsDiscarded":
          case "cardsLost":
          case "trainerUsed":
            return { type: e.type, seat: e.seat, prints: e.cards.map(print) };
          case "deckShuffled":
          case "trainerCheck":
          case "switched":
            return e;
          case "effectBlocked":
          case "damageCountersPlaced":
            return { type: e.type, seat: e.seat, count: e.count };
          default:
            return null;
        }
      })
      .filter((e) => e !== null),
    actions: seat ? legalActions(s, seat) : [],
    observerVersion:
      s.observerVersions[seat ?? (o.role === "public_replay" ? "public_replay" : "spectator")],
    mulligans: s.events.filter((e) => e.type === "mulligan"),
  });
}
