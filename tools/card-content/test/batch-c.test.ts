import { rulesPosition } from "@open-poke-dojo/rules";
import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { expandDeck } from "@open-poke-dojo/cards";
import {
  energyUnits,
  lookup,
  queryEffectiveMaxHP,
  readMatch,
  type MatchState as S,
} from "@open-poke-dojo/engine";
import { materialize } from "@open-poke-dojo/rules";
import { playPair } from "../src/play.js";
import { act, hand, permutation } from "./match.js";
import {
  actions,
  active,
  attach,
  attack,
  cycle,
  evolve,
  hosts,
  invoke,
  moves,
  outside,
  pass,
  play,
  prints,
  prompt,
  resume,
  select,
  target,
} from "./batch-fixture.js";
import { auto, batch, lastDamage, stadium, start, tool } from "./batch-c-fixture.js";

test("both Standard rosters admit exactly the reviewed 58 prints and 46 gameplay identities", () => {
  const [a, b] = batch.presets;
  expect(batch.profiles.standard!.content.version).toBe("cn-standard-7.2-c");
  expect(batch.format).toBe("standard");
  expect(batch.presets.map((p) => p.id)).toEqual(["dragapult-ex", "gardevoir-ex"]);
  expect(b!.cards.map((c) => [c.printId, c.count])).toEqual([
    ["cn:13951", 3],
    ["cn:12791", 2],
    ["cn:12713", 2],
    ["cn:22830", 2],
    ["cn:22831", 1],
    ["cn:20189", 1],
    ["cn:20703", 1],
    ["cn:21482", 1],
    ["cn:20705", 2],
    ["cn:19658", 1],
    ["cn:12875", 1],
    ["cn:20639", 1],
    ["cn:21846", 4],
    ["cn:16992", 1],
    ["cn:22167", 3],
    ["cn:12103", 1],
    ["cn:20728", 1],
    ["cn:20727", 1],
    ["cn:11190", 2],
    ["cn:13610", 2],
    ["cn:20713", 3],
    ["cn:20715", 2],
    ["cn:12920", 2],
    ["cn:20721", 2],
    ["cn:22156", 1],
    ["cn:12354", 1],
    ["cn:17553", 1],
    ["cn:21090", 2],
    ["cn:22164", 1],
    ["cn:12935", 2],
    ["cn:21850", 7],
    ["cn:21851", 3],
  ]);
  const decks = { A: expandDeck(a!.cards), B: expandDeck(b!.cards) };
  expect(decks.A).toHaveLength(60);
  expect(decks.B).toHaveLength(60);
  const admitted = materialize(
    batch.profiles.standard!.content,
    batch.profiles.standard!.rules,
    decks,
    DEFAULT_RULE_SCRIPTS,
  )!;
  expect(new Set([...decks.A, ...decks.B])).toEqual(
    new Set(Object.keys(batch.profiles.standard!.content.prints)),
  );
  expect(Object.keys(admitted.content.prints)).toHaveLength(58);
  expect(Object.keys(admitted.content.definitions)).toHaveLength(46);
  expect(lookup(batch.profiles.standard!.content, "cn:19658").ruleTags).toEqual(["ancient"]);
  expect(lookup(batch.profiles.standard!.content, "cn:22164").grantedAttacks).toMatchObject([
    { name: "进化", cost: [11] },
  ]);
});
test("swaps real decks and verifies the complete action history in both directions", () => {
  const { games } = playPair(batch, 42);
  expect(games.map((g) => [g.A, g.B, g.reason, g.replay])).toEqual([
    ["dragapult-ex", "gardevoir-ex", "ordinary", "verified"],
    ["gardevoir-ex", "dragapult-ex", "ordinary", "verified"],
  ]);
}, 120_000);

