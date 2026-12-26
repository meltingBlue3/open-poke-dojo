import type { InvariantCheck } from "../state/evidence.js";
import { other } from "../domain/content.js";
import type { MatchState } from "../state/model.js";
import { outcome, type Task } from "../resolution/progress.js";
import { validCoinGroups } from "./coin-groups.js";

export function checkConditions(s: MatchState, check: InvariantCheck) {
  const g = s.progress,
    t = g.task,
    f = s.stack.at(-1),
    node = f?.nodes[f.stepIndex];
  checkStatus(s, check);
  checkRandom(s, check);
  checkSigns(s, check);
  check("I14", validCoinGroups(s), "coin rounds and cursor");
  if (t?.kind === "reroll")
    check(
      "I14",
      (node?.kind === "coins" || node?.kind === "random_branch" || !!g.failureMove) &&
        g.coins.at(-1)?.rerollPrompted,
      "reroll parent",
    );
}
function checkStatus(s: MatchState, check: InvariantCheck) {
  const c = s.progress.task;
  if (c?.kind !== "checkup") return;
  const active = [s.players[s.current].active, s.players[other(s.current)].active];
  const e = active[c.index];
  const validSleep =
    s.window === "C" &&
    c.index < 2 &&
    c.step >= 1 &&
    c.step <= 5 &&
    (c.step !== 3 ||
      (e?.conditions.exclusive?.kind === "sleep" &&
        e.conditions.exclusive.id === c.instance &&
        c.flips.length > 0));
  check("I15", validSleep, "sleep continuation");
  const allAsleep =
    new Set(c.unawakened).size === c.unawakened.length &&
    c.unawakened.every((id) =>
      active.some((y) => y?.id === id && y.conditions.exclusive?.kind === "sleep"),
    );
  check("I24", allAsleep, "unawakened instances");
  checkRecovery(c, s, check);
}
function checkRecovery(
  c: Extract<Task, { kind: "checkup" }>,
  s: MatchState,
  check: InvariantCheck,
) {
  const e = s.players[c.index ? other(s.current) : s.current].active;
  if (c.step === 3)
    check(
      "I15",
      c.flips.every((v, i) => {
        const record = s.random.records.at(i - c.flips.length);
        return record?.purpose === "sleep" && record.result === v;
      }),
      "sleep random evidence",
    );
  const validCure =
    c.step !== 2 ||
    (c.flips.length === 1 &&
      !!c.instance &&
      e?.conditions.burn?.id === c.instance &&
      s.random.records.at(-1)?.result === c.flips[0]);
  check("I22", validCure, "burn cure evidence");
}
function checkRandom(s: MatchState, check: InvariantCheck) {
  const t = s.progress.task,
    p = s.players[s.current];
  if (t?.kind === "check" && t.passed !== undefined) {
    const flip = s.events.findLast((x) => x.type === "coinDecision");
    const matchesCoin =
      flip?.purpose === "trainer-check" &&
      flip.adopted === t.passed &&
      (flip.cursor === null ||
        s.random.records.some(
          (x) =>
            x.start === flip.cursor &&
            x.purpose === flip.purpose &&
            (flip.forced ? false : (flip.replacement ?? x.result)) === t.passed,
        ));
    check("I17", matchesCoin, "checked outcome");
  }
  const x = p.active?.conditions.exclusive;
  const validCost =
    t?.kind !== "confusion" ||
    (s.window === "A2" &&
      p.active?.id === t.target &&
      x?.kind === "confusion" &&
      x.selfDamageCounters === t.count &&
      s.events.findLast((e) => e.type === "coinDecision")?.adopted === false);
  check("I23", validCost, "confusion cost");
}
function checkSigns(s: MatchState, check: InvariantCheck) {
  const g = s.progress,
    t = g.task;
  const validRounds =
    g.rps.every(
      (q, i) =>
        q.winner === outcome(q.A, q.B) &&
        q.round === (i && g.rps[i - 1]!.winner === null ? g.rps[i - 1]!.round + 1 : 1),
    ) &&
    (t?.kind !== "rps" ||
      (s.next.type === "decision" &&
        s.next.group.prompts.length === 2 &&
        t.round === (g.rps.at(-1)?.winner === null ? g.rps.at(-1)!.round + 1 : 1)));
  check("I25", validRounds, "sealed RPS round");
}
