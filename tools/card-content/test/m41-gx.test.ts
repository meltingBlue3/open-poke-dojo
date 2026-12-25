import { expect, test } from "vitest";
import {
  matchEnergy,
  queryEffectiveEnergyUnits,
  calculateDamage,
  readMatch,
} from "@open-poke-dojo/engine";
import { buildPackage } from "@open-poke-dojo/cards";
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
  evolve,
} from "./batch-fixture.js";
import { answer, permutation, act, hand } from "./match.js";
import { sha256 } from "../src/hash.js";
import {
  authored,
  profile,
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
    { opening: [6853, dreepy], bench: [1] },
    { probe: true, tape: [permutation(44 - count).reverse()] },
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
    s = select(s, ...Array<number>(count).fill(lightning));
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
  const b = attack(threeEnergy(charged(3, 12656)), "E0708");
  expect(prompt(a).candidates).not.toEqual(prompt(b).candidates);
  expect(view(a, "B")).toEqual(view(b, "B"));
  for (const role of ["spectator", "public_replay"] as const) {
    const projected = readMatch(a, { role });
    expect(projected).toEqual(readMatch(b, { role }));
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
        opening: [pikarom, 3427, lightning, lightning, lightning, hollow, psychic],
        bench: [1],
        draws: [psychic, psychic, psychic, 21734],
      },
      { opening: [6853, dreepy], bench: [1] },
      { probe: true },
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
  s = act(s, { kind: "trainer", cards: [hand(s, "A", 21734)] });
  s = target(s, 0);
  expect(moves(s)).toContain("D0418");
  expect(moves(s)).not.toContain("E2016");
  verify(s);
});

test("M4.1 GX conditional real bench damage cannot be authored with the current primitives", () => {
  const d = profile.content.definitions.Y323!;
  if (d.category !== "pokemon") throw Error("expected Pokémon");
  const move = d.attacks[1]!;
  expect(move).toMatchObject({ id: "E0769", cost: [4, 4, 4], damage: 200, powerKind: "gx" });
  expect(d).toMatchObject({ prizes: 3, hp: 240, retreat: 3, ruleTags: ["GX", "tag_team"] });
  const candidate = structuredClone(authored.body);
  const revision = candidate.revisions.find((r) => r.definition.definitionId === "Y323.v1")!;
  if (revision.definition.category !== "pokemon") throw Error("expected Pokémon");
  Object.assign(revision.definition.attacks[1]!, {
    extraEnergyEffect: { cost: [4, 4, 4], effect: [{ kind: "bench_damage", damage: 170 }] },
  });
  expect(() => buildPackage(candidate, sha256)).toThrow();
  // The existing A4 damage pipeline handles bench weak/resistance correctly, but
  // benchDamage is always on, not conditioned on extra energy; counters are not damage.
  expect(calculateDamage({ base: 170, weakness: 2, resistance: 20, bench: true }).D6).toBe(170);
  let s = threeEnergy(charged(0));
  s = cycle(attach(cycle(s), lightning));
  s = cycle(attach(s, lightning));
  s = attach(s, lightning);
  expect(matchEnergy([4, 4, 4, 4, 4, 4], queryEffectiveEnergyUnits(s, active(s)))).toHaveLength(6);
  s = attack(s, "E0769");
  expect(s.players.B.bench[0]!.damageCounters).toBe(0);
  expect(s.events.filter((e) => e.type === "damage")).toHaveLength(1);
  verify(s);
});

test("M4.1 unconditional legacy benchDamage is not a substitute for extra energy", () => {
  let s = start(
    { opening: [pikarom, hollow, lightning, lightning, lightning] },
    { opening: [6853, 10415], bench: [1] },
    {
      probe: true,
      configureProbe(content) {
        const d = content.definitions.Y323!;
        if (d.category !== "pokemon") throw Error("expected Pokémon");
        d.attacks[1]!.benchDamage = 170;
      },
    },
  );
  s = attack(threeEnergy(s), "E0769");
  expect(prompt(s)).toMatchObject({
    kind: "select_target",
    reason: "damage_target",
    targetSeat: "B",
  });
  s = target(s, 0);
  // This incorrect declaration snipes even with only the three base energy.
  expect(s.players.B.bench[0]!.damageCounters).toBe(17);
  expect(s.events.findLast((e) => e.type === "damage")?.trace).toMatchObject({
    D1: 170,
    D3: null,
    D4: null,
    D6: 170,
  });
  verify(s);
});

test("M4.1 bounded full-match probe: all three cards interact, TAG TEAM awards three and replay hashes agree", () => {
  const fighting = 12656;
  let s = start(
    {
      opening: [pikarom, gardevoir, dreepy, hollow, lightning, lightning, lightning],
      bench: [1, 2],
      draws: [candy, tera, psychic, lightning, lightning, lightning],
    },
    { opening: [6859, fighting, psychic, psychic, psychic] },
    { probe: true, tape: [permutation(42).reverse()] },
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