test("Ralts and Kirlia attack on curve. Psychic counts Neo Upper's two units; Fairy Zone tracks the live Dragon weakness", () => {
  const opening = start(
    ["cn:13951", "cn:12791", "cn:21850", "cn:21850", "cn:21850", "cn:20189", "cn:20727"],
    {
      B: ["cn:17534", "cn:17606", "cn:629", "cn:20668"],
    },
  );
  const first = attach(opening, "cn:21850");
  expect(moves(first)).toEqual([]);
  const second = attach(pass(attach(pass(first), "cn:20668")), "cn:21850");
  expect(lastDamage(resume(attack(second, "D0880")))?.D6).toBe(30);
  const kirlia = evolve(second, "cn:12791");
  expect(moves(kirlia)).toEqual(["D0483"]);
  expect(lastDamage(resume(attack(kirlia, "D0483")))?.D6).toBe(30);
  const dragon = attach(pass(evolve(pass(kirlia), "cn:17606", 0, "cn:629")), "cn:21850");
  expect(energyUnits(rulesPosition(dragon), active(dragon, "B"))).toHaveLength(2);
  expect(lastDamage(attack(dragon, "E0515"))).toMatchObject({ D1: 100, D3: null, D6: 100 });
  const fairy = act(dragon, { kind: "play", card: hand(dragon, "A", "cn:20189") });
  expect(lastDamage(resume(attack(fairy, "E0515")))).toMatchObject({ D1: 100, D3: 200, D6: 200 });
  const removed = resume(target(play(fairy, "cn:20727"), 1));
  expect(lastDamage(resume(attack(removed, "E0515")))).toMatchObject({
    D1: 100,
    D3: null,
    D6: 100,
  });
});

test("Full Moon Rondo adds both benches, including zero, without rewriting a non-Dragon", () => {
  for (const bench of [[], [1, 2]]) {
    const s = start(["cn:20189", "cn:20703", "cn:13951", "cn:21850", "cn:21850"], {
      benchA: bench,
      B: ["cn:19584", "cn:17534", "cn:17534"],
      benchB: bench,
    });
    const ready = attach(cycle(attach(s, "cn:21850")), "cn:21850");
    const expected = 20 + bench.length * 40;
    expect(lastDamage(resume(attack(ready, "E2313")))).toMatchObject({
      D1: expected,
      D3: null,
      D6: expected,
    });
  }
});

const embraces = (s: S) => actions(s).filter((a) => a.kind === "card_action");
function embrace(s: S, target: number) {
  const move = embraces(s).find((a) => a.targets?.[0] === target)!;
  const pending = resume(act(s, move));
  expect(pending.progress.task).toMatchObject({ kind: "effect_counters", count: 2 });
  expect(pending.next.type).toBe("auto_continue");
  return resume(auto(pending));
}

test("Psychic Embrace repeatedly attaches only basic Psychic to Psychic hosts. Miracle Force clears confusion after hitting", () => {
  const s = start(
    ["cn:13951", "cn:12713", "cn:12920", "cn:11190", "cn:21850", "cn:21850", "cn:21850"],
    {
      B: ["cn:20705", "cn:21850", "cn:21851"],
      tape: [permutation(46), true],
    },
  );
  const cost = resume(play(attach(s, "cn:21850"), "cn:11190"));
  const paid = resume(select(cost, "cn:21850", "cn:21850"));
  expect(prompt(cost).zone).toBe("hand");
  expect(prompt(paid).zone).toBe("deck");
  for (const who of outside) {
    for (const state of [cost, paid]) {
      const v = readMatch(state, who, DEFAULT_RULE_SCRIPTS);
      expect("prompt" in v && v.prompt).toBeFalsy();
      expect(JSON.stringify(v)).not.toContain("deck-A-");
    }
  }
  const next = select(paid);
  expect(embraces(next)).toHaveLength(0);
  const evolved = evolve(pass(attach(pass(next), "cn:21850")), "cn:12713", 0, "cn:12920");
  const twice = embrace(embrace(evolved, 0), 0);
  expect(energyUnits(rulesPosition(twice), active(twice))).toHaveLength(3);
  expect(active(twice).damageCounters).toBe(4);
  expect(embraces(twice)).toHaveLength(0);
  const confused = attack(attach(pass(twice), "cn:21851"), "E0013");
  expect(active(confused).conditions.exclusive?.kind).toBe("confusion");
  const cleared = resume(attack(confused, "E0182"));
  expect(lastDamage(cleared)?.D6).toBe(190);
  expect(active(cleared).conditions.exclusive).toBeFalsy();
  expect(active(cleared).damageCounters).toBeGreaterThan(4);
});

