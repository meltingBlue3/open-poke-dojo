import { expect, test } from "vitest";
import { scriptId, Energy, type CardScript, type EffectNode } from "@open-poke-dojo/engine";
import { basic, slot } from "./duel.js";
import { cardIndex, hit, host, pass, play, testGame } from "./m71-fixture.js";
import { evolve, item } from "./m710-fixture.js";

const piercing: CardScript = {
  id: "test.m713.piercing",
  onQueryDamagePierce: ({ host, user, bench }) => host === user && !bench,
};
const suppression: CardScript = {
  id: "test.m713.suppression",
  onQuerySuppression: ({ slot }) => scriptId(slot.script) === piercing.id,
};
const guard: CardScript = {
  id: "test.m713.guard",
  onQueryDamage: ({ step, seat, s, defender }) =>
    step === "D5" && s.players[seat].bench.includes(defender) ? { prevent: true } : undefined,
};

test.each([false, true])(
  "dynamic penetration follows effective Ability suppression (%s)",
  (suppressed) => {
    const user = basic("piercing user", {
      abilities: [slot(piercing.id)],
      attacks: [{ id: "hit", name: "Hit", cost: [], damage: 50 }],
    });
    const ward = basic("ward", {
      protections: { preventAttackDamage: true },
      abilities: suppressed ? [slot(suppression.id)] : [],
    });
    const g = testGame([user], [hit("hit")], {
      B: [ward],
      scripts: [piercing, suppression],
    });
    expect(g.s.players.B.active!.damageCounters).toBe(suppressed ? 0 : 5);
  },
);

test("a hidden passive hand script does not provide continuous penetration", () => {
  const hidden: CardScript = {
    id: "test.m713.hidden",
    passiveZones: ["hand"],
    onQueryDamagePierce: () => true,
  };
  const ward = basic("protected rival", { protections: { preventAttackDamage: true } });
  const hiddenCard = basic("hidden source", { script: hidden.id });
  const g = testGame([basic("user"), hiddenCard], [hit("hit")], {
    B: [ward],
    scripts: [hidden],
  });
  expect(g.s.players.B.active!.damageCounters).toBe(0);
});

test.each([false, true])(
  "selected bench Tera and bench damage prevention yield only to explicit penetration (%s)",
  (pierces) => {
    const user = basic("multi target", {
      attacks: [
        {
          id: "hit",
          name: "Hit",
          cost: [],
          damage: 50,
          targets: { zone: "any_opponent", count: 2 },
          ...(pierces ? { ignore: { defenderEffects: true } } : {}),
        },
      ],
    });
    const active = basic("guard aura", { abilities: [slot(guard.id)] });
    const tera = basic("tera", { ruleTags: ["tera"] });
    const covered = basic("covered bench");
    const g = testGame([user], [hit("hit"), host(1), host(1)], {
      B: [active, tera, covered],
      bench: { B: [1, 2] },
      scripts: [guard],
    });
    expect(g.s.players.B.active!.damageCounters).toBe(0);
    expect(g.s.players.B.bench.map((e) => e.damageCounters)).toEqual(pierces ? [5, 5] : [0, 0]);
  },
);

const shield: EffectNode = {
  kind: "modifier",
  side: "self",
  modifier: {
    kind: "prevent_attack_damage",
    value: 1,
    scope: "entity",
    duration: "until_end_of_opponent_next_turn",
    filter: {
      attackerPredicate: {
        kind: "all",
        predicates: [
          { kind: "basic", value: true },
          { kind: "not", predicate: { kind: "attribute", value: Energy.Colorless } },
        ],
      },
    },
  },
};
const shieldUser = basic("shield user", {
  attacks: [{ id: "shield", name: "Shield", cost: [], damage: 10, a5Effect: [shield] }],
});

test.each([Energy.Colorless, Energy.Psychic, Energy.Fire])(
  "temporary defense checks attacking basic's real attribute (%s)",
  (attribute) => {
    const attacker = basic("basic user", { attribute });
    const g = testGame([shieldUser], [hit("shield"), hit("hit")], { B: [attacker] });
    expect(g.s.players.A.active!.damageCounters).toBe(attribute === Energy.Colorless ? 1 : 0);
  },
);

test("temporary defense does not block evolved non-Colorless attacker", () => {
  const base = basic("pre");
  const evolved = basic("stage1", { basic: false, stage: "stage1", evolvesFrom: base.name });
  const g = testGame([shieldUser], [pass, pass, hit("shield"), evolve(evolved), hit("hit")], {
    B: [base, evolved],
  });
  expect(g.s.players.A.active!.damageCounters).toBe(1);
});

test("opponent-only seat reduction excludes own recoil, protects later benches and expires", () => {
  const reduction = item("temporary reduction", {
    kind: "modifier",
    side: "self",
    modifier: {
      kind: "damage_in",
      scope: "seat",
      value: -30,
      duration: "until_end_of_opponent_next_turn",
      filter: { opponentAttackOnly: true },
    },
  });
  const user = basic("recoil user", {
    hp: 300,
    attacks: [{ id: "recoil", name: "Recoil", cost: [], damage: 10, recoil: { user: 40 } }],
  });
  const newcomer = basic("late bench");
  const attacker = basic("two targets", {
    hp: 300,
    attacks: [
      { id: "hit", name: "Hit", cost: [], damage: 50, targets: { zone: "any_opponent", count: 2 } },
    ],
  });
  const g = testGame(
    [user, reduction, newcomer],
    [
      play(reduction),
      { handAct: (h, game) => ({ kind: "play", card: h(cardIndex(game, newcomer)) }) },
      hit("recoil"),
      hit("hit"),
      { promptDecide: ["B", (p) => ({ kind: "select_target", target: String(p.options[0]) })] },
      { promptDecide: ["B", (p) => ({ kind: "select_target", target: String(p.options[0]) })] },
    ],
    { B: [attacker] },
  );
  expect(g.s.players.A.active!.damageCounters).toBe(6);
  expect(g.s.players.A.bench[0]!.damageCounters).toBe(2);
  expect(g.s.modifiers.some((m) => m.kind === "damage_in")).toBe(false);
});
