import { rulesPosition } from "@open-poke-dojo/rules";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { expect, test } from "vitest";
import { readConfirmedSource } from "@open-poke-dojo/card-import";
import { cardPredicate, valueExpr, staticModifier, canonicalBytes } from "@open-poke-dojo/cards";
import {
  advanceMatch,
  createMatch,
  handRefs,
  queryEffectiveMaxHP,
  queryEffectiveRetreat,
  createScriptSet,
  type CardScriptSet,
  type MatchState,
  type Action,
  type Decision,
  type SeatId,
  type ValueExpr,
  type EffectNode,
} from "@open-poke-dojo/engine";
import {
  pred,
  expr,
  staticMod,
  definePokemonCard,
  defineTrainerCard,
  defineEnergyCard,
  staticStadiumCard,
  staticToolCard,
  scalingDamageAttack,
  fixedDamageAttack,
  activatedAbility,
  staticAuraAbility,
  behaviorAbility,
  behaviorEffect,
  buildPackage,
  readPackage,
  sha256,
  listRecipeFamilies,
  recipeReport,
} from "../src/index.js";
import { confirm } from "./confirmed-fixture.js";

test("the family registry retains strict, print-scoped review diagnostics", () => {
  expect(listRecipeFamilies().map(({ id, category }) => [id, category])).toEqual([
    ["basic_energy", "energy"],
    ["textless_fixed_damage", "pokemon"],
  ]);
  const dir = mkdtempSync(join(tmpdir(), "opd-family-"));
  if (dirname(resolve(dir)) !== resolve(tmpdir())) throw Error("Unexpected temporary directory");
  try {
    const pin = confirm(dir),
      source = readConfirmedSource(dir, pin.batchId, pin.manifestSha256);
    const initial = recipeReport(source, ["cn:1", "cn:209", "cn:881"]).prints;
    expect(initial.map((p) => p.status)).toEqual(["candidate", "candidate", "needs_review"]);
    expect(initial[2]).toMatchObject({
      diagnostics: [{ code: "unsupported_category", path: "detail.cardType" }],
    });
    const original = source.readPrint(209);
    const staged = {
      ...source,
      readPrint: (id: number) =>
        id === 209
          ? {
              ...original,
              archive: {
                ...original.archive,
                baseFacts: { ...original.archive.baseFacts, evolveText: "stage1" },
              },
            }
          : source.readPrint(id),
    };
    const rejected = recipeReport(staged, ["cn:209"]).prints[0]!;
    expect(rejected.status).toBe("needs_review");
    expect(rejected).toMatchObject({
      diagnostics: [{ code: "unsupported_stage", path: "detail.evolveText" }],
    });
    expect(rejected).not.toHaveProperty("recipe");
    const edge = {
      ...source,
      readPrint: (id: number) =>
        id === 209
          ? {
              ...original,
              raw: {
                ...original.raw,
                detail_json: JSON.stringify({
                  ...JSON.parse(original.raw.detail_json!),
                  unknownRule: true,
                }),
              },
            }
          : source.readPrint(id),
    };
    expect(recipeReport(edge, ["cn:209"]).prints[0]).toMatchObject({
      status: "needs_review",
      diagnostics: [{ code: "unsupported_field", path: "detail.unknownRule" }],
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
function plain<T>(value: T): T {
  expect(value).toStrictEqual(JSON.parse(JSON.stringify(value)));
  expect(() => canonicalBytes(value)).not.toThrow();
  return value;
}
test("all predicate builders return compact schema-valid data", () => {
  const samples = [
    pred.category("pokemon"),
    pred.pokemon(),
    pred.trainer(),
    pred.energy(),
    pred.basic(),
    pred.stage("stage1"),
    pred.attribute(1),
    pred.hasTrait("GX"),
    pred.excludeTrait("ex"),
    pred.hasRuleBox(false),
    pred.name("Target"),
    pred.namePrefix("Tar"),
    pred.all(pred.pokemon(), pred.any(pred.basic(), pred.not(pred.hasRuleBox()))),
    pred.any(pred.energy()),
    pred.not(pred.trainer()),
  ];
  expect(new Set(samples.map((x) => x.kind)).size).toBe(12);
  for (const p of samples) expect(cardPredicate.parse(plain(p))).toEqual(p);
});
test("all expression and conditional builders produce the shared declaration shape", () => {
  const one = expr.constant(1);
  const conditions = [
    expr.cond.opponentActiveMatches(pred.basic()),
    expr.cond.ownStadium(),
    expr.cond.gte(expr.surplusEnergy(), 1),
  ];
  const samples = [
    one,
    expr.add(one, one),
    expr.mul(2, one),
    ...conditions.map((c) => expr.when(c, one)),
    expr.when(conditions[0]!, one, expr.constant(0)),
    expr.attachedEnergyUnits("self"),
    expr.attachedEnergyUnits("both_active", 1),
    expr.attachedEnergyCards("own_board"),
    expr.attachedEnergyCards("self", "Energy"),
    expr.damageCounters(),
    expr.benchCount("both"),
    expr.takenPrizes(),
    expr.handCards(),
    expr.handCards(pred.trainer()),
    expr.surplusEnergy(),
  ];
  expect(new Set(samples.map((x) => x.kind)).size).toBe(11);
  for (const x of samples) expect(valueExpr.parse(plain(x))).toEqual(x);
  expect(samples[3]).not.toHaveProperty("else");
});
test("all eleven static modifier builders keep optional keys compact", () => {
  const target = pred.basic();
  const samples = [
    staticMod.damageOut({ scope: "own_board", amount: 10, attacker: target }),
    staticMod.damageIn({ scope: "self", delta: -10, defender: target }),
    staticMod.maxHp({ scope: "both_boards", delta: 30, target }),
    staticMod.retreatDelta({ scope: "self", delta: -1, target }),
    staticMod.retreatFree({ scope: "own_board" }),
    staticMod.waiveAttackCost({ scope: "self", minLostZone: 7 }),
    staticMod.reduceColorlessCost({ scope: "self", by: "opponent_board_matching", match: target }),
    staticMod.removeWeakness({ scope: "both_boards" }),
    staticMod.overrideWeakness({ scope: "opponent_board", attribute: 2, factor: 2 }),
    staticMod.benchLimit({ scope: "own_board", limit: 8, requiresOwnBoardMatch: target }),
    staticMod.toolLimit({ scope: "self", limit: 2 }),
  ];
  expect(new Set(samples.map((x) => x.kind)).size).toBe(11);
  for (const s of samples) expect(staticModifier.parse(plain(s))).toEqual(s);
});
const ident = (name: string) => ({
  name,
  gameplayId: name.toLowerCase(),
  definitionId: name.toLowerCase() + ".v1",
});
const simpleMon = { ...ident("Host"), hp: 120, attribute: 1 as const, retreat: 2 };
const simpleAttack = { id: "hit", name: "Hit", cost: [1 as const], damage: 20 };
const plugin = "template-custom";

test("templates preserve each ScriptRef and reject values outside release JSON", () => {
  const ref = (n: number) => ({ id: plugin, params: { n } });
  const ability = (n: number) =>
    behaviorAbility({ id: "plugin", name: "Plugin", behavior: ref(n) });
  const host = definePokemonCard({
    ...simpleMon,
    script: ref(1),
    abilities: [ability(2)],
    attacks: [{ ...simpleAttack, script: ref(3) }],
  });
  expect(plain(host)).toMatchObject({
    script: ref(1),
    abilities: [{ script: ref(2) }],
    attacks: [{ script: ref(3) }],
  });
  expect(() => ability(0.5)).toThrow();
});

function pool() {
  const host = definePokemonCard({
    ...simpleMon,
    attacks: [
      scalingDamageAttack({
        ...simpleAttack,
        damageExpr: expr.mul(10, expr.attachedEnergyUnits()),
      }),
    ],
    abilities: [
      behaviorAbility({ id: "plugin", name: "Plugin", behavior: plugin }),
      activatedAbility({
        id: "draw",
        name: "Draw",
        quota: "entity",
        activation: { trigger: "manual", effect: [{ kind: "draw_cards", count: 1 }] },
      }),
    ],
  });
  const target = definePokemonCard({
    ...ident("Target"),
    hp: 100,
    attribute: 1,
    retreat: 2,
    attacks: [fixedDamageAttack({ ...simpleAttack, ignore: { weakness: true } })],
    abilities: [
      staticAuraAbility({
        id: "guard",
        name: "Guard",
        staticModifiers: [
          staticMod.damageIn({
            scope: "own_board",
            delta: -10,
            attacker: pred.pokemon(),
            defender: pred.basic(),
            opponentAttackOnly: true,
          }),
        ],
      }),
    ],
  });
  const stadium = staticStadiumCard({
    ...ident("Stadium"),
    staticModifiers: [staticMod.maxHp({ scope: "both_boards", delta: 30, target: pred.pokemon() })],
  });
  const tool = staticToolCard({
    ...ident("Tool"),
    staticModifiers: [staticMod.retreatDelta({ scope: "self", delta: -1, target: pred.basic() })],
  });
  const item = defineTrainerCard({
    ...ident("Item"),
    subtype: "item",
    effect: [behaviorEffect(plugin, { cards: 1 })],
  });
  const energy = defineEnergyCard({ ...ident("Energy"), basic: true, provides: [1] });
  return [host, target, stadium, tool, item, energy].map(plain);
}
function profile() {
  const cards = pool();
  const source = {
    version: "template-integration",
    prints: cards.map((c, i) => ({ printId: "cn:" + (i + 1), gameplayId: c.gameplayId })),
    revisions: cards.map((definition) => ({ definition })),
    formats: [
      {
        id: "standard",
        name: "Standard",
        firstTurn: { attack: true, supporter: false },
        playablePrintIds: cards.map((_, i) => "cn:" + (i + 1)),
        effectiveDefinitions: cards.map(({ gameplayId, definitionId }) => ({
          gameplayId,
          definitionId,
        })),
        unresolvedCombinations: [],
      },
    ],
    presets: [],
  };
  return readPackage(buildPackage(source, sha256), sha256).profiles.standard!;
}
function decide(set: CardScriptSet, s: MatchState, seat: SeatId, decision: Decision) {
  const r = advanceMatch(
    s,
    {
      commandId: "d" + s.commitVersion,
      actorSeat: seat,
      expectedPromptGeneration: s.observerPromptSeq[seat],
      payload: { type: "decision", decision },
    },
    set,
  );
  expect(r.status).toBe("candidate");
  return r.state;
}
function act(set: CardScriptSet, s: MatchState, action: Action) {
  const r = advanceMatch(
    s,
    {
      commandId: "a" + s.commitVersion,
      actorSeat: s.current,
      expectedCommitVersion: s.commitVersion,
      payload: { type: "action", action },
    },
    set,
  );
  expect(r.status, JSON.stringify(r)).toBe("candidate");
  return r.state;
}
function hand(s: MatchState, print: string) {
  const i = s.players.A.hand.findIndex((id) => s.instances[id]!.printId === print);
  expect(i).toBeGreaterThanOrEqual(0);
  return handRefs(s, "A")[i]!;
}
test("template-built content round-trips and all authored primitives execute in a match", () => {
  const f = profile();
  let abilityCalls = 0,
    effectCalls = 0;
  const set = createScriptSet([
    {
      id: plugin,
      extraAttacks() {
        abilityCalls++;
        return [];
      },
      effectExecute({ ops, seat, result }, params) {
        effectCalls++;
        expect(params).toEqual({ cards: 1 });
        ops.zones.draw(seat, Number(params!.cards));
        ops.flow.complete(result(1));
      },
    },
  ]);
  const deck = (head: string[]) => [...head, ...Array<string>(60 - head.length).fill("cn:6")];
  const order = Array.from({ length: 60 }, (_, i) => i);
  let s = createMatch(
    {
      matchId: "templates",
      rules: { ...f.rules, granular: false },
      content: f.content,
      decks: { A: deck(["cn:1", "cn:3", "cn:4", "cn:5"]), B: deck(["cn:2"]) },
      random: { version: "scripted-tape-v1", tape: [true, order, order] },
    },
    set,
  ).state;
  s = decide(set, s, "A", { kind: "order", choice: "first" });
  for (const seat of ["A", "B"] as const)
    s = decide(set, s, seat, { kind: "placement", active: handRefs(s, seat)[0]!, bench: [] });
  expect(queryEffectiveMaxHP(rulesPosition(s, set), s.players.A.active!)).toBe(120);
  expect(queryEffectiveMaxHP(rulesPosition(s, set), s.players.B.active!)).toBe(100);
  s = act(set, s, { kind: "stadium", card: hand(s, "cn:3") });
  expect(queryEffectiveMaxHP(rulesPosition(s, set), s.players.A.active!)).toBe(150);
  expect(queryEffectiveMaxHP(rulesPosition(s, set), s.players.B.active!)).toBe(130);
  expect(queryEffectiveRetreat(rulesPosition(s, set), s.players.A.active!)).toBe(2);
  s = act(set, s, { kind: "tool", card: hand(s, "cn:4"), target: 0 });
  expect(queryEffectiveRetreat(rulesPosition(s, set), s.players.A.active!)).toBe(1);
  s = act(set, s, { kind: "attach", card: hand(s, "cn:6"), target: 0 });
  const before = s.players.A.hand.length;
  s = act(set, s, { kind: "ability", target: 0, slot: "draw" });
  expect(s.players.A.hand.length).toBe(before + 1);
  const deckBefore = s.players.A.deck.length;
  s = act(set, s, { kind: "trainer", cards: [hand(s, "cn:5")] });
  expect(s.players.A.deck.length).toBe(deckBefore - 1);
  expect(effectCalls).toBe(1);
  s = act(set, s, { kind: "attack", attack: "hit" });
  expect(s.events.find((e) => e.type === "damage")).toMatchObject({ trace: { D1: 30, D6: 20 } });
  expect(s.players.B.active!.damageCounters).toBe(2);
  expect(abilityCalls).toBeGreaterThan(0);
});
test("template slots, evolved Pokemon and special energy are validated before returning", () => {
  expect(definePokemonCard({ ...simpleMon, stage: "stage1", evolvesFrom: "Basic" })).toMatchObject({
    basic: false,
    stage: "stage1",
  });
  expect(
    defineEnergyCard({
      ...ident("Special"),
      basic: false,
      energyProfile: { units: [[1], [2]] },
      staticModifiers: [staticMod.maxHp({ scope: "self", delta: 20 })],
    }),
  ).toMatchObject({ basic: false });
  expect(() =>
    activatedAbility({
      id: "bad",
      name: "Bad",
      quota: "entity",
      activation: { trigger: "manual", effect: [{ kind: "draw_cards", count: 1 }] },
      staticModifiers: [staticMod.maxHp({ scope: "self", delta: 20 })],
    }),
  ).toThrow();
  let deep: ValueExpr = expr.constant(1);
  for (let i = 0; i < 9; i++) deep = { kind: "mul", factor: 1, expr: deep };
  expect(() => scalingDamageAttack({ ...simpleAttack, damageExpr: deep })).toThrow();
  expect(() => behaviorEffect("not valid")).toThrow();
  expect(() => behaviorEffect(plugin, { bad: Infinity })).toThrow();
  expect(() =>
    behaviorEffect(
      plugin,
      Object.fromEntries(Array.from({ length: 17 }, (_, i) => ["v" + i, true])),
    ),
  ).toThrow();
  const work: EffectNode[] = [
    { kind: "sequence", repeat: 1000, nodes: Array<EffectNode>(5).fill(behaviorEffect(plugin)) },
  ];
  expect(() => fixedDamageAttack({ ...simpleAttack, a5Effect: work })).toThrow(/EFFECT_LIMIT/u);
  expect(() => defineTrainerCard({ ...ident("TooMuch"), subtype: "item", effect: work })).toThrow(
    /EFFECT_LIMIT/u,
  );
  expect(() => staticMod.maxHp({ scope: "self", delta: Number.MAX_SAFE_INTEGER })).toThrow();
});
