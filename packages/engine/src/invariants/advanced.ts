import { other, seats } from "../domain/content.js";
import { board, handRefs, definition, remainingHP } from "../state/queries.js";
import { canonical, type MatchState } from "../state/model.js";
import { conflict, copyableAttacks, embrace, executingAttack, moves } from "../modifiers/rules.js";
import { outcome } from "../resolution/progress.js";
export function advancedChecks(
  s: MatchState,
  check: (id: string, ok: unknown, detail: string) => void,
) {
  const g = s.progress,
    t = g.task,
    pending = t ?? g.interrupted,
    p = s.players[s.current],
    r = s.players[other(s.current)],
    f = s.stack.at(-1),
    node = f?.nodes[f.stepIndex],
    open = s.next.type === "action";
  check(
    "I06",
    !open ||
      (!s.stack.length &&
        !s.pendingPrizes.length &&
        !s.staging.length &&
        !s.pendingOverflows.length &&
        !s.triggers.length &&
        !g.reset &&
        !g.borrowed &&
        !g.interrupted &&
        !t),
    "main window obligations",
  );
  check(
    "I30",
    !!g.reset ===
      !!(t?.kind === "effect" && node?.kind === "restore_prizes" && p.prizes.every((x) => !x.card)),
    "reset obligation",
  );
  const interactive =
    t &&
    [
      "designation",
      "discard_energy",
      "rps",
      "second",
      "switch",
      "copy_attack",
      "copy_bench_attack",
      "damage_target",
      "h",
      "dream",
      "borrow",
      "reroll",
    ].includes(t.kind);
  check(
    "I06",
    !t || (interactive ? s.next.type === "decision" : s.next.type === "auto_continue"),
    "task responsibility",
  );
  if (t?.kind === "copy_attack" || t?.kind === "copy_bench_attack") {
    const move = executingAttack(s, t.move)?.declared;
    check(
      "I06",
      s.window === "A3" &&
        p.active &&
        g.strike?.user === p.active.id &&
        !g.strike.copied &&
        s.events.findLast((e) => e.type === "attack")?.attack === t.move &&
        move &&
        (t.kind === "copy_attack" ? move.copyOpponentAttack : move.copyOwnBenchAttack) &&
        copyableAttacks(s, move).length > 0,
      "native attack selection before damage",
    );
  }
  if (t?.kind === "damage_target")
    check(
      "I06",
      s.window === "A4" &&
        p.active &&
        s.events.findLast((e) => e.type === "attack")?.attack === t.move &&
        (!t.chosen ||
          (new Set(t.chosen).size === t.chosen.length &&
            t.chosen.length < (executingAttack(s, t.move)?.body.targetCount ?? 1) &&
            t.chosen.every(
              (i) =>
                Number.isSafeInteger(i) &&
                i >= 0 &&
                i <= r.bench.length &&
                (i !== 0 || executingAttack(s, t.move)?.body.damageTarget === "any_opponent"),
            ))) &&
        (executingAttack(s, t.move)?.body.damageTarget === "any_opponent" ||
          (executingAttack(s, t.move)?.body.damageTarget === "opponent_bench" &&
            r.bench.length > 0) ||
          (!!executingAttack(s, t.move)?.body.benchDamage && r.bench.length > 0)) &&
        s.next.type === "decision" &&
        s.next.group.prompts[0]?.kind === "select_target",
      "damage recipient before D1",
    );
  const strike = g.strike;
  check(
    "I13",
    (!strike || ([1, 2].includes(strike.count) && strike.turn === s.turn && !open)) &&
      (t?.kind !== "second" ||
        (s.window === "V" &&
          !!strike &&
          strike.count === 1 &&
          t.moves.length &&
          canonical(t.moves) === canonical(moves(s, true)))),
    "attack chain",
  );
  // Validate completed obligations as well as suspended ones.
  const conclusions = new Set<string>(),
    unawakened = new Set<string>(),
    followups = new Set<string>();
  const lethal = new Set<string>();
  for (const [index, event] of s.events.entries()) {
    if (event.type === "window" && event.window === "A1") lethal.clear();
    if (event.type === "damage") {
      check(
        "I16",
        !!event.trace.input.bench === (event.bench !== undefined) &&
          (event.bench === undefined || (Number.isInteger(event.bench) && event.bench >= 0)) &&
          event.lethal === event.remaining <= 0 &&
          event.full === (event.remaining + event.trace.D6 === event.maxHP),
        "D6 evidence",
      );
      if (event.lethal) lethal.add(event.target);
    }
    if (event.type === "survival") {
      check(
        "I16",
        lethal.has(event.target) && event.remaining === 10,
        "survival requires a lethal hit",
      );
      lethal.delete(event.target);
    }
    if (event.type === "attachBatch") {
      check(
        "I19",
        event.members.length >= 1 &&
          event.members.length <= 2 &&
          new Set(event.members).size === event.members.length &&
          event.members.every((card, i) => {
            const fact = s.events[index + i + 1];
            return (
              fact?.type === "attached" &&
              fact.originZone === "hand" &&
              fact.entityId === event.target &&
              fact.card === card
            );
          }),
        "batch member facts",
      );
    }
    if (
      event.type === "sleepCheck" ||
      event.type === "burnCheck" ||
      event.type === "sleepFollowup"
    ) {
      const key = [event.turn, event.target, event.instance].join("/");
      if (event.type === "sleepCheck") {
        check(
          "I15",
          !conclusions.has(key) &&
            event.count === event.flips.length &&
            event.awake === event.flips.filter(Boolean).length >= event.required,
          "fixed sleep conclusion",
        );
        if (!event.awake) unawakened.add(key);
      } else if (event.type === "burnCheck") {
        check(
          "I22",
          !conclusions.has(key) && event.cured === (event.heads && !event.blocked),
          "burn blocker outcome",
        );
      } else {
        const delivery = key + "/" + event.effect;
        check("I24", unawakened.has(key) && !followups.has(delivery), "C5 delivery");
        followups.add(delivery);
      }
      conclusions.add(key);
    }
  }
  const seen = new Set<number>();
  check(
    "I14",
    g.coins.every(
      (group, i) =>
        group.groupId === "group-" + i &&
        group.rounds.length === group.activeRoundIndex + 1 &&
        group.rounds.length === (group.rerollUsed ? 2 : 1) &&
        group.rounds.every(
          (round, j) =>
            round.invalidated === (j !== group.activeRoundIndex) &&
            (round.flips.length === group.count ||
              (group.source === "checkup" &&
                t?.kind === "checkup" &&
                i === g.coins.length - 1 &&
                round.flips.length === t.flips.length) ||
              (group.rerollPrompted && j === 0 && round.flips.length === group.offerAfter) ||
              (t?.kind === "coins" && j === 1 && i === g.coins.length - 1)) &&
            round.flips.every((flip, k) => {
              if (
                flip.adopted !==
                (flip.forced
                  ? false
                  : (group.forcedOutcome ?? flip.raw ?? group.designation ?? true))
              )
                return false;
              if (group.designation !== undefined && !j && !k)
                return flip.raw === null && flip.cursor === null;
              if (flip.cursor === null || seen.has(flip.cursor)) return false;
              seen.add(flip.cursor);
              return s.random.records.some(
                (x) =>
                  x.start === flip.cursor &&
                  x.result === flip.raw &&
                  (group.source === "checkup"
                    ? ["burn", "sleep"].includes(x.purpose)
                    : x.purpose === "group:" + group.groupId),
              );
            }),
        ),
    ),
    "coin rounds and cursor",
  );
  const c = t?.kind === "checkup" ? t : null,
    e = c?.index === 1 ? r.active : p.active;
  check(
    "I15",
    !c ||
      (s.window === "C" &&
        c.index < 2 &&
        c.step >= 1 &&
        c.step <= 5 &&
        (c.step !== 3 ||
          (e?.conditions.exclusive?.kind === "sleep" &&
            e.conditions.exclusive.id === c.instance &&
            c.flips.length > 0))),
    "sleep continuation",
  );
  check(
    "I16",
    (!g.earlierHits ||
      (g.hit &&
        g.earlierHits.every(
          (hit) => hit.damage > 0 && board(r).some((y) => y.id === hit.target),
        ))) &&
      (!g.hit ||
        (["A5", "K"].includes(s.window) &&
          board(r).some((y) => y.id === g.hit!.target) &&
          g.hit.damage > 0)) &&
      (t?.kind !== "survive" ||
        (s.window === "K" &&
          board(r).some(
            (y) =>
              y.id === t.target &&
              remainingHP(s, y) === 10 &&
              y.attachments.some((a) => a.id === t.tool && definition(s, a.card).survivalTool),
          ))),
    "lethal hit or survival disposal",
  );
  if (t?.kind === "check") {
    const a = t.action,
      ref =
        a.kind === "trainer"
          ? a.cards[0]
          : a.kind === "evolve"
            ? a.candy
            : "card" in a
              ? a.card
              : null;
    check(
      "I17",
      ref &&
        p.hand[handRefs(s, s.current).indexOf(ref)] === t.card &&
        !s.staging.length &&
        !s.stack.length &&
        s.window === "M",
      "locked trainer",
    );
  }
  const b = g.borrowed;
  if (b)
    check(
      "I18",
      s.stack.some(
        (frame, i) =>
          frame.frameId === b.parent &&
          s.stack[i + 1]?.parentFrameId === frame.frameId &&
          s.stack[i + 1]?.frameId !== frame.frameId,
      ),
      "loan must be a child",
    );
  if (t?.kind === "check" && t.passed !== undefined) {
    const flip = s.events.findLast((x) => x.type === "coinDecision");
    check(
      "I17",
      flip?.purpose === "trainer-check" &&
        flip.adopted === t.passed &&
        (flip.cursor === null ||
          s.random.records.some(
            (x) =>
              x.start === flip.cursor &&
              x.purpose === flip.purpose &&
              (flip.forced ? false : x.result) === t.passed,
          )),
      "checked outcome",
    );
  }
  if (c?.step === 3)
    check(
      "I15",
      c.flips.every((v, i) => {
        const record = s.random.records.at(i - c.flips.length);
        return record?.purpose === "sleep" && record.result === v;
      }),
      "sleep random evidence",
    );
  check(
    "I04",
    seats.every((a) =>
      board(s.players[a]).every((y) => {
        const { poison, burn, exclusive: x } = y.conditions;
        return [
          poison?.counters,
          burn?.counters,
          x?.kind === "confusion" ? x.selfDamageCounters : undefined,
          x?.kind === "sleep" ? x.coinsRequired : undefined,
          x?.kind === "sleep" ? x.headsRequired : undefined,
        ].every((n) => n === undefined || (Number.isSafeInteger(n) && n >= 0));
      }),
    ),
    "condition parameters",
  );
  check(
    "I09",
    s.modifiers.every(
      (m) =>
        !m.duration.startsWith("until_end") ||
        (!!m.expires && seats.includes(m.expires.seat) && Number.isSafeInteger(m.expires.turn)),
    ),
    "semantic deadline",
  );
  for (const seat of seats) {
    const activation = s.events.findLastIndex((x) => x.type === "activation" && x.seat === seat);
    check(
      "I32",
      g.activeSince[seat] ===
        (activation >= 0 ? activation : Number(!!s.first && seat !== s.first)),
      "activation provenance",
    );
  }
  if (["A3", "A4", "A5"].includes(s.window)) {
    const start = s.events.findLastIndex((x) => x.type === "window" && x.window === "A1");
    for (const event of s.events.slice(start + 1))
      if (
        event.type === "boomerang" &&
        !s.events.slice(event.event + 1).some((x) => x.type === "attached" && x.card === event.card)
      )
        check(
          "I29",
          g.delayed.some((x) => x.card === event.card && x.event === event.event),
          "missing discard task",
        );
  }

  check("I18", t?.kind !== "loan" || !!b, "borrowed text source");
  check(
    "I18",
    !b ||
      (s.stack.some((x) => x.frameId === b.parent) && !!s.instances[b.card] && s.stack.length >= 2),
    "borrowed text parent",
  );
  check(
    "I19",
    t?.kind !== "batch" ||
      (p.attached &&
        s.triggers.length === 1 &&
        s.triggers.every((x) =>
          board(p).some((y) => y.id === x.entityId && y.attachments.some((a) => a.card === x.card)),
        )),
    "partial attachment responses",
  );
  check(
    "I20",
    pending?.kind !== "damage" ||
      (s.window === "A4" &&
        r.active?.id === pending.target &&
        s.events.findLast((x) => x.type === "switched" || x.type === "window")?.type ===
          "switched"),
    "switch dependency",
  );
  check(
    "I21",
    seats.every(
      (a) =>
        s.events.filter((x) => x.type === "mulligan" && x.seat === a).length <=
          s.players[a].deckEpoch &&
        (!s.players[a].active ||
          s.turn ||
          definition(s, s.players[a].active!.layers[0]!.card).setup !== "ban"),
    ),
    "opening hand round",
  );
  check(
    "I22",
    !c ||
      c.step !== 2 ||
      (c.flips.length === 1 &&
        !!c.instance &&
        e?.conditions.burn?.id === c.instance &&
        s.random.records.at(-1)?.result === c.flips[0]),
    "burn cure evidence",
  );
  const x = p.active?.conditions.exclusive;
  check(
    "I23",
    t?.kind !== "confusion" ||
      (s.window === "A2" &&
        p.active?.id === t.target &&
        x?.kind === "confusion" &&
        x.selfDamageCounters === t.count &&
        s.events.findLast((e) => e.type === "coinDecision")?.adopted === false),
    "confusion cost",
  );
  check(
    "I24",
    !c ||
      (new Set(c.unawakened).size === c.unawakened.length &&
        c.unawakened.every((id) =>
          [p.active, r.active].some(
            (y) => y?.id === id && y.conditions.exclusive?.kind === "sleep",
          ),
        )),
    "unawakened instances",
  );
  check(
    "I25",
    g.rps.every(
      (q, i) =>
        q.winner === outcome(q.A, q.B) &&
        q.round === (i && g.rps[i - 1]!.winner === null ? g.rps[i - 1]!.round + 1 : 1),
    ) &&
      (t?.kind !== "rps" ||
        (s.next.type === "decision" &&
          s.next.group.prompts.length === 2 &&
          t.round === (g.rps.at(-1)?.winner === null ? g.rps.at(-1)!.round + 1 : 1))),
    "sealed RPS round",
  );
  check(
    "I26",
    t?.kind !== "effect" || (!!f && f.stepIndex > 0 && f.nodes[f.stepIndex - 1]?.kind === "pause"),
    "locked text continuation",
  );
  check(
    "I27",
    seats.every((a) =>
      board(s.players[a]).every(
        (y) =>
          y.formGeneration >= y.layers.length &&
          y.layers.length > 0 &&
          (!y.conditions.poison || !!y.conditions.poison.id),
      ),
    ),
    "condition and form identity",
  );
  check("I28", !g.endTurn || !open, "turn end obligation");
  check(
    "I29",
    g.delayed.every(
      (d) =>
        ["A3", "A4", "A5"].includes(s.window) &&
        p.discard.includes(d.card) &&
        definition(s, d.card).boomerang &&
        g.strike?.user === d.host &&
        s.events[d.event]?.type === "cardsDiscarded",
    ),
    "discard occupancy",
  );
  check(
    "I30",
    !(t?.kind === "h" || t?.kind === "dream") ||
      (s.window === "H" &&
        s.staging.length > 0 &&
        s.staging.every(
          (x) =>
            x.purpose === "prize_h_window" &&
            x.slot !== undefined &&
            s.players[x.owner].prizes[x.slot]?.card === null,
        )),
    "prize batch",
  );
  if (t?.kind === "embrace")
    check(
      "I31",
      t.count === 2 &&
        board(p).some(
          (y) =>
            y.id === t.target &&
            remainingHP(s, y) > 20 &&
            y.attachments.at(-1)?.role === "basic_energy",
        ),
      "mandatory consequence",
    );
  if (open) {
    const before = canonical(p);
    embrace(s, s.current);
    check("I31", canonical(p) === before, "read-only preflight");
  }
  check(
    "I32",
    (!s.turn || !conflict(s)) &&
      seats.every(
        (a) =>
          Number.isInteger(g.activeSince[a]) &&
          g.activeSince[a] >= 0 &&
          g.activeSince[a] <= s.events.length,
      ),
    "suppression evidence",
  );
  if (t?.kind === "reroll")
    check(
      "I14",
      (node?.kind === "coins" || node?.kind === "random_branch" || !!g.failureMove) &&
        g.coins.at(-1)?.rerollPrompted,
      "reroll parent",
    );
}
