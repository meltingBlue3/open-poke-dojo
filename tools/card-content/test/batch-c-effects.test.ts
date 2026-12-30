import { rulesPosition } from "@open-poke-dojo/rules";
import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { queryEffectiveMaxHP, readMatch, type MatchState as S } from "@open-poke-dojo/engine";
import { act, hand, permutation } from "./match.js";
import {
  active,
  actions,
  attack,
  attach,
  cycle,
  evolve,
  moves,
  outside,
  pass,
  prints,
  prompt,
  reject,
  resume,
  select,
  take,
  target,
} from "./batch-fixture.js";
import { lastDamage, stadium, start, tool } from "./batch-c-fixture.js";

test.each([
  ["cn:12875", "D1422", "E0473", 10, 120],
  ["cn:19658", "D1609", "E0221", 30, 80],
] as const)(
  "counter damage on %i uses its own live counters and the declared target",
  (id, plain, scaled, base, expected) => {
    const first = attach(
      start([id, "cn:21850", "cn:21850"], {
        B: ["cn:17534", "cn:16126", "cn:16129", "cn:19584"],
        benchB: [3],
      }),
      "cn:21850",
    );
    const two = attach(pass(attach(pass(first), "cn:16126")), "cn:21850");
    expect(lastDamage(attack(two, plain))?.D1).toBe(base);
    const resolve = (s: S, slot = 0) => {
      const hit = attack(s, scaled);
      return resume(id === "cn:19658" ? target(resume(hit), slot) : hit);
    };
    const unhurt = resolve(two);
    expect(lastDamage(unhurt)).toBeUndefined();
    expect(active(unhurt, "B").damageCounters).toBe(0);
    const hurt = attack(attach(pass(two), "cn:16129"), "D1792");
    expect(active(hurt).damageCounters).toBe(4);
    expect(lastDamage(resolve(hurt))?.D1).toBe(expected);
    if (id === "cn:19658") {
      const bench = resolve(hurt, 1);
      expect(bench.players.B.bench[0]?.damageCounters).toBe(8);
      expect(lastDamage(bench)).toMatchObject({ D3: null, D4: null, D6: 80 });
    }
  },
);

test.each(["cn:12875", "cn:19658"])(
  "Tower suppression removes Charm immediately and checks damaged bench %i before returning priority",
  (id) => {
    const initial = start(["cn:17626", "cn:16129", "cn:16129", "cn:16129", "cn:19934"], {
      B: ["cn:19584", id, "cn:21090"],
      benchB: [1],
    });
    const armed = tool(pass(attach(initial, "cn:16129")), "cn:21090", 1);
    const ready = attach(cycle(attach(pass(armed), "cn:16129")), "cn:16129");
    const hit = resume(target(attack(ready, "E0316"), 1));
    expect(hit.players.B.bench[0]!.damageCounters).toBe(10);
    expect(queryEffectiveMaxHP(rulesPosition(hit), hit.players.B.bench[0]!)).toBe(
      id === "cn:12875" ? 120 : 140,
    );
    const prize = resume(stadium(pass(hit), "cn:19934"));
    expect(prize.players.B.bench).toHaveLength(0);
    expect(prompt(prize).kind).toBe("prize");
    expect(actions(prize)).toHaveLength(0);
    const after = resume(take(prize, "A"));
    expect(prints(after, after.players.B.discard)).toEqual(
      expect.arrayContaining([id, "cn:21090"]),
    );
  },
);

test("Charm resumes after Tower leaves, then loses its bonus on evolution while staying attached", () => {
  const s = tool(
    start(["cn:13951", "cn:12791", "cn:21090", "cn:12935"], { B: ["cn:19584", "cn:19934"] }),
    "cn:21090",
  );
  const max = (s: S) => queryEffectiveMaxHP(rulesPosition(s), active(s));
  expect(max(s)).toBe(120);
  const muted = pass(stadium(pass(s), "cn:19934"));
  expect(max(muted)).toBe(70);
  const restored = stadium(muted, "cn:12935");
  expect(max(restored)).toBe(120);
  const kirlia = resume(evolve(restored, "cn:12791"));
  expect(max(kirlia)).toBe(90);
  expect(active(kirlia).attachments).toHaveLength(1);
});

