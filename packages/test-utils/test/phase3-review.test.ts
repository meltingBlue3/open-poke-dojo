import { rulesPosition, DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { it, expect } from "vitest";
import {
  lookup,
  stateDigest,
  advanceMatch,
  checkInvariants,
  clone,
  readMatch,
  replayMatch,
  queryEffectiveToolLimit,
  queryEffectiveAbilities,
  energyUnits,
  top,
  type MatchState as S,
  type Decision,
  type EffectNode,
} from "@open-poke-dojo/engine";

import { validateDeck } from "@open-poke-dojo/rules";
import { stage3Content } from "@open-poke-dojo/test-utils/verification";
import { command, opening, step, currentPrompt, permutation, trainerAction } from "../src/index.js";
import {
  challenge,
  config,
  deck,
  active,
  actions,
  act,
  ref,
  pass,
  cycle,
  attach,
  tool,
  stadium,
  evolve,
  attack,
  start,
  use,
  cold,
  auto,
  answer,
  pick,
  condition,
  boomerang,
} from "./scenarios.js";

const resolve = (index: number): Decision => ({ kind: "resolve", index });
function isolated(s: S, d: Decision) {
  const copy = clone(s);
  const result = advanceMatch(s, command(s, currentPrompt(s).seat, d), DEFAULT_RULE_SCRIPTS);
  expect(result.status).toBe("unresolved_ruling");
  expect(result.state).toEqual(copy);
  expect(result.events).toEqual([]);
}
function prize(card: string) {
  const s = attack(
    cycle(
      start(
        ["cn:31030", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1", card],
        ["cn:209", "cn:9100"],
        [],
        [1],
      ),
    ),
    "lethal",
  );
  return { before: s, after: answer(s, { kind: "prize", slot: 0 }) };
}
it.each(["cn:31017", "cn:31018", "cn:31019"])(
  "does not publish private H decisions for %s",
  (id) => {
    const ordinary = prize("cn:1"),
      special = prize(id),
      waiting = cold(special.after),
      done = cold(pick(waiting));
    const owner = { role: "player", seat: "A" } as const;
    expect(readMatch(waiting, owner, DEFAULT_RULE_SCRIPTS)).toMatchObject({
      prompt: { reason: "h" },
    });
    for (const view of [
      { role: "player", seat: "B" },
      { role: "spectator" },
      { role: "public_replay" },
    ] as const) {
      expect(readMatch(waiting, view, DEFAULT_RULE_SCRIPTS)).toEqual(
        readMatch(special.before, view, DEFAULT_RULE_SCRIPTS),
      );
      expect(readMatch(done, view, DEFAULT_RULE_SCRIPTS)).toEqual(
        readMatch(ordinary.after, view, DEFAULT_RULE_SCRIPTS),
      );
    }
  },
);
it.each([true, false])("two Jets, switched damage and borrowed Guzma, granular %s", (granular) => {
  const c = config(["cn:31007", "cn:14368", "cn:14368", "cn:209"]);
  c.rules.granular = granular;
  const s = opening(c, [3]);
  let jets = act(s, { kind: "attach_batch", cards: ["A-2-0", "A-2-1"], target: 1 });
  if (granular) jets = auto(cold(jets));
  expect(active(jets).attachments).toHaveLength(2);
  expect(jets.events.filter((x) => x.type === "switched")).toHaveLength(1);
  const g = config(["cn:31030", "cn:9003", "cn:209"], ["cn:9100", "cn:209"]);
  g.rules.granular = granular;
  let game = pick(attack(cycle(opening(g, [2], [1])), "E1515"), 1);
  if (granular) game = auto(game);
  for (let i = 0; i < 2; i++)
    game = answer(cold(game), {
      kind: "select_target",
      target: String(currentPrompt(game).options[0]),
    });
  expect(top(active(game, "B"))).toBe("B:1");
  const o = config(["cn:31030", "cn:30022", "cn:30021", "cn:30021"], ["cn:209", "cn:16257"]);
  o.rules.granular = granular;
  let board = opening(o, [1], [1]);
  for (let i = 0; i < 2; i++)
    board = act(board, { kind: "tool", target: 1, card: ref(board, "cn:30021") });
  const overflow = cold(pick(attack(cycle(board), "E0113")));
  expect(currentPrompt(overflow).kind).toBe("overflow");
  const hit = answer(overflow, { kind: "overflow", indices: [0] });
  expect(active(hit, "B").damageCounters).toBe(4);
});
it("promotion in H can shrink tool capacity", () => {
  let s = start(["cn:31030", "cn:30022", "cn:30021", "cn:30021"], ["cn:209", "cn:16257"], [1], [1]);
  for (let i = 0; i < 2; i++) s = act(s, { kind: "tool", target: 1, card: ref(s, "cn:30021") });
  const owed = answer(attack(cycle(s), "lethal"), { kind: "prize", slot: 0 });
  const t = cold(answer(owed, { kind: "promote", bench: 0 }));
  expect(currentPrompt(t).kind).toBe("overflow");
  expect(answer(t, { kind: "overflow", indices: [0] }).current).toBe("B");
});
it("attack loans close a turn once and preserve the reason", () => {
  let s = attack(
    cycle(start(["cn:31030", "cn:31015"], ["cn:209"], [], [], [permutation().slice(0, 42)])),
    "E1515",
  );
  s = auto(pick(s, 1));
  s = auto(
    answer(s, { kind: "select_cards", cards: currentPrompt(s).options.slice(0, 3).map(String) }),
  );
  expect(cold(s).progress.endTurn).toBeUndefined();
  expect(s.progress.ending).toBe("supporter");
  expect(
    s.events.filter((x) => x.type === "window" && x.window === "Z" && x.turn === 3),
  ).toHaveLength(1);
});
it("Dream Ball offers legal direct forms only", () => {
  const s = attack(
    cycle(
      start(
        [
          "cn:31030",
          "cn:1",
          "cn:1",
          "cn:1",
          "cn:1",
          "cn:1",
          "cn:1",
          "cn:31019",
          "cn:1",
          "cn:1",
          "cn:1",
          "cn:1",
          "cn:1",
          "cn:1",
          "cn:1",
          "cn:30011",
          "cn:31010",
          "cn:30007",
        ],
        ["cn:209", "cn:209"],
        [],
        [1],
        [permutation().slice(0, 44)],
      ),
    ),
    "lethal",
  );
  const choice = pick(answer(s, { kind: "prize", slot: 0 }), 1);
  expect(currentPrompt(choice).options).toEqual(["decline", "cn:30007"]);
  expect(pick(choice, 1).players.A.bench[0]?.layers).toHaveLength(1);
});
it("nested conditions have separate checkup conclusions", () => {
  const nested: EffectNode[] = [condition("burn", 2), condition("sleep")].map((node) => ({
    kind: "sequence",
    nodes: [node],
  }));
  const s = use(start(["cn:9100", "cn:30016"], ["cn:209"], [], [], [true, true, true], nested));
  expect(active(s).conditions.burn?.id).not.toBe(active(s).conditions.exclusive?.id);
  expect(active(auto(auto(pass(s)))).conditions.exclusive).toBeNull();
});
it("setup restrictions also apply to construction and ordinary placement", () => {
  expect(validateDeck(deck(["cn:31010"]), stage3Content)).toBe(false);
  expect(actions(start(["cn:209", "cn:31010", "cn:14772"])).some((a) => a.kind === "play")).toBe(
    false,
  );
});
it("gas shuts off Iron Thorns before tool and rule box queries", () => {
  const s = evolve(
    cycle(start(["cn:31020", "cn:31021", "cn:30022"], ["cn:16257"], [2])),
    "cn:31021",
  );
  expect(queryEffectiveAbilities(rulesPosition(s), active(s, "B"))).toEqual([]);
  expect(queryEffectiveToolLimit(rulesPosition(s), s.players.A.bench[0]!)).toBe(4);
});
it("static replay rejects and reports the actual group", () => {
  const c = config(["cn:31020", "cn:31021"], ["cn:16275"]);
  c.rules.strictCombinationAdmission = true;
  expect(replayMatch(c, [], undefined, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    status: "unresolved_ruling",
    diagnostic: { sources: ["F0010", "F0364"] },
  });
});
it("unverified loans and checked pairs stop before inspecting or flipping", () => {
  for (const rival of ["cn:31006", "cn:31025"]) {
    const s = cycle(
      start(["cn:209", "cn:31006"], [rival === "cn:31025" ? rival : "cn:209", "cn:31006"]),
    );
    if (rival === "cn:31006") isolated(use(s, "cn:31006"), resolve(1));
    else
      expect(
        advanceMatch(s, command(s, "A", trainerAction(s, "cn:31006")), DEFAULT_RULE_SCRIPTS).status,
      ).toBe("unresolved_ruling");
  }
  const s = attack(
    cycle(start(["cn:31005", "cn:209"], ["cn:209", "cn:551", "cn:551"], [1])),
    "E4828",
  );
  expect(
    advanceMatch(s, command(s, "B", trainerAction(s, "cn:551")), DEFAULT_RULE_SCRIPTS),
  ).toMatchObject({
    status: "unresolved_ruling",
    events: [],
  });
});
it("attack rerolls show provisional results and exclude trainers", () => {
  const s = attack(
    cycle(start(["cn:31030", "cn:31002"], ["cn:31030"], [1], [], [false, true])),
    "tails",
  );
  expect(readMatch(s, { role: "player", seat: "A" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    provisionalCoins: [false],
  });
  expect(readMatch(s, { role: "spectator" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    provisionalCoins: null,
  });
  expect(active(auto(pick(s, 1)), "B").damageCounters).toBe(10);
  expect(
    use(start(["cn:31002", "cn:31038"], ["cn:209"], [], [], [true, false]), "cn:31038").window,
  ).toBe("M");
});
it("designation and forced tails do not spend a premature draw", () => {
  const s = use(cycle(start(["cn:31030", "cn:31037"], ["cn:31030"], [], [], [true])), "cn:31037");
  expect(currentPrompt(s).options).toEqual(["heads", "tails", "decline"]);
  expect(attack(pick(s, 1), "tails").random.cursor).toBe(3);
  const next = attack(pick(s, 2), "E1291");
  expect(next.random.cursor).toBe(3);
  expect(attack(next, "tails").progress.coins[0]?.rounds[0]?.flips[0]).toMatchObject({
    raw: true,
    adopted: false,
  });
});
it("E0400 depends on formal Supporter use and Festival needs its own stadium", () => {
  const s = cycle(start(["cn:31030", "cn:31041"], ["cn:209", "cn:31030"], [], [1]));
  expect(attack(s, "E0400").current).toBe("B");
  expect(active(auto(pick(attack(use(s, "cn:31041"), "E0400"))), "B").damageCounters).toBe(12);
  expect(attack(cycle(stadium(start(["cn:31001", "cn:9632"]), "cn:9632")), "dance").current).toBe(
    "B",
  );
});
it("RPS protection guards only the affected entity", () => {
  const game = attack(
    cycle(start(["cn:31030", "cn:209"], ["cn:31030", "cn:31025"], [1], [1])),
    "E3562",
  );
  const won = step(step(game, "A", { kind: "rps", sign: "rock" }), "B", {
    kind: "rps",
    sign: "scissors",
  });
  expect(top(active(pick(attack(won, "E2046"))))).toBe("A:0");
  expect(attack(won, "E1975").progress.task?.kind).toBe("rps");
});
it("E0083 skips tools when selecting a physical card", () => {
  const s = tool(
    start(["cn:31030", "cn:30021", "cn:2", "cn:2", "cn:31016"], ["cn:31030"]),
    "cn:30021",
  );
  const ready = cycle(attach(cycle(attach(cycle(attach(s, "cn:2")), "cn:2")), "cn:31016"));
  expect(currentPrompt(attack(ready, "E0083")).options).toEqual([1, 2, 3]);
  expect(energyUnits(rulesPosition(boomerang()), active(boomerang()))).toHaveLength(3);
});
function corrupt(code: string, s: S, mutate: (s: S) => void) {
  const bad = clone(s);
  mutate(bad);
  bad.receipts.at(-1)!.stateDigest = stateDigest(bad);
  const errors = checkInvariants(bad, DEFAULT_RULE_SCRIPTS).map((x) => x.code);
  expect(errors).toContain(code);
  expect(errors).not.toContain("I10");
}
it("semantic checks do not rely on stateDigest", () => {
  corrupt("I04", challenge(10), (s) => (active(s).conditions.burn!.counters = -1));
  corrupt(
    "I09",
    attack(cycle(attach(start(["cn:30003"]), "cn:1")), "steel"),
    (s) => delete s.modifiers[0]!.expires,
  );
  corrupt("I15", challenge(3), (s) => {
    if (s.progress.task?.kind === "checkup") s.progress.task.flips[0] = true;
  });
  corrupt("I17", auto(challenge(5)), (s) => {
    if (s.progress.task?.kind === "check") s.progress.task.passed = false;
  });
  corrupt(
    "I18",
    pick(challenge(6), 1),
    (s) => (s.progress.borrowed!.parent = s.stack.at(-1)!.frameId),
  );
  corrupt("I25", challenge(13), (s) => {
    if (s.progress.task?.kind === "rps") s.progress.task.round = 2;
  });
  corrupt("I29", challenge(17), (s) => (s.progress.delayed = []));
  corrupt("I32", start(["cn:31034"], ["cn:31039"]), (s) => (s.progress.activeSince.A = 2));
});

it.each([true, false])(
  "switching into a suppression conflict stops before D1, granular %s",
  (granular) => {
    const c = config(["cn:16275"], ["cn:209", "cn:31034"]);
    c.rules.granular = granular;
    const flutter = lookup(c.content, "cn:16275"),
      sample = lookup(c.content, "cn:31030");
    if (flutter.category !== "pokemon" || sample.category !== "pokemon") throw Error();
    flutter.attacks = sample.attacks;
    const s = attack(cycle(opening(c, [], [1])), "E0113");
    isolated(s, resolve(0));
  },
);
it("a child H opportunity precedes the rest of its parent batch", () => {
  const s = attack(
    cycle(
      start(
        [
          "cn:31030",
          "cn:1",
          "cn:1",
          "cn:1",
          "cn:1",
          "cn:1",
          "cn:1",
          "cn:31017",
          "cn:31019",
          "cn:31018",
        ],
        ["cn:30019", "cn:209"],
        [],
        [1],
      ),
    ),
    "lethal",
  );
  const bonus = pick(answer(s, { kind: "prize", slots: [0, 1] }), 1);
  const child = cold(answer(bonus, { kind: "prize", slot: 2 }));
  expect(currentPrompt(child).options).toEqual(["hand", "cn:31018"]);
  expect(currentPrompt(pick(child)).options).toEqual(["hand", "cn:31019"]);
});
it("a last-slot Chansey does not speculate on a bonus coin", () => {
  const c = config(
    ["cn:31030", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1", "cn:31018"],
    ["cn:209", "cn:9100"],
  );
  const rival = lookup(c.content, "cn:209");
  if (rival.category !== "pokemon") throw Error();
  rival.prizes = 6;
  const s = attack(cycle(opening(c, [], [1])), "lethal");
  isolated(answer(s, { kind: "prize", slots: [0, 1, 2, 3, 4, 5] }), resolve(1));
});
it("checkup prizes have no own-turn Jirachi opportunity", () => {
  const s = pass(
    use(
      start(
        ["cn:209", "cn:30016", "cn:9100"],
        ["cn:9100", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1", "cn:31017"],
        [2],
        [],
        [],
        [condition("poison", 6)],
      ),
    ),
  );
  const next = answer(s, { kind: "prize", slot: 0 });
  expect(currentPrompt(next).kind).toBe("promote");
  expect(next.players.B.hand).toContain("B:7");
});
it("C5 either removes every counter or isolates order-sensitive cross effects", () => {
  const s = pass(
    use(
      tool(
        start(
          ["cn:31011", "cn:30021", "cn:30016"],
          ["cn:209"],
          [],
          [],
          [false, false],
          [condition("poison", 17), condition("sleep")],
        ),
        "cn:30021",
      ),
    ),
  );
  expect(active(auto(auto(s))).damageCounters).toBe(0);
  const t = pass(
    use(
      start(
        ["cn:31011", "cn:30016"],
        ["cn:31023"],
        [],
        [],
        [false, false, false, false],
        [
          condition("sleep"),
          {
            kind: "condition",
            side: "opponent",
            spec: { kind: "sleep", coinsRequired: 2, headsRequired: 2 },
          },
        ],
      ),
    ),
  );
  const before = cold(auto(auto(t)));
  expect(
    advanceMatch(
      before,
      {
        commandId: "order",
        actorSeat: "system",
        expectedCommitVersion: before.commitVersion,
        payload: { type: "auto_continue" },
      },
      DEFAULT_RULE_SCRIPTS,
    ),
  ).toMatchObject({ status: "unresolved_ruling", state: before, events: [] });
});
it("a bench exemption does not waive the Supporter ending", () => {
  const s = use(
    cycle(
      start(["cn:209", "cn:31015", "cn:31024"], ["cn:209"], [2], [], [permutation().slice(0, 42)]),
    ),
    "cn:31015",
  );
  const ended = auto(
    answer(s, { kind: "select_cards", cards: currentPrompt(s).options.slice(0, 3).map(String) }),
  );
  expect(ended.current).toBe("B");
});
it("a rerolled branch consumes the turn quota before the next attack flip", () => {
  const c = config(["cn:31030", "cn:31002"], ["cn:9100"], [false, true, false]);
  const user = lookup(c.content, "cn:31030");
  if (user.category !== "pokemon") throw Error();
  user.attacks.find((a) => a.id === "early")!.a5Effect = [
    { kind: "random_branch", heads: [condition("poison")], tails: [] },
    { kind: "coins", count: 1 },
  ];
  const s = auto(cold(pick(attack(opening(c, [1]), "early"), 1)));
  expect(s.current).toBe("B");
  expect(s.progress.coins.map((g) => !!g.rerollPrompted)).toEqual([true, false]);
  expect(active(s).damageCounters).toBe(1);
});

it("suppressed slots neither form an unresolved pair nor ask to clear poison", () => {
  const silence = (side: "self" | "opponent"): EffectNode => ({
    kind: "modifier",
    side,
    modifier: {
      scope: "active",
      kind: "suppress_abilities",
      duration: "until_end_of_own_turn",
      value: 1,
    },
  });
  for (const [rival, side] of [
    ["cn:16275", "opponent"],
    ["cn:31014", "self"],
  ] as const) {
    const s = evolve(
      use(
        cycle(
          start(
            ["cn:31020", "cn:31021", "cn:30016"],
            [rival],
            [],
            [],
            [],
            [condition("poison"), silence(side)],
          ),
        ),
      ),
      "cn:31021",
    );
    expect(s.next.type).toBe("action");
    if (side === "self") expect(active(s).conditions.poison).not.toBeNull();
    else
      expect(queryEffectiveAbilities(rulesPosition(s), active(s)).map((a) => a.id)).toContain(
        "F0364",
      );
  }
});
it("a redirected Supporter cannot supply discarded text", () => {
  const c = config(["cn:31030", "cn:31036"]);
  lookup(c.content, "cn:31036").ruleTags = ["prism_star"];
  const before = attack(cycle(opening(c)), "E1515");
  const next = cold(pick(before, 1));
  expect(next.players.A.lostZone).toEqual(["A:1"]);
  expect(next.players.A.deck).toEqual(before.players.A.deck);
});
it("E3562 prevents damage while leaving the attacker's discard intact", () => {
  const won = step(
    step(attack(pass(boomerang()), "E3562"), "A", { kind: "rps", sign: "paper" }),
    "B",
    { kind: "rps", sign: "scissors" },
  );
  const after = pick(attack(won, "E0083"), 1);
  expect(active(after, "B").damageCounters).toBe(0);
  expect(after.players.A.discard).toContain("A:2");
});
it("Boomerang tracks A3 and cancels the old occupancy on A5 reattachment", () => {
  const c = config(["cn:31030", "cn:31016"], ["cn:9100"]);
  const d = lookup(c.content, "cn:31030");
  if (d.category !== "pokemon") throw Error();
  d.attacks.find((a) => a.id === "before")!.a5Effect = [
    { kind: "behavior", id: "verify.pause" },
    { kind: "behavior", id: "verify.attach_discard", params: { index: 0, target: 0 } },
    { kind: "behavior", id: "verify.pause" },
  ];
  const due = attack(cycle(attach(opening(c), "cn:31016")), "before");
  expect(due.progress.delayed).toHaveLength(1);
  const used = cold(auto(due));
  expect(used.progress.delayed).toHaveLength(0);
  expect(active(auto(used)).attachments).toHaveLength(1);
});
