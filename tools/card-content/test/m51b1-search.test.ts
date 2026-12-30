import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { readMatch, type MatchState, type SeatId } from "@open-poke-dojo/engine";
import {
  actions,
  attack,
  attach,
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
import { profile, release, format, start } from "./m51a-fixture.js";

const psychic = "cn:12655";
const lightning = "cn:12654";
const flower = "cn:13096";
const espurr = "cn:13094";
const zapdos = "cn:13087";
const fusion = "cn:13129";
const supporter = "cn:13124";
const lotto = "cn:13115";
const trio = "cn:13127";
const mountain = "cn:13128";
const refs = (s: MatchState, print: string) =>
  prompt(s)
    .candidates!.filter((c) => c.print === print)
    .map((c) => c.searchRef);

function assertPrivate(s: MatchState, owner: SeatId = "A") {
  const hidden = owner === "A" ? "B" : "A";
  for (const observer of [
    { role: "player", seat: hidden },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const) {
    const projection = readMatch(s, observer, DEFAULT_RULE_SCRIPTS);
    expect(projection).toMatchObject({ prompt: null, promptMeta: null, viewing: null });
    for (const ref of prompt(s, owner).options)
      expect(JSON.stringify(projection)).not.toContain(String(ref));
  }
}

const revealed = (s: MatchState) =>
  s.events.flatMap((e) => (e.type === "cardsRevealed" ? [prints(s, e.cards)] : []));
const shuffles = (s: MatchState, seat: SeatId = "A") =>
  s.events.filter((e) => e.type === "deckShuffled" && e.seat === seat).length;

function call(variant: string, picked: number) {
  const s = start([flower, psychic], {
    tail: [espurr, zapdos, supporter, supporter, variant],
    tape: [permutation(45 - picked).reverse()],
  });
  return attack(cycle(attach(s, psychic)), "E3844");
}

test("Mixed Call makes one private inspection and one atomic, disjoint Pokemon + Supporter reveal", () => {
  const a = call(lightning, 2);
  const b = call(psychic, 2);
  const p = prompt(a);
  expect(p).toMatchObject({ zone: "deck", min: 0, max: 2, filterDesc: "one_per_category" });
  expect(p.candidates?.filter((c) => p.options.includes(c.searchRef)).map((c) => c.bucket)).toEqual(
    ["pokemon", "pokemon", "supporter", "supporter"],
  );
  expect(prompt(b).candidates).not.toEqual(p.candidates);
  for (const observer of outside)
    expect(readMatch(a, observer, DEFAULT_RULE_SCRIPTS)).toEqual(
      readMatch(b, observer, DEFAULT_RULE_SCRIPTS),
    );
  assertPrivate(a);
  expect(revealed(a)).toEqual([]);
  reject(a, [refs(a, espurr)[0]!, refs(a, zapdos)[0]!]);
  reject(a, refs(a, supporter));
  reject(a, [refs(a, lightning)[0]!]);
  const done = resume(select(resume(a), espurr, supporter));
  expect(revealed(done)).toEqual([[espurr, supporter]]);
  expect(shuffles(done)).toBe(1);
  expect(prints(done, done.players.A.hand)).toEqual(expect.arrayContaining([espurr, supporter]));
  for (const observer of outside) {
    const projection = readMatch(done, observer, DEFAULT_RULE_SCRIPTS);
    if (!("events" in projection)) throw Error("expected public card reveal events");
    expect(projection.events.filter((e) => e.type === "cardsRevealed")).toEqual([
      { type: "cardsRevealed", seat: "A", prints: [espurr, supporter] },
    ]);
  }
  expect(done.current).toBe("B");
});

test.each([0, 1])(
  "Mixed Call may miss hidden categories, taking %i with exactly one shuffle",
  (n) => {
    const pending = call(lightning, n);
    const done = resume(n ? select(resume(pending), supporter) : select(resume(pending)));
    expect(revealed(done)).toEqual(n ? [[supporter]] : []);
    expect(shuffles(done)).toBe(1);
  },
);

function lottoSearch(variant: string, picked: number) {
  const s = start(
    [
      espurr,
      lotto,
      ...Array<string>(12).fill(psychic),
      zapdos,
      fusion,
      supporter,
      variant,
      lightning,
      espurr,
      supporter,
      fusion,
    ],
    { tape: [permutation(46 - picked).reverse()] },
  );
  return play(s, lotto);
}

test.each([fusion, lightning, null])(
  "Energy Loto inspects just seven and permits any printed Energy (%s)",
  (pick) => {
    const a = lottoSearch(psychic, Number(pick !== null));
    const b = lottoSearch(lightning, Number(pick !== null));
    expect(prompt(a).candidates?.map((c) => c.print)).toEqual([
      zapdos,
      fusion,
      supporter,
      psychic,
      lightning,
      espurr,
      supporter,
    ]);
    expect(prompt(a).options).toEqual([
      refs(a, fusion)[0],
      refs(a, psychic)[0],
      refs(a, lightning)[0],
    ]);
    expect(refs(a, fusion)).toHaveLength(1); // a second copy sits just outside the viewed portion
    assertPrivate(a);
    for (const observer of outside)
      expect(readMatch(a, observer, DEFAULT_RULE_SCRIPTS)).toEqual(
        readMatch(b, observer, DEFAULT_RULE_SCRIPTS),
      );
    reject(a, [refs(a, zapdos)[0]!]);
    reject(a, [refs(a, fusion)[0]!, refs(a, lightning)[0]!]);
    const before = a.players.A.deck;
    const selected = pick
      ? before[[zapdos, fusion, supporter, psychic, lightning].indexOf(pick)]
      : undefined;
    const done = resume(pick ? select(resume(a), pick) : select(resume(a)));
    expect(done.players.A.deck).toEqual(before.filter((id) => id !== selected).reverse());
    expect(revealed(done)).toEqual(pick ? [[pick]] : []);
    expect(shuffles(done)).toBe(1);
  },
);

test("Chili, Cilan & Cress search only Fusion Strike Pokemon, not non-Fusion Pokemon or Fusion Energy", () => {
  const source = start([espurr, trio], {
    tail: [flower, "cn:13097", "cn:13098", "cn:13093", zapdos, fusion],
    tape: [permutation(42).reverse()],
  });
  const pending = play(cycle(source), trio);
  const p = prompt(pending);
  expect(p).toMatchObject({ min: 0, max: 3, zone: "deck" });
  expect(p.candidates?.filter((c) => p.options.includes(c.searchRef)).map((c) => c.print)).toEqual([
    flower,
    "cn:13097",
    "cn:13098",
    "cn:13093",
  ]);
  assertPrivate(pending);
  reject(pending, [refs(pending, zapdos)[0]!]);
  reject(pending, [refs(pending, fusion)[0]!]);
  reject(pending, p.options.map(String));
  const done = resume(select(resume(pending), flower, "cn:13097", "cn:13098"));
  expect(revealed(done)).toEqual([[flower, "cn:13097", "cn:13098"]]);
  expect(shuffles(done)).toBe(1);
  expect(done.players.A.supporterUsed).toBe(true);
});

function mountainStart(full = false) {
  const content = structuredClone(profile.content);
  // Independently verified historical Dragon basic and evolution are injected only
  // for this predicate-boundary test; production membership is unchanged.
  for (const print of ["cn:17534", "cn:17535"]) {
    const historical = Object.values(release.profiles).find(
      (p) => p.content.prints[print],
    )!.content;
    const face = historical.prints[print]!;
    content.prints[print] = { ...face, formats: [format] };
    content.definitions[face.gameplayId] = structuredClone(
      historical.definitions[face.gameplayId]!,
    );
  }
  const open = starter({ ...profile, content }, espurr, psychic);
  const s = open(
    [
      espurr,
      mountain,
      ...(full ? ["cn:13091", "cn:13090", "cn:13103", "cn:13105", "cn:13106"] : []),
      ...Array<string>(full ? 7 : 12).fill(psychic),
      zapdos,
      "cn:17534",
      "cn:17535",
      flower,
      lightning,
    ],
    {
      ...(full ? { benchA: [2, 3, 4, 5, 6] } : {}),
      B: [espurr],
      tape: [permutation(45).reverse()],
    },
  );
  return act(s, { kind: "stadium", card: hand(s, "A", mountain) });
}

test.each([false, true])(
  "Stormy Mountains applies Lightning/Dragon Basic predicate and live bench limit (full=%s)",
  (full) => {
    const s = mountainStart(full);
    const available = actions(s).some((a) => a.kind === "use_stadium");
    expect(available).toBe(!full);
    if (full) {
      resume(s);
      return;
    }
    const pending = act(s, { kind: "use_stadium" });
    expect(prompt(pending)).toMatchObject({
      zone: "deck",
      min: 0,
      max: 1,
      filterDesc: "bench_basic",
    });
    const legal = prompt(pending)
      .candidates?.filter((c) => prompt(pending).options.includes(c.searchRef))
      .map((c) => c.print);
    expect(legal).toEqual([zapdos, "cn:17534"]);
    assertPrivate(pending);
    reject(pending, [refs(pending, "cn:17535")[0]!]);
    reject(pending, [refs(pending, flower)[0]!]);
    reject(pending, [refs(pending, lightning)[0]!]);
    const done = resume(select(resume(pending), "cn:17534"));
    expect(
      prints(
        done,
        done.players.A.bench.map((e) => e.layers.at(-1)!.card),
      ),
    ).toEqual(["cn:17534"]);
    expect(actions(done).some((a) => a.kind === "use_stadium")).toBe(false);
    expect(actions(pass(done)).some((a) => a.kind === "use_stadium")).toBe(true);
    expect(shuffles(done)).toBe(1);
  },
);
