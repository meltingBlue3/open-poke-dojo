import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import {
  restoreMatch,
  advanceMatch,
  checkInvariants,
  lookup,
  readMatch,
  type MatchContentBundle,
  type GameplayCardId,
  type CardDefinitionId,
} from "@open-poke-dojo/engine";
import { stage3Content } from "@open-poke-dojo/test-utils/verification";
import {
  actions,
  play,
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
  prints,
  prompt,
  reject,
  select,
  target,
  resume,
} from "./batch-fixture.js";
import { act, input, hand, permutation } from "./match.js";
import {
  start,
  format,
  psychic,
  lightning,
  dreepy,
  verify,
  packageM41,
  place,
} from "./m41-fixture.js";

const arceus = "cn:9890";
const vstar = "cn:9891";
const fighting = "cn:12656";
const lugia = "cn:10687";
const lugiaStar = "cn:10688";
const calyrex = "cn:6853";
const calyrexMax = "cn:6854";
const special = "cn:9181";
const starbirth = "V0017";

function addPrint(c: MatchContentBundle, from: MatchContentBundle, printId: string) {
  const print = from.prints[printId]!;
  c.prints[printId] = { ...structuredClone(print), formats: [format] };
  c.definitions[print.gameplayId] = structuredClone(lookup(from, printId));
}

function starSearch(count: number, filler = psychic) {
  let s = start(
    { opening: [arceus, vstar, arceus, vstar], bench: [2], filler },
    { opening: [calyrex] },
    { tape: [permutation(45 - count).reverse()] },
  );
  s = cycle(s);
  s = evolve(evolve(s, vstar), vstar, 1);
  expect(hosts(s, starbirth)).toEqual([0, 1]);
  expect(
    prints(
      s,
      active(s).layers.map((l) => l.card),
    ),
  ).toEqual([arceus, vstar]);
  return s;
}

function useStar(s: ReturnType<typeof start>, count: number, filler = psychic) {
  s = invoke(s, starbirth);
  expect(prompt(s)).toMatchObject({
    kind: "select_cards",
    zone: "deck",
    min: 0,
    max: 2,
    allowZero: true,
  });
  expect(prompt(s).candidates).toHaveLength(s.players.A.deck.length);
  return select(resume(s), ...Array<string>(count).fill(filler));
}

test.each([0, 1, 2])(
  "M4.2 Starbirth searches %i cards, shuffles, and spends the player VSTAR quota",
  (count) => {
    const before = starSearch(count);
    let s = useStar(before, count);
    expect(s.players.A.hand.length).toBe(before.players.A.hand.length + count);
    expect(s.players.A.deckEpoch).toBe(before.players.A.deckEpoch + 1);
    const remaining = new Set(s.players.A.deck);
    expect(s.players.A.deck).toEqual(
      before.players.A.deck.filter((id) => remaining.has(id)).reverse(),
    );
    expect(s.events.filter((e) => e.type === "deckShuffled" && e.seat === "A")).toHaveLength(1);
    expect(s.players.A.vstarUsed).toBe(true);
    expect(hosts(s, starbirth)).toEqual([]);
    s = cycle(s);
    expect(hosts(s, starbirth)).toEqual([]);
    verify(s);
  },
);

test("M4.2 Starbirth candidates and selected identities remain private before and after search", () => {
  const openSearch = (filler: string) => invoke(starSearch(2, filler), starbirth);
  const a = openSearch(psychic);
  const b = openSearch(fighting);
  expect(prompt(a).candidates).not.toEqual(prompt(b).candidates);
  for (const observer of outside) {
    expect(readMatch(a, observer, DEFAULT_RULE_SCRIPTS)).toEqual(
      readMatch(b, observer, DEFAULT_RULE_SCRIPTS),
    );
    expect(readMatch(a, observer, DEFAULT_RULE_SCRIPTS)).toMatchObject({
      prompt: null,
      promptMeta: null,
      viewing: null,
      players: { A: { hand: null } },
    });
  }
  const picked = select(a, psychic, psychic);
  const other = select(b, fighting, fighting);
  for (const observer of outside)
    expect(readMatch(picked, observer, DEFAULT_RULE_SCRIPTS)).toEqual(
      readMatch(other, observer, DEFAULT_RULE_SCRIPTS),
    );
  verify(picked);
  verify(other);
});

