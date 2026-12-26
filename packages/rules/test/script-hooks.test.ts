import { expect, it } from "vitest";
import {
  calculateDamage,
  checkInvariants,
  clone,
  createMatch,
  Energy,
  type CardScript,
  type EffectNode,
} from "@open-poke-dojo/engine";
import { DEFAULT_RULE_SCRIPTS } from "../src/index.js";
import { basic, duel, identity, scenario, slot } from "./duel.js";

const attack = { kind: "attack", attack: "hit" } as const;

it("records each D1–D6 adjustment and rejects forged intermediate arithmetic at audit", () => {
  const script: CardScript = {
    id: "test.damage",
    onQueryDamage({ step, zone, user, host, s }) {
      expect(zone).toBe("attack");
      expect(user).toBe(host);
      expect(() => s.players.B.hand.pop()).toThrow(/read-only/);
      return { delta: step === "D5" ? -10 : 10 };
    },
  };
  const game = duel({
    A: [
      basic("attacker", {
        attacks: [{ id: "hit", name: "Hit", cost: [], damage: 20, script: script.id }],
      }),
    ],
    B: [
      basic("defender", {
        weakness: { attribute: Energy.Psychic, factor: 2 },
        resistance: { attribute: Energy.Psychic, amount: 20 },
      }),
    ],
    scripts: [script],
  });
  game.act(attack);
  const changed = clone(game.s);
  const hit = changed.events.find((event) => event.type === "damage")!;
  expect(hit.trace).toMatchObject({ D1: 30, D2: 40, D3: 90, D4: 80, D5: 70, D6: 80 });
  expect(calculateDamage(hit.trace.input)).toEqual(hit.trace);
  game.audit();
  hit.trace.D2 = 10;
  expect(checkInvariants(changed, game.scripts)).toContainEqual(
    expect.objectContaining({ code: "I16" }),
  );
});

it.each([false, true])(
  "applies damage prevention in the defender window unless ignored (%s)",
  (pierces) => {
    const guard: CardScript = {
      id: "test.guard",
      onQueryDamage: ({ host, defender, step }) =>
        host === defender && step === "D5" ? { prevent: true } : undefined,
    };
    const game = duel({
      A: [
        basic("attacker", {
          attacks: [
            { id: "hit", name: "Hit", damage: 20, cost: [], ignore: { defenderEffects: pierces } },
          ],
        }),
      ],
      B: [basic("defender", { abilities: [slot(guard.id)] })],
      scripts: [guard],
    });
    game.act(attack);
    expect(game.s.players.B.active?.damageCounters).toBe(pierces ? 2 : 0);
    expect(game.s.events.some((event) => event.type === "effectBlocked")).toBe(!pierces);
    game.audit();
  },
);

it.each(["entity", "group"] as const)(
  "accounts for the %s quota of generic card actions and rejects stale sources",
  (quota) => {
    const script: CardScript = {
      id: "test.draw",
      legalMainActions: (ctx) => [ctx.action()],
      effectExecute({ ops, seat, result }) {
        ops.flow.complete(result(ops.zones.draw(seat, 1)));
      },
    };
    const ability = slot(script.id, quota === "entity" ? "entity" : { group: "shared" });
    const first = basic("first", { abilities: [ability] });
    const game = duel({
      A: [first, first],
      B: [basic("other")],
      bench: { A: [1] },
      scripts: [script],
    });
    const offered = () => game.actions().filter((a) => a.kind === "card_action");
    const [firstAction, other] = offered();
    expect(offered()).toHaveLength(2);
    expect(game.rejected({ ...firstAction!, targets: [1] })).toBe("rejected");
    const before = game.s.players.A.hand.length;
    game.act(firstAction!);
    expect(game.s.players.A.hand).toHaveLength(before + 1);
    expect(game.rejected(other!)).toBe("rejected");
    expect(offered()).toHaveLength(quota === "entity" ? 1 : 0);
    if (quota === "entity") game.act(offered()[0]!);
    expect(offered()).toEqual([]);
    game.act({ kind: "pass" });
    game.act({ kind: "pass" });
    expect(offered()).toHaveLength(2);
    game.audit();
  },
);

it.each([{ max: -1 }, { max: 61 }, { max: 1.1 }, { max: true }, { max: 1, extra: 1 }, {}])(
  "rejects invalid params in an inactive nested branch %j",
  (params) => {
    const node: EffectNode = { kind: "behavior", id: "rules.discard-top-up-to", params };
    const config = scenario({
      A: [
        basic("A"),
        {
          ...identity("item"),
          category: "trainer",
          subtype: "item",
          requires: "none",
          effect: [{ kind: "optional", nodes: [node] }],
        },
      ],
      B: [basic("B")],
    });
    expect(() => createMatch(config, DEFAULT_RULE_SCRIPTS)).toThrow(/invalid script parameters/);
  },
);
