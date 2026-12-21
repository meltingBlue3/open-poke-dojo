import { expect, it } from "vitest";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import {
  advanceMatch,
  lookup,
  readMatch,
  type MatchState as S,
  type EffectNode,
} from "@open-poke-dojo/engine";
import { currentPrompt, opening, command } from "../src/index.js";
import { active, answer, attack, cold, config, cycle, use } from "./scenarios.js";

function snipe(effect?: EffectNode[], tera = true) {
  const c = config([31030], [9100, 9100, 209]);
  const user = lookup(c.content, 31030),
    weak = lookup(c.content, 9100),
    crystal = lookup(c.content, 209);
  if (user.category !== "pokemon" || weak.category !== "pokemon" || crystal.category !== "pokemon")
    throw Error("missing forms");
  user.attacks = [
    {
      id: "aim",
      name: "选择",
      damage: 100,
      cost: [],
      damageTarget: "any_opponent",
      ...(effect ? { a5Effect: effect } : {}),
    },
  ];
  weak.weakness = { attribute: user.attribute, factor: 2 };
  weak.resistance = { attribute: user.attribute, amount: 30 };
  weak.hp = 240;
  if (tera) crystal.ruleTags = ["tera"];
  return attack(cycle(opening(c, [], [1, 2])), "aim");
}
const hit = (s: S, i: number) =>
  answer(s, { kind: "select_target", target: String(currentPrompt(s).options[i]) });
it("selects a public recipient before D1, applies D3 and D4 only to the Active and records the actual recipient in A6", () => {
  const p = cold(snipe());
  expect(p.window).toBe("A4");
  expect(currentPrompt(p)).toMatchObject({
    kind: "select_target",
    targetSeat: "B",
    reason: "damage_target",
  });
  expect(
    buildBattleViewEnvelope(p, { role: "player", seat: "A" }, "solo_mirror", () => "opaque").prompt,
  ).toEqual(currentPrompt(p));
  expect(currentPrompt(p).options).toHaveLength(3);
  expect(p.events.some((e) => e.type === "damage")).toBe(false);
  expect(advanceMatch(p, command(p, "A", { kind: "select_target", target: "B-0-0" })).status).toBe(
    "rejected",
  );
  const front = cold(hit(p, 0));
  expect(active(front, "B").damageCounters).toBe(17);
  const bench = cold(hit(p, 1));
  expect(active(bench, "B").damageCounters).toBe(0);
  expect(bench.players.B.bench[0]!.damageCounters).toBe(10);
  expect(bench.events.find((e) => e.type === "damage")).toMatchObject({
    trace: { D3: null, D4: null, D6: 100 },
  });
  expect(bench.events.find((e) => e.type === "attackDamageRecipients")).toMatchObject({
    targets: [p.players.B.bench[0]!.id],
  });
  for (const observer of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const) {
    const v = readMatch(bench, observer);
    if (!("events" in v)) throw Error("unexpected verifier");
    const env = buildBattleViewEnvelope(bench, observer, "online_matchmaking", () => "unused");
    expect(env.recentEvents).toEqual(v.events);
    expect(v.events.find((e) => e.type === "damage")).toEqual({
      type: "damage",
      seat: "B",
      target: "bench",
      bench: 0,
      D6: 100,
    });
  }
  const knockout = cold(answer(hit(snipe(undefined, false), 2), { kind: "prize", slots: [0] }));
  expect(knockout.players.B.bench).toHaveLength(1);
  expect(knockout.players.B.active).toBeTruthy();
});

it("Tera on the Bench prevents damage at D6 but can still receive A5 counters", () => {
  const p = snipe([{ kind: "allocate_damage_counters", total: 6 }]);
  const a5 = cold(hit(p, 2));
  expect(a5.window).toBe("A5");
  expect(a5.players.B.bench[1]!.damageCounters).toBe(0);
  expect(a5.attackDamaged).toEqual([]);
  expect(a5.events.some((e) => e.type === "effectBlocked" && e.count === 10)).toBe(true);
  expect(
    advanceMatch(a5, command(a5, "A", { kind: "allocate_counters", allocations: [2, 1] })).status,
  ).toBe("rejected");
  const k = cold(answer(a5, { kind: "allocate_counters", allocations: [0, 6] }));
  expect(k.events.find((e) => e.type === "attackDamageRecipients")).toMatchObject({ targets: [] });
  expect(k.players.B.bench).toHaveLength(1);
  expect(k.pendingPrizes).toHaveLength(1);
});

it("benches only matching Basic forms in the discard, limited by open places and the effect cap", () => {
  function setup(count: number) {
    const c = config(
      [31030, 9100, 9100, 9100, 209, 209, 209],
      [9100],
      [],
      [{ kind: "discard_hand" }],
    );
    c.decks.A[13] = 30016;
    const user = lookup(c.content, 31030);
    if (user.category !== "pokemon") throw Error("missing form");
    user.attacks = [
      {
        id: "return",
        name: "救援",
        damage: 0,
        cost: [],
        a5Effect: [{ kind: "bench_from_discard", name: lookup(c.content, 209).name, max: 2 }],
      },
    ];
    return attack(
      cycle(
        use(
          opening(
            c,
            Array.from({ length: count }, (_, i) => i + 1),
          ),
        ),
      ),
      "return",
    );
  }
  const mid = cold(setup(2));
  const p = currentPrompt(mid);
  expect(p).toMatchObject({ zone: "discard", min: 1, max: 2 });
  expect(p.options).toHaveLength(3);
  expect(
    advanceMatch(
      mid,
      command(mid, "A", { kind: "select_cards", cards: [p.candidates![0]!.searchRef] }),
    ).status,
  ).toBe("rejected");
  const done = cold(
    answer(mid, { kind: "select_cards", cards: p.options.map(String).slice(0, 2) }),
  );
  expect(done.players.A.bench).toHaveLength(4);
  expect(done.players.A.discard.filter((i) => done.instances[i]!.printId === 209)).toHaveLength(1);
  expect(currentPrompt(setup(4)).max).toBe(1);
  expect(setup(5).next.type).toBe("action");
});
