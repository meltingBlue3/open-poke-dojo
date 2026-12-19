import { isDeepStrictEqual as equal } from "node:util";
import { locateNativeStep, type ParsedCandidate } from "@open-poke-dojo/cards";
import { seats, handRefs, type MatchState } from "@open-poke-dojo/engine";
import { type Trial, type StartTrial, TrialFailure, views, identity, single } from "./trial.js";
import type { Branch } from "./profile.js";

function prompts(s: MatchState) {
  return views(s).map((v) => v.prompt?.kind ?? null);
}
function privateHands(s: MatchState) {
  return views(s).every((v, i) =>
    seats.every((seat, n) =>
      n === i
        ? v.players[seat].hand?.length === s.players[seat].hand.length
        : v.players[seat].hand === null,
    ),
  );
}
function ledger(s: MatchState) {
  const p = s.players.A;
  return [
    p.hand.length,
    p.deck.length,
    p.discard.length,
    s.staging.length,
    p.prizes.filter((x) => x.card).length +
      p.bench.length +
      Number(!!p.active) +
      (p.active?.attachments.length ?? 0),
  ];
}
const checks = (s: MatchState) =>
  s.events.filter((e) => e.type === "trainerCheck").map((e) => e.passed);
const used = (s: MatchState) => s.events.filter((e) => e.type === "trainerUsed").length;
const shuffled = (s: MatchState) =>
  s.events.filter((e) => e.type === "deckShuffled" && e.seat === "A").length;
const revealed = (s: MatchState) =>
  s.events.flatMap((e) => (e.type === "cardsRevealed" ? e.cards : []));
