import { describe, expect, test } from "vitest";
import {
  scriptId,
  advanceMatch,
  canonical,
  restoreMatch,
  type CardDefinition,
  type CardScript,
  type EffectNode,
} from "@open-poke-dojo/engine";
import { basic, duel, identity, slot } from "./duel.js";

const lock: CardScript = {
  id: "test.m713.attack-lock",
  onQueryCanAttack: ({ seat, s, move }) =>
    seat !== s.current && move.id === "hit" ? false : undefined,
};
const suppress: CardScript = {
  id: "test.m713.suppress-attack-lock",
  onQuerySuppression: ({ slot }) => scriptId(slot.script) === lock.id,
};
const firstPersonalTurn: CardScript = {
  id: "test.m713.first-personal-turn",
  onQueryCanAttack: ({ s, zone }) =>
    zone === "attack" && s.players[s.current].personalTurns <= 1 ? false : undefined,
};
const defaultHit = { kind: "attack", attack: "hit" } as const;
const pass = { kind: "pass" } as const;

test.each([false, true])("live attack lock respects ability suppression (%s)", (suppressed) => {
  const g = duel({
    A: [basic("attacker", { abilities: suppressed ? [slot(suppress.id)] : [] })],
    B: [basic("locking defender", { abilities: [slot(lock.id)] })],
    scripts: [lock, suppress],
  });
  expect(g.actions().some((a) => a.kind === "attack" && a.attack === "hit")).toBe(suppressed);
  if (!suppressed) expect(g.rejected(defaultHit)).toBe("rejected");
  g.audit();
});

test("attack's own hook rejects first personal turn and permits later turns", () => {
  const restricted = basic("restricted attack", {
    attacks: [{ id: "hit", name: "hit", cost: [], damage: 10, script: firstPersonalTurn.id }],
  });
  const g = duel({ A: [basic("first")], B: [restricted], scripts: [firstPersonalTurn] });
  g.act(pass);
  g.settle();
  expect(g.rejected(defaultHit)).toBe("rejected");
  g.act(pass);
  g.settle();
  g.act(pass);
  g.settle();
  expect(g.actions()).toContainEqual(defaultHit);
  g.audit();
});

test("borrowed attack's own A1 hook excludes an otherwise copyable source", () => {
  const copy = basic("borrower", {
    attacks: [{ id: "copy", name: "copy", cost: [], damage: 0, copy: { from: "opponent" } }],
  });
  const rival = basic("copy source", {
    attacks: [{ id: "hit", name: "hit", cost: [], damage: 10, script: firstPersonalTurn.id }],
  });
  const g = duel({ A: [copy], B: [rival], scripts: [firstPersonalTurn] });
  expect(g.rejected({ kind: "attack", attack: "copy" })).toBe("rejected");
  g.act(pass);
  g.settle();
  g.act(pass);
  g.settle();
  expect(g.actions()).toContainEqual({ kind: "attack", attack: "copy" });
  g.act({ kind: "attack", attack: "copy" });
  g.audit();
  g.decide("A", { kind: "resolve", index: 0 });
  g.settle();
  expect(g.s.players.B.active!.damageCounters).toBe(1);
  g.audit();
});

