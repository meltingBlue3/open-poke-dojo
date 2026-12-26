import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect } from "vitest";
import {
  advanceMatch,
  createMatch,
  clone,
  handRefs,
  legalActions,
  lookup,
  readMatch,
  restoreMatch,
  replayMatch,
  energyUnits,
  remainingHP,
  top,
  type MatchState as S,
  type EffectNode,
  type Action,
  type SeatId,
  type Decision,
} from "@open-poke-dojo/engine";
import { stage3Content } from "@open-poke-dojo/test-utils/verification";
import {
  example,
  permutation,
  opening,
  step,
  command,
  currentPrompt,
  trainerAction,
} from "../src/index.js";
export const deck = (a: number[]) => [...a, ...Array<number>(60 - a.length).fill(1)];
export function config(
  a: number[],
  b = [9100],
  tape: (boolean | number[])[] = [],
  nodes: EffectNode[] = [],
) {
  const c = example();
  c.rules.granular = true;
  c.content = clone(stage3Content);
  c.decks = { A: deck(a), B: deck(b) };
  c.random = { version: "scripted-tape-v1", tape: [true, permutation(), permutation(), ...tape] };
  const item = lookup(c.content, 30016);
  if (item.category === "trainer" && nodes.length) item.effect = nodes;
  return c;
}
export const start = (
  a: number[],
  b = [9100],
  ba: number[] = [],
  bb: number[] = [],
  tape: (boolean | number[])[] = [],
  nodes: EffectNode[] = [],
) => opening(config(a, b, tape, nodes), ba, bb);
export const act = (s: S, a: Action) => step(s, s.current, a);
export const pass = (s: S) => act(s, { kind: "pass" });
export const cycle = (s: S) => pass(pass(s));
export const ref = (s: S, n: number) =>
  handRefs(s, s.current)[
    s.players[s.current].hand.findIndex((id) => s.instances[id]!.printId === n)
  ]!;
export const use = (s: S, n = 30016) => act(s, trainerAction(s, n));
export const attack = (s: S, attack: string) => act(s, { kind: "attack", attack });
export const attach = (s: S, n: number, target = 0) =>
  act(s, { kind: "attach", card: ref(s, n), target });
export const tool = (s: S, n: number) => act(s, { kind: "tool", card: ref(s, n), target: 0 });
export const stadium = (s: S, n: number) => act(s, { kind: "stadium", card: ref(s, n) });
export const evolve = (s: S, n: number, target = 0) =>
  act(s, { kind: "evolve", target, card: ref(s, n) });
