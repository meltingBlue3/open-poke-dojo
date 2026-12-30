import { rulesPosition } from "@open-poke-dojo/rules";
import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import {
  advanceMatch,
  energyUnits,
  lookup,
  matchEnergy,
  queryAttackDamageModifiers,
  readMatch,
  type MatchState,
} from "@open-poke-dojo/engine";
import {
  actions,
  active,
  attach,
  can,
  cycle,
  outside,
  play,
  prints,
  prompt,
  reject,
  resume,
  select,
  target,
} from "./batch-fixture.js";
import { act, hand, input, permutation } from "./match.js";
import { profile, start } from "./m51a-fixture.js";

const recycler = "cn:13116";
const palPad = "cn:13119";
const tablet = "cn:13121";
const elesa = "cn:13124";
const fusion = "cn:13129";
const meloetta = "cn:13093";
const oricorio = "cn:13084";
const espurr = "cn:13094";
const psychic = "cn:12655";

function rejectTarget(s: MatchState, slot: number) {
  const p = prompt(s);
  const ref = ["A", p.generation, slot].join("-");
  expect(p.options).not.toContain(ref);
  expect(
    advanceMatch(
      s,
      input(s, "A", {
        type: "decision",
        decision: { kind: "select_target", target: ref },
      }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
}

function candidate(s: MatchState, print: string) {
  const c = prompt(s).candidates!.find((entry) => entry.print === print);
  if (!c) throw Error("missing public discard or private deck print " + print);
  return c.searchRef;
}

test.each([
  [recycler, "GC-001561.v1"],
  [palPad, "GC-001861.v1"],
  [tablet, "GC-001858.v1"],
  [elesa, "GC-001860.v1"],
  [fusion, "GC-001864.v1"],
] as const)("CSVE1C2 print %s reuses exactly %s", (print, id) => {
  expect(lookup(profile.content, print).definitionId).toBe(id);
});

test("Energy Recycler and Pal Pad reject wrong printed categories and recover to deck with a shuffle", () => {
  let s = start([meloetta, espurr, recycler, palPad, elesa, tablet, psychic], {
    benchA: [1],
    tape: [permutation(45), permutation(46), permutation(47)],
  });
  expect(can(s, recycler)).toBe(false);
  expect(can(s, palPad)).toBe(false);
  s = attach(s, psychic);
  s = act(s, { kind: "retreat", bench: 0, discard: [0] });
  s = play(s, tablet);
  expect(can(s, recycler)).toBe(true);
  expect(can(s, palPad)).toBe(false);
  s = cycle(s);
  // The hidden deck can legally be searched even if no Fusion Energy is found.
  s = select(play(s, elesa));
  expect(prints(s, s.players.A.discard)).toEqual(expect.arrayContaining([tablet, psychic, elesa]));
  expect(can(s, palPad)).toBe(true);
  let pending = resume(play(s, recycler));
  expect(prompt(pending).options).toEqual([candidate(pending, psychic)]);
  expect(prompt(pending)).toMatchObject({ min: 1, max: 1 });
  reject(pending, [candidate(pending, tablet)]);
  reject(pending, [candidate(pending, elesa)]);
  s = resume(select(pending, psychic));
  expect(prints(s, s.players.A.discard)).not.toContain(psychic);
  expect(can(s, palPad)).toBe(true);
  pending = resume(play(s, palPad));
  expect(prompt(pending).options).toEqual([candidate(pending, elesa)]);
  reject(pending, [candidate(pending, tablet)]);
  s = resume(select(pending, elesa));
  expect(prints(s, s.players.A.deck)).toContain(elesa);
  expect(prints(s, s.players.A.discard)).not.toContain(elesa);
  expect(s.events.filter((e) => e.type === "deckShuffled" && e.seat === "A")).toHaveLength(3);
});

test("Power Tablets stack only for own Fusion Strike attackers and the opposing Active until turn end", () => {
  let s = start([meloetta, espurr, tablet, tablet], {
    benchA: [1],
    B: [espurr, espurr],
    benchB: [1],
  });
  s = play(play(s, tablet), tablet);
  const delta = (source = active(s), victim = active(s, "B")) =>
    queryAttackDamageModifiers(rulesPosition(s), source, victim).attacker;
  expect(delta()).toBe(60);
  expect(delta(s.players.A.bench[0]!, active(s, "B"))).toBe(0);
  expect(delta(active(s), s.players.B.bench[0]!)).toBe(0);
  expect(delta(active(s, "B"), active(s))).toBe(0);
  s = resume(cycle(s));
  expect(delta()).toBe(0);
});

test("Fusion Energy is one flexible unit and is attachable only to a Fusion Strike host", () => {
  const s = start([meloetta, oricorio, espurr, fusion], { benchA: [1, 2] });
  const ref = hand(s, "A", fusion);
  const hosts = actions(s).flatMap((a) =>
    a.kind === "attach" && a.card === ref ? [a.target] : [],
  );
  expect(hosts).toEqual([0, 1]);
  const attached = resume(attach(s, fusion));
  const units = energyUnits(rulesPosition(attached), active(attached));
  expect(units).toEqual([[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]]);
  expect(matchEnergy([5], units)).not.toBeNull();
  expect(matchEnergy([5, 11], units)).toBeNull();
});

function elesaSearch(third: string) {
  const s = start(
    [
      meloetta,
      oricorio,
      espurr,
      elesa,
      fusion,
      ...Array<string>(10).fill(psychic),
      fusion,
      fusion,
      third,
    ],
    { benchA: [1, 2], tape: [permutation(43)] },
  );
  expect(can(s, elesa)).toBe(false);
  return play(cycle(s), elesa);
}

test("Elesa searches privately and distributes no more than two Fusion Energies to different Fusion hosts", () => {
  const a = elesaSearch(fusion);
  const b = elesaSearch(psychic);
  expect(prompt(a).candidates).not.toEqual(prompt(b).candidates);
  expect(prompt(a)).toMatchObject({ kind: "select_cards", zone: "deck", min: 0, max: 2 });
  const p = prompt(a);
  expect(p.options).toHaveLength(3);
  reject(a, p.options.map(String));
  reject(a, [candidate(a, psychic)]);
  for (const observer of outside) {
    expect(readMatch(a, observer, DEFAULT_RULE_SCRIPTS)).toEqual(
      readMatch(b, observer, DEFAULT_RULE_SCRIPTS),
    );
    expect(readMatch(a, observer, DEFAULT_RULE_SCRIPTS)).toMatchObject({
      prompt: null,
      promptMeta: null,
    });
  }
  let s = resume(select(a, fusion, fusion));
  rejectTarget(s, 2);
  s = resume(target(s, 0));
  rejectTarget(s, 0);
  rejectTarget(s, 2);
  expect(prompt(s).options).toHaveLength(1);
  s = resume(target(s, 0));
  expect(
    prints(
      s,
      active(s).attachments.map((x) => x.card),
    ),
  ).toEqual([fusion]);
  expect(
    prints(
      s,
      s.players.A.bench[0]!.attachments.map((x) => x.card),
    ),
  ).toEqual([fusion]);
  expect(s.players.A.bench[1]!.attachments).toHaveLength(0);
  expect(s.players.A.attached).toBe(false);
  expect(s.events.filter((e) => e.type === "deckShuffled" && e.seat === "A")).toHaveLength(1);
  expect(s.players.A.supporterUsed).toBe(true);
});
