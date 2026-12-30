import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { advanceMatch, readMatch, type MatchState } from "@open-poke-dojo/engine";
import {
  actions,
  can,
  cycle,
  evolve,
  invoke,
  outside,
  play,
  prints,
  prompt,
  reject,
  resume,
  select,
  target,
} from "./batch-fixture.js";
import { input, permutation } from "./match.js";
import { start } from "./m51a-fixture.js";

const psychic = "cn:12655",
  lightning = "cn:12654",
  fighting = "cn:12656",
  fusion = "cn:13129",
  supporter = "cn:13124",
  riolu = "cn:13103",
  espurr = "cn:13094",
  raichu = "cn:13086",
  zapdos = "cn:13087";
const swablu = "cn:13112",
  altaria = "cn:13111",
  generator = "cn:13117",
  pickaxe = "cn:13118",
  shoes = "cn:13120";
const revealed = (s: MatchState) =>
  s.events.flatMap((e) => (e.type === "cardsRevealed" ? [prints(s, e.cards)] : []));
const shuffles = (s: MatchState) =>
  s.events.filter((e) => e.type === "deckShuffled" && e.seat === "A").length;
const refs = (s: MatchState, print: string) =>
  prompt(s)
    .candidates!.filter((c) => c.print === print)
    .map((c) => c.searchRef);