export const answer = (s: S, d: Decision) => step(s, currentPrompt(s).seat, d);
export const pick = (s: S, index = 0) => answer(s, { kind: "resolve", index });
export const actions = (s: S) => legalActions(s, s.current, DEFAULT_RULE_SCRIPTS);
export const active = (s: S, a: SeatId = "A") => s.players[a].active!;
export function auto(s: S) {
  const r = advanceMatch(
    s,
    {
      commandId: "auto" + s.commitVersion,
      actorSeat: "system",
      expectedCommitVersion: s.commitVersion,
      payload: { type: "auto_continue" },
    },
    DEFAULT_RULE_SCRIPTS,
  );
  expect(r.status).toBe("candidate");
  return r.state;
}
export function cold(s: S) {
  expect(restoreMatch(clone(s), s.config, DEFAULT_RULE_SCRIPTS).status).toBe("restored");
  const r = replayMatch(s.config, s.inputs, s, DEFAULT_RULE_SCRIPTS);
  if (r.status !== "verified") throw Error(JSON.stringify(r));
  return r.state;
}
export const condition = (
  kind: "poison" | "burn" | "sleep" | "confusion",
  counters = 1,
): EffectNode => ({
  kind: "condition",
  side: "self",
  spec: { kind, counters, coinsRequired: 2, headsRequired: 2 },
});
export function challenge(n: number): S {
  switch (n) {
    case 1:
      return attack(cycle(stadium(start([31001, 31040], [209, 9100], [], [1]), 31040)), "dance");
    case 2:
      return attack(
        cycle(start([31030, 31002], [209], [1], [], [false, false, true])),
        "coin-pair",
      );
    case 3:
      return pass(use(start([209, 30016], [209], [], [], [false, true], [condition("sleep")])));
    case 4:
      return attack(pass(tool(pass(start([31030], [9100, 31004])), 31004)), "lethal");
    case 5:
      return use(attack(cycle(start([31005], [209, 881], [], [], [true])), "E4828"), 881);
    case 6:
      return use(cycle(start([209, 31006], [209, 31036])), 31006);
    case 7: {
      const s = start([31007, 9181, 30001]);
      return act(s, { kind: "attach_batch", cards: [ref(s, 9181), ref(s, 30001)], target: 0 });
    }
    case 8:
      return attack(cycle(start([31030], [9100, 209], [], [1])), "E0113");
    case 9: {
      const c = config([31009, 31010, 14772, 209], [31008, 209]);
      return step(createMatch(c, DEFAULT_RULE_SCRIPTS).state, "A", {
        kind: "order",
        choice: "first",
      });
    }
    case 10:
      return pass(use(start([9100, 30016], [31027], [], [], [true], [condition("burn", 2)])));
    case 11:
      return attack(
        use(
          cycle(
            attach(
              start(
                [31030, 30016],
                [9100],
                [],
                [],
                [false],
                [condition("confusion", 6), condition("confusion", 8)],
              ),
              1,
            ),
          ),
          30016,
        ),
        "early",
      );
    case 12: {
      const s = use(
        start(
          [31011, 30016],
          [9100],
          [],
          [],
          [true, false],
          [
            { kind: "select_target", side: "self", zone: "active" },
            { kind: "place_counter", count: 14 },
            condition("poison"),
            condition("sleep"),
          ],
        ),
      );
      return pass(
        answer(s, { kind: "select_target", target: String(currentPrompt(s).options[0]) }),
      );
    }
    case 13:
      return use(cycle(start([209, 31012])), 31012);
    case 14:
      return use(cycle(start([209, 31031], [31013])), 31031);
    case 15:
      return evolve(
        use(
          cycle(
            start(
              [31020, 31021, 30016],
              [31014],
              [],
              [],
              [],
              [condition("poison"), condition("confusion", 3)],
            ),
          ),
        ),
        31021,
      );
    case 16:
      return use(cycle(start([31024, 31015], [209], [], [], [permutation().slice(0, 42)])), 31015);
    case 17:
      return pick(attack(boomerang(), "E0083"));
    case 18:
      return answer(
        attack(
          cycle(start([31030, 1, 1, 1, 1, 1, 1, 31018, 31019], [30019, 209], [], [1], [true])),
          "lethal",
        ),
        { kind: "prize", slots: [0, 1] },
      );
    case 19: {
      let s = cycle(
        start(
          [31029, 12713, 5, 30016],
          [209],
          [],
          [],
          [],
          [{ kind: "move_hand", destination: "discard", count: "all" }],
        ),
      );
      s = use(evolve(s, 12713));
      return act(
        s,
        actions(s).find((a) => a.kind === "card_action")!,
      );
    }
    case 20:
      return cycle(start([31020, 31021], [16275]));
    default:
      throw Error("scenario");
  }
}
export function finish(n: number, s: S, restore = false) {
  const save = restore ? cold : (x: S) => x;
  switch (n) {
    case 1: {
      s = answer(s, { kind: "prize", slot: 0 });
      s = answer(save(s), { kind: "promote", bench: 0 });
      expect(currentPrompt(s).reason).toBe("second");
      s = pick(s, 1);
      expect(s.events.filter((x) => x.type === "attack")).toHaveLength(2);
      expect(s.turn).toBe(4);
      break;
    }
    case 2: {
      s = auto(save(pick(s, 1)));
      const g = s.progress.coins[0]!;
      expect(g.rounds[0]).toMatchObject({
        invalidated: true,
        flips: [{ raw: null, adopted: true }, { raw: false }],
      });
      expect(g.rounds[1]!.flips.map((x) => x.raw)).toEqual([false, true]);
      expect(s.random.cursor).toBe(6);
      break;
    }
    case 3:
      expect(s.progress.task).toMatchObject({ flips: [false] });
      s = auto(s);
      expect(active(s).conditions.exclusive?.kind).toBe("sleep");
      expect(s.random.cursor).toBe(5);
      break;
    case 4:
      expect(remainingHP(s, active(s, "B"))).toBe(10);
      s = auto(s);
      expect(active(s, "B").attachments).toHaveLength(0);
      expect(s.pendingPrizes).toEqual([]);
      break;
    case 5:
      s = auto(s);
      expect(s.progress.task).toMatchObject({ passed: true });
      s = auto(save(s));
      expect(currentPrompt(s).exact).toBe(2);
      expect(s.random.cursor).toBe(4);
      break;
    case 6: {
      const hand = s.players.B.hand;
      const count = s.players.A.hand.length;
      expect(
        JSON.stringify(readMatch(s, { role: "spectator" }, DEFAULT_RULE_SCRIPTS)),
      ).not.toContain("31036");
      s = auto(save(pick(s, 1)));
      expect(s.players.B.hand).toEqual(hand);
      expect(s.players.A.hand.length).toBe(count + 2);
      break;
    }
    case 7:
      expect(s.triggers).toHaveLength(1);
      s = auto(s);
      expect(energyUnits(s, active(s))).toHaveLength(4);
      expect(actions(s).some((a) => a.kind === "attach")).toBe(false);
      break;
    case 8:
      s = pick(s);
      expect(top(active(s, "B"))).toBe("B:1");
      s = auto(save(s));
      expect(active(s, "B").damageCounters).toBe(4);
      expect(s.players.B.bench[0]?.damageCounters).toBe(0);
      break;
    case 9: {
      const a = currentPrompt(s);
      expect(a.options).toEqual(["A-1-0", "A-1-2", "A-1-3"]);
      expect(a.benchOptions).not.toContain("A-1-0");
      s = step(s, "A", { kind: "placement", active: "A-1-0", bench: [] });
      s = step(save(s), "B", { kind: "placement", active: "B-1-0", bench: [] });
      expect(top(active(s, "B"))).toBe("B:0");
      break;
    }
    case 10:
      expect(active(s).damageCounters).toBe(2);
      s = auto(s);
      expect(active(s).conditions.burn).toBeTruthy();
      break;
    case 11:
      expect(s.progress.task).toMatchObject({ count: 8 });
      s = auto(s);
      expect(active(s).damageCounters).toBe(8);
      break;
    case 12:
      s = auto(s);
      expect(s.progress.task).toMatchObject({ step: 5 });
      s = auto(save(s));
      expect(active(s).damageCounters).toBe(0);
      break;
    case 13: {
      const view = readMatch(s, { role: "player", seat: "B" }, DEFAULT_RULE_SCRIPTS);
      s = step(s, "A", { kind: "rps", sign: "rock" });
      expect(readMatch(s, { role: "player", seat: "B" }, DEFAULT_RULE_SCRIPTS)).toEqual(view);
      s = step(save(s), "B", { kind: "rps", sign: "rock" });
      expect(s.progress.task).toMatchObject({ round: 2 });
      s = step(step(s, "B", { kind: "rps", sign: "scissors" }), "A", { kind: "rps", sign: "rock" });
      expect(s.progress.rps[1]?.winner).toBe("A");
      expect(s.random.cursor).toBe(3);
      break;
    }
    case 14: {
      const size = s.players.A.hand.length;
      s = auto(s);
      expect(s.players.A.hand.length).toBe(size + 2);
      expect(s.window).toBe("M");
      break;
    }
    case 15:
      expect(active(s).conditions.poison).toBeTruthy();
      expect(active(s).conditions.exclusive).toBeNull();
      s = answer(s, { kind: "choose_option", option: 1 });
      expect(active(s).conditions.poison).toBeNull();
      break;
    case 16:
      s = answer(s, {
        kind: "select_cards",
        cards: currentPrompt(s).options.slice(0, 3).map(String),
      });
      s = auto(save(s));
      expect(s.current).toBe("A");
      expect(s.players.A.deckEpoch).toBe(2);
      break;
    case 17: {
      const old = s.progress.delayed[0]!;
      expect(s.players.A.discard).toContain(old.card);
      s = auto(s);
      expect(active(s).attachments.at(-1)?.card).toBe(old.card);
      expect(active(s).attachments.at(-1)?.id).not.toBe(old.old);
      break;
    }
    case 18:
      expect(s.staging).toHaveLength(2);
      s = pick(s, 1);
      expect(s.pendingPrizes).toHaveLength(1);
      s = save(s);
      expect(currentPrompt(s).kind).toBe("prize");
      s = answer(s, { kind: "prize", slot: 2 });
      expect(currentPrompt(s).reason).toBe("h");
      s = pick(s, 0);
      break;
    case 19:
      expect(active(s).damageCounters).toBe(0);
      s = auto(s);
      expect(active(s).damageCounters).toBe(2);
      break;
    case 20: {
      const r = advanceMatch(
        s,
        command(s, "A", { kind: "evolve", card: ref(s, 31021), target: 0 }),
        DEFAULT_RULE_SCRIPTS,
      );
      expect(r.status).toBe("unresolved_ruling");
      expect(r.state).toEqual(s);
      expect(r.events).toEqual([]);
      break;
    }
  }
  return s;
}

export function overflow() {
  let s = start([30022, 30021, 30021, 30021, 30021], [209, 16257, 9002], [], [1]);
  for (let i = 0; i < 4; i++) s = tool(s, 30021);
  s = use(pass(s), 9002);
  return answer(s, { kind: "select_target", target: String(currentPrompt(s).options[0]) });
}
export function reset() {
  return use(
    start(
      [209, 30016],
      [209],
      [],
      [],
      [],
      [
        { kind: "behavior", id: "verify.reset_prizes" },
        { kind: "behavior", id: "verify.pause" },
        { kind: "behavior", id: "verify.restore_prizes" },
      ],
    ),
  );
}
export function lethal() {
  const s = cycle(attach(start([16275, 30001], [209, 9100], [], [1]), 30001));
  return attack(attach(s, 1), "E0030");
}
export function paid() {
  const s = use(start([209, 881]), 881);
  return answer(s, {
    kind: "select_cards",
    cards: currentPrompt(s).options.slice(0, 2).map(String),
  });
}

export function boomerang() {
  let s = start([31030, 31016, 2, 2, 9632], [31030]);
  for (const id of [31016, 2, 2]) s = cycle(attach(s, id));
  return s;
}
