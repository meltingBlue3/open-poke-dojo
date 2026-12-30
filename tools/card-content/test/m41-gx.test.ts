import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { readMatch } from "@open-poke-dojo/engine";
import {
  active,
  attack,
  attach,
  pass,
  prompt,
  prints,
  select,
  target,
  cycle,
  moves,
  resume,
  evolve,
} from "./batch-fixture.js";
import { answer, permutation, act, hand } from "./match.js";
import {
  historical,
  start,
  pikarom,
  gardevoir,
  hollow,
  psychic,
  lightning,
  dreepy,
  view,
  verify,
  stadium,
  tera,
  candy,
} from "./m41-fixture.js";

function charged(count: number, filler = psychic) {
  return start(
    {
      opening: [pikarom, gardevoir, lightning, lightning, lightning, hollow],
      bench: [1],
      filler,
      draws: [lightning, lightning, lightning, lightning, lightning, lightning],
    },
    { opening: ["cn:6853", dreepy], bench: [1] },
    { tape: [permutation(44 - count).reverse()] },
  );
}

function threeEnergy(s: ReturnType<typeof start>) {
  s = stadium(s, hollow);
  for (let i = 0; i < 3; i++) {
    s = attach(s, lightning);
    if (i < 2) s = cycle(s);
  }
  return s;
}

test.each([0, 1, 2, 3])(
  "M4.1 Full Blitz chooses %i lightning cards, attaches all to one host, and shuffles",
  (count) => {
    let s = attack(threeEnergy(charged(count)), "E0708");
    expect(prompt(s)).toMatchObject({
      kind: "select_cards",
      zone: "deck",
      max: 3,
      min: 0,
      allowZero: true,
    });
    expect(
      prompt(s).options.every(
        (ref) => prompt(s).candidates!.find((c) => c.searchRef === ref)?.print === lightning,
      ),
    ).toBe(true);
    const deckBefore = s.players.A.deck.slice();
    const epoch = s.players.A.deckEpoch;
    s = select(s, ...Array<string>(count).fill(lightning));
    if (count) {
      expect(prompt(s)).toMatchObject({ kind: "select_target", reason: "attach_energy" });
      s = target(s, 1);
    }
    expect(active(s).attachments).toHaveLength(3);
    expect(
      prints(
        s,
        s.players.A.bench[0]!.attachments.map((a) => a.card),
      ),
    ).toEqual(Array(count).fill(lightning));
    expect(s.players.A.deckEpoch).toBe(epoch + 1);
    expect(s.events.filter((e) => e.type === "deckShuffled" && e.seat === "A")).toHaveLength(1);
    const remaining = new Set(s.players.A.deck);
    expect(s.players.A.deck).toEqual(deckBefore.filter((id) => remaining.has(id)).reverse());
    verify(s);
  },
);

test("M4.1 opponent projection hides Full Blitz candidates, private hands and deck identities", () => {
  const a = attack(threeEnergy(charged(3, psychic)), "E0708");
  const b = attack(threeEnergy(charged(3, "cn:12656")), "E0708");
  expect(prompt(a).candidates).not.toEqual(prompt(b).candidates);
  expect(view(a, "B")).toEqual(view(b, "B"));
  for (const role of ["spectator", "public_replay"] as const) {
    const projected = readMatch(a, { role }, DEFAULT_RULE_SCRIPTS);
    expect(projected).toEqual(readMatch(b, { role }, DEFAULT_RULE_SCRIPTS));
    expect(projected).toMatchObject({
      prompt: null,
      promptMeta: null,
      viewing: null,
      players: { A: { hand: null }, B: { hand: null } },
    });
  }
  expect(view(a, "B")).toMatchObject({
    prompt: null,
    promptMeta: null,
    players: { A: { hand: null, deck: a.players.A.deck.length } },
  });
  const refs = prompt(a).options.map(String);
  for (const ref of refs) expect(JSON.stringify(view(a, "B"))).not.toContain(ref);
  const picked = select(a, lightning, lightning, lightning);
  expect(view(picked, "B").prompt).toBeNull();
  expect(view(picked, "B").promptMeta).toBeNull();
  verify(picked);
});

test("M4.1 base-only GX consumes player quota and 200 damage; a different GX cannot use its power", () => {
  let s = threeEnergy(
    start(
      {
        opening: [pikarom, "cn:3427", lightning, lightning, lightning, hollow, psychic],
        bench: [1],
        draws: [psychic, psychic, psychic, "cn:21734"],
      },
      { opening: ["cn:6853", dreepy], bench: [1] },
    ),
  );
  s = attack(s, "E0769");
  expect(s.players.A.gxUsed).toBe(true);
  expect(s.events.findLast((e) => e.type === "damage")?.trace.D6).toBe(200);
  expect(s.players.B.bench[0]!.damageCounters).toBe(0);
  s = pass(s);
  expect(moves(s)).not.toContain("E0769");
  // Give the second GX its legal cost across turns and switch to it.
  for (let i = 0; i < 3; i++) {
    s = attach(s, psychic, 1);
    if (i < 2) s = cycle(s);
  }
  s = act(s, { kind: "trainer", cards: [hand(s, "A", "cn:21734")] });
  s = target(s, 0);
  expect(moves(s)).toContain("D0418");
  expect(moves(s)).not.toContain("E2016");
  verify(s);
});

