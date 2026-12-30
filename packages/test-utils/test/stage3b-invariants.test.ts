import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { it, expect } from "vitest";
import {
  clone,
  checkInvariants,
  restoreMatch,
  advanceMatch,
  type MatchState as S,
} from "@open-poke-dojo/engine";
import { currentPrompt, command, step } from "../src/index.js";
import {
  start,
  active,
  challenge,
  auto,
  pick,
  overflow,
  reset,
  lethal,
  paid,
  ref,
  answer,
  actions,
  cold,
} from "./scenarios.js";
function corrupt(id: string, build: () => S, breakRule: (s: S) => void) {
  it(id, () => {
    const s = build();
    expect(checkInvariants(s, DEFAULT_RULE_SCRIPTS)).toEqual([]);
    const bad = clone(s);
    breakRule(bad);
    expect(checkInvariants(bad, DEFAULT_RULE_SCRIPTS).map((x) => x.code)).toContain(id);
    expect(restoreMatch(bad, s.config, DEFAULT_RULE_SCRIPTS).status).toBe("invalid");
  });
}
const main = () => start(["cn:209"]);
corrupt("I01", main, (s) => (s.manifest = { ...s.manifest, engineVersion: "unknown" }));
corrupt("I02", main, (s) => (s.players.A.deck[0] = s.players.A.hand[0]!));
corrupt("I03", overflow, (s) => (s.pendingOverflows = []));
corrupt("I04", main, (s) => (active(s).damageCounters = -1));
corrupt("I05", main, (s) => s.turn++);
corrupt("I06", paid, (s) => (s.staging[0]!.frameId = null));
corrupt("I07", main, (s) => (s.players.A.supporterUsed = true));
corrupt("I08", paid, (s) => currentPrompt(s).generation++);
corrupt("I09", main, (s) => (s.players.A.attached = true));
corrupt("I10", main, (s) => s.receipts.at(-1)!.cursor++);
corrupt("I11", main, (s) => s.players.A.epoch++);
corrupt("I12", main, (s) => (s.result = { reason: "ordinary", winner: "A" }));
corrupt(
  "I13",
  () => challenge(1),
  (s) => (s.progress.strike!.count = 3),
);
corrupt(
  "I14",
  () => challenge(2),
  (s) => (s.progress.coins[0]!.rounds[0]!.flips[0]!.cursor = 0),
);
corrupt(
  "I15",
  () => challenge(3),
  (s) => (active(s).conditions.exclusive = null),
);
corrupt(
  "I16",
  () => challenge(4),
  (s) => active(s, "B").damageCounters--,
);
corrupt(
  "I17",
  () => challenge(5),
  (s) => s.players.B.hand.shift(),
);
corrupt(
  "I18",
  main,
  (s) => (s.progress.borrowed = { parent: "lost", from: "own_hand", card: s.players.A.hand[0]! }),
);
corrupt(
  "I19",
  () => challenge(7),
  (s) => (s.triggers = []),
);
corrupt(
  "I20",
  () => pick(challenge(8)),
  (s) => s.events.pop(),
);
corrupt("I21", main, (s) => (s.players.A.deckEpoch = -1));
corrupt(
  "I22",
  () => challenge(10),
  (s) => (active(s).conditions.burn = null),
);
corrupt(
  "I23",
  () => challenge(11),
  (s) => (active(s).conditions.exclusive = null),
);
corrupt(
  "I24",
  () => auto(challenge(12)),
  (s) => (active(s).conditions.exclusive = null),
);
corrupt(
  "I25",
  () => challenge(13),
  (s) => s.progress.rps.push({ A: "paper", B: "rock", winner: "B", round: 1 }),
);
corrupt(
  "I26",
  () => challenge(14),
  (s) => (s.stack[0]!.stepIndex = 0),
);
corrupt(
  "I27",
  () => challenge(15),
  (s) => (s.players.A.active!.conditions.poison!.id = ""),
);
corrupt("I28", main, (s) => (s.progress.endTurn = true));
corrupt(
  "I29",
  () => challenge(17),
  (s) => (s.players.A.discard = []),
);
corrupt(
  "I30",
  () => challenge(18),
  (s) => (s.staging = []),
);
corrupt(
  "I31",
  () => challenge(19),
  (s) => (active(s).damageCounters = 30),
);
corrupt("I32", main, (s) => (s.progress.activeSince.A = -1));
const transients: [string, () => S, (s: S) => void][] = [
  ["vacant", () => challenge(1), (s) => (s.pendingPrizes = [])],
  ["lethal", lethal, (s) => (s.stack = [])],
  ["empty prizes", reset, (s) => delete s.progress.reset],
  ["staging", paid, (s) => (s.stack = [])],
  ["capacity", overflow, (s) => (s.pendingOverflows = [])],
  ["pending target", () => challenge(7), (s) => (s.triggers = [])],
  [
    "sealed",
    () => step(challenge(13), "A", { kind: "rps", sign: "paper" }),
    (s) => (s.progress.task = null),
  ],
  [
    "second attack",
    () => answer(answer(challenge(1), { kind: "prize", slot: 0 }), { kind: "promote", bench: 0 }),
    (s) => delete s.progress.strike,
  ],
  ["incomplete roll", () => pick(challenge(2), 1), (s) => (s.progress.task = null)],
  ["survival", () => challenge(4), (s) => (s.progress.task = null)],
  ["trainer check", () => challenge(5), (s) => (s.progress.task = null)],
  ["batch", () => challenge(7), (s) => (s.progress.task = null)],
  ["before damage", () => pick(challenge(8)), (s) => (s.progress.task = null)],
  ["burn", () => challenge(10), (s) => (s.progress.task = null)],
  ["cleanup", () => challenge(15), (s) => (s.stack = [])],
  ["delayed", () => challenge(17), (s) => (s.progress.task = null)],
  ["H", () => challenge(18), (s) => (s.progress.task = null)],
  [
    "end",
    () => {
      const s = challenge(16);
      return answer(s, {
        kind: "select_cards",
        cards: currentPrompt(s).options.slice(0, 3).map(String),
      });
    },
    (s) => (s.progress.task = null),
  ],
];
for (const [name, build, drop] of transients)
  it("transient " + name, () => {
    const s = build();
    expect(checkInvariants(s, DEFAULT_RULE_SCRIPTS)).toEqual([]);
    expect(actions(s)).toEqual([]);
    const broken = clone(s);
    drop(broken);
    expect(checkInvariants(broken, DEFAULT_RULE_SCRIPTS).some((e) => e.code !== "I10")).toBe(true);
    const opened = clone(s);
    opened.window = "M";
    opened.next = { type: "action", seat: s.current };
    expect(checkInvariants(opened, DEFAULT_RULE_SCRIPTS).some((e) => e.code !== "I10")).toBe(true);
  });
it("trusted state survives either load order", () => {
  const s = cold(challenge(20)),
    input = command(s, "A", { kind: "evolve", target: 0, card: ref(s, "cn:31021") });
  for (const state of [s, clone(s)]) {
    state.config.content.definitions = Object.fromEntries(
      Object.entries(state.config.content.definitions).reverse(),
    );
    const original = clone(state),
      r = advanceMatch(state, input, DEFAULT_RULE_SCRIPTS);
    expect(r.status).toBe("unresolved_ruling");
    expect(r.state).toEqual(original);
    expect(r.state.result).toBeNull();
    expect(
      advanceMatch(state, command(state, "A", { kind: "pass" }), DEFAULT_RULE_SCRIPTS).status,
    ).toBe("candidate");
  }
});
