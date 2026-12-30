import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { readMatch, type MatchState } from "@open-poke-dojo/engine";
import {
  active,
  can,
  cycle,
  outside,
  pass,
  play,
  prints,
  prompt,
  reject,
  resume,
  select,
  starter,
} from "./batch-fixture.js";
import { act, hand, permutation } from "./match.js";
import { profile, release, start } from "./m52a-fixture.js";

const basic = "cn:5186";
const water = "cn:12";
const psychic = "cn:14";
const ball = "cn:5227";
const bucket = "cn:5229";
const scrapper = "cn:5230";
const kabu = "cn:5232";

function topOpening(trainer: string, ...top: string[]) {
  return [basic, trainer, ...Array<string>(12).fill(psychic), ...top];
}

test("Great Ball privately views only seven cards, reveals the chosen Pokemon and shuffles the rest", () => {
  let s = start(
    topOpening(ball, basic, psychic, psychic, psychic, psychic, psychic, psychic, basic),
    {
      tape: [permutation(45)],
    },
  );
  s = resume(play(s, ball));
  const p = prompt(s);
  expect(p.candidates).toHaveLength(7);
  expect(p.options).toEqual([p.candidates![0]!.searchRef]);
  reject(s, [p.candidates![1]!.searchRef]);
  for (const observer of outside)
    expect(readMatch(s, observer, DEFAULT_RULE_SCRIPTS)).toMatchObject({ prompt: null });
  s = resume(select(s, basic));
  expect(prints(s, s.players.A.hand)).toContain(basic);
  expect(s.events.filter((e) => e.type === "cardsRevealed")).toHaveLength(1);
  expect(s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(1);
});

test("Great Ball can fail to find a Pokemon, then still shuffles", () => {
  let s = start(topOpening(ball, ...Array<string>(7).fill(psychic), basic), {
    tape: [permutation(46)],
  });
  s = play(s, ball);
  expect(prompt(s)).toMatchObject({ min: 0, max: 0, options: [] });
  s = resume(select(s));
  expect(s.players.A.deck).toHaveLength(46);
  expect(s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(1);
});

test.each([0, 1, 2])("Capacious Bucket reveals exactly %i chosen basic Water Energy cards", (n) => {
  let s = start(topOpening(bucket, water, water, water, psychic), { tape: [permutation(46 - n)] });
  s = resume(play(s, bucket));
  expect(prompt(s)).toMatchObject({ min: 0, max: 2 });
  const candidates = prompt(s).candidates!;
  expect(prompt(s).options).toEqual(
    candidates.filter((c) => c.print === water).map((c) => c.searchRef),
  );
  reject(
    s,
    candidates.filter((c) => c.print === water).map((c) => c.searchRef),
  );
  reject(s, [candidates.find((c) => c.print === psychic)!.searchRef]);
  s = resume(select(s, ...Array<string>(n).fill(water)));
  expect(prints(s, s.players.A.hand).filter((id) => id === water)).toHaveLength(n);
  expect(s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(1);
});

test.each([false, true])("Kabu shuffles hand and draws eight or four with bench=%s", (hasBench) => {
  let s = start([basic, kabu, basic], {
    benchA: hasBench ? [2] : [],
    tape: [permutation(hasBench ? 51 : 52)],
  });
  expect(can(s, kabu)).toBe(false);
  s = resume(cycle(s));
  expect(can(s, kabu)).toBe(true);
  s = resume(play(s, kabu));
  expect(s.players.A.hand).toHaveLength(hasBench ? 4 : 8);
  expect(prints(s, s.players.A.discard)).toContain(kabu);
  expect(s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(1);
  expect(s.players.A.supporterUsed).toBe(true);
});

function toolStart() {
  // No tools are admitted in this batch. Bring one reviewed historical Tool into a
  // private cross-era test fixture without expanding production format membership.
  const tool = "cn:11943";
  const from = Object.values(release.profiles).find((p) => p.content.prints[tool])!.content;
  const face = from.prints[tool]!;
  const content = structuredClone(profile.content);
  content.prints[tool] = { ...face, formats: ["era-cs1.5c"] };
  content.definitions[face.gameplayId] = from.definitions[face.gameplayId]!;
  const open = starter({ ...profile, content }, basic, psychic);
  const s = open([basic, tool, scrapper], { B: [basic, tool] });
  return { s, tool };
}

function equip(s: MatchState, tool: string) {
  return act(s, { kind: "tool", target: 0, card: hand(s, s.current, tool) });
}

test.each([1, 2])("Tool Scrapper removes %i chosen Tools across both players' boards", (n) => {
  const { s: opened, tool } = toolStart();
  expect(can(opened, scrapper)).toBe(false);
  let s = pass(equip(opened, tool));
  s = pass(equip(s, tool));
  expect(can(s, scrapper)).toBe(true);
  s = resume(play(s, scrapper));
  expect(prompt(s)).toMatchObject({ zone: "field", min: 1, max: 2 });
  expect(prompt(s).candidates?.map((c) => c.print)).toEqual([tool, tool]);
  reject(s, []);
  s = resume(select(s, ...Array<string>(n).fill(tool)));
  expect(active(s).attachments).toHaveLength(0);
  expect(active(s, "B").attachments).toHaveLength(2 - n);
  expect(prints(s, s.players.A.discard)).toContain(tool);
  expect(prints(s, s.players.B.discard).includes(tool)).toBe(n === 2);
});
