import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { buildPackage, readPackage, canonicalBytes } from "../src/index.js";
import { parseDeckList } from "../src/client.js";

const source = () =>
  JSON.parse(
    readFileSync(
      new URL("../../../tools/card-content/examples/starter.json", import.meta.url),
      "utf8",
    ),
  );
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
test("special Energy print text is client-safe display data, separate from the executable rule", () => {
  const input = source();
  const special = {
    prints: [{ printId: 12345, text: "附着后提供1个火能量，火属性宿主的最大HP增加20点。" }],
    definition: {
      category: "energy",
      basic: false,
      gameplayId: "heat_test",
      definitionId: "heat_test.v1",
      name: "高温能量样本",
      energyProfile: { units: [[2]], hpBonusAttribute: 2 },
      hpBonus: 20,
    },
  };
  input.cards.push(special);
  const loaded = readPackage(buildPackage(input, sha), sha);
  expect(loaded.catalog[12345]).toMatchObject({
    energyText: special.prints[0]!.text,
    attribute: 2,
  });
  expect(loaded.catalog[12345]).not.toHaveProperty("energyProfile");
  expect(loaded.catalog[1]).not.toHaveProperty("energyText");
  expect(loaded.catalog[881]).not.toHaveProperty("energyText");
});
test("a Git package supports multiple prints and slots with no parallel rule metadata", () => {
  const input = source();
  const mon = input.cards[1];
  mon.prints.push({ printId: 900 });
  mon.definition.attacks.push({ id: "another", name: "第二招", cost: [1, 1], damage: 50 });
  mon.definition.abilities.push({ id: "one", name: "回复", mechanic: "heal" });
  const bytes = buildPackage(input, sha);
  const { sha256, ...body } = JSON.parse(Buffer.from(bytes).toString());
  expect(sha256).toBe(sha(canonicalBytes(body)));
  const loaded = readPackage(bytes, sha);
  expect(loaded.content.prints[900]!.gameplayId).toBe("eevee");
  expect(loaded.catalog[900]!.attacksSummary).toHaveLength(2);
  expect(loaded.catalog[209]!.abilitiesSummary[0]!.id).toBe("one");
  expect(Object.isFrozen(loaded.content.definitions.eevee)).toBe(true);
  input.cards.reverse();
  expect(buildPackage(input, sha)).toEqual(bytes);
  expect(() =>
    readPackage(canonicalBytes({ ...body, sha256, version: "different" }), sha),
  ).toThrow();
});
test("invalid declarations, references and unhandled effects fail the build", () => {
  for (const edit of [
    (x: ReturnType<typeof source>) => x.cards.push(x.cards[0]),
    (x: ReturnType<typeof source>) =>
      x.cards[1].definition.attacks.push(x.cards[1].definition.attacks[0]),
    (x: ReturnType<typeof source>) => x.cards[2].definition.effect.reverse(),
    (x: ReturnType<typeof source>) => x.cards[2].definition.effect.push({ kind: "guess" }),
    (x: ReturnType<typeof source>) => x.unresolvedCombinations.push(["D0033", "missing"]),
    (x: ReturnType<typeof source>) => (x.presets[0].cards[0].count = 2),
    (x: ReturnType<typeof source>) => (x.version = "verification"),
  ]) {
    const input = source();
    edit(input);
    expect(() => buildPackage(input, sha)).toThrow();
  }
});

test("a prize-based discount references a native attack of this form", () => {
  const input = source();
  const mon = input.cards[1].definition;
  mon.abilities.push({ id: "discount", name: "减费", reduceColorlessByOpponentPrizes: "unknown" });
  expect(() => buildPackage(input, sha)).toThrow(/INVALID_RULE/);
  mon.abilities[0].reduceColorlessByOpponentPrizes = mon.attacks[0].id;
  expect(readPackage(buildPackage(input, sha), sha).content.definitions.eevee).toBeDefined();
});