const exception: CardScript = {
  id: "test.m713.supporter-exception",
  allowFirstTurnSupporter: ({ zone }) => zone === "hand",
};
const rivalLock: CardScript = {
  id: "test.m713.supporter-lock",
  onQueryActionLock: ({ seat, actor, action }) => seat !== actor && action === "supporter",
};
function supporter(name: string, script?: string): CardDefinition {
  return {
    ...identity(name),
    category: "trainer",
    subtype: "supporter",
    requires: "none",
    effect: [{ kind: "draw_cards", count: 1 }],
    ...(script ? { script } : {}),
  };
}
test.each([false, true])(
  "first-turn supporter is single-card exemption and obeys lock (%s)",
  (blocked) => {
    const special = supporter("permitted", exception.id);
    const normal = supporter("normal");
    const g = duel({
      A: [basic("active"), special, special, normal],
      B: [basic("rival", { abilities: blocked ? [slot(rivalLock.id)] : [] })],
      scripts: [exception, rivalLock],
    });
    const available = g.actions().filter((a) => a.kind === "trainer");
    const special1 = { kind: "trainer", cards: [g.hand(0)] } as const;
    const special2 = { kind: "trainer", cards: [g.hand(1)] } as const;
    const ordinary = { kind: "trainer", cards: [g.hand(2)] } as const;
    expect(available).toEqual(blocked ? [] : [special1, special2]);
    expect(g.rejected({ ...ordinary, cards: [...ordinary.cards] })).toBe("rejected");
    if (!blocked) {
      g.act({ ...special1, cards: [...special1.cards] });
      g.settle();
      expect(g.s.players.A.supporterUsed).toBe(true);
      expect(g.actions().filter((a) => a.kind === "trainer")).toEqual([]);
    }
    g.audit();
  },
);

const delayed: EffectNode = {
  kind: "modifier",
  side: "opponent",
  modifier: {
    kind: "attack_coin_flip",
    value: 1,
    scope: "entity",
    duration: "until_end_of_opponent_next_turn",
  },
};
const delay = basic("delay and confusion", {
  attacks: [
    {
      id: "hit",
      name: "hit",
      cost: [],
      damage: 0,
      a5Effect: [delayed, { kind: "condition", side: "opponent", spec: { kind: "confusion" } }],
    },
  ],
});
const reroll: CardScript = { id: "test.m713.reroll", mayReroll: true };
const replacement: CardScript = {
  id: "test.m713.delayed-coin-replacement",
  wouldFlipCoin: ({ purpose }) => (purpose === "attack_coin_flip" ? false : undefined),
};
function startDelay(
  tape: boolean[],
  scripts: CardScript[] = [],
  options: { reroll?: boolean; replace?: boolean; bench?: boolean; force?: boolean } = {},
) {
  const g = duel({
    A: [
      options.force
        ? basic("forced delay", {
            attacks: [
              {
                ...delay.attacks[0]!,
                a5Effect: [
                  ...delay.attacks[0]!.a5Effect!,
                  { kind: "behavior", id: "verify.force_tails" },
                ],
              },
            ],
          })
        : delay,
    ],
    B: [
      basic("recipient", { retreat: 0, abilities: options.replace ? [slot(replacement.id)] : [] }),
      basic("backup", { abilities: options.reroll ? [slot(reroll.id)] : [] }),
    ],
    bench: options.reroll || options.bench ? { B: [1] } : {},
    scripts,
    tape,
    granular: true,
  });
  g.act(defaultHit);
  g.settle();
  expect(g.s.players.B.active!.conditions.exclusive?.kind).toBe("confusion");
  expect(g.s.modifiers.some((m) => m.kind === "attack_coin_flip")).toBe(true);
  g.audit();
  return g;
}

