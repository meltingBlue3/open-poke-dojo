import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { buildPackage, readPackage, canonicalBytes } from "../src/index.js";

const source = () =>
  JSON.parse(
    readFileSync(
      new URL("../../../tools/card-content/examples/starter.json", import.meta.url),
      "utf8",
    ),
  );
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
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

test("active effects require a supported trigger, explicit usage and cost-free bounded work", () => {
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
    { kind: "search_deck", filter: "pokemon", max: 1, maxHp: 70 },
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
