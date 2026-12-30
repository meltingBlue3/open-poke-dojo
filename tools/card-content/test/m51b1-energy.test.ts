import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import {
  advanceMatch,
  readMatch,
  type CardDefinitionId,
  type GameplayCardId,
  type MatchState,
} from "@open-poke-dojo/engine";
import {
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
  resume,
  select,
  starter,
  target,
} from "./batch-fixture.js";
import { act, input, permutation } from "./match.js";
import { profile } from "./m51a-fixture.js";

const lightning = "cn:12654";
const fighting = "cn:12656";
const raichu = "cn:13086";
const regieleki = "cn:13092";
const riolu = "cn:13103";
const lucario = "cn:13104";
const zapdos = "cn:13102";
const start = starter(profile, raichu, fighting);

function verifyHidden(s: MatchState) {
  const refs = prompt(s).candidates?.map((x) => x.searchRef) ?? [];
  // The owner can see deck candidates; all other views hide this entire prompt.
  for (const observer of outside) {
    const projected = readMatch(s, observer, DEFAULT_RULE_SCRIPTS);
    expect(projected).toMatchObject({
      prompt: null,
      promptMeta: null,
      players: { A: { hand: null } },
    });
    for (const ref of refs) expect(JSON.stringify(projected)).not.toContain(ref);
  }
}

test("Raichu V can use only its explicit first-turn exception; its search attaches to itself and shuffles", () => {
  let s = start([raichu, "cn:13094", lightning, lightning], {
    benchA: [1],
    tail: [lightning],
    tape: [permutation(45).reverse()],
  });
  s = attach(s, lightning);
  expect(s.turn).toBe(1);
  expect(moves(s)).toContain("E1019");
  s = attack(s, "E1019");
  expect(prompt(s)).toMatchObject({ kind: "select_cards", zone: "deck", max: 1 });
  expect(
    prompt(s).options.map((r) => prompt(s).candidates!.find((c) => c.searchRef === r)!.print),
  ).toEqual([lightning]);
  verifyHidden(s);
  const epoch = s.players.A.deckEpoch;
  s = select(resume(s), lightning);
  expect(
    prints(
      s,
      active(s).attachments.map((x) => x.card),
    ),
  ).toEqual([lightning, lightning]);
  expect(s.players.A.bench[0]!.attachments).toHaveLength(0);
  expect(s.players.A.deckEpoch).toBe(epoch + 1);
  expect(s.current).toBe("B");
  resume(s);
});