function vstarAttackSetup() {
  let s = start(
    { opening: ["cn:30009", "cn:10234", arceus, vstar, psychic], bench: [2] },
    { opening: [calyrex] },
    {
      tape: [permutation(44).reverse()],
      extraFixtures(c) {
        addPrint(c, stage3Content, "cn:30009");
        addPrint(c, stage3Content, "cn:10234");
      },
    },
  );
  s = cycle(attach(s, psychic));
  s = evolve(evolve(s, "cn:10234"), vstar, 1);
  expect(moves(s)).toContain("v-attack");
  expect(hosts(s, starbirth)).toEqual([1]);
  return s;
}

test("M4.2 Starbirth prevents a different, otherwise payable VSTAR attack", () => {
  let s = invoke(vstarAttackSetup(), starbirth, 1);
  s = select(s, psychic);
  expect(moves(s)).not.toContain("v-attack");
  expect(s.players.A.vstarUsed).toBe(true);
  verify(s);
});

test("M4.2 a different VSTAR attack prevents subsequent Starbirth", () => {
  let s = attack(vstarAttackSetup(), "v-attack");
  expect(s.players.A.vstarUsed).toBe(true);
  s = pass(s);
  expect(hosts(s, starbirth)).toEqual([]);
  expect(moves(s)).not.toContain("v-attack");
  verify(s);
});

function chargeSetup(count: number) {
  const s = start(
    {
      opening: [arceus, calyrex, lugia, dreepy, psychic, psychic, psychic],
      bench: [1, 2, 3],
      draws: [psychic, psychic, special, lightning, fighting, dreepy],
    },
    { opening: [calyrex] },
    {
      tape: [permutation(45 - count).reverse()],
      extraFixtures(c) {
        const source = packageM41.formats
          .map((f) => packageM41.profiles[f]!.content)
          .find((content) => content.prints[special])!;
        addPrint(c, source, special);
      },
    },
  );
  return attach(cycle(attach(s, psychic)), psychic);
}

test.each([0, 1, 2, 3])(
  "M4.2 Trinity Charge takes %i basic energies and distributes freely among ordinary V",
  (count) => {
    const before = chargeSetup(count);
    let s = attack(before, "E0840");
    const p = prompt(s);
    expect(p).toMatchObject({
      kind: "select_cards",
      zone: "deck",
      min: 0,
      max: 3,
      allowZero: true,
    });
    for (const print of [special, dreepy]) {
      const ref = p.candidates!.find((c) => c.print === print)!.searchRef;
      expect(p.options).not.toContain(ref);
      reject(s, [ref]);
    }
    const eligible = [psychic, lightning, fighting].slice(0, count);
    s = select(s, ...eligible);
    for (let i = 0; i < count; i++) {
      const aim = prompt(s);
      expect(aim).toMatchObject({ kind: "select_target", reason: "attach_energy" });
      expect(aim.options.map((r) => String(r).split("-").at(-1))).toEqual(["0", "1", "2"]);
      s = target(s, i);
    }
    expect(
      [active(s), ...s.players.A.bench].map((e) =>
        prints(
          s,
          e.attachments.map((a) => a.card),
        ),
      ),
    ).toEqual([
      [psychic, psychic, ...eligible.slice(0, 1)],
      eligible.slice(1, 2),
      eligible.slice(2, 3),
      [],
    ]);
    expect(s.players.A.deckEpoch).toBe(before.players.A.deckEpoch + 1);
    const remaining = new Set(s.players.A.deck);
    expect(s.players.A.deck).toEqual(
      before.players.A.deck.filter((id) => remaining.has(id)).reverse(),
    );
    verify(s);
  },
);

