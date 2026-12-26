import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, it } from "vitest";
import { advanceMatch, lookup, type MatchState as S } from "@open-poke-dojo/engine";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import { opening, currentPrompt, command } from "../src/index.js";
import {
  act,
  actions,
  answer,
  attack,
  attach,
  cold,
  config,
  cycle,
  pass,
  ref,
  stadium,
  tool,
} from "./scenarios.js";

const shuffle = (n: number) => Array.from({ length: n }, (_, i) => i);
const choose = (s: S, ...cards: string[]) => answer(s, { kind: "select_cards", cards });
const activate = { kind: "use_stadium" } as const;
function setup() {
  const c = config(
    [30006, 31003, ...Array<number>(12).fill(1), 30006, 30009, 30007],
    [9100],
    [shuffle(45), shuffle(46)],
  );
  const card = lookup(c.content, 31003);
  if (card.category !== "trainer") throw Error("trainer");
  card.requires = "deck";
  card.effect = [
    { kind: "search_deck", filter: "bench_basic", noRuleBox: true, max: 1 },
    { kind: "shuffle_deck" },
  ];
  return stadium(opening(c), 31003);
}

it("a stadium search has its own per-player allowance, excludes Rule Boxes, and shuffles on a miss", () => {
  const s = setup();
  expect(actions(s)).toContainEqual(activate);
  const pending = cold(act(s, activate));
  const q = currentPrompt(pending);
  expect(q.options).toHaveLength(1);
  expect(q.candidates?.find((c) => c.searchRef === q.options[0])?.print).toBe(30006);
  const placed = cold(choose(pending, String(q.options[0])));
  expect(placed.players.A.bench).toHaveLength(1);
  expect(actions(placed)).not.toContainEqual(activate);
  expect(placed.stadium).toEqual(s.stadium);
  const opponent = pass(placed);
  expect(actions(opponent)).toContainEqual(activate);
  const miss = cold(choose(cold(act(opponent, activate))));
  expect(miss.players.B.deckEpoch).toBe(opponent.players.B.deckEpoch + 1);
  expect(actions(miss)).not.toContainEqual(activate);
  expect(actions(pass(miss))).toContainEqual(activate);
});

function teaching() {
  const c = config(
    [9100],
    [9100, 31032, 1, 30006, 30006, 31003, 11005, ...Array<number>(7).fill(1), 30007, 30007, 212],
    [shuffle(44)],
  );
  const d = lookup(c.content, 31032);
  d.script = "tool.expire";
  d.grantedAttacks = [
    {
      id: "grow",
      name: "成长",
      cost: [11],
      damage: 0,
      a5Effect: [
        { kind: "evolve_from_deck", target: "bench", ignoreTiming: true, max: 2 },
        { kind: "shuffle_deck" },
      ],
    },
  ];
  lookup(c.content, 31003).stadiumRule = "suppress_tools";
  let s = pass(opening(c));
  for (let i = 0; i < 2; i++) s = act(s, { kind: "play", card: ref(s, 30006) });
  return tool(attach(s, 1), 31032);
}

it("effect evolution reserves distinct cards for two fresh bench targets and resumes every choice privately", () => {
  const s = teaching();
  const pending = cold(attack(s, "grow"));
  const bench = currentPrompt(pending);
  expect(bench).toMatchObject({ zone: "bench", min: 1, max: 2 });
  const [one, two] = bench.options.map(String);
  expect(
    advanceMatch(
      pending,
      command(pending, "B", { kind: "select_cards", cards: [one!, one!] }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  const first = cold(choose(pending, one!, two!));
  const q = currentPrompt(first);
  expect(q).toMatchObject({ zone: "deck", targetBench: 0, min: 0, max: 1 });
  expect(q.options).toHaveLength(2);
  const second = cold(choose(first, String(q.options[0])));
  expect(currentPrompt(second)).toMatchObject({ targetBench: 1 });
  expect(currentPrompt(second).options).toHaveLength(1);
  expect(
    advanceMatch(
      second,
      command(second, "B", { kind: "select_cards", cards: [String(q.options[1])] }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  for (const role of [
    { role: "player", seat: "A" },
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const) {
    const view = buildBattleViewEnvelope(second, role, "solo_mirror", () => "ref");
    expect(view.prompt).toEqual(
      role.role === "player" && role.seat === "B" ? currentPrompt(second) : null,
    );
    if (!view.prompt) expect(JSON.stringify(view)).not.toContain("deck-B-");
  }
  expect(second.players.B.bench.map((e) => e.layers.length)).toEqual([1, 1]);
  const after = cold(choose(second, String(currentPrompt(second).options[0])));
  expect(after.players.B.bench.map((e) => e.layers.length)).toEqual([2, 2]);
  expect(after.events.filter((e) => e.type === "evolved" && e.originZone === "deck")).toHaveLength(
    2,
  );
  expect(after.players.B.deckEpoch).toBe(s.players.B.deckEpoch + 1);
  expect(after.players.B.discard.map((id) => after.instances[id]!.printId)).toEqual([31032]);
  expect(after.current).toBe("A");
});

it("an unused tool leaves at its owner's turn end unless its text is suppressed", () => {
  const s = teaching();
  expect(pass(s).players.B.discard).toHaveLength(1);
  const muted = stadium(s, 31003);
  expect(actions(muted)).not.toContainEqual({ kind: "attack", attack: "grow" });
  const kept = cold(cycle(muted));
  expect(kept.players.B.active?.attachments).toHaveLength(2);
  const unmuted = stadium(kept, 11005);
  expect(actions(unmuted)).toContainEqual({ kind: "attack", attack: "grow" });
  expect(cold(pass(unmuted)).players.B.active?.attachments).toHaveLength(1);
});
