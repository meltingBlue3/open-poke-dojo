import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { it } from "vitest";
import { challenge, finish, cold } from "./scenarios.js";
it("M17 Consecutive_attack", () => {
  const s = challenge(1);
  cold(finish(1, cold(s), true));
});
it("M18 Coin_rounds", () => {
  const s = challenge(2);
  cold(finish(2, cold(s), true));
});
it("M19 Sleep", () => {
  const s = challenge(3);
  cold(finish(3, cold(s), true));
});
it("M20 Survival", () => {
  const s = challenge(4);
  cold(finish(4, cold(s), true));
});
it("M21 Trainer_check", () => {
  const s = challenge(5);
  cold(finish(5, cold(s), true));
});
it("M22 Borrow", () => {
  const s = challenge(6);
  cold(finish(6, cold(s), true));
});
it("M23 Harmony", () => {
  const s = challenge(7);
  cold(finish(7, cold(s), true));
});
it("M24 Switch", () => {
  const s = challenge(8);
  cold(finish(8, cold(s), true));
});
it("M25 Setup", () => {
  const s = challenge(9);
  cold(finish(9, cold(s), true));
});
it("M26 Burn", () => {
  const s = challenge(10);
  cold(finish(10, cold(s), true));
});
it("M27 Confusion", () => {
  const s = challenge(11);
  cold(finish(11, cold(s), true));
});
it("M28 Followup", () => {
  const s = challenge(12);
  cold(finish(12, cold(s), true));
});
it("M29 RPS", () => {
  const s = challenge(13);
  cold(finish(13, cold(s), true));
});
it("M30 Rewrite", () => {
  const s = challenge(14);
  cold(finish(14, cold(s), true));
});
it("M31 Poison", () => {
  const s = challenge(15);
  cold(finish(15, cold(s), true));
});
it("M32 Exemption", () => {
  const s = challenge(16);
  cold(finish(16, cold(s), true));
});
it("M33 Boomerang", () => {
  const s = challenge(17);
  cold(finish(17, cold(s), true));
});
it("M34 Prize_batch", () => {
  const s = challenge(18);
  cold(finish(18, cold(s), true));
});
it("M35 Embrace", () => {
  const s = challenge(19);
  cold(finish(19, cold(s), true));
});
it("M36 Isolation", () => {
  const s = challenge(20);
  cold(finish(20, cold(s), true));
});