test("a fully paid ordinary move is still barred on the first turn", () => {
  // A test-only two-unit Lightning card pays both costs in one hand attachment.
  const loaded = withDoubleLightning();
  let s = loaded.start([raichu, loaded.special]);
  s = attach(s, loaded.special);
  expect(moves(s)).toContain("E1019");
  expect(moves(s)).not.toContain("E1009");
  expect(
    advanceMatch(
      s,
      input(s, "A", { type: "action", action: { kind: "attack", attack: "E1009" } }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  s = cycle(s);
  expect(moves(s)).toContain("E1009");
  resume(s);
});

function withDoubleLightning() {
  const special = "cn:900001";
  const identity = "synthetic-double-lightning" as GameplayCardId;
  const clone = { ...profile, content: structuredClone(profile.content) };
  clone.content.prints[special] = {
    printId: special,
    gameplayId: identity,
    formats: [clone.rules.format!],
  };
  clone.content.definitions[identity] = {
    gameplayId: identity,
    definitionId: identity as unknown as CardDefinitionId,
    name: "Two-unit test energy",
    category: "energy",
    basic: false,
    energyProfile: { units: [[4], [4, 5]] },
  };
  return { special, start: starter(clone, raichu, lightning) };
}

function chargeRaichu() {
  const { start, special } = withDoubleLightning();
  let s = start([raichu, "cn:13094", lightning, lightning, special, fighting, lightning], {
    benchA: [1],
  });
  s = attach(s, lightning);
  s = attach(cycle(s), lightning);
  s = attach(cycle(s), special, 1);
  s = attach(cycle(s), fighting, 1);
  return { s: attack(s, "E1009"), special };
}

test.each([0, 2])(
  "Raichu V optional board-wide discard of %i physical cards determines actual damage",
  (count) => {
    const { s: charged, special } = chargeRaichu();
    let s = charged;
    const p = prompt(s);
    expect(p).toMatchObject({
      kind: "select_cards",
      zone: "attachment",
      min: 0,
      max: 3,
      allowZero: true,
    });
    expect(p.candidates!.map((c) => [c.print, c.host])).toEqual([
      [lightning, 0],
      [lightning, 0],
      [special, 1],
    ]);
    reject(s, [String(p.options[0]), String(p.options[0])]);
    reject(s, [String(p.options[0]).replace(/-0-0$/, "-1-1")]);
    verifyHidden(s);
    s = count ? select(resume(s), lightning, special) : select(resume(s));
    const hit = s.events.findLast((x) => x.type === "damage");
    expect(hit?.trace.D1 ?? 0).toBe(count * 60);
    expect(
      prints(
        s,
        active(s).attachments.map((x) => x.card),
      ),
    ).toEqual(Array(count ? 1 : 2).fill(lightning));
    expect(
      prints(
        s,
        s.players.A.bench[0]!.attachments.map((x) => x.card),
      ),
    ).toEqual(count ? [fighting] : [special, fighting]);
    expect(prints(s, s.players.A.discard)).toEqual(count ? [lightning, special] : []);
    resume(s);
  },
);

test("Regieleki discards only its Lightning and deals 120 plus two distinct bench hits of 40", () => {
  let s = start([regieleki, lightning, lightning, fighting], {
    B: [raichu, "cn:13094", riolu, "cn:13084"],
    benchB: [1, 2, 3],
  });
  s = attach(s, lightning);
  s = attach(cycle(s), lightning);
  s = attach(cycle(s), fighting);
  s = attack(s, "E0863");
  expect(
    prints(
      s,
      active(s).attachments.map((x) => x.card),
    ),
  ).toEqual([fighting]);
  expect(prompt(s)).toMatchObject({
    kind: "select_target",
    reason: "damage_target",
    targetSeat: "B",
  });
  expect(prompt(s).options).toHaveLength(3);
  s = target(resume(s), 0);
  expect(prompt(s).options).toHaveLength(2);
  s = target(resume(s), 0);
  const hits = s.events.filter((x) => x.type === "damage");
  expect(hits.map((x) => x.trace.D1)).toEqual([120, 40, 40]);
  expect(hits.slice(1).map((x) => [x.trace.D3, x.trace.D4])).toEqual([
    [null, null],
    [null, null],
  ]);
  expect(s.players.B.bench.map((x) => x.damageCounters)).toEqual([4, 4, 0]);
  resume(s);
});

test("Lucario places two counters on the precise bench source, privately attaches, and spends quota; attack counts only Fighting cards", () => {
  let s = start([zapdos, riolu, lucario, fighting, fighting, lightning], {
    benchA: [1],
    tail: [fighting],
    tape: [permutation(44).reverse()],
  });
  s = attach(s, fighting, 1);
  s = evolve(cycle(s), lucario, 1);
  expect(hosts(s, "F0136")).toEqual([1]);
  s = invoke(s, "F0136", 1);
  expect(active(s).damageCounters).toBe(0);
  expect(s.players.A.bench[0]!.damageCounters).toBe(2);
  expect(prompt(s)).toMatchObject({ kind: "select_cards", zone: "deck", max: 1 });
  verifyHidden(s);
  s = select(resume(s), fighting);
  expect(hosts(s, "F0136")).toEqual([]);
  expect(
    prints(
      s,
      s.players.A.bench[0]!.attachments.map((x) => x.card),
    ),
  ).toEqual([fighting, fighting]);
  s = attach(s, lightning, 1);
  s = act(s, { kind: "retreat", bench: 0, discard: [] });
  s = attack(s, "E0547");
  expect(s.events.findLast((x) => x.type === "damage")?.trace.D1).toBe(130);
  expect(
    prints(
      s,
      active(s).attachments.map((x) => x.card),
    ),
  ).toEqual([lightning]);
  expect(prints(s, s.players.A.discard)).toEqual([fighting, fighting]);
  resume(s);
});

test("Lucario's lethal self placement completes its source attachment and then settles Knock Out", () => {
  let s = start([riolu, zapdos, lucario, fighting], {
    benchA: [1],
    B: [riolu, fighting, fighting],
    tape: [permutation(42).reverse()],
  });
  s = pass(attach(pass(s), fighting));
  s = evolve(s, lucario);
  s = attack(attach(pass(s), fighting), "D1110");
  expect(active(s).damageCounters).toBe(5);
  s = attack(pass(s), "D1110");
  expect(active(s).damageCounters).toBe(10);
  s = invoke(s, "F0136");
  expect(active(s).damageCounters).toBe(12);
  verifyHidden(s);
  s = select(resume(s), fighting);
  expect(s.events.findLast((e) => e.type === "knockout")).toMatchObject({
    seat: "A",
    origin: "effect",
  });
  expect(prints(s, s.players.A.discard)).toContain(fighting);
  expect(prompt(s, "B")).toMatchObject({ kind: "prize" });
  resume(s);
});

test("Regieleki's ordinary attack remains 20 and a charged attack without a bench skips any choice", () => {
  let s = start([regieleki, lightning, lightning, fighting]);
  s = attach(s, lightning);
  expect(moves(s)).not.toContain("D1018");
  s = cycle(s);
  expect(moves(s)).toContain("D1018");
  s = attack(s, "D1018");
  expect(s.events.findLast((e) => e.type === "damage")?.trace.D1).toBe(20);
  expect(active(s).attachments).toHaveLength(1);
  s = attach(pass(s), lightning);
  s = attach(cycle(s), fighting);
  s = attack(s, "E0863");
  expect(s.progress.task?.kind).not.toBe("damage_target");
  expect(s.events.findLast((e) => e.type === "damage")?.trace.D1).toBe(120);
  expect(
    prints(
      s,
      active(s).attachments.map((x) => x.card),
    ),
  ).toEqual([fighting]);
  resume(s);
});

test("Raichu V can fail the private Lightning search when its deck has no matching card", () => {
  let s = start([raichu, lightning], { tape: [permutation(46).reverse()] });
  s = attack(attach(s, lightning), "E1019");
  expect(prompt(s)).toMatchObject({
    kind: "select_cards",
    zone: "deck",
    min: 0,
    max: 0,
    options: [],
  });
  verifyHidden(s);
  s = select(resume(s));
  expect(active(s).attachments).toHaveLength(1);
  expect(s.current).toBe("B");
  resume(s);
});