const use = { kind: "use_stadium" } as const;
test("Artazon gives each player a separate choice, admits Ancient without a Rule Box, and never reveals a miss", () => {
  const s = stadium(
    start(["cn:13951", "cn:12935"], {
      tail: ["cn:12791", "cn:20703", "cn:19658"],
      tape: [permutation(45), permutation(46)],
    }),
    "cn:12935",
  );
  expect(actions(s)).toContainEqual(use);
  const q = resume(act(s, use));
  const p = prompt(q);
  expect(p.candidates?.filter((c) => p.options.includes(c.searchRef)).map((c) => c.print)).toEqual([
    "cn:19658",
  ]);
  for (const print of ["cn:12791", "cn:20703"])
    reject(q, [p.candidates!.find((c) => c.print === print)!.searchRef]);
  const placed = resume(select(q, "cn:19658"));
  expect(actions(placed)).not.toContainEqual(use);
  expect(placed.players.A.bench).toHaveLength(1);
  const rival = resume(act(pass(placed), use));
  expect(prompt(rival).options).toEqual([]);
  const after = resume(select(rival));
  expect(after.players.B.deckEpoch).toBeGreaterThan(rival.players.B.deckEpoch);
  expect(actions(after)).not.toContainEqual(use);
  expect(actions(pass(after))).toContainEqual(use);
  const full = stadium(
    start(["cn:13951", "cn:13951", "cn:13951", "cn:13951", "cn:19658", "cn:19658", "cn:12935"], {
      benchA: [1, 2, 3, 4, 5],
    }),
    "cn:12935",
  );
  expect(actions(full)).not.toContainEqual(use);
});

test("TM Evolution evolves two just-played Benched Pokémon on the second player's opening turn and only shuffles once", () => {
  const setup = pass(
    start(["cn:19584"], {
      B: [
        "cn:20703",
        "cn:13951",
        "cn:22830",
        "cn:22164",
        "cn:21850",
        ...Array<string>(9).fill("cn:16129"),
        "cn:12791",
        "cn:22831",
        "cn:12713",
      ],
      tape: [permutation(44)],
    }),
  );
  const place = (s: S, id: string) => act(s, { kind: "play", card: hand(s, "B", id) });
  const ready = tool(attach(place(place(setup, "cn:13951"), "cn:22830"), "cn:21850"), "cn:22164");
  expect(moves(ready)).toContain("T0511.2");
  const q = resume(attack(ready, "T0511.2"));
  expect(prompt(q)).toMatchObject({ zone: "bench", max: 2 });
  const first = resume(select(q, "cn:13951", "cn:22830"));
  expect(prompt(first)).toMatchObject({ zone: "deck", targetBench: 0 });
  reject(first, [prompt(first).candidates!.find((c) => c.print === "cn:12713")!.searchRef]);
  const second = resume(select(first, "cn:12791"));
  expect(prompt(second)).toMatchObject({ zone: "deck", targetBench: 1 });
  expect(second.players.B.bench.map((e) => e.layers.length)).toEqual([1, 1]);
  for (const observer of [{ role: "player", seat: "A" }, ...outside.slice(1)] as const) {
    const v = readMatch(second, observer, DEFAULT_RULE_SCRIPTS);
    expect("prompt" in v && v.prompt).toBeFalsy();
    expect(JSON.stringify(v)).not.toContain("deck-B-");
  }
  const end = resume(select(second, "cn:22831"));
  expect(
    end.players.B.bench.map((e) =>
      prints(
        end,
        e.layers.map((x) => x.card),
      ),
    ),
  ).toEqual([
    ["cn:13951", "cn:12791"],
    ["cn:22830", "cn:22831"],
  ]);
  expect(end.players.B.deckEpoch).toBe(ready.players.B.deckEpoch + 1);
  expect(prints(end, end.players.B.discard)).toEqual(["cn:22164"]);
});

test("Tower disables both the granted attack and end-of-turn disposal, even if TM was attached while suppressed", () => {
  const s = stadium(
    start(["cn:19584", "cn:19934"], {
      B: ["cn:20703", "cn:13951", "cn:22164", "cn:21850", "cn:12935"],
      benchB: [1],
    }),
    "cn:19934",
  );
  const disabled = tool(attach(pass(s), "cn:21850"), "cn:22164");
  expect(moves(disabled)).not.toContain("T0511.2");
  const next = resume(cycle(disabled));
  expect(active(next, "B").attachments).toHaveLength(2);
  expect(next.players.B.discard).toHaveLength(0);
  const restored = stadium(next, "cn:12935");
  expect(moves(restored)).toContain("T0511.2");
  const after = resume(pass(restored));
  expect(prints(after, after.players.B.discard)).toContain("cn:22164");
});

test("evolving a damaged Basic past the Charm limit awards a prize before the next main action", () => {
  const first = attach(
    start(["cn:17626", "cn:16129", "cn:16129", "cn:16129"], {
      B: ["cn:19584", "cn:13951", "cn:21090", "cn:12791"],
      benchB: [1],
    }),
    "cn:16129",
  );
  const armed = tool(pass(first), "cn:21090", 1);
  const ready = attach(cycle(attach(pass(armed), "cn:16129")), "cn:16129");
  const damaged = resume(target(attack(ready, "E0316"), 1));
  const due = resume(evolve(damaged, "cn:12791", 1));
  expect(due.players.B.bench).toHaveLength(0);
  expect(prompt(due, "A").kind).toBe("prize");
  const after = resume(take(due, "A"));
  expect(prints(after, after.players.B.discard)).toEqual(
    expect.arrayContaining(["cn:13951", "cn:12791", "cn:21090"]),
  );
});