describe("A2 delayed attack coin", () => {
  test.each([
    { tape: [false], damage: 0, recoil: 0, flips: 1 },
    { tape: [true, false], damage: 0, recoil: 3, flips: 2 },
    { tape: [true, true], damage: 1, recoil: 0, flips: 2 },
  ])("evaluates delay before confusion: $tape", ({ tape, damage, recoil, flips }) => {
    const g = startDelay(tape);
    const cursor = g.s.random.cursor;
    g.act(defaultHit);
    // Granular mixed result may pause for confusion counters.
    g.audit();
    g.settle();
    expect(g.s.random.cursor - cursor).toBe(flips);
    expect(g.s.players.A.active!.damageCounters).toBe(damage);
    expect(g.s.players.B.active!.damageCounters).toBe(recoil);
    expect(g.s.modifiers.some((m) => m.kind === "attack_coin_flip")).toBe(false);
    expect(g.s.current).toBe("A");
    g.audit();
  });

  test("ordinary reroll permits A2 group replacement and survives cold restore", () => {
    const g = startDelay([false, true, true], [reroll], { reroll: true });
    g.act(defaultHit);
    expect(g.s.window).toBe("A2");
    expect(g.s.progress.task?.kind).toBe("reroll");
    g.audit();
    const decision = { kind: "resolve" as const, index: 1 };
    const cold = restoreMatch(JSON.parse(JSON.stringify(g.s)), g.config, g.scripts);
    expect(cold.status).toBe("restored");
    if (cold.status !== "restored") throw Error("failed A2 waiting-point restore");
    const resumed = advanceMatch(
      cold.state,
      {
        actorSeat: "B",
        commandId: "d" + g.s.commitVersion,
        expectedPromptGeneration: g.prompt("B").generation,
        payload: { type: "decision", decision },
      },
      g.scripts,
    );
    g.decide("B", decision);
    expect(resumed.status).toBe("candidate");
    if (resumed.status !== "candidate") throw Error("failed A2 waiting-point continuation");
    expect(canonical(resumed.state)).toBe(canonical(g.s));
    g.audit();
    g.settle();
    expect(g.s.players.A.active!.damageCounters).toBe(1);
    expect(g.s.players.B.active!.damageCounters).toBe(0);
    g.audit();
  });

  test("forced tails overrides a raw heads result at the delayed group", () => {
    const g = startDelay([true], [], { force: true });
    const cursor = g.s.random.cursor;
    g.act(defaultHit);
    g.settle();
    expect(g.s.random.cursor - cursor).toBe(1);
    expect(g.s.progress.coins.at(-1)?.rounds[0]?.flips[0]).toMatchObject({
      raw: true,
      adopted: false,
      forced: true,
    });
    expect(g.s.players.A.active!.damageCounters).toBe(0);
    expect(g.s.players.B.active!.damageCounters).toBe(0);
    g.audit();
  });

  test("leaving Active removes the timed modifier and confusion", () => {
    const g = startDelay([], [], { bench: true });
    const cursor = g.s.random.cursor;
    g.act({ kind: "retreat", bench: 0, discard: [] });
    g.settle();
    expect(g.s.modifiers.some((m) => m.kind === "attack_coin_flip")).toBe(false);
    expect(g.s.players.B.bench[0]!.conditions.exclusive).toBeNull();
    g.act(defaultHit);
    g.settle();
    expect(g.s.random.cursor).toBe(cursor);
    g.audit();
  });

  test("evolution removes the delayed check and confusion before declaration", () => {
    const recipient = basic("recipient");
    const evolved = basic("evolved", {
      basic: false,
      stage: "stage1",
      evolvesFrom: recipient.name,
    });
    const g = duel({ A: [delay], B: [recipient, evolved], granular: true });
    g.act(pass);
    g.settle();
    g.act(pass);
    g.settle();
    g.act(defaultHit);
    g.settle();
    const cursor = g.s.random.cursor;
    g.act({ kind: "evolve", card: g.hand(0), target: 0 });
    g.settle();
    expect(g.s.modifiers.some((m) => m.kind === "attack_coin_flip")).toBe(false);
    expect(g.s.players.B.active!.conditions.exclusive).toBeNull();
    g.act(defaultHit);
    g.settle();
    expect(g.s.random.cursor).toBe(cursor);
    g.audit();
  });

  test("named coin replacement adopts tails and skips confusion", () => {
    const g = startDelay([true], [replacement], { replace: true });
    const cursor = g.s.random.cursor;
    g.act(defaultHit);
    g.settle();
    expect(g.s.random.cursor - cursor).toBe(1);
    expect(g.s.players.A.active!.damageCounters).toBe(0);
    expect(g.s.players.B.active!.damageCounters).toBe(0);
    g.audit();
  });
});