test("active effects require a supported trigger, explicit usage and bounded work without nested costs", () => {
  const look = { kind: "look_top", count: 2 };
  const activation = { trigger: "manual", effect: [look] };
  const valid = { id: "look", name: "查看", quota: "entity", activation };
  for (const fields of [
    { quota: undefined },
    { mechanic: "heal" },
    { activation: { ...activation, trigger: "hand_to_bench", requiresEnergy: 7 } },
    {
      activation: {
        ...activation,
        effect: [{ kind: "optional", nodes: [{ kind: "pay_discard_cost", count: 1 }] }],
      },
    },
    {
      activation: {
        ...activation,
        effect: [{ kind: "repeat", count: 1000, nodes: [look, look, look, look] }],
      },
    },
    { activation: { ...activation, effect: [{ kind: "move_counters", max: 0 }] } },
    {
      activation: {
        ...activation,
        effect: [{ kind: "allocate_damage_counters", total: 2, perTarget: 0 }],
      },
    },
  ]) {
    const input = source();
    const ability = { ...valid, ...fields };
    input.cards[1].definition.abilities.push(
      ability.quota ? ability : { id: valid.id, name: valid.name, activation },
    );
    expect(() => buildPackage(input, sha)).toThrow();
  }
  const input = source();
  input.cards[1].definition.abilities.push(valid);
  expect(() => readPackage(buildPackage(input, sha), sha)).not.toThrow();
});

test("rejects ambiguous private limits, invalid discard filters, and impossible prize thresholds", () => {
  for (const node of [
    { kind: "search_deck" },
    { kind: "search_deck", buckets: [] },
    { kind: "search_deck", buckets: ["item", "item"] },
    { kind: "search_deck", buckets: ["trainer", "item"] },
    { kind: "search_deck", buckets: ["item"], max: 2 },
    { kind: "search_deck", buckets: ["energy"], filter: "basic_energy" },
    { kind: "search_deck", filter: "energy", max: 1, maxHp: 70 },
    { kind: "search_deck", filter: "bench_named", max: 2 },
    { kind: "search_deck", filter: "basic_pokemon_or_energy", max: 1 },
    { kind: "look_top", count: 2, pickCount: 3 },
    { kind: "look_top", count: 2, remainderDestination: "hand" },
    { kind: "recover_discard", filters: [], destination: "hand", max: 1 },
    { kind: "recover_discard", filters: ["pokemon"], destination: "bench", max: 3 },
    { kind: "draw_cards", count: { whenRemaining: 7, then: 8, otherwise: 6 } },
    { kind: "return_hand", destination: "top" },
  ]) {
    const input = source();
    input.cards[2].definition.effect = [node];
    expect(() => buildPackage(input, sha)).toThrow();
  }
});

test("expansion is bounded for trainer text, attacks and grants, including empty branches", () => {
  const nodes = [
    { kind: "repeat", count: 100, nodes: [{ kind: "repeat", count: 100, nodes: [] }] },
    { kind: "for_each", side: "self", nodes: [{ kind: "coins", count: 50 }] },
    { kind: "repeat", count: 1000, nodes: [{ kind: "choose_one", branches: [[], [], []] }] },
    {
      kind: "optional",
      nodes: [
        {
          kind: "repeat",
          count: 1000,
          nodes: [{ kind: "random_branch", heads: [], tails: [{ kind: "discard_hand" }] }],
        },
      ],
    },
  ];
  for (const effect of nodes) {
    const input = source();
    const attack = input.cards[1].definition.attacks[0];
    const trainer = input.cards[2].definition;
    trainer.effect.push(effect);
    expect(() => buildPackage(input, sha)).toThrow(/EFFECT_LIMIT/);
    trainer.effect.pop();
    attack.a5Effect = [effect];
    expect(() => buildPackage(input, sha)).toThrow(/EFFECT_LIMIT/);
    trainer.grantedAttacks = [structuredClone(attack)];
    delete attack.a5Effect;
    expect(() => buildPackage(input, sha)).toThrow(/EFFECT_LIMIT/);
  }
  const ok = source();
  ok.cards[2].definition.effect.push({
    kind: "repeat",
    count: 2,
    nodes: [{ kind: "coins", count: 2 }],
  });
  expect(() => readPackage(buildPackage(ok, sha), sha)).not.toThrow();
});

test("a rehashed file cannot bypass rule checks and printing a grant needs no second slot list", () => {
  const input = source();
  const tool = input.cards[2].definition;
  tool.subtype = "pokemon_tool";
  tool.grant = { id: "power", name: "回复", mechanic: "heal", powerKind: "vstar" };
  tool.grantedAttacks = [{ id: "bonus", name: "借用", cost: [1], damage: 30 }];
  const bytes = buildPackage(input, sha);
  const pkg = readPackage(bytes, sha);
  expect(pkg.catalog[881]!.abilitiesSummary.map((x) => x.id)).toEqual(["power"]);
  expect(pkg.catalog[881]!.attacksSummary.map((x) => x.id)).toEqual(["bonus"]);
  tool.grantedAttacks[0].id = "power";
  const body = { ...input, schemaVersion: 1 };
  const bad = canonicalBytes({ ...body, sha256: sha(canonicalBytes(body)) });
  expect(() => readPackage(bad, sha)).toThrow(/INVALID_RULE/);
  expect(() => buildPackage(input, sha)).toThrow(/INVALID_RULE/);
});