import { expect } from "vitest";
import {
  advanceMatch,
  clone,
  energyUnits,
  restoreMatch,
  top,
  remainingHP,
} from "@open-poke-dojo/engine";
import { command, currentPrompt, step } from "../src/index.js";
import {
  start,
  use,
  act,
  actions,
  pass,
  cycle,
  active,
  ref,
  answer,
  pick,
  auto,
  stadium,
  overflow,
  paid,
  reset,
  lethal,
} from "./scenarios.js";
it("M01 paid search resumes with staged source", () => {
  const s = cold(paid());
  expect(s.players.A.discard).toHaveLength(2);
  expect(s.staging[0]?.card).toBe("A:1");
  expect(currentPrompt(s).zone).toBe("deck");
});
it("M02 pair shares a root", () => {
  const s = cold(
    use(start(["cn:209", "cn:551", "cn:551"], ["cn:209", "cn:209"], [], [1]), "cn:551"),
  );
  expect(s.staging.map((x) => x.frameId)).toEqual([s.stack[0]?.frameId, s.stack[0]?.frameId]);
});
it("M03 returned physical card receives new entity identity", () => {
  let s = start(
    ["cn:209", "cn:209", "cn:209", "cn:30016"],
    ["cn:209"],
    [1],
    [],
    [],
    [{ kind: "behavior", id: "verify.return_bench" }],
  );
  const old = s.players.A.bench[0]!;
  s = cold(use(s));
  s = cold(
    act(s, {
      kind: "play",
      card: "A-" + s.players.A.epoch + "-" + s.players.A.hand.indexOf(top(old)),
    }),
  );
  expect(top(s.players.A.bench[0]!)).toBe(top(old));
  expect(s.players.A.bench[0]!.id).not.toBe(old.id);
});
it("M04 candy devolution recovers physical basic", () => {
  const s = cycle(
    start(
      ["cn:30006", "cn:30008", "cn:212"],
      ["cn:209", "cn:30016"],
      [],
      [],
      [],
      [{ kind: "behavior", id: "devolve" }],
    ),
  );
  const done = cold(
    use(
      pass(
        act(
          s,
          actions(s).find((a) => a.kind === "evolve")!,
        ),
      ),
    ),
  );
  expect(active(done).formGeneration).toBe(3);
  expect(active(done).layers).toHaveLength(1);
});
it("M05 assembly survives serialization", () => {
  const s = use(
    cycle(start(["cn:209", "cn:30011", "cn:30012", "cn:30013", "cn:30014", "cn:9001"])),
    "cn:9001",
  );
  const done = cold(
    act(
      s,
      actions(s).find((a) => a.kind === "assemble")!,
    ),
  );
  expect(done.players.A.bench[0]?.layers[0]?.cards).toHaveLength(4);
});
it("M06 detached role never supplies energy", () => {
  const s = start(["cn:30020", "cn:1688", "cn:30024"]);
  const attached = cold(act(s, { kind: "role", target: 0, card: ref(s, "cn:1688") }));
  expect(energyUnits(attached, active(attached))).toEqual([[4], [4]]);
  const done = cold(use(attached, "cn:30024"));
  expect(energyUnits(done, active(done))).toEqual([]);
});
it("M07 capacity shrink waits for three tools", () => {
  const s = cold(overflow());
  expect(currentPrompt(s).exact).toBe(3);
  expect(active(answer(s, { kind: "overflow", indices: [0, 1, 2] })).attachments).toHaveLength(1);
});
it("M08 second owner alone resumes shrink", () => {
  const line = ["cn:30019", "cn:209", "cn:209", "cn:209", "cn:209", "cn:9100"],
    bench = [1, 2, 3, 4, 5];
  let s = stadium(
    start(
      [...line, "cn:18777", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1", "cn:9100"],
      [...line, "cn:9100", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1", "cn:9632"],
      bench,
      bench,
    ),
    "cn:18777",
  );
  s = pass(act(s, { kind: "play", card: ref(s, "cn:9100") }));
  s = stadium(act(s, { kind: "play", card: ref(s, "cn:9100") }), "cn:9632");
  s = cold(step(s, "A", { kind: "overflow", indices: [1] }));
  expect(s.pendingOverflows).toEqual([expect.objectContaining({ seat: "B", excess: 1 })]);
});
it("M09 personal turns survive queued turn", () => {
  const s = cold(pass(use(start(["cn:209", "cn:30023"]), "cn:30023")));
  expect(s.current).toBe("A");
  expect(s.players.A.personalTurns).toBe(2);
});
it("M10 reveal does not take swapped prize", () => {
  const s = cold(
    use(
      start(
        ["cn:209", "cn:30016"],
        ["cn:209"],
        [],
        [],
        [],
        [{ kind: "behavior", id: "verify.prize_swap", params: { i: 1, j: 0 } }],
      ),
    ),
  );
  expect(s.players.A.prizes[0]?.card).toBe("A:8");
  expect(s.players.A.prizes.every((x) => x.card)).toBe(true);
});
it("M11 zero occupied during reset is transient", () => {
  const s = cold(reset());
  expect(s.players.A.prizes.every((x) => !x.card)).toBe(true);
  expect(auto(s).players.A.prizes.every((x) => x.card)).toBe(true);
});
it("M12 first H entry remains while second waits", () => {
  const s = cold(pick(challenge(18), 1));
  expect(s.players.A.bench).toHaveLength(1);
  expect(s.staging).toHaveLength(1);
});
it("M13 lethal A4 waits for A5", () => {
  const s = cold(lethal());
  expect(remainingHP(s, active(s, "B"))).toBeLessThanOrEqual(0);
  expect(s.pendingPrizes).toHaveLength(0);
  expect(answer(s, { kind: "allocate_counters", allocations: [2] }).pendingPrizes).toHaveLength(1);
});
it("M14 lost response with stale and conflicting retries", () => {
  const s = challenge(13),
    a = command(s, "A", { kind: "rps", sign: "paper" }),
    done = cold(advanceMatch(s, a, DEFAULT_RULE_SCRIPTS).state);
  expect(advanceMatch(done, a, DEFAULT_RULE_SCRIPTS).status).toBe("idempotent_replay");
  expect(
    advanceMatch(
      done,
      {
        ...command(s, "A", { kind: "rps", sign: "rock" }),
        commandId: a.commandId,
      },
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("command_id_conflict");
  expect(advanceMatch(done, { ...a, commandId: "new" }, DEFAULT_RULE_SCRIPTS).status).toBe(
    "rejected",
  );
});
it("M15 duplicate with conserved length fails", () => {
  const s = cold(paid());
  s.players.A.hand[0] = s.staging[0]!.card;
  expect(restoreMatch(s, s.config, DEFAULT_RULE_SCRIPTS).status).toBe("invalid");
});
it("M16 altered RNG purpose or manifest fails", () => {
  const s = cold(challenge(3));
  const c = clone(s.config);
  c.content.version += "x";
  expect(restoreMatch(s, c, DEFAULT_RULE_SCRIPTS).status).toBe("invalid");
  s.random.records.at(-1)!.purpose = "burn";
  expect(restoreMatch(s, s.config, DEFAULT_RULE_SCRIPTS).status).toBe("invalid");
});