test("Embrace excludes non-Psychic targets and lethal placements; a live Basic HP tool changes the boundary", () => {
  const s = start(
    [
      "cn:12875",
      "cn:12713",
      "cn:12920",
      "cn:13951",
      "cn:17534",
      "cn:11190",
      "cn:21090",
      ...Array<string>(6).fill("cn:16129"),
      "cn:16129",
      "cn:16129",
    ],
    {
      benchA: [3, 4],
      B: ["cn:17534", "cn:16129", "cn:16126"],
      tape: [permutation(45)],
    },
  );
  const b = attach(pass(s), "cn:16129");
  const evolved = evolve(pass(b), "cn:12713", 1, "cn:12920");
  const paid = select(select(play(evolved, "cn:11190"), "cn:16129", "cn:16129"));
  expect(embraces(paid).some((a) => a.targets?.[0] === 2)).toBe(false);
  expect(queryEffectiveMaxHP(rulesPosition(paid), active(paid))).toBe(70);
  const hurt = attack(attach(pass(paid), "cn:16126"), "D1792");
  const once = embrace(hurt, 0);
  expect(active(once).damageCounters).toBe(6);
  expect(embraces(once).some((a) => a.targets?.[0] === 0)).toBe(false);
  const safe = embrace(tool(once, "cn:21090"), 0);
  expect(active(safe).damageCounters).toBe(8);
  expect(prints(safe, safe.players.A.discard)).not.toContain("cn:16129");
});

test("Restart is per host, draws up to three and is not available at three cards", () => {
  const s = start(
    ["cn:20703", "cn:13951", "cn:13951", "cn:13951", "cn:13951", "cn:19658", "cn:21850"],
    { benchA: [1, 2, 3, 4, 5] },
  );
  const before = attach(s, "cn:21850");
  expect(before.players.A.hand).toHaveLength(1);
  const after = resume(invoke(before, "F0024"));
  expect(after.players.A.hand).toHaveLength(3);
  expect(after.players.A.deck.length).toBe(before.players.A.deck.length - 2);
  expect(hosts(after, "F0024")).toEqual([]);
  expect(hosts(cycle(after), "F0024")).toEqual([]);
});

test("Restart quotas belong to the host. Neither Restart nor Artazon is offered with an empty deck", () => {
  const initial = start(
    ["cn:20703", "cn:20703", "cn:13951", "cn:13951", "cn:19658", "cn:12935", "cn:21850"],
    {
      benchA: [1, 2, 3, 4],
    },
  );
  expect(hosts(initial, "F0024")).toEqual([]);
  const ready = stadium(initial, "cn:12935");
  expect(hosts(ready, "F0024")).toEqual([0, 1]);
  expect(actions(ready)).toContainEqual({ kind: "use_stadium" });
  // Exercise only the legality query with the same board and no deck remaining.
  const player = ready.players.A;
  const depleted = {
    ...ready,
    players: {
      ...ready.players,
      A: { ...player, deck: [], discard: [...player.discard, ...player.deck] },
    },
  };
  expect(hosts(depleted, "F0024")).toEqual([]);
  expect(actions(depleted)).not.toContainEqual({ kind: "use_stadium" });
  const used = attach(resume(invoke(ready, "F0024")), "cn:21850");
  expect(hosts(used, "F0024")).toEqual([1]);
  expect(resume(invoke(used, "F0024", 1)).players.A.hand).toHaveLength(3);
});