function sixEnergy(rival: Parameters<typeof start>[1], evolveBench = false, manaphy = false) {
  let s = start(
    {
      opening: [pikarom, lightning, lightning, lightning],
      draws: [lightning, lightning, lightning],
    },
    rival,
    manaphy ? { extraFixtures: (c) => historical(c, "cn:9556") } : {},
  );
  for (let i = 0; i < 6; i++) {
    s = attach(s, lightning);
    if (i === 5) break;
    s = pass(s);
    if (evolveBench && i === 1) s = evolve(s, tera, 1, candy);
    s = pass(s);
  }
  return attack(s, "E0769");
}

test("M4.3 Tag Bolt with extra lightning opens a resumable A4 bench prompt and ignores bench weakness", () => {
  let s = sixEnergy({ opening: ["cn:6853", "cn:10415"], bench: [1] });
  expect(prompt(s)).toMatchObject({
    kind: "select_target",
    reason: "damage_target",
    targetSeat: "B",
  });
  expect(s.events.some((e) => e.type === "damage")).toBe(false);
  s = target(resume(s), 0);
  const hits = s.events.filter((e) => e.type === "damage");
  expect(hits.map((e) => e.trace.D6)).toEqual([200, 170]);
  expect(hits[1]!.trace).toMatchObject({ D3: null, D4: null, input: { bench: true } });
  verify(s);
});

test.each(["manaphy", "tera"] as const)("M4.3 %s protection prevents the 170 bench hit", (mode) => {
  const rival =
    mode === "tera"
      ? { opening: ["cn:6853", dreepy, candy, tera], bench: [1] }
      : { opening: ["cn:6853", "cn:10415", "cn:9556"], bench: [1, 2] };
  let s = sixEnergy(rival, mode === "tera", mode === "manaphy");
  s = target(resume(s), 0);
  expect(s.events.filter((e) => e.type === "damage").map((e) => e.trace.D6)).toEqual([200]);
  expect(s.players.B.bench[0]!.damageCounters).toBe(0);
  expect(s.events.findLast((e) => e.type === "effectBlocked")).toMatchObject({
    seat: "B",
    target: s.players.B.bench[0]!.id,
    count: 17,
  });
  verify(s);
});

test("M4.3 an empty bench never requests a recipient even with six lightning", () => {
  const s = sixEnergy({ opening: ["cn:6853"] });
  expect(s.progress.task?.kind).not.toBe("damage_target");
  expect(s.events.filter((e) => e.type === "damage").map((e) => e.trace.D6)).toEqual([200]);
  verify(s);
});

test("M4.3 active and benched knockouts are batched before prizes", () => {
  let s = sixEnergy({ opening: [dreepy, "cn:14338", "cn:6853"], bench: [1, 2] });
  s = target(resume(s), 0);
  const events = s.events.filter((e) => e.type === "damage" || e.type === "knockout");
  expect(events.map((e) => e.type)).toEqual(["damage", "damage", "knockout", "knockout"]);
  expect(prompt(s)).toMatchObject({ kind: "prize", exact: 2 });
  s = answer(s, "A", { kind: "prize", slots: [0, 1] });
  s = answer(s, "B", { kind: "promote", bench: 0 });
  expect(s.players.A.prizes.filter((p) => !p.card)).toHaveLength(2);
  verify(s);
});

test("M4.1 full strict match: all three cards interact, TAG TEAM awards three and replay hashes agree", () => {
  const fighting = "cn:12656";
  let s = start(
    {
      opening: [pikarom, gardevoir, dreepy, hollow, lightning, lightning, lightning],
      bench: [1, 2],
      draws: [candy, tera, psychic, lightning, lightning, lightning],
    },
    { opening: ["cn:6859", fighting, psychic, psychic, psychic] },
    { tape: [permutation(42).reverse()] },
  );
  s = attach(stadium(s, hollow), lightning);
  s = pass(attach(pass(s), fighting));
  s = attach(evolve(s, tera, 2, candy), lightning);
  s = pass(attach(pass(s), psychic));
  s = attack(attach(s, lightning), "E0708");
  s = target(select(s, lightning, lightning), 1);
  s = pass(attach(s, psychic));
  s = pass(attach(s, psychic, 1));
  s = attack(attach(s, psychic), "E0553");
  expect(s.events.findLast((e) => e.type === "damage")?.trace).toMatchObject({ D1: 170, D6: 320 });
  expect(s.events.findLast((e) => e.type === "knockout")).toMatchObject({ seat: "A", prizes: 3 });
  expect(prompt(s, "B")).toMatchObject({ kind: "prize", exact: 3 });
  s = answer(s, "B", { kind: "prize", slots: [0, 1, 2] });
  expect(s.players.B.prizes.filter((p) => p.card === null)).toHaveLength(3);
  s = answer(s, "A", { kind: "promote", bench: 0 });
  s = attack(s, "E4117");
  expect(s.events.findLast((e) => e.type === "damage")?.trace).toMatchObject({ D1: 150, D6: 300 });
  s = answer(s, "A", { kind: "prize", slots: [0, 1] });
  expect(s.result).toMatchObject({ winner: "A", reason: "ordinary" });
  verify(s);
});