function reveals(s: MatchState) {
  return views(s).map((v) =>
    v.events.flatMap((e) => (e.type === "cardsRevealed" ? [e.prints] : [])),
  );
}
function prompt(s: MatchState) {
  const p = views(s)[0]!.prompt;
  if (p?.kind !== "select_cards") throw new TrialFailure("permissions", "private selection");
  return p;
}
function choice(s: MatchState) {
  const p = prompt(s);
  return [p.zone, p.min, p.max, p.options.length];
}
function play(t: Trial) {
  return t.input("A", { type: "action", action: { kind: "trainer", cards: [t.hand(881)] } });
}
function select(t: Trial, cards: string[]) {
  return t.input("A", { type: "decision", decision: { kind: "select_cards", cards } });
}
function ball(
  start: StartTrial,
  options: { short?: boolean; check?: boolean; miss?: boolean; one?: boolean } = {},
) {
  const { short, check, miss, one } = options;
  const cards = single();
  cards[1] = 209;
  cards[2] = 881;
  cards[miss ? 7 : 59] = 209;
  if (short) cards[3] = 881;
  const tape = [
    ...(short ? [true, identity(20)] : []),
    ...(check !== undefined ? [check] : []),
    identity(one ? 19 : 20),
  ];
  const t = start({ order: cards, tape, check: !!short || check !== undefined });
  t.open(true);
  for (let turn = 1; turn <= 27; turn++) {
    t.act({ kind: "attach", card: t.hand(1), target: 0 });
    if (turn < 27) {
      t.act({ kind: "pass" });
      t.act({ kind: "pass" });
    }
  }
  if (short) {
    const cost = t.submit(play(t));
    const refs = prompt(cost)
      .options.map(String)
      .filter((r) => r !== t.hand(881));
    t.submit(select(t, refs.slice(-2)));
    t.submit(select(t, []));
  }
  t.mark("ready");
  return t;
}
function pay(t: Trial) {
  const cost = t.s;
  t.mark("cost");
  // Resolve the selected hand references before the engine mutates the hand.
  const refs = handRefs(cost, "A");
  const options = prompt(cost).options.map(String);
  const source = cost.players.A.hand[refs.indexOf(t.hand(881))]!;
  const chosen = options.slice(0, 2);
  const cards = chosen.map((ref) => cost.players.A.hand[refs.indexOf(ref)]!);
  const keep = cost.players.A.hand.filter((id) => id !== source && !cards.includes(id));
  const paid = t.submit(select(t, chosen));
  t.mark("paid");
  const frame = paid.stack.at(-1);
  const exact =
    equal(
      options,
      refs.filter((_, i) => cost.players.A.hand[i] !== source),
    ) &&
    new Set(cards).size === 2 &&
    keep.length === 2 &&
    equal(frame?.locals[0]?.paidCards, cards) &&
    frame?.costCommitted === true &&
    equal(frame?.sourceCards, [source]) &&
    equal(
      paid.staging.map((x) => x.card),
      [source],
    ) &&
    equal(paid.players.A.hand, keep) &&
    equal(paid.players.A.discard, [...cost.players.A.discard, ...cards]) &&
    equal(paid.players.A.deck, cost.players.A.deck);
  const settled = (done: MatchState) =>
    equal(done.players.A.discard, [...cost.players.A.discard, ...cards, source]) &&
    equal(done.players.A.hand, [...keep, ...revealed(done)]) &&
    done.staging.length === 0;
  return { paid, exact, settled };
}
function hidden(t: Trial) {
  const start = t.s,
    cost = t.submit(play(t)),
    { paid, exact, settled } = pay(t);
  const restored = t.restore(),
    resumed = t.s;
  t.mark("restored");
  const decision = select(t, []);
  const foreign = t.probe({ ...decision, actorSeat: "B" });
  const done = t.submit(decision);
  t.mark("settled");
  return {
    exact: exact && settled(done),
    states: [start, cost, paid, resumed, done],
    choices: prompt(paid).options.length,
    restored,
    foreign,
    done,
  };
}
export function observe(start: StartTrial, candidate: ParsedCandidate, branch: Branch) {
  switch (branch) {
    case "insufficient": {
      const t = ball(start, { short: true }),
        s = t.s;
      const canPlay = views(s)[0]!.actions.some((a) => a.kind === "trainer");
      const before = {
        checks: checks(s).length,
        random: s.random.cursor,
        discard: s.players.A.discard.length,
      };
      const probe = t.probe(play(t));
      return {
        observations: {
          facts: {
            probe,
            newChecks: checks(t.s).length - before.checks,
            newRandom: t.s.random.cursor - before.random,
            newPayments: t.s.players.A.discard.length - before.discard,
          },
          state: { ledger: ledger(s) },
          permissions: { canPlay, next: s.next.type },
          visibility: { prompts: prompts(s), privateHands: privateHands(s) },
        },
      };
    }
    case "resume":
    case "take-one":
    case "take-none": {
      const one = branch === "take-one";
      const t = ball(start, { one }),
        declaration = play(t);
      t.submit(declaration);
      const { paid, exact, settled } = pay(t),
        restored = t.restore();
      t.mark("restored");
      const p = prompt(paid),
        answer = select(t, one ? [String(p.options[0])] : []);
      const foreign = t.probe({ ...answer, actorSeat: "B" });
      if (branch === "resume") {
        const pos = locateNativeStep(candidate, t.s);
        return {
          observations: {
            facts: {
              exactPayment: exact,
              paid: t.s.stack.at(-1)?.locals[0]?.paidCards?.length ?? 0,
              used: used(t.s),
              shuffled: shuffled(t.s),
              position: [
                pos.slotKey,
                pos.memberId,
                pos.callSiteId,
                pos.definitionRevision,
                pos.slotRevision,
                pos.stepId,
              ],
            },
            state: { ledger: ledger(t.s), restored },
            permissions: { foreign, repeat: t.probe(declaration), choice: choice(t.s) },
            visibility: {
              prompts: prompts(t.s),
              privateHands: privateHands(t.s),
              reveals: reveals(t.s),
            },
          },
        };
      }
      const changed = select(t, one ? [] : [String(p.options[0])]);
      const done = t.submit(answer),
        after = t.restore();
      t.mark("settled");
      const taken = done.players.A.hand.filter((id) => !paid.players.A.hand.includes(id));
      const exactMovement =
        equal(taken, revealed(done)) &&
        taken.every((id) => paid.players.A.deck.includes(id) && !done.players.A.deck.includes(id));
      return {
        observations: {
          facts: {
            exactPayment: exact,
            exactSettlement: settled(done),
            used: used(done),
            shuffled: shuffled(done),
            epoch: done.players.A.deckEpoch - paid.players.A.deckEpoch,
            revealedEntities: revealed(done).length,
            exactMovement,
          },
          state: { before: ledger(paid), ledger: ledger(done), restored: [restored, after] },
          permissions: {
            next: t.s.next.type,
            foreign,
            repeat: t.probe(answer),
            changed: t.probe(changed),
            oldPrompt: t.probe({ ...answer, commandId: "old-question" }),
          },
          visibility: {
            prompts: prompts(t.s),
            privateHands: privateHands(t.s),
            reveals: reveals(t.s),
          },
        },
      };
    }
    case "hidden-pair": {
      const trials = [ball(start), ball(start, { miss: true })];
      const pair = trials.map(hidden);
      // Compare the actual first observations, never a second projection
      // which could conceal a transient disclosure.
      const snapshots = trials.map((trial) => trial.recordedViews);
      const sameOutsideA = [1, 2, 3].map((i) =>
        snapshots[0]!.every((v, k) => equal(v[i], snapshots[1]![k]![i])),
      );
      return {
        observations: {
          facts: {
            exactPayments: pair.map((x) => x.exact),
            revealed: pair.map((x) => revealed(x.done).length),
            shuffles: pair.map((x) => shuffled(x.done)),
          },
          state: {
            ledgers: pair.map((x) => ledger(x.done)),
            restored: pair.map((x) => x.restored),
          },
          permissions: { choices: pair.map((x) => x.choices), foreign: pair.map((x) => x.foreign) },
          visibility: {
            checkpoints: snapshots[0]!.length,
            sameOutsideA,
            privateHands: pair.every((x) => x.states.every(privateHands)),
            noOtherPrompt: snapshots
              .flat()
              .every((v) => v.slice(1).every((x) => x.prompt === null)),
          },
        },
      };
    }
    case "external-check": {
      const bad = ball(start, { check: false }),
        good = ball(start, { check: true });
      const starts = [bad.s.random.cursor, good.s.random.cursor];
      const first = good.s;
      const f = bad.submit(play(bad)),
        s = good.submit(play(good));
      bad.mark("failed");
      const restored = good.restore();
      const { paid, exact } = pay(good);
      return {
        observations: {
          facts: {
            checks: [checks(f), checks(s)],
            exactPayment: exact,
            random: [f, paid].map((v, i) =>
              v.random.records
                .filter((x) => x.start >= starts[i]!)
                .map((x) => [x.purpose, x.result]),
            ),
            used: [used(f), used(paid)],
            failedDisposal: f.players.A.discard.map((id) => f.instances[id]!.printId),
          },
          state: {
            restored,
            held: equal(s.players.A.hand, first.players.A.hand),
            failed: ledger(f),
            success: ledger(s),
            paid: ledger(paid),
          },
          permissions: { failure: f.next.type, success: choice(s) },
          visibility: {
            prompts: [prompts(f), prompts(s)],
            privateHands: [f, s, paid].every(privateHands),
          },
        },
      };
    }
    case "six-turns":
      return sixTurns(start);
  }
}
function sixTurns(start: StartTrial) {
  const t = start({ compare: true });
  t.open();
  for (let turn = 1; turn <= 6; turn++) {
    if (turn <= 2) t.act({ kind: "attach", card: t.hand(1), target: 0 });
    t.act(turn === 1 ? { kind: "pass" } : { kind: "attack", attack: "slot.bite" });
  }
  const beforePrize = prompts(t.s);
  const s = t.answer("B", { kind: "prize", slot: 0 });
  const { events } = s;
  const last = events.findLastIndex((e) => e.type === "window" && e.window === "A7");
  const snapshots = views(s);
  return {
    observations: {
      facts: {
        turn: s.turn,
        attachments: events.filter((e) => e.type === "attach").length,
        damage: events.filter((e) => e.type === "damage").map((e) => [e.trace.D6, e.remaining]),
        a7: events.filter((e) => e.type === "window" && e.window === "A7").length,
        knockoutAfterA7: last >= 0 && last < events.findIndex((e) => e.type === "knockout"),
      },
      state: {
        winner: s.result?.winner ?? null,
        players: seats.map((seat) => {
          const p = s.players[seat];
          return [
            p.deck.length,
            p.hand.length,
            p.prizes.filter((x) => x.card).length,
            p.discard.length,
            Number(!!p.active),
            p.active?.attachments.length ?? 0,
          ];
        }),
        instances: Object.keys(s.instances).length,
        minimalPrints: Object.keys(t.config.content.prints).map(Number),
        equalSteps: t.equalSteps,
      },
      permissions: {
        beforePrize,
        next: s.next.type,
        actions: snapshots.map((v) => v.actions.length),
      },
      visibility: {
        privateHands: privateHands(s),
        winners: snapshots.map((v) => v.result?.winner ?? null),
      },
    },
  };
}