test("multi-format package supports historical era metadata, card/print format inheritance and CSVE1C basic energy fallbacks", () => {
  const input = source();
  delete input.format;
  input.version = "multi-era-1";
  input.formats = [
    { id: "standard", name: "当前标准", shortName: "标准", legalMarks: ["H", "I", "J"] },
    {
      id: "era-csv3c",
      name: "无畏太晶 (CSV3C)",
      shortName: "CSV3C 无畏太晶",
      eraId: "CSV3C",
      startsOn: "2025-05-16",
      legalMarks: ["E", "F", "G"],
    },
  ];
  // Card 0 (grass energy) has no explicit formats -> inherits all package formats
  input.cards[0].prints[0].setCode = "30thDC";
  input.cards[0].prints[0].collectorNumber = "GRA";
  // Card 1 (eevee) is available in both formats, with a second print only in era-csv3c
  input.cards[1].formats = ["standard", "era-csv3c"];
  input.cards[1].prints.push({ printId: 901, formats: ["era-csv3c"] });
  // Card 2 (ultra ball) only in era-csv3c
  input.cards[2].formats = ["era-csv3c"];
  input.cards.push(
    {
      prints: [{ printId: 3001, setCode: "CSVL2C", collectorNumber: "PSY" }],
      definition: {
        gameplayId: "psychic",
        definitionId: "B05",
        category: "energy",
        name: "基本超能量",
        basic: true,
        provides: [5],
      },
    },
    {
      prints: [{ printId: 3002, setCode: "CS1DC", collectorNumber: "WAT" }],
      definition: {
        gameplayId: "water",
        definitionId: "B03",
        category: "energy",
        name: "基本水能量",
        basic: true,
        provides: [3],
      },
    },
  );
  input.presets = [
    {
      id: "std-plain",
      name: "标准验证",
      accentHex: "#529e53",
      format: "standard",
      cards: [
        { printId: 209, count: 1 },
        { printId: 1, count: 59 },
      ],
    },
    {
      id: "era-ball",
      name: "CSV3C 经典",
      accentHex: "#7952a5",
      format: "era-csv3c",
      cards: [
        { printId: 901, count: 1 },
        { printId: 881, count: 2 },
        { printId: 3001, count: 57 },
      ],
    },
  ];

  const pkg = readPackage(buildPackage(input, sha), sha);
  expect(pkg.formats).toEqual(["standard", "era-csv3c"]);
  expect(pkg.format).toBe("standard");
  expect(pkg.formatMeta["era-csv3c"]).toMatchObject({
    id: "era-csv3c",
    eraId: "CSV3C",
    startsOn: "2025-05-16",
    legalMarks: ["E", "F", "G"],
  });
  expect(pkg.content.prints[1]!.formats).toEqual(["standard", "era-csv3c"]);
  expect(pkg.content.prints[209]!.formats).toEqual(["standard", "era-csv3c"]);
  expect(pkg.content.prints[901]!.formats).toEqual(["era-csv3c"]);
  expect(pkg.content.prints[881]!.formats).toEqual(["era-csv3c"]);

  const parsed = parseDeckList(
    "2 基本草能量 CSVE1C GRA\n3 基本超能量 CSVE1C PSY\n1 基本水能量 CSVE1C WAT",
    pkg.catalog,
    "era-csv3c",
  );
  expect(parsed.cards).toEqual([
    { printId: 1, count: 2 },
    { printId: 3001, count: 3 },
    { printId: 3002, count: 1 },
  ]);
  expect(parsed.substitutions).toHaveLength(3);

  // Reject invalid format declarations
  for (const edit of [
    (x: ReturnType<typeof source>) => {
      delete x.formats;
      delete x.format;
    },
    (x: ReturnType<typeof source>) => x.formats.push(x.formats[0]),
    (x: ReturnType<typeof source>) => (x.cards[2].formats = ["unknown-era"]),
    (x: ReturnType<typeof source>) => (x.presets[0].cards[0].printId = 901),
    (x: ReturnType<typeof source>) => (x.formats[0].id = "all"),
  ]) {
    const broken = structuredClone(input);
    edit(broken);
    expect(() => buildPackage(broken, sha)).toThrow();
  }
});
