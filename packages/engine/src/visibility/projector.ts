import type { ObserverRole, SeatId } from "../domain/content.js";
import { clone, type MatchState, type InPlayEntityRecord } from "../state/model.js";
import { ref, remainingHP, effectiveMaxHP, energyUnits, top } from "../state/queries.js";
import { toolsSuppressed } from "../modifiers/index.js";
import { legalActions } from "../legality/queries.js";
export function project(s: MatchState, o: ObserverRole) {
  if (o.role === "verifier") return clone({ role: o.role, state: s });
  const seat = o.role === "player" ? o.seat : null;
  // Do not publish the private selection until disposal or a public effect.
  const hidden = s.progress.concealed?.seat !== seat ? s.progress.concealed : undefined;
  const print = (id: string) => s.instances[id]!.printId;
  function entity(e: InPlayEntityRecord) {
    // Older fixtures may still carry status flags. Live conditions own their timers and sources.
    const statuses = new Set(e.statuses);
    if (e.conditions.poison) statuses.add("poison");
    if (e.conditions.burn) statuses.add("burn");
    if (e.conditions.exclusive) statuses.add(e.conditions.exclusive.kind);
    return s.turn
      ? {
          print: print(top(e)),
          hp: Math.max(0, remainingHP(s, e)),
          maxHp: Math.max(0, effectiveMaxHP(s, e)),
          energyUnits: energyUnits(s, e),
          statuses: [...statuses],
          conditions: {
            poison: e.conditions.poison?.counters ?? null,
            burn: e.conditions.burn?.counters ?? null,
            exclusive: e.conditions.exclusive?.kind ?? null,
          },
          roles: e.attachments.map((a) => a.role),
          forms: e.layers.map((l) => l.cards.map(print)),
          attachments: e.attachments.map((x) => print(x.card)),
        }
      : { faceDown: true };
  }
  function player(a: SeatId) {
    const p = s.players[a];
    return {
      deck: p.deck.length,
      handCount: hidden?.seat === a ? hidden.handCount : p.hand.length,
      hand: seat === a ? p.hand.map((id, i) => ({ ref: ref(s, a, i), print: print(id) })) : null,
      active: p.active ? entity(p.active) : null,
      bench: p.bench.map(entity),
      prizes: p.prizes.map(
        (x) => !!x.card || (hidden?.seat === a && hidden.slots.includes(x.slot)),
      ),
      discard: p.discard.map(print),
      lostZone: p.lostZone.map(print),
      supporterUsed: p.supporterUsed,
      vstarUsed: p.vstarUsed,
      stadiumPlayed: p.stadiumPlayed,
      personalTurns: p.personalTurns,
    };
  }
  const group = s.next.type === "decision" ? s.next.group : null;
  let prompt =
    seat && group && !group.sealed[seat]
      ? (group.prompts.find((p) => p.seat === seat) ?? null)
      : null;
  // Destination labels are presentation only. Preserve the persisted prompt for old replays.
  if (prompt?.zone === "discard") {
    const frame = s.stack.at(-1);
    const step = frame?.nodes[frame.stepIndex];
    if (step?.kind === "recover_discard")
      prompt = { ...prompt, filterDesc: "recover_" + step.destination };
    else if (step?.kind === "bench_from_discard") prompt = { ...prompt, filterDesc: step.kind };
  }
  return clone({
    stadium: s.stadium
      ? {
          print: print(s.stadium.card),
          owner: s.stadium.owner,
          toolsSuppressed: toolsSuppressed(s),
        }
      : null,
    role: o.role,
    choiceHolder: s.choiceHolder,
    firstPlayer: s.first,
    first: s.first,
    turn: s.turn,
    current: s.turn ? s.current : null,
    window: s.window === "H" && (prompt?.kind !== "resolve" || hidden) ? "K" : s.window,
    result: s.result,
    players: { A: player("A"), B: player("B") },
    prompt,
    viewing:
      seat === s.current &&
      s.progress.task?.kind === "borrow" &&
      s.progress.task.from === "rival_hand"
        ? s.players[s.current === "A" ? "B" : "A"].hand.map(print)
        : null,
    provisionalCoins:
      seat === s.current && s.progress.task?.kind === "reroll"
        ? s.progress.coins
            .at(-1)
            ?.rounds.at(-1)
            ?.flips.map((x) => x.adopted)
        : null,
    signs: s.progress.rps,
    waiting: !!group && !prompt && !hidden && group.prompts[0]?.kind !== "prize",
    staging: s.staging
      .filter((x) => x.purpose === "in_use_trainer")
      .map((x) => ({ seat: x.owner, print: print(x.card) })),
    events: s.events
      .map((e) => {
        switch (e.type) {
          case "returned":
            return { type: e.type, seat: e.seat, print: print(e.card) };
          case "attack":
            return { type: e.type, seat: e.seat, attack: e.attack };
          case "damage":
            if (e.bench !== undefined)
              return {
                type: e.type,
                seat: e.seat,
                target: "bench" as const,
                bench: e.bench,
                D6: e.trace.D6,
              };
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
          case "damageCountersMoved":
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