function assertPrivate(s: MatchState) {
  const p = prompt(s);
  expect(readMatch(s, { role: "player", seat: "A" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    prompt: p,
  });
  for (const observer of outside) {
    const view = readMatch(s, observer, DEFAULT_RULE_SCRIPTS);
    expect(view).toMatchObject({ prompt: null, promptMeta: null, viewing: null });
    for (const c of p.candidates ?? []) expect(JSON.stringify(view)).not.toContain(c.searchRef);
  }
}
function assertRevealed(s: MatchState, print: string) {
  for (const observer of [{ role: "player", seat: "A" }, ...outside] as const) {
    const view = readMatch(s, observer, DEFAULT_RULE_SCRIPTS);
    if (!("events" in view)) throw Error("No projected events");
    expect(view.events.filter((e) => e.type === "cardsRevealed")).toContainEqual({
      type: "cardsRevealed",
      seat: "A",
      prints: [print],
    });
  }
}

function tempting(variant: string, take: boolean) {
  let s = start([swablu, altaria], {
    tail: [supporter, variant],
    tape: [permutation(45 - Number(take)).reverse()],
  });
  s = evolve(cycle(s), altaria);
  return invoke(s, "F0062");
}
test.each([true, false])(
  "G10 Altaria reshuffles remaining deck then puts the publicly selected Supporter on top (%s)",
  (take) => {
    const a = tempting(lightning, take),
      b = tempting(fighting, take);
    expect(prompt(a)).toMatchObject({
      kind: "select_cards",
      zone: "deck",
      min: 0,
      max: 1,
      filterDesc: "search_deck_top",
    });
    expect(prompt(a).options).toEqual(refs(a, supporter));
    for (const observer of outside)
      expect(readMatch(a, observer, DEFAULT_RULE_SCRIPTS)).toEqual(
        readMatch(b, observer, DEFAULT_RULE_SCRIPTS),
      );
    assertPrivate(a);
    reject(a, refs(a, lightning));
    const before = a.players.A.deck;
    const found = before.find((id) => a.instances[id]!.printId === supporter)!;
    const done = resume(take ? select(resume(a), supporter) : select(resume(a)));
    expect(shuffles(done)).toBe(1);
    expect(done.players.A.deck).toEqual(
      take ? [found, ...before.filter((id) => id !== found).reverse()] : before.slice().reverse(),
    );
    expect(revealed(done)).toEqual(take ? [[supporter]] : []);
    expect(done.players.A.hand).toEqual(a.players.A.hand);
    expect(actions(done).filter((x) => x.kind === "ability" && x.slot === "F0062")).toHaveLength(0);
    if (take) assertRevealed(done, supporter);
  },
);

function generatorPending(variant: string, chosen: number, eligibleBench = true) {
  const opening = [raichu, generator, zapdos, riolu, zapdos, ...Array<string>(9).fill(psychic)];
  let s = start([...opening, lightning, variant, fusion, lightning, supporter, lightning], {
    benchA: eligibleBench ? [2, 3, 4] : [3],
    tape: [permutation(46 - chosen).reverse()],
  });
  expect(can(s, generator)).toBe(true);
  s = play(s, generator);
  return s;
}

test("G14 Generator privately looks at exactly five, distributes two physical Basic Lightning Energy cards and shuffles every unselected card", () => {
  const a = generatorPending(fighting, 2),
    b = generatorPending(psychic, 2);
  const p = prompt(a);
  expect(p).toMatchObject({
    kind: "select_cards",
    zone: "deck",
    filterDesc: "attach_top_energy_shuffle",
    min: 0,
    max: 2,
  });
  expect(p.candidates?.map((c) => c.print)).toEqual([
    lightning,
    fighting,
    fusion,
    lightning,
    supporter,
  ]);
  expect(p.options).toEqual(refs(a, lightning));
  assertPrivate(a);
  for (const observer of outside)
    expect(readMatch(a, observer, DEFAULT_RULE_SCRIPTS)).toEqual(
      readMatch(b, observer, DEFAULT_RULE_SCRIPTS),
    );
  reject(a, refs(a, fusion));
  reject(a, refs(a, fighting));
  reject(a, [refs(a, lightning)[0]!, refs(a, lightning)[0]!]);
  const selected = [a.players.A.deck[0]!, a.players.A.deck[3]!];
  const planned = select(resume(a), lightning, lightning);
  expect(prompt(planned).options.map((x) => String(x).split("-").at(-1))).toEqual(["1", "3"]);
  const illegal = input(planned, "A", {
    type: "decision",
    decision: {
      kind: "select_target",
      target: String(prompt(planned).options[0]).replace(/-1$/, "-0"),
    },
  });
  expect(advanceMatch(planned, illegal, DEFAULT_RULE_SCRIPTS).status).toBe("rejected");
  const first = target(resume(planned), 0);
  expect(prompt(first).options.map((x) => String(x).split("-").at(-1))).toEqual(["1", "3"]);
  const done = resume(target(resume(first), 1));
  expect(done.players.A.bench[0]!.attachments.map((a) => a.card)).toEqual([selected[0]]);
  expect(done.players.A.bench[2]!.attachments.map((a) => a.card)).toEqual([selected[1]]);
  expect(done.players.A.bench[1]!.attachments).toEqual([]);
  expect(done.players.A.active!.attachments).toEqual([]);
  expect(done.players.A.hand).toEqual(a.players.A.hand);
  expect(done.players.A.deck).toEqual(
    a.players.A.deck.filter((id) => !selected.includes(id)).reverse(),
  );
  expect(shuffles(done)).toBe(1);
  expect(done.players.A.attached).toBe(false);
});

test.each([false, true])(
  "G14 Generator may select zero and shuffle even when no legal Lightning bench host (%s)",
  (eligible) => {
    const s = generatorPending(fighting, 0, eligible);
    if (!eligible) expect(prompt(s).options).toEqual([]);
    const done = resume(select(resume(s)));
    expect(done.players.A.deck).toEqual(s.players.A.deck.slice().reverse());
    expect(done.players.A.hand).toEqual(s.players.A.hand);
    expect(shuffles(done)).toBe(1);
  },
);

function pickaxeStart(top: string, hasBench = true) {
  return start([riolu, pickaxe, espurr, ...Array<string>(11).fill(psychic), top, lightning], {
    benchA: hasBench ? [2] : [],
  });
}
test("G15 Pickaxe publicly reveals a Basic Fighting Energy and forces selection of a Benched host", () => {
  const s = pickaxeStart(fighting);
  expect(can(s, pickaxe)).toBe(true);
  const pending = play(s, pickaxe);
  assertRevealed(pending, fighting);
  expect(prompt(pending)).toMatchObject({ kind: "select_target", reason: "attach_energy", max: 1 });
  expect(prompt(pending).options.map((x) => String(x).split("-").at(-1))).toEqual(["1"]);
  const invalid = input(pending, "A", {
    type: "decision",
    decision: {
      kind: "select_target",
      target: String(prompt(pending).options[0]).replace(/-1$/, "-0"),
    },
  });
  expect(advanceMatch(pending, invalid, DEFAULT_RULE_SCRIPTS).status).toBe("rejected");
  const done = resume(target(resume(pending), 0));
  expect(
    prints(
      done,
      done.players.A.bench[0]!.attachments.map((a) => a.card),
    ),
  ).toEqual([fighting]);
  expect(done.players.A.hand).toEqual(pending.players.A.hand);
  expect(done.players.A.deck).toEqual(s.players.A.deck.slice(1));
  expect(revealed(done)).toEqual([[fighting]]);
  expect(shuffles(done)).toBe(0);
  expect(done.players.A.attached).toBe(false);
});
test.each([lightning, fusion, supporter])(
  "G15 non-Basic Fighting card (%s) is revealed and added to hand",
  (top) => {
    const s = pickaxeStart(top);
    const done = resume(play(s, pickaxe));
    assertRevealed(done, top);
    expect(done.players.A.hand.at(-1)).toBe(s.players.A.deck[0]);
    expect(done.players.A.deck).toEqual(s.players.A.deck.slice(1));
    expect(done.players.A.bench[0]!.attachments).toHaveLength(0);
  },
);
test("G15 actual Pickaxe may not be declared with empty bench (official JP ruling)", () => {
  const s = pickaxeStart(fighting, false);
  expect(can(s, pickaxe)).toBe(false);
});

function shoesStart(top: string, next: string) {
  return start([espurr, shoes, ...Array<string>(12).fill(psychic), top, next]);
}
test.each([true, false])(
  "G16 shoes make both choices available after seeing one private card; take=%s",
  (take) => {
    const raw = shoesStart(lightning, fighting),
      raw2 = shoesStart(supporter, fighting);
    const pending = play(raw, shoes),
      alternative = play(raw2, shoes);
    const p = prompt(pending);
    expect(p).toMatchObject({
      kind: "select_cards",
      zone: "deck",
      filterDesc: "look_choose_discard_draw",
      min: 0,
      max: 1,
    });
    expect(p.candidates?.map((c) => c.print)).toEqual([lightning]);
    assertPrivate(pending);
    for (const observer of outside)
      expect(readMatch(pending, observer, DEFAULT_RULE_SCRIPTS)).toEqual(
        readMatch(alternative, observer, DEFAULT_RULE_SCRIPTS),
      );
    const done = resume(take ? select(resume(pending), lightning) : select(resume(pending)));
    const alternativeDone = resume(
      take ? select(resume(alternative), supporter) : select(resume(alternative)),
    );
    expect(revealed(done)).toEqual([]);
    expect(prints(done, done.players.A.hand.slice(-1))).toEqual([take ? lightning : fighting]);
    if (take) {
      for (const observer of outside)
        expect(readMatch(done, observer, DEFAULT_RULE_SCRIPTS)).toEqual(
          readMatch(alternativeDone, observer, DEFAULT_RULE_SCRIPTS),
        );
      expect(prints(done, done.players.A.discard)).toEqual([shoes]);
    } else {
      expect(prints(done, done.players.A.discard)).toEqual(
        expect.arrayContaining([lightning, shoes]),
      );
      for (const observer of [{ role: "player", seat: "A" }, ...outside] as const) {
        const v = readMatch(done, observer, DEFAULT_RULE_SCRIPTS);
        expect(v).toMatchObject({
          players: { A: { discard: expect.arrayContaining([lightning, shoes]) } },
        });
      }
    }
    expect(done.players.A.deck).toEqual(raw.players.A.deck.slice(take ? 1 : 2));
  },
);