test("M4.2 Power Edge inflicts the printed 130 damage", () => {
  let s = chargeSetup(0);
  s = attach(cycle(s), psychic);
  s = attack(s, "D1052");
  expect(s.events.findLast((e) => e.type === "damage")?.trace.D6).toBe(130);
  verify(s);
});

function novaSetup(count: number) {
  let s = start(
    {
      opening: [arceus, vstar, calyrex, calyrexMax, lugia, lugiaStar, psychic],
      bench: [2, 4],
      draws: [psychic, psychic, arceus, psychic, lightning, fighting],
    },
    { opening: [calyrex] },
    { tape: [permutation(44 - count).reverse()] },
  );
  s = cycle(attach(s, psychic));
  s = evolve(evolve(evolve(s, vstar), calyrexMax, 1), lugiaStar, 2);
  s = cycle(attach(s, psychic));
  return attach(s, psychic);
}

test.each([0, 1, 2, 3])(
  "M4.3 Nova distributes %i energy among VSTAR, VMAX and VSTAR without a redundant V tag",
  (count) => {
    const setup = novaSetup(count);
    const board = [active(setup), ...setup.players.A.bench];
    expect(
      board.map(
        (e) =>
          lookup(setup.config.content, setup.instances[e.layers.at(-1)!.card]!.printId).ruleTags,
      ),
    ).toEqual([["VSTAR"], ["VMAX"], ["VSTAR"]]);
    let s = attack(setup, "E0384");
    expect(s.events.findLast((e) => e.type === "damage")?.trace.D6).toBe(200);
    const energy = [psychic, lightning, fighting].slice(0, count);
    s = select(s, ...energy);
    for (let i = 0; i < count; i++) {
      expect(prompt(s).options.map((r) => String(r).split("-").at(-1))).toEqual(["0", "1", "2"]);
      s = target(resume(s), i);
    }
    expect([active(s), ...s.players.A.bench].map((e) => e.attachments.length)).toEqual([
      3 + Number(count > 0),
      Number(count > 1),
      Number(count > 2),
    ]);
    verify(s);
  },
);

test("M4.3 Nova also accepts an ordinary V together with evolved hosts", () => {
  let s = select(attack(place(novaSetup(3), arceus), "E0384"), psychic, lightning, fighting);
  for (let i = 0; i < 3; i++) {
    expect(prompt(s).options.map((r) => String(r).split("-").at(-1))).toEqual(["0", "1", "2", "3"]);
    s = target(s, 3);
  }
  expect(
    prints(
      s,
      s.players.A.bench[2]!.attachments.map((a) => a.card),
    ),
  ).toEqual([psychic, lightning, fighting]);
  verify(s);
});

test("M4.3 a real Tera ex cannot receive Trinity Charge despite being a valid own Pokemon", () => {
  let s = start(
    { opening: [arceus, dreepy, "cn:12383", "cn:17606", psychic, psychic], bench: [1] },
    { opening: [calyrex] },
    { tape: [permutation(44).reverse()] },
  );
  s = evolve(cycle(attach(s, psychic)), "cn:17606", 1, "cn:12383");
  s = select(attack(attach(s, psychic), "E0840"), psychic);
  expect(prompt(s).options.map((r) => String(r).split("-").at(-1))).toEqual(["0"]);
  verify(target(s, 0));
});

