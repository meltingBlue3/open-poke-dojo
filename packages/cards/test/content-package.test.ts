import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  normalizeHistoricalPackage,
  buildPackage,
  readPackage,
  canonicalBytes,
} from "../src/index.js";
import { parseDeckList } from "../src/client.js";

const source = () => {
  const data = JSON.parse(
    readFileSync(new URL("../../../content/packages/sample-1.json", import.meta.url), "utf8"),
  );
  Object.assign(data, normalizeHistoricalPackage(data));
  delete data.schemaVersion;
  delete data.sha256;
  return data;
};
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
test("special Energy print text is client-safe display data, separate from the executable rule", () => {
  const input = source();
  const special = {
    print: {
      printId: "cn:12345",
      gameplayId: "heat_test",
      text: "附着后提供1个火能量，火属性宿主的最大HP增加20点。",
    },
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
  input.prints.push(special.print);
  input.revisions.push({ definition: special.definition });
  input.formats[0].playablePrintIds.push(special.print.printId);
  input.formats[0].effectiveDefinitions.push({
    gameplayId: "heat_test",
    definitionId: "heat_test.v1",
  });
  const loaded = readPackage(buildPackage(input, sha), sha);
  expect(loaded.profiles.standard!.catalog["cn:12345"]).toMatchObject({
    energyText: special.print.text,
    attribute: 2,
  });
  expect(loaded.profiles.standard!.catalog["cn:12345"]).not.toHaveProperty("energyProfile");
  expect(loaded.profiles.standard!.catalog["cn:1"]).not.toHaveProperty("energyText");
  expect(loaded.profiles.standard!.catalog["cn:881"]).not.toHaveProperty("energyText");
});
test("a Git package supports multiple prints and slots with no parallel rule metadata", () => {
  const input = source();
  const mon = input.revisions[1];
  input.prints.push({ printId: "cn:900", gameplayId: "eevee" });
  input.formats[0].playablePrintIds.push("cn:900");
  mon.definition.attacks.push({ id: "another", name: "第二招", cost: [1, 1], damage: 50 });
  mon.definition.abilities.push({ id: "one", name: "回复", script: "heal" });
  const bytes = buildPackage(input, sha);
  const { sha256, ...body } = JSON.parse(Buffer.from(bytes).toString());
  expect(sha256).toBe(sha(canonicalBytes(body)));
  const loaded = readPackage(bytes, sha);
  expect(loaded.profiles.standard!.content.prints["cn:900"]!.gameplayId).toBe("eevee");
  expect(loaded.profiles.standard!.catalog["cn:900"]!.attacksSummary).toHaveLength(2);
  expect(loaded.profiles.standard!.catalog["cn:209"]!.abilitiesSummary[0]!.id).toBe("one");
  expect(Object.isFrozen(loaded.profiles.standard!.content.definitions.eevee)).toBe(true);
  input.prints.reverse();
  input.revisions.reverse();
  input.formats[0].playablePrintIds.reverse();
  input.formats[0].effectiveDefinitions.reverse();
  expect(buildPackage(input, sha)).toEqual(bytes);
  expect(() =>
    readPackage(canonicalBytes({ ...body, sha256, version: "different" }), sha),
  ).toThrow();
});
test("invalid declarations, references and unhandled effects fail the build", () => {
  for (const edit of [
    (x: ReturnType<typeof source>) => x.revisions.push(x.revisions[0]),
    (x: ReturnType<typeof source>) =>
      x.revisions[1].definition.attacks.push(x.revisions[1].definition.attacks[0]),
    (x: ReturnType<typeof source>) => x.revisions[2].definition.effect.reverse(),
    (x: ReturnType<typeof source>) => x.revisions[2].definition.effect.push({ kind: "guess" }),
    (x: ReturnType<typeof source>) =>
      x.formats[0].unresolvedCombinations.push(["D0033", "missing"]),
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
  const mon = input.revisions[1].definition;
  mon.abilities.push({
    id: "discount",
    name: "减费",
    staticModifiers: [
      {
        kind: "reduce_colorless_cost",
        scope: "self",
        attackId: "unknown",
        by: "opponent_taken_prizes",
        nonStacking: true,
      },
    ],
  });
  expect(() => buildPackage(input, sha)).toThrow(/INVALID_RULE/);
  mon.abilities[0].staticModifiers[0].attackId = mon.attacks[0].id;
  expect(
    readPackage(buildPackage(input, sha), sha).profiles.standard!.content.definitions.eevee,
  ).toBeDefined();
});

test("all frozen schemaVersion 2 packages load via boundary normalization without altering bytes", () => {
  const dir = new URL("../../../content/packages/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  expect(files).toHaveLength(9);
  for (const file of files) {
    const bytes = readFileSync(new URL(file, dir));
    const raw = JSON.parse(bytes.toString("utf8"));
    expect(raw.schemaVersion).toBe(2);
    const loaded = readPackage(bytes, sha);
    expect(loaded.sha256).toBe(raw.sha256);
    expect(loaded.formats.length).toBeGreaterThan(0);
  }
});

test("active effects require a supported trigger, explicit usage and bounded work without nested costs", () => {
  const look = { kind: "look_top", count: 2 };
  const activation = { trigger: "manual", effect: [look] };
  const valid = { id: "look", name: "查看", quota: "entity", activation };
  for (const fields of [
    { quota: undefined },
    { script: "heal" },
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
        effect: [{ kind: "sequence", repeat: 1000, nodes: [look, look, look, look] }],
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
    input.revisions[1].definition.abilities.push(
      ability.quota ? ability : { id: valid.id, name: valid.name, activation },
    );
    expect(() => buildPackage(input, sha)).toThrow();
  }
  const input = source();
  input.revisions[1].definition.abilities.push(valid);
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
    { kind: "move_hand", count: "all", destination: "top" },
  ]) {
    const input = source();
    input.revisions[2].definition.effect = [node];
    expect(() => buildPackage(input, sha)).toThrow();
  }
});

test("expansion is bounded for trainer text, attacks and grants, including empty branches", () => {
  const nodes = [
    { kind: "sequence", repeat: 100, nodes: [{ kind: "sequence", repeat: 100, nodes: [] }] },
    { kind: "sequence", forEach: "self", nodes: [{ kind: "coins", count: 50 }] },
    { kind: "sequence", repeat: 1000, nodes: [{ kind: "choose", branches: [[], [], []] }] },
    {
      kind: "optional",
      nodes: [
        {
          kind: "sequence",
          repeat: 1000,
          nodes: [
            {
              kind: "random_branch",
              heads: [],
              tails: [{ kind: "move_hand", destination: "discard", count: "all" }],
            },
          ],
        },
      ],
    },
  ];
  for (const effect of nodes) {
    const input = source();
    const attack = input.revisions[1].definition.attacks[0];
    const trainer = input.revisions[2].definition;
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
  ok.revisions[2].definition.effect.push({
    kind: "sequence",
    repeat: 2,
    nodes: [{ kind: "coins", count: 2 }],
  });
  expect(() => readPackage(buildPackage(ok, sha), sha)).not.toThrow();
});

test("a rehashed file cannot bypass rule checks and printing a grant needs no second slot list", () => {
  const input = source();
  const tool = input.revisions[2].definition;
  tool.subtype = "pokemon_tool";
  tool.grant = { id: "power", name: "回复", script: "heal", powerKind: "vstar" };
  tool.grantedAttacks = [{ id: "bonus", name: "借用", cost: [1], damage: 30 }];
  const bytes = buildPackage(input, sha);
  const pkg = readPackage(bytes, sha);
  expect(pkg.profiles.standard!.catalog["cn:881"]!.abilitiesSummary.map((x) => x.id)).toEqual([
    "power",
  ]);
  expect(pkg.profiles.standard!.catalog["cn:881"]!.attacksSummary.map((x) => x.id)).toEqual([
    "bonus",
  ]);
  tool.grantedAttacks[0].id = "power";
  const body = { ...input, schemaVersion: 4 };
  const bad = canonicalBytes({ ...body, sha256: sha(canonicalBytes(body)) });
  expect(() => readPackage(bad, sha)).toThrow(/INVALID_RULE/);
  expect(() => buildPackage(input, sha)).toThrow(/INVALID_RULE/);
});

test("multi-format package resolves explicit print memberships and CSVE1C basic energy fallbacks", () => {
  const input = source();
  input.version = "multi-era-1";
  const std = input.formats[0];
  const historical = {
    ...structuredClone(std),
    id: "era-csv3c",
    name: "无畏太晶 (CSV3C)",
    shortName: "CSV3C 无畏太晶",
    eraId: "CSV3C",
    startsOn: "2025-05-16",
    legalMarks: ["E", "F", "G"],
  };
  std.name = "当前标准";
  std.legalMarks = ["H", "I", "J"];
  std.playablePrintIds = ["cn:1", "cn:209"];
  std.effectiveDefinitions = std.effectiveDefinitions.filter(
    (r: { gameplayId: string }) => r.gameplayId !== "ball",
  );
  input.formats.push(historical);
  input.prints[0].setCode = "30thDC";
  input.prints[0].collectorNumber = "GRA";
  input.prints.push({ printId: "cn:901", gameplayId: "eevee" });
  historical.playablePrintIds.push("cn:901");
  for (const [printId, setCode, collectorNumber, gameplayId, definitionId, name, attribute] of [
    ["cn:3001", "CSVL2C", "PSY", "psychic", "B05", "基本超能量", 5],
    ["cn:3002", "CS1DC", "WAT", "water", "B03", "基本水能量", 3],
  ] as const) {
    input.prints.push({ printId, setCode, collectorNumber, gameplayId });
    input.revisions.push({
      definition: {
        gameplayId,
        definitionId,
        name,
        category: "energy",
        basic: true,
        provides: [attribute],
      },
    });
    for (const profile of input.formats) {
      profile.playablePrintIds.push(printId);
      profile.effectiveDefinitions.push({ gameplayId, definitionId });
    }
  }
  input.presets = [
    {
      id: "std-plain",
      name: "标准验证",
      accentHex: "#529e53",
      format: "standard",
      cards: [
        { printId: "cn:209", count: 1 },
        { printId: "cn:1", count: 59 },
      ],
    },
    {
      id: "era-ball",
      name: "CSV3C 经典",
      accentHex: "#7952a5",
      format: "era-csv3c",
      cards: [
        { printId: "cn:901", count: 1 },
        { printId: "cn:881", count: 2 },
        { printId: "cn:3001", count: 57 },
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
  for (const f of pkg.formats) {
    expect(pkg.profiles[f]!.content.prints["cn:1"]!.formats).toEqual([f]);
    expect(pkg.profiles[f]!.content.prints["cn:209"]!.formats).toEqual([f]);
  }
  for (const id of ["cn:901", "cn:881"]) {
    expect(pkg.profiles["era-csv3c"]!.content.prints[id]!.formats).toEqual(["era-csv3c"]);
    expect(pkg.profiles.standard!.content.prints[id]).toBeUndefined();
  }

  const parsed = parseDeckList(
    "2 基本草能量 CSVE1C GRA\n3 基本超能量 CSVE1C PSY\n1 基本水能量 CSVE1C WAT",
    pkg.profiles["era-csv3c"]!.catalog,
    "era-csv3c",
  );
  expect(parsed.cards).toEqual([
    { printId: "cn:1", count: 2 },
    { printId: "cn:3001", count: 3 },
    { printId: "cn:3002", count: 1 },
  ]);
  expect(parsed.substitutions).toHaveLength(3);

  // Reject invalid format declarations
  for (const edit of [
    (x: ReturnType<typeof source>) => {
      delete x.formats;
    },
    (x: ReturnType<typeof source>) => x.formats.push(x.formats[0]),
    (x: ReturnType<typeof source>) => x.formats[0].playablePrintIds.push("cn:99999"),
    (x: ReturnType<typeof source>) => (x.presets[0].cards[0].printId = "cn:901"),
    (x: ReturnType<typeof source>) => (x.formats[0].id = "all"),
  ]) {
    const broken = structuredClone(input);
    edit(broken);
    expect(() => buildPackage(broken, sha)).toThrow();
  }
});
