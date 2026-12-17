import { intent, stateDigest, digest } from "../state/evidence.js";
import { basics } from "../state/queries.js";
import { seats, other, validateDeck } from "../domain/content.js";
import { victory } from "../checkpoints/victory.js";
import { instanceId, manifest } from "../effects/mutate.js";
import { canonical, type MatchState } from "../state/model.js";
import { board, definition, remainingHP } from "../state/queries.js";
import { promptFor, allowed } from "../legality/queries.js";
import { consume, type RandomState } from "../random/index.js";
import { project } from "../visibility/projector.js";
export interface Violation {
  code: string;
  detail: string;
}
const natural = (n: number) => Number.isSafeInteger(n) && n >= 0;
export function checkInvariants(s: MatchState) {
  const errors: Violation[] = [];
  function check(code: string, ok: unknown, detail: string) {
    if (!ok) errors.push({ code, detail });
  }
  try {
    const { config: c, events, next } = s;
    check(
      "I01",
      c.matchId &&
        canonical(s.manifest) === canonical(manifest(c)) &&
        Object.values(s.manifest).every(Boolean) &&
        Object.keys(s.instances).length === 120 &&
        Object.keys(s.players).length === 2 &&
        c.rules.deckSize === 60 &&
        c.rules.prizeCount === 6 &&
        c.rules.benchSize === 5 &&
        c.rules.copyLimit === 4,
      "opening manifest",
    );
    const choice = events[1];
    check(
      "I01",
      choice?.type === "choice" &&
        choice.choiceHolder === s.choiceHolder &&
        s.choiceHolder === (s.random.records[0]?.result ? "A" : "B"),
      "choice holder",
    );
    check("I07", !s.stack.length || !s.pendingPrizes.length, "premature prize");
    check(
      "I06",
      !s.attackDamaged.length ||
        (s.window === "A5" &&
          s.stack.length > 0 &&
          s.attackDamaged.every((id) =>
            board(s.players[other(s.current)]).some((e) => e.id === id),
          )),
      "attack response",
    );
    for (const frame of s.stack) {
      const payments = frame.locals.flatMap((x) => x.paidCards ?? []);
      check(
        "I07",
        new Set(payments).size === payments.length && frame.costCommitted === payments.length > 0,
        "cost commitment",
      );
      for (const [index, cost] of frame.nodes.slice(0, frame.stepIndex).entries()) {
        if (cost.kind !== "pay_discard_cost") continue;
        const paid = frame.locals[index]?.paidCards ?? [];
        check(
          "I07",
          frame.costCommitted &&
            paid.length === cost.count &&
            new Set(paid).size === paid.length &&
            paid.every(
              (card) =>
                s.players[frame.controller].discard.includes(card) &&
                !frame.sourceCards.includes(card),
            ) &&
            events.some(
              (e) =>
                e.type === "cardsDiscarded" && e.fromHand && canonical(e.cards) === canonical(paid),
            ),
          "payment evidence",
        );
      }
    }
    const recipients: MatchState["attackDamaged"] = [];
    const earned: MatchState["pendingPrizes"] = [];
    events.forEach((e, index) => {
      if (e.type === "damage" && e.trace.D6 > 0) recipients.push(e.target);
      if (e.type === "attackDamageRecipients") {
        check("I07", canonical(e.targets) === canonical(recipients), "A6 damage recipients");
        recipients.length = 0;
      }
      if (e.type === "knockout") {
        check(
          "I07",
          e.knockoutId === index && s.instances[e.card]?.owner === e.seat,
          "confirmed knockout",
        );
        earned.push({ seat: other(e.seat), knockoutId: index });
      }
      if (e.type === "prizeCapped") {
        const i = earned.findIndex((x) => x.knockoutId === e.knockoutId && x.seat === e.seat);
        const taken = events
          .slice(0, index)
          .filter((x) => x.type === "prize" && x.seat === e.seat).length;
        check(
          "I07",
          i >= 0 && earned.filter((x) => x.seat === e.seat).length > 6 - taken,
          "excess prize",
        );
        if (i >= 0) earned.splice(i, 1);
      }
      if (e.type === "prize") {
        const due = earned.shift();
        check("I07", due?.seat === e.seat && due.knockoutId === e.knockoutId, "prize entitlement");
      }
    });
    check("I07", canonical(recipients) === canonical(s.attackDamaged), "pending A4 damage");
    check("I07", canonical(earned) === canonical(s.pendingPrizes), "pending prizes");
    for (const a of seats) {
      const issued =
        s.inputs.filter((i) => i.payload.type === "decision" && i.actorSeat === a).length +
        Number(
          next.type === "decision" &&
            next.group.prompts.some((p) => p.seat === a) &&
            !next.group.sealed[a],
        );
      check("I08", s.observerPromptSeq[a] === issued, "seat prompt generation");
    }
    const all = new Set<string>();
    const windows = events.filter((e) => e.type === "window");
    // I04 permits transient zero HP. I06 independently verifies the path to A7.
    if (["A4", "A5", "A6"].includes(s.window))
      check(
        "I06",
        windows.at(-1)?.window === s.window &&
          (s.window !== "A5" || s.stack[0]?.returnTarget === "A6"),
        "attack continuation",
      );
    const turns = windows.filter((e) => e.window === "T0");
    // Every new T0 after the opening must follow a completed checkup checkpoint.
    const checkedTurns = windows.every(
      (w, i) =>
        w.window !== "T0" ||
        w.turn === 1 ||
        (windows[i - 1]?.window === "V" &&
          windows[i - 1]?.turn === w.turn - 1 &&
          windows.slice(0, i).findLast((x) => x.window === "C")?.turn === w.turn - 1),
    );
    const clock = windows.filter((e) => ["T0", "T1", "Z", "C"].includes(e.window));
    check(
      "I05",
      checkedTurns &&
        turns.length === s.turn &&
        clock.length ===
          (s.turn
            ? 4 * s.turn -
              (clock.at(-1)?.window === "C" &&
              s.checkpointOrigin === "checkup" &&
              ["K", "H", "ended"].includes(s.window)
                ? 0
                : 2)
            : 0) &&
        clock.every(
          (e, i) =>
            e.window === ["T0", "T1", "Z", "C"][i % 4] &&
            e.turn === Math.floor(i / 4) + 1 &&
            (e.window === "C"
              ? e.seat === null &&
                e.previousSeat === turns[e.turn - 1]?.seat &&
                e.nextSeat === other(e.previousSeat) &&
                windows[windows.indexOf(e) + 1]?.window === "K"
              : e.seat === turns[e.turn - 1]?.seat),
        ) &&
        turns.every((e, i) => e.seat === (i ? other(turns[i - 1]!.seat!) : s.first)) &&
        (!s.turn || turns.at(-1)?.seat === s.current),
      "turn chain",
    );
    for (const a of seats) {
      const p = s.players[a],
        deck = c.decks[a];
      check(
        "I01",
        validateDeck(deck, c.content, c.rules) &&
          deck.every((printId, i) => {
            const id = instanceId(a, i);
            return canonical(s.instances[id]) === canonical({ id, owner: a, printId });
          }),
        a + " roster",
      );
      const cards = [
        ...p.hand,
        ...p.deck,
        ...p.discard,
        ...p.lostZone,
        ...p.prizes.flatMap((x) => (x.card ? [x.card] : [])),
        ...s.staging.filter((x) => x.owner === a).map((x) => x.card),
      ];
      check("I03", p.bench.length <= 5, a + " bench");
      for (const e of board(p)) {
        const ids = [e.id, ...e.layers.map((l) => l.id), ...e.attachments.map((x) => x.id)];
        check(
          "I03",
          e.layers.length === 1 &&
            ids.every((id) => id && !all.has(id) && all.add(id)) &&
            e.layers.every(
              (l) => l.role === "pokemon" && definition(s, l.card).category === "pokemon",
            ) &&
            e.attachments.every(
              (x) =>
                x.host === e.id &&
                x.role === "basic_energy" &&
                definition(s, x.card).category === "energy",
            ),
          a + " host or form",
        );
        cards.push(...e.layers.map((l) => l.card), ...e.attachments.map((x) => x.card));
        check(
          "I04",
          natural(e.damageCounters) &&
            new Set(e.statuses).size === e.statuses.length &&
            e.statuses.every((x) =>
              ["sleep", "paralysis", "confusion", "poison", "burn"].includes(x),
            ) &&
            e.statuses.filter((x) => !["burn", "poison"].includes(x)).length <= 1 &&
            (!e.layers.length ||
              remainingHP(s, e) > 0 ||
              (s.window === "M" && next.type === "decision" && s.stack[0]?.returnTarget === "M") ||
              ["A4", "A5", "A6"].includes(s.window) ||
              ["A7", "K"].includes(s.window)),
          a + " counters or conditions",
        );
      }
      check(
        "I02",
        cards.length === 60 &&
          new Set(cards).size === 60 &&
          cards.every((id) => s.instances[id]?.owner === a),
        a + " conservation",
      );
      check(
        "I05",
        turns.filter((e) => e.type === "window" && e.seat === a).length === p.personalTurns,
        a + " personal turns",
      );
      const taken = events.filter((e) => e.type === "prize").filter((e) => e.seat === a);
      const placed = events.filter((e) => e.type === "prizesPlaced").filter((e) => e.seat === a);
      const assigned = placed[0]?.cards ?? [];
      check(
        "I07",
        placed.length === Number(!!p.prizes.length) &&
          assigned.length === p.prizes.length &&
          new Set(assigned).size === assigned.length &&
          assigned.every((id) => s.instances[id]?.owner === a) &&
          taken.every((e) => assigned[e.slot] === e.card) &&
          p.prizes.every((x, i) => x.card === null || assigned[i] === x.card),
        "prize instances",
      );
      check(
        "I07",
        p.prizes.length === (s.turn || p.active ? 6 : 0) &&
          p.prizes.every(
            (x, i) =>
              x.slot === i &&
              taken.filter((e) => e.type === "prize" && e.slot === i).length === (x.card ? 0 : 1),
          ),
        a + " prize history",
      );
      const since = events.slice(
        events.findLastIndex((e) => e.type === "window" && e.window === "T0" && e.seat === a) + 1,
      );
      const supporters = since.filter((e) => {
        if (e.type !== "trainerUsed" || e.seat !== a) return false;
        const card = definition(s, e.cards[0]!);
        return card.category === "trainer" && card.subtype === "supporter";
      });
      check("I07", supporters.length === Number(p.supporterUsed), "supporter usage");
      for (const kind of ["attach", "retreat"] as const)
        check(
          "I09",
          since.filter((e) => e.type === kind && e.seat === a).length ===
            Number(kind === "attach" ? p.attached : p.retreated),
          a + " turn usage " + kind,
        );
      check(
        "I11",
        natural(p.epoch) &&
          p.deckEpoch === s.random.records.filter((r) => r.purpose === "shuffle-" + a).length &&
          p.epoch ===
            events.filter((e) => e.type === "cardsDiscarded" && e.seat === a && e.fromHand).length +
              s.random.records.filter((r) => r.purpose === "shuffle-" + a).length +
              events.filter(
                (e) =>
                  "seat" in e &&
                  e.seat === a &&
                  (e.type === "attach" ||
                    e.type === "trainerUsed" ||
                    (e.type === "trainerCheck" && !e.passed)),
              ).length +
              s.inputs.filter(
                (i) =>
                  i.actorSeat === a &&
                  ((i.payload.type === "action" && i.payload.action.kind === "play") ||
                    (i.payload.type === "decision" &&
                      ["placement", "supplement"].includes(i.payload.decision.kind) &&
                      !(next.type === "decision" && next.group.sealed[a]))),
              ).length,
        a + " reference epoch",
      );
    }
    check(
      "I06",
      s.staging.every(
        (x) =>
          x.purpose === "in_use_trainer" &&
          s.stack.some(
            (f) =>
              f.frameId === x.frameId &&
              f.sourceCards.includes(x.card) &&
              f.controller === x.owner &&
              definition(s, x.card).category === "trainer",
          ),
      ) &&
        s.stack.every(
          (f, i) =>
            next.type === "decision" &&
            f.window === s.window &&
            f.controller === s.current &&
            f.parentFrameId === (s.stack[i - 1]?.frameId ?? null) &&
            f.frameId ===
              (i ? s.stack[i - 1]!.frameId + "." + s.stack[i - 1]!.stepIndex : f.rootActionId) &&
            canonical(f.sourceCards) === canonical(s.stack[0]!.sourceCards) &&
            f.rootActionId === s.stack[0]?.rootActionId &&
            new Set(f.disposedSources.map((x) => x.card)).size === f.disposedSources.length &&
            f.disposedSources.every(
              (x) =>
                !i &&
                (x.destination === "discard" || x.destination === "lost_zone") &&
                !s.staging.some((record) => record.card === x.card) &&
                f.sourceCards.includes(x.card) &&
                (x.destination === "lost_zone"
                  ? s.players[f.controller].lostZone
                  : s.players[f.controller].discard
                ).includes(x.card),
            ) &&
            f.stepIndex === f.locals.length &&
            !!f.nodes[f.stepIndex] &&
            (i
              ? f.returnTarget === "parent"
              : s.window === "A5"
                ? f.returnTarget === "A6"
                : s.window === "M" &&
                  f.returnTarget === "M" &&
                  f.sourceCards.length > 0 &&
                  new Set(f.sourceCards).size === f.sourceCards.length &&
                  f.sourceCards.every((card) =>
                    f.nodes[f.stepIndex]?.kind === "pay_discard_cost"
                      ? s.players[f.controller].hand.includes(card)
                      : s.staging.some((x) => x.card === card && x.frameId === f.frameId) ||
                        f.disposedSources.some((x) => x.card === card),
                  )),
        ) &&
        (next.type === "action"
          ? s.window === "M" &&
            next.seat === s.current &&
            !!s.players.A.active &&
            !!s.players.B.active
          : next.type === "auto_continue"
            ? s.window === "S2" && !s.turn
            : next.type === "decision"
              ? !!s.stack.length || ["S0", "S4", "S5", "K", "H"].includes(s.window)
              : next.type === "ended" && s.window === "ended"),
      "continuation",
    );
    if (next.type === "decision") {
      const g = next.group;
      const owner = [other(s.current), s.current].find(
        (a) => !s.players[a].active && s.players[a].bench.length,
      );
      // A simultaneous placement group's first seal produces no rule facts.
      const partial = (i: number) => {
        const payload = s.inputs[i]?.payload;
        return (
          payload?.type === "decision" &&
          payload.decision.kind === "placement" &&
          s.receipts[i]?.eventEnd === s.receipts[i - 1]?.eventEnd
        );
      };
      const generation =
        1 + s.inputs.filter((input, i) => input.payload.type === "decision" && !partial(i)).length;
      const expectedSeats = s.stack.length
        ? [s.stack.at(-1)!.actor]
        : s.window === "S4"
          ? seats.filter((a) => !s.players[a].active && basics(s, a).length)
          : s.window === "S0"
            ? [s.choiceHolder]
            : s.window === "S5"
              ? seats.filter((a) => s.players[a].mulliganBonusMax > 0)
              : [s.pendingPrizes[0]?.seat ?? owner];
      const opened = s.commitVersion - Number(partial(s.commitVersion - 1));
      check(
        "I08",
        generation === s.generation &&
          opened === g.opened &&
          canonical(expectedSeats) === canonical(g.prompts.map((p) => p.seat)),
        "reconstructed group",
      );
      const answers = s.inputs.slice(g.opened);
      const eligible = g.prompts.every((p) => {
        switch (p.kind) {
          default:
            return !!s.stack.length;
          case "order":
            return s.window === "S0" && p.seat === (s.random.records[0]?.result ? "A" : "B");
          case "placement":
            return s.window === "S4" && !s.players[p.seat].active && p.options.length > 0;
          case "bonus":
          case "supplement":
            return s.window === "S5" && s.players[p.seat].mulliganBonusMax > 0;
          case "prize":
            return s.pendingPrizes[0]?.seat === p.seat && p.options.length > 0;
          case "promote":
            return !s.pendingPrizes.length && p.seat === owner;
        }
      });
      check(
        "I08",
        eligible &&
          natural(g.opened) &&
          g.opened <= s.commitVersion &&
          answers.length === Object.keys(g.sealed).length &&
          answers.every(
            ({ actorSeat, payload }) =>
              payload.type === "decision" &&
              (actorSeat === "A" || actorSeat === "B") &&
              canonical(g.sealed[actorSeat]) === canonical(payload.decision),
          ) &&
          g.generation === s.generation &&
          new Set(g.prompts.map((p) => p.seat)).size === g.prompts.length &&
          g.prompts.some((p) => !g.sealed[p.seat]) &&
          g.prompts.every(
            (p) =>
              (p.min === undefined || (p.min <= p.max && p.min <= p.options.length)) &&
              canonical(p) === canonical(promptFor(s, p.seat, p.kind)) &&
              (!g.sealed[p.seat] || allowed(p, g.sealed[p.seat]!)),
          ) &&
          Object.keys(g.sealed).every((a) => g.prompts.some((p) => p.seat === a)),
        "prompt authority",
      );
    }
    let rng: RandomState = { source: c.random, cursor: 0, records: [] };
    for (const r of s.random.records)
      rng = consume(rng, r.purpose, Array.isArray(r.result) ? r.result.length : undefined);
    check("I07", canonical(rng) === canonical(s.random), "random ledger");
    check(
      "I10",
      s.commitVersion === s.inputs.length &&
        s.receipts.length === s.commitVersion &&
        s.receipts.every((r, i) => {
          const input = s.inputs[i]!;
          return (
            r.seat === input.actorSeat &&
            r.commandId === input.commandId &&
            r.intent === intent(input) &&
            natural(r.eventEnd) &&
            natural(r.cursor) &&
            r.eventEnd >= (s.receipts[i - 1]?.eventEnd ?? 2) &&
            r.cursor >= (s.receipts[i - 1]?.cursor ?? 1) &&
            r.commitVersion === i + 1
          );
        }) &&
        (s.receipts.at(-1)?.eventEnd ?? 2) === events.length &&
        (s.receipts.at(-1)?.cursor ?? 1) === s.random.cursor,
      "commit boundary",
    );
    const lastReceipt = s.receipts.at(-1);
    if (lastReceipt)
      check(
        "I10",
        lastReceipt.stateDigest === stateDigest(s) &&
          lastReceipt.nextDigest === digest(s.next) &&
          (!s.stack.length ||
            (next.type === "decision" && next.group.opened === lastReceipt.commitVersion)),
        "commit evidence",
      );
    for (const observer of [
      { role: "spectator" },
      { role: "public_replay" },
      { role: "player", seat: "A" },
      { role: "player", seat: "B" },
    ] as const) {
      const view = canonical(project(s, observer));
      check(
        "I11",
        !Object.keys(s.instances).some((id) => view.includes('"' + id + '"')),
        "internal reference",
      );
    }
    const results = events.filter((e) => e.type === "result");
    const last = events.at(-2);
    check(
      "I12",
      s.result
        ? next.type === "ended" &&
            (s.result.reason === "deck_out"
              ? last?.type === "window" &&
                last.window === "T1" &&
                !s.players[s.current].deck.length &&
                s.result.winner === other(s.current)
              : last?.type === "victory" && victory(last.facts) === s.result.winner) &&
            results.length === 1 &&
            canonical(events.at(-1)) === canonical({ type: "result", result: s.result })
        : !results.length && next.type !== "ended",
      "terminal history",
    );
  } catch {
    errors.push({ code: "I01", detail: "malformed snapshot" });
  }
  return errors;
}