test("M4.3 an illegal non-V energy host and a tampered partial assignment fail closed", () => {
  let s = select(attack(chargeSetup(2), "E0840"), psychic, lightning);
  const p = prompt(s);
  const invalid = input(s, "A", {
    type: "decision",
    decision: { kind: "select_target", target: "A-" + p.generation + "-3" },
  });
  expect(advanceMatch(s, invalid, DEFAULT_RULE_SCRIPTS).status).toBe("rejected");
  s = target(s, 1);
  const forged = structuredClone(s);
  forged.players.A.bench[2]!.attachments.push(forged.players.A.bench[0]!.attachments.pop()!);
  expect(checkInvariants(forged, DEFAULT_RULE_SCRIPTS).length).toBeGreaterThan(0);
  expect(restoreMatch(forged, s.config, DEFAULT_RULE_SCRIPTS).status).toBe("invalid");
  const badCursor = structuredClone(s);
  const plan = badCursor.stack.at(-1)!.stepState;
  if (plan?.kind !== "attach_deck_energy") throw Error("missing plan");
  plan.next = plan.cards.length;
  expect(restoreMatch(badCursor, s.config, DEFAULT_RULE_SCRIPTS).status).toBe("invalid");
  verify(target(resume(s), 2));
});

test("M4.2 Starbirth and a distinct tool-granted VSTAR ability share the same quota", () => {
  const stone = "cn:11000";
  const catalog = packageM41.formats
    .map((f) => packageM41.profiles[f]!.content)
    .find((content) => content.prints[stone])!;
  let s = start(
    { opening: [arceus, vstar, calyrex, stone], bench: [2] },
    { opening: [calyrex] },
    {
      tape: [permutation(44).reverse()],
      extraFixtures(c) {
        addPrint(c, catalog, stone);
      },
    },
  );
  s = evolve(cycle(s), vstar);
  s = act(s, { kind: "tool", target: 1, card: hand(s, "A", stone) });
  expect(hosts(s, "T0548")).toEqual([1]);
  s = useStar(s, 1);
  expect(hosts(s, "T0548")).toEqual([]);
  expect(hosts(cycle(s), "T0548")).toEqual([]);
  verify(s);
});

// Verification-only identities avoid changing tags on any historical print
// or existing fixture. The original V-UNION fixture carries both tags.
function addUnionPart(c: MatchContentBundle, id: string, onlyUnion: boolean) {
  if (!onlyUnion) return addPrint(c, stage3Content, id);
  const original = structuredClone(lookup(stage3Content, "cn:" + (Number(id.slice(3)) - 400)));
  if (original.category !== "pokemon") throw Error("expected union part");
  const gameplayId = ("m42-union-" + id) as GameplayCardId;
  c.prints[id] = { printId: id, gameplayId, formats: [format] };
  c.definitions[gameplayId] = {
    ...original,
    gameplayId,
    definitionId: ("m42-union-definition-" + id) as CardDefinitionId,
    name: "M4.2 单标签合体样本",
    ruleTags: ["V-UNION"],
  };
}

test.each([false, true])(
  "M4.2 an assembled V-UNION host does not require a redundant V tag (union-only=%s)",
  (onlyUnion) => {
    const parts = [30011, 30012, 30013, 30014].map((id) => "cn:" + (id + (onlyUnion ? 400 : 0)));
    let s = start(
      { opening: [arceus, ...parts, "cn:9001", psychic], draws: [psychic, psychic] },
      { opening: [calyrex] },
      {
        tape: [permutation(37).reverse()],
        extraFixtures(c) {
          addPrint(c, stage3Content, "cn:9001");
          for (const id of parts) addUnionPart(c, id, onlyUnion);
        },
      },
    );
    s = attach(cycle(attach(s, psychic)), psychic);
    s = play(s, "cn:9001");
    const assemble = actions(s).find((a) => a.kind === "assemble");
    if (!assemble) throw Error("expected four discarded parts");
    s = act(s, assemble);
    expect(s.players.A.bench[0]!.layers[0]!.cards).toHaveLength(4);
    s = select(attack(s, "E0840"), psychic);
    expect(prompt(s).options.map((r) => String(r).split("-").at(-1))).toEqual(["0", "1"]);
    s = target(s, 1);
    expect(s.players.A.bench[0]!.attachments).toHaveLength(1);
    verify(s);
  },
);
