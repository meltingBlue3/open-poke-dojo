import { expect, test } from "vitest";
import {
  ENGINE_VERSION,
  createMatch,
  advanceMatch,
  restoreMatch,
  replayMatch,
  handRefs,
  type Decision,
  type MatchConfig,
  type GameplayCardId,
  type CardDefinitionId,
  type CardDefinition,
  type AbilitySlotId,
} from "@open-poke-dojo/engine";
import {
  assessDeck,
  assessPair,
  publicPairDecision,
  standardRuleset,
  type AdmissionCatalog,
  type DeckSubmission,
  type SlotReview,
} from "../src/index.js";

const context = {
  region: "CN",
  language: "zh-CN",
  format: "standard" as const,
  mode: "solo_mirror",
  at: "2026-12-19T00:00:00.000Z",
};
function deck(...others: [number, number][]): DeckSubmission {
  const cards = [
    { printId: 209, count: 1 },
    ...others.map(([printId, count]) => ({ printId, count })),
  ];
  cards.push({ printId: 1, count: 60 - cards.reduce((n, e) => n + e.count, 0) });
  return { catalogNamespace: "fixture/audit", cards };
}
function key(n: number) {
  return {
    gameplayId: ("p" + n) as GameplayCardId,
    definitionId: ("d" + n) as CardDefinitionId,
    name: "sample" + n,
  };
}
function slot(
  source: string,
  slotId: string,
  kind: SlotReview["kind"],
  traits: string[] = [],
): SlotReview {
  return { source, slotId, kind, revision: "1", traits, status: "verified" };
}
function insert(c: AdmissionCatalog, n: number, d: CardDefinition, slots: SlotReview[]) {
  c.content.prints[n] = { printId: n, gameplayId: d.gameplayId, formats: ["standard"] };
  c.content.definitions[d.gameplayId] = d;
  c.prints[n] = {
    printId: n,
    gameplayId: d.gameplayId,
    definitionId: d.definitionId,
    revision: "1",
    required: slots.map((s) => s.source),
    attackSources: Object.fromEntries(
      slots
        .filter((s) => s.kind.endsWith("attack"))
        .map((s) => {
          const attacks =
            s.kind === "grant_attack"
              ? d.grantedAttacks
              : d.category === "pokemon"
                ? d.attacks
                : d.asPokemon?.attacks;
          return [s.source, { codes: [...(attacks?.find((a) => a.id === s.slotId)?.cost ?? [])] }];
        }),
    ),
    slots,
    groups: [d.name],
  };
  c.limits[d.name] = d.category === "energy" && d.basic ? null : 4;
}
function basic(n: number) {
  return {
    ...key(n),
    category: "pokemon",
    basic: true,
    hp: 60,
    retreat: 1,
    attribute: 11,
    weakness: null,
    resistance: null,
    attacks: [{ id: "move" + n, name: "attack", damage: 20, cost: [11] }],
    abilities: [],
  } satisfies CardDefinition;
}
function catalog(): AdmissionCatalog {
  const c: AdmissionCatalog = {
    content: { version: "verification", prints: {}, definitions: {} },
    rules: { ...standardRuleset, format: "standard" },
    scope: {
      catalogNamespace: "fixture/audit",
      region: "CN",
      language: "zh-CN",
      modes: ["solo_mirror"],
      effectiveFrom: "2026-12-15T00:00:00.000Z",
      effectiveUntil: "2026-12-20T00:00:00.000Z",
      engineVersion: ENGINE_VERSION,
    },
    prints: {},
    limits: {},
    exclusions: [],
    permissions: [],
    decisions: {},
  };
  insert(c, 1, { ...key(1), category: "energy", basic: true, provides: [1] }, [
    slot("1:B:1", "provide", "energy"),
  ]);
  insert(c, 209, basic(209), [slot("209:D:1", "move209", "attack", ["damage"])]);
  return c;
}
test("CP10 checks the ordered roster and scope before evaluating support or expanding counts", () => {
  const c = catalog(),
    valid = deck();
  expect(assessDeck(c, context, valid)).toMatchObject({
    legal: true,
    total: 60,
    checks: { identity: "passed", construction: "passed", format: "passed", support: "passed" },
  });
  expect(assessDeck(c, { ...context, at: c.scope.effectiveFrom }, valid).legal).toBe(true);
  for (const request of [
    { ...context, mode: "friend_room" },
    { ...context, region: "US" },
    { ...context, at: c.scope.effectiveUntil! },
    { ...context, at: "bad" },
  ]) {
    expect(assessDeck(c, request, valid).checks.format).toBe("failed");
  }
  for (const bad of [
    deck([209, 1]),
    deck([999, 1]),
    { ...valid, catalogNamespace: "local-stage4-v1" },
    deck([1, Number.MAX_SAFE_INTEGER]),
  ]) {
    const r = assessDeck(c, context, bad);
    expect(r.legal).toBe(false);
    expect(r.checks.support).toBe("blocked");
  }
  const missing = assessDeck(c, context, deck([999, 1]));
  expect(missing.issues).toContainEqual({ code: "UNKNOWN_PRINT", line: 2, printId: 999 });
});

test("CP07/25 both sides of a missing or substituted native slot block the whole print", () => {
  const c = catalog();
  const attack = slot("1163:E:1", "move1163", "attack", ["damage", "condition"]);
  const ability = slot("1163:F:1", "voice", "ability", ["harmony"]);
  const card: CardDefinition = {
    ...basic(1163),
    abilities: [{ id: "voice" as AbilitySlotId, name: "voice", rule: "harmony" as const }],
  };
  insert(c, 1163, card, [attack, ability]);
  const r = () => assessDeck(c, context, deck([1163, 1]));
  expect(r().legal).toBe(false);
  card.attacks[0]!.a5Effect = [{ kind: "condition", side: "opponent", spec: { kind: "sleep" } }];
  expect(r().legal).toBe(true);
  ability.status = "blocked";
  expect(r().issues).toContainEqual({
    line: 2,
    printId: 1163,
    code: "DEFINITION_UNSUPPORTED",
    detail: "1163:F:1",
  });
  expect(assessDeck(c, context, deck()).legal).toBe(true);
  ability.status = "verified";
  c.prints[1163]!.slots[1] = slot("1163:D:2", "moveOther", "attack", ["damage"]);
  const mismatch = r();
  expect(mismatch.checks.support).toBe("failed");
  expect(mismatch.issues.map((x) => x.detail)).toEqual(
    expect.arrayContaining(["1163:F:1", "1163:D:2"]),
  );
});

test("CP08/26 separates an item, its in-play ability, attack damage and allocated counters", () => {
  const c = catalog();
  const alt = {
    ...basic(13066),
    attacks: [],
    abilities: [{ id: "lock" as AbilitySlotId, name: "lock", mechanic: "stadium_lock" as const }],
  };
  insert(
    c,
    13066,
    {
      ...key(13066),
      category: "trainer",
      subtype: "item",
      effect: [],
      requires: "none",
      asPokemon: alt,
    },
    [
      slot("13066:T:1", "play", "trainer", ["item", "as_pokemon"]),
      slot("13066:F:1", "lock", "form_ability", ["stadium_lock"]),
    ],
  );
  const hit: CardDefinition = basic(16275);
  hit.attacks[0]!.a5Effect = [{ kind: "allocate_damage_counters", total: 2 }];
  hit.abilities.push({
    id: "suppress" as AbilitySlotId,
    name: "suppress",
    mechanic: "suppress_active",
  });
  insert(c, 16275, hit, [
    slot("16275:E:1", "move16275", "attack", ["damage", "allocate_damage_counters"]),
    slot("16275:F:1", "suppress", "ability", ["suppress_active"]),
  ]);
  const input = deck([13066, 1], [16275, 1]);
  expect(assessDeck(c, context, input).legal).toBe(true);
  alt.abilities.length = 0;
  hit.attacks[0]!.a5Effect = [];
  const denied = assessDeck(c, context, input);
  expect(denied.issues.map((i) => i.detail)).toEqual(
    expect.arrayContaining(["13066:F:1", "16275:E:1"]),
  );
});

test("CP09/10 pins correction evidence to the exact slot and keeps cross-name group limits", () => {
  const c = catalog();
  const gx: CardDefinition = basic(1716);
  const attack = gx.attacks[0]!;
  attack.damage = 200;
  attack.powerKind = "gx";
  attack.cost = [6, 6, 11];
  attack.a5Effect = [{ kind: "gx_survival" }];
  const s = slot("1716:E:3", "move1716", "power_attack", ["damage", "gx_survival"]);
  s.quota = "player:gx";
  const pin = {
    id: "E0766",
    source: "1716:E:3",
    revision: "review.1",
    rawCost: [6, 6, 11, 12],
    rawSha256: "a".repeat(64),
    cost: [6, 6, 11],
  };
  s.correction = pin;
  c.decisions[pin.id] = [pin];
  insert(c, 1716, gx, [s]);
  const raw = c.prints[1716]!.attackSources[s.source]!;
  raw.codes = [6, 6, 11, 12];
  raw.correction = { id: "E0766", rawSha256: pin.rawSha256 };
  const d = deck([1716, 1]);
  expect(assessDeck(c, context, d).legal).toBe(true);
  for (const changed of [
    [6, 6],
    [6, 6, 11, 12],
    [6, 6, 11, 11],
  ]) {
    attack.cost = changed as typeof attack.cost;
    expect(assessDeck(c, context, d).legal).toBe(false);
  }
  attack.cost = [6, 6, 11];
  delete s.correction;
  expect(assessDeck(c, context, d).legal).toBe(false);
  delete c.decisions[pin.id];
  expect(assessDeck(c, context, d).legal).toBe(false);
  s.correction = pin;
  c.decisions[pin.id] = [pin];
  raw.codes = [6, 6, 11, 11];
  expect(assessDeck(c, context, d).legal).toBe(false);
  raw.codes = [6, 6, 11, 12];
  c.decisions[pin.id] = [{ ...pin, cost: [6, 6] }];
  expect(assessDeck(c, context, d).legal).toBe(false);
  c.decisions[pin.id] = [{ ...pin, rawSha256: "b".repeat(64) }];
  expect(assessDeck(c, context, d).issues).toContainEqual({
    code: "CORRECTION_STALE",
    line: 2,
    printId: 1716,
    detail: "1716:E:3",
  });
  delete c.decisions[pin.id];
  expect(assessDeck(c, context, d).legal).toBe(false);
  c.decisions[pin.id] = [{ ...pin, source: "1938:E:3" }];
  expect(assessDeck(c, context, d).legal).toBe(false);
  c.decisions[pin.id] = [pin];
  for (const n of [209, 1716]) c.prints[n]!.groups.push("shared");
  c.limits.shared = 1;
  expect(assessDeck(c, context, d).issues).toContainEqual({
    code: "GROUP_LIMIT",
    line: 2,
    printId: 1716,
    detail: "shared",
  });
  expect(assessDeck(c, context, deck()).legal).toBe(true);
  delete c.limits.shared;
  expect(assessDeck(c, context, deck()).legal).toBe(false);
});
function vstarTool(c: AdmissionCatalog, hostName?: string) {
  const grant = slot("31:T:1/grant", "wish", "grant_ability", ["search"]);
  grant.quota = "player:vstar";
  const tool: CardDefinition = {
    ...key(31),
    category: "trainer",
    subtype: "pokemon_tool",
    effect: [],
    requires: "none",
    ...(hostName ? { hostName } : {}),
    grant: { id: "wish" as AbilitySlotId, name: "wish", mechanic: "search", powerKind: "vstar" },
  };
  insert(c, 31, tool, [slot("31:T:1", "equip", "trainer", ["pokemon_tool"]), grant]);
  return { grant, tool };
}
test("CP08/27 a granted VSTAR ability and native VSTAR power draw on the same player quota", () => {
  const c = catalog();
  const native: CardDefinition = basic(30);
  native.attacks[0]!.powerKind = "vstar";
  const move = slot("30:V:1", "move30", "power_attack", ["damage"]);
  move.quota = "player:vstar";
  insert(c, 30, native, [move]);
  const { grant } = vstarTool(c);
  const input = deck([30, 1], [31, 1]);
  expect(assessDeck(c, context, input).legal).toBe(true);
  grant.quota = "entity";
  expect(assessDeck(c, context, input).legal).toBe(false);
  grant.quota = "player:vstar";
  move.kind = "attack";
  expect(assessDeck(c, context, input).legal).toBe(false);
  move.kind = "power_attack";
  c.prints[31]!.slots.pop();
  c.prints[31]!.required.pop();
  expect(assessDeck(c, context, input).legal).toBe(false);
});

function loan(c: AdmissionCatalog) {
  insert(
    c,
    188,
    {
      ...key(188),
      category: "trainer",
      subtype: "supporter",
      effect: [{ kind: "optional", nodes: [{ kind: "borrow", from: "rival_hand" }] }],
      requires: "none",
    },
    [slot("188:T:1", "outer", "trainer", ["supporter", "optional", "borrow:rival_hand"])],
  );
  insert(
    c,
    101,
    {
      ...key(101),
      category: "trainer",
      subtype: "supporter",
      effect: [{ kind: "end_requirement", match: "exempt" }],
      requires: "none",
    },
    [slot("101:T:1", "inner", "trainer", ["supporter", "end_requirement"])],
  );
}
function permit(
  from: string,
  to: string,
  via: AdmissionCatalog["permissions"][number]["via"],
): AdmissionCatalog["permissions"][number] {
  return {
    id: from + ">" + to + "/" + via,
    ...(via === "rival_hand" || via === "borrow_rewritten" ? { node: "0.nodes.0" } : {}),
    from,
    to,
    fromDefinitionRevision: "1",
    toDefinitionRevision: "1",
    fromRevision: "1",
    toRevision: "1",
    via,
    status: "verified",
  };
}
test("CP28/30 a private rival hand path survives optional nodes, seat reversal and a positive neighbour", () => {
  const c = catalog();
  loan(c);
  const outer = deck([188, 1]),
    inner = deck([101, 1]);
  const pair = (A = outer, B = inner) => assessPair(c, context, { A, B });
  expect(assessDeck(c, context, outer).legal && assessDeck(c, context, inner).legal).toBe(true);
  const unknown = pair();
  expect(unknown.code).toBe("PAIR_UNPROVEN");
  expect(unknown.paths).toContainEqual(
    expect.objectContaining({
      actor: "A",
      owner: "B",
      source: "101:T:1",
      via: "rival_hand",
      zone: "hand",
      window: "M",
      caller: "188:T:1",
      private: true,
      node: "0.nodes.0",
    }),
  );
  expect(publicPairDecision(unknown)).toEqual({ eligible: false, code: "PAIR_UNAVAILABLE" });
  expect(pair(deck([188, 1], [101, 1]), deck()).code).toBe("ELIGIBLE");
  expect(pair(outer, deck()).code).toBe("ELIGIBLE");
  c.permissions.push(permit("188:T:1", "101:T:1", "rival_hand"));
  const ok = pair();
  expect(ok.eligible).toBe(true);
  expect(ok.copies).toHaveLength(120);
  expect(ok.copies[1]).toEqual({ id: "A:2:1", line: 2, copy: 1, owner: "A", printId: 188 });
  c.exclusions.push({
    id: "Y06",
    all: [
      { source: "188:T:1", actor: "self" },
      { source: "101:T:1", via: "rival_hand", actor: "self", owner: "other", caller: "188:T:1" },
    ],
    verdict: "restricted",
  });
  for (const denied of [pair(), pair(inner, outer)]) {
    expect(denied.code).toBe("PAIR_RESTRICTED");
    expect(denied.issues).toContainEqual(
      expect.objectContaining({ id: "Y06", paths: expect.any(Array) }),
    );
    expect(publicPairDecision(denied)).toEqual(publicPairDecision(unknown));
    expect(denied).not.toHaveProperty("bundle");
  }
  expect(pair(outer, deck()).code).toBe("ELIGIBLE");
  expect(assessPair(c, context, { A: deck(), B: deck() }, { budget: 2 }).code).toBe(
    "PAIR_UNPROVEN",
  );
  expect(assessPair(c, context, { A: deck(), B: deck([999, 1]) }).code).toBe("DECK_INVALID");
});

test("CP29 Y06 direct rewriting and reading separately do not authorize a rewritten loan", () => {
  const c = catalog();
  loan(c);
  insert(
    c,
    650,
    {
      ...basic(650),
      attacks: [],
      abilities: [{ id: "quill" as AbilitySlotId, name: "rewrite", rule: "rewrite" }],
    },
    [slot("650:F:1", "quill", "ability", ["rewrite"])],
  );
  c.permissions.push(
    permit("188:T:1", "101:T:1", "rival_hand"),
    permit("650:F:1", "101:T:1", "rewrite"),
  );
  const input = { A: deck([188, 1], [650, 1]), B: deck([101, 1]) };
  const result = () => assessPair(c, context, input);
  expect(result().code).toBe("PAIR_UNPROVEN");
  for (const x of [
    { ...input, A: deck([650, 1]) },
    { ...input, A: deck([188, 1]) },
    { ...input, B: deck() },
  ]) {
    expect(assessPair(c, context, x).code).toBe("ELIGIBLE");
  }
  c.permissions.push({
    ...permit("188:T:1", "101:T:1", "borrow_rewritten"),
    rewriter: "650:F:1",
    rewriterRevision: "1",
    rewriterDefinitionRevision: "1",
  });
  expect(result().eligible).toBe(true);
  expect(
    result()
      .paths.filter((x) => x.source === "101:T:1")
      .map((x) => x.via),
  ).toEqual(["native", "rival_hand", "rewrite", "borrow_rewritten"]);
  c.exclusions.push({
    id: "three",
    verdict: "unproven",
    all: [
      { source: "650:F:1", actor: "self" },
      { source: "188:T:1", actor: "self" },
      { source: "101:T:1", owner: "other", via: "rival_hand" },
    ],
  });
  expect(result().code).toBe("PAIR_UNPROVEN");
  for (const x of [
    { ...input, A: deck([650, 1]) },
    { ...input, A: deck([188, 1]) },
    { ...input, B: deck() },
  ]) {
    expect(assessPair(c, context, x).code).toBe("ELIGIBLE");
  }
  c.exclusions[0]!.all[0]!.source = "missing";
  expect(assessPair(c, context, { A: deck(), B: deck() }).code).toBe("PAIR_UNPROVEN");
});
test("CP29 Y pair play needs two copies on one side, never two paths or two seats", () => {
  const c = catalog();
  insert(
    c,
    462,
    {
      ...key(462),
      category: "trainer",
      subtype: "item",
      pairPlayCount: 2,
      requires: "none",
      effect: [],
    },
    [slot("462:T:1", "pair", "trainer", ["item", "pair:2"])],
  );
  const hit: CardDefinition = basic(4828);
  hit.attacks[0]!.a5Effect = [{ kind: "trainer_lock" }];
  insert(c, 4828, hit, [slot("4828:E:1", "move4828", "attack", ["damage", "trainer_lock"])]);
  const pair = (A: DeckSubmission, B: DeckSubmission) => assessPair(c, context, { A, B });
  expect(pair(deck([462, 2]), deck([4828, 1])).code).toBe("PAIR_UNPROVEN");
  expect(pair(deck([462, 1]), deck([4828, 1], [462, 1])).eligible).toBe(true);
  expect(pair(deck([462, 2]), deck()).eligible).toBe(true);
  c.rules.trainerCheck = true;
  expect(pair(deck([462, 2]), deck()).code).toBe("PAIR_UNPROVEN");
  c.rules.trainerCheck = false;
  c.exclusions.push({
    id: "multiplicity",
    verdict: "restricted",
    all: [
      { source: "462:T:1", actor: "self", minimum: 2 },
      { source: "4828:E:1", actor: "other", window: "A5" },
    ],
  });
  expect(pair(deck([462, 2]), deck([4828, 1])).code).toBe("PAIR_RESTRICTED");
  expect(pair(deck([462, 1]), deck([4828, 1], [462, 1])).eligible).toBe(true);
});
test("CP30 unverified costs cannot be pruned, non-hand loans keep their own body and branch index", () => {
  const c = catalog();
  loan(c);
  const source = c.content.definitions.p188!;
  const target = c.content.definitions.p101!;
  if (source.category !== "trainer" || target.category !== "trainer") throw Error();
  source.effect = [
    {
      kind: "choose_one",
      branches: [
        [{ kind: "borrow", from: "rival_discard" }],
        [{ kind: "borrow", from: "rival_hand" }],
      ],
    },
  ];
  c.prints[188]!.slots[0]!.traits = [
    "supporter",
    "choose_one",
    "borrow:rival_discard",
    "borrow:rival_hand",
  ];
  c.permissions.push(
    { ...permit("188:T:1", "101:T:1", "rival_hand"), node: "0.branches.1.0" },
    { ...permit("188:T:1", "101:T:1", "rival_discard"), node: "0.branches.0.0" },
  );
  const check = () => assessPair(c, context, { A: deck([188, 1]), B: deck([101, 1]) });
  const ok = check();
  expect(ok.eligible).toBe(true);
  expect(ok.paths.filter((p) => p.caller === "188:T:1").map((p) => [p.zone, p.node])).toEqual([
    ["discard", "0.branches.0.0"],
    ["hand", "0.branches.1.0"],
  ]);
  target.effect.unshift({ kind: "pay_discard_cost", count: 2 });
  c.prints[101]!.slots[0]!.traits.splice(1, 0, "pay_discard_cost");
  expect(check().code).toBe("PAIR_UNPROVEN");
  target.effect = [{ kind: "optional", nodes: [{ kind: "borrow", from: "own_hand" }] }];
  c.prints[101]!.slots[0]!.traits = ["supporter", "optional", "borrow:own_hand"];
  expect(check().issues.some((x) => x.reason === "unproven_loan")).toBe(true);
});

test("CP27 quota, host and supplying attachment survive evolution. An unrelated host is not excluded", () => {
  const c = catalog();
  const next: CardDefinition = {
    ...basic(40),
    ruleTags: ["V"],
    basic: false,
    stage: "stage1",
    evolvesFrom: "sample209",
  };
  next.attacks[0]!.powerKind = "vstar";
  const move = slot("40:V:1", "move40", "power_attack", ["damage"]);
  move.quota = "player:vstar";
  insert(c, 40, next, [move]);
  const { tool } = vstarTool(c, "sample40");
  c.permissions.push(
    permit("209:D:1", "40:V:1", "evolution"),
    permit("40:V:1", "31:T:1/grant", "grant"),
  );
  const check = () => assessPair(c, context, { A: deck([31, 1], [40, 1], [50, 1]), B: deck() });
  insert(c, 50, { ...basic(50), ruleTags: ["V"] }, [
    slot("50:D:1", "move50", "attack", ["damage"]),
  ]);
  expect(check().eligible).toBe(true);
  const shared = check().paths.filter((p) => p.quota === "player:vstar");
  expect(shared.map((p) => p.quotaKey)).toEqual(["A:player:vstar", "A:player:vstar"]);
  expect(shared.map((p) => [p.via, p.actor, p.host, p.entity])).toEqual([
    ["evolution", "A", "A:1:1", "A:3:1"],
    ["grant", "A", "A:1:1", "A:2:1"],
  ]);
  c.exclusions = [
    {
      id: "main",
      verdict: "restricted",
      all: [{ source: "31:T:1/grant", window: "M", role: "pokemon_tool" }],
    },
  ];
  expect(check().code).toBe("PAIR_RESTRICTED");
  c.exclusions = [
    {
      id: "same",
      verdict: "restricted",
      all: [
        { source: "40:V:1", sameHost: "one" },
        { source: "31:T:1/grant", sameHost: "one" },
      ],
    },
  ];
  expect(check().code).toBe("PAIR_RESTRICTED");
  tool.hostName = "sample50";
  expect(check().code).toBe("PAIR_UNPROVEN");
  c.permissions.push(permit("50:D:1", "31:T:1/grant", "grant"));
  expect(check().code).toBe("ELIGIBLE");
  c.prints[50]!.slots[0]!.revision = "2";
  expect(check().code).toBe("PAIR_UNPROVEN");
});
test("CP28/31 strict admission preserves existing content exclusions, engine conflicts, ordered rosters and isolation", () => {
  const c = catalog();
  function add(n: number, rule: "gas" | "suppress_active") {
    const id = ("t" + n) as AbilitySlotId;
    insert(
      c,
      n,
      {
        ...basic(n),
        attacks: [],
        abilities: [{ id, name: id, ...(rule === "gas" ? { rule } : { mechanic: rule }) }],
      },
      [slot(n + ":F:1", id, "ability", [rule])],
    );
  }
  add(101, "gas");
  add(102, "suppress_active");
  const pair = (A: DeckSubmission, B: DeckSubmission) => assessPair(c, context, { A, B });
  expect(pair(deck([101, 1]), deck([102, 1])).code).toBe("PAIR_UNPROVEN");
  expect(pair(deck([101, 1], [102, 1]), deck()).code).toBe("ELIGIBLE");
  c.content.unresolvedCombinations = [[key(101).definitionId, key(102).definitionId]];
  expect(pair(deck([101, 1], [102, 1]), deck()).code).toBe("PAIR_RESTRICTED");
  const ok = pair(deck([101, 2]), deck());
  if (!ok.eligible) throw Error();
  expect(ok.bundle.rules.strictCombinationAdmission).toBe(true);
  expect(ok.bundle.rosters.A.slice(0, 5)).toEqual([209, 101, 101, 1, 1]);
  expect(Object.keys(ok.bundle.content.definitions)).toEqual(["p1", "p101", "p209"]);
  expect(ok.bundle.content.prints[102]).toBeUndefined();
  expect(publicPairDecision(ok)).toEqual({ eligible: true, code: "ELIGIBLE" });
  c.content.definitions.p101!.name = "mutated";
  expect(ok.bundle.content.definitions.p101!.name).toEqual("sample101");
});

test("CP27 do not invent granted abilities for an ineligible host or charge a borrowed body to its owner", () => {
  const c = catalog();
  loan(c);
  vstarTool(c);
  c.permissions.push(permit("188:T:1", "101:T:1", "rival_hand"));
  const result = assessPair(c, context, { A: deck([188, 1], [31, 1]), B: deck([101, 1]) });
  expect(result.eligible).toBe(true);
  expect(result.paths.some((p) => p.via === "grant")).toBe(false);
  const inner = result.paths.filter((p) => p.source === "101:T:1");
  expect(inner.map((p) => [p.via, p.quotaKey])).toEqual([
    ["native", "B:player:supporter"],
    ["rival_hand", "A:player:supporter"],
  ]);
});
test("CP11 a cyclic effect tree and a self-reported unknown operation fail closed before engine validation", () => {
  const c = catalog();
  loan(c);
  const d = c.content.definitions.p188!;
  if (d.category !== "trainer") throw Error();
  const result = () => assessPair(c, context, { A: deck([188, 1]), B: deck() });
  d.effect = [{ kind: "unimplemented" } as never];
  c.prints[188]!.slots[0]!.traits = ["supporter", "unimplemented"];
  expect(result().code).toBe("DECK_INVALID");
  d.effect = [{ kind: "optional", nodes: [] }];
  const root = d.effect[0]!;
  if (root.kind !== "optional") throw Error();
  root.nodes = d.effect;
  expect(result().code).toBe("DECK_INVALID");
});

test("CP27–30 attachments are supplied by plain energy and survive evolution of a named host", () => {
  const c = catalog();
  const input = { A: deck(), B: deck() };
  c.exclusions.push({
    id: "attached",
    verdict: "restricted",
    all: [
      { source: "1:B:1", via: "attachment", sameHost: "body", minimum: 2 },
      { source: "209:D:1", via: "native", sameHost: "body" },
    ],
  });
  expect(assessPair(c, context, input).code).toBe("PAIR_RESTRICTED");
  c.exclusions = [];
  const evolved: CardDefinition = {
    ...basic(40),
    basic: false,
    stage: "stage1",
    evolvesFrom: "sample209",
    ruleTags: ["V"],
  };
  insert(c, 40, evolved, [slot("40:D:1", "move40", "attack", ["damage"])]);
  const { tool } = vstarTool(c, "sample209");
  c.permissions.push(permit("209:D:1", "40:D:1", "evolution"));
  const check = () => assessPair(c, context, { A: deck([31, 1], [40, 1]), B: deck() });
  expect(check().code).toBe("PAIR_UNPROVEN");
  c.permissions.push(permit("40:D:1", "31:T:1/grant", "grant"));
  const result = check();
  expect(result.eligible).toBe(true);
  const grant = result.paths.find((p) => p.via === "grant")!;
  expect(grant).toMatchObject({ host: "A:1:1", source: "31:T:1/grant", caller: "40:D:1" });
  const attachment = result.paths[grant.parents[1]!]!;
  expect(attachment.via).toBe("attachment");
  expect(result.paths[attachment.parents[1]!]!.source).toBe("209:D:1");
  c.exclusions.push({
    id: "inherited",
    verdict: "restricted",
    all: [{ source: "31:T:1/grant", via: "grant" }],
  });
  expect(check().code).toBe("PAIR_RESTRICTED");
  tool.hostName = "never";
  expect(check().eligible).toBe(true);
});
test("CP30 an unresolved alternate entry or form without a host proof cannot bypass a private loan", () => {
  const c = catalog();
  loan(c);
  const d: CardDefinition = { ...basic(40), basic: false, stage: "stage1", evolvesFrom: "absent" };
  d.attacks[0]!.a5Effect = [{ kind: "borrow", from: "rival_hand" }];
  insert(c, 40, d, [slot("40:E:1", "move40", "attack", ["damage", "borrow:rival_hand"])]);
  const r = () => assessPair(c, context, { A: deck([40, 1]), B: deck([101, 1]) });
  expect(r().eligible).toBe(true);
  for (const setup of ["active", "second", "optional"] as const) {
    d.setup = setup;
    expect(r().code).toBe("PAIR_UNPROVEN");
  }
  delete d.setup;
  d.prizeEffect = "dream";
  expect(r().code).toBe("PAIR_UNPROVEN");
  delete d.prizeEffect;
  d.stage = "stage2";
  d.skipFrom = "sample209";
  expect(r().eligible).toBe(true);
  insert(
    c,
    99,
    { ...key(99), category: "trainer", subtype: "item", effect: [], requires: "none", candy: true },
    [slot("99:T:1", "candy", "trainer", ["item"])],
  );
  expect(assessPair(c, context, { A: deck([40, 1], [99, 1]), B: deck([101, 1]) }).code).toBe(
    "PAIR_UNPROVEN",
  );
});
test("CP11/30 bound expanded repeats and reject unrecognized nested fields before engine traversal", () => {
  const c = catalog();
  loan(c);
  const d = c.content.definitions.p188!;
  if (d.category !== "trainer") throw Error();
  const result = () => assessPair(c, context, { A: deck([188, 1]), B: deck() });
  d.effect = [
    {
      kind: "repeat",
      count: 4096,
      nodes: [{ kind: "repeat", count: 4096, nodes: [{ kind: "pause" }] }],
    },
  ];
  c.prints[188]!.slots[0]!.traits = ["supporter", "repeat", "repeat", "pause"];
  expect(result().code).toBe("DECK_INVALID");
  d.effect = [{ kind: "pause", nodes: [{ kind: "pause" }] } as never];
  c.prints[188]!.slots[0]!.traits = ["supporter", "pause", "pause"];
  expect(result().code).toBe("DECK_INVALID");
  d.effect = [{ kind: "repeat", count: 2, nodes: [{ kind: "pause" }] }];
  c.prints[188]!.slots[0]!.traits = ["supporter", "repeat", "pause"];
  expect(result().eligible).toBe(true);
});
test("CP11/30 charge generated sequences and empty branch entries on each iteration", () => {
  const c = catalog();
  loan(c);
  const d = c.content.definitions.p188!;
  if (d.category !== "trainer") throw Error();
  const result = () => assessPair(c, context, { A: deck([188, 1]), B: deck() });
  const review = c.prints[188]!.slots[0]!;
  for (const kind of ["choose_order", "choose_one"] as const) {
    // Exactly 4096: repeat, 1023 generated sequences, 1023 choices with
    // two branch entries apiece, and three following statements.
    d.effect = [
      { kind: "repeat", count: 1023, nodes: [{ kind, branches: [[], []] }] },
      { kind: "pause" },
      { kind: "pause" },
      { kind: "pause" },
    ];
    review.traits = ["supporter", "repeat", kind, "pause", "pause", "pause"];
    expect(result().eligible).toBe(true);
    d.effect.push({ kind: "pause" });
    review.traits.push("pause");
    expect(result().code).toBe("DECK_INVALID");
  }
  d.effect = [{ kind: "repeat", count: 4096, nodes: [] }];
  review.traits = ["supporter", "repeat"];
  expect(result().code).toBe("DECK_INVALID");
  d.effect = [
    { kind: "repeat", count: 68, nodes: [{ kind: "for_each", side: "self", nodes: [] }] },
  ];
  review.traits = ["supporter", "repeat", "for_each"];
  expect(result().code).toBe("DECK_INVALID");
});
test("CP11/30 bound coin work before expansion and preserve small repeated checks", () => {
  const c = catalog();
  const d = c.content.definitions.p209!;
  if (d.category !== "pokemon") throw Error();
  const result = (count: number) => {
    d.attacks[0]!.a5Effect = [{ kind: "repeat", count: 8, nodes: [{ kind: "coins", count }] }];
    c.prints[209]!.slots[0]!.traits = ["damage", "repeat", "coins"];
    return assessPair(c, context, { A: deck(), B: deck() });
  };
  expect(result(2).eligible).toBe(true);
  // A second round may be requested. Even a single group must fit within
  // the remaining budget at each invocation, without executing the flips.
  for (const count of [256, Number.MAX_SAFE_INTEGER, 1.5, 0, -1, Infinity])
    expect(result(count).code).toBe("DECK_INVALID");
});
test("CP27/30 an extra concurrent quota cannot hide behind the player quota", () => {
  const c = catalog();
  const d: CardDefinition = {
    ...basic(42),
    attacks: [],
    abilities: [
      {
        id: "both" as AbilitySlotId,
        name: "both",
        mechanic: "search",
        powerKind: "vstar",
        quota: { group: "shared" },
      },
    ],
  };
  insert(c, 42, d, [
    { ...slot("42:V:1", "both", "power_ability", ["search"]), quota: "player:vstar" },
  ]);
  expect(assessDeck(c, context, deck([42, 1])).legal).toBe(false);
  delete d.abilities[0]!.quota;
  expect(assessDeck(c, context, deck([42, 1])).legal).toBe(true);
  c.exclusions.push({
    id: "use",
    all: [{ source: "42:V:1", window: "M", role: "pokemon" }],
    verdict: "restricted",
  });
  expect(assessPair(c, context, { A: deck([42, 1]), B: deck() }).code).toBe("PAIR_RESTRICTED");
});
test("CP27/28 an authorization binds both definition revisions, with a unique reference", () => {
  const c = catalog();
  loan(c);
  const permission = permit("188:T:1", "101:T:1", "rival_hand");
  c.permissions.push(permission);
  const check = () => assessPair(c, context, { A: deck([188, 1]), B: deck([101, 1]) });
  expect(check().eligible).toBe(true);
  c.prints[101]!.revision = "updated";
  expect(check().code).toBe("PAIR_UNPROVEN");
  c.prints[101]!.revision = "1";
  c.permissions.push({ ...permission, via: "rival_discard" });
  expect(check().code).toBe("PAIR_UNPROVEN");
});

test("CP11 two invocations of one template keep separate permissions and recover the second prompt", () => {
  const c = catalog();
  loan(c);
  const template = {
    kind: "sequence" as const,
    nodes: [{ kind: "borrow" as const, from: "rival_hand" as const }],
  };
  insert(
    c,
    92,
    {
      ...key(92),
      category: "trainer",
      subtype: "item",
      requires: "none",
      effect: [template, template],
    },
    [
      slot("92:T:1", "read-twice", "trainer", [
        "item",
        "sequence",
        "borrow:rival_hand",
        "sequence",
        "borrow:rival_hand",
      ]),
    ],
  );
  const pair = () => assessPair(c, context, { A: deck([92, 1]), B: deck([101, 1]) });
  const p = permit("92:T:1", "101:T:1", "rival_hand");
  c.permissions.push({ ...p, id: "first", node: "0.nodes.0" });
  expect(pair().code).toBe("PAIR_UNPROVEN");
  c.permissions.push({ ...p, id: "second", node: "1.nodes.0" });
  const allowed = pair();
  if (!allowed.eligible) throw Error(JSON.stringify(allowed.issues));
  const sites = allowed.paths.filter((p) => p.via === "rival_hand");
  expect(sites.map((p) => [p.node, p.permission])).toEqual([
    ["0.nodes.0", "first"],
    ["1.nodes.0", "second"],
  ]);
  const order = Array.from({ length: 60 }, (_, i) => i);
  const { content, rules, rosters } = allowed.bundle;
  const cfg: MatchConfig = {
    matchId: "two-sites",
    content,
    rules,
    decks: rosters,
    random: { version: "scripted-tape-v1", tape: [true, order, order] },
  };
  let s = createMatch(cfg).state;
  function answer(actorSeat: "A" | "B", decision: Decision) {
    const r = advanceMatch(s, {
      commandId: "answer-" + s.commitVersion,
      actorSeat,
      expectedPromptGeneration: s.observerPromptSeq[actorSeat],
      payload: { type: "decision", decision },
    });
    expect(r.status).toBe("candidate");
    s = r.state;
  }
  answer("A", { kind: "order", choice: "first" });
  for (const seat of ["A", "B"] as const)
    answer(seat, { kind: "placement", active: handRefs(s, seat)[0]!, bench: [] });
  const declared = advanceMatch(s, {
    commandId: "declare",
    actorSeat: "A",
    expectedCommitVersion: s.commitVersion,
    payload: { type: "action", action: { kind: "trainer", cards: [handRefs(s, "A")[0]!] } },
  });
  expect(declared.status).toBe("candidate");
  s = declared.state;
  function current() {
    const [parent, child] = s.stack;
    expect(s.progress.task?.kind).toBe("borrow");
    expect(child!.parentFrameId).toBe(parent!.frameId);
    const path = parent!.stepIndex + ".nodes." + child!.stepIndex;
    return sites.find((p) => p.node === path)?.permission;
  }
  expect(current()).toBe("first");
  const first = s.stack[1]!.frameId;
  answer("A", { kind: "resolve", index: 0 });
  expect(current()).toBe("second");
  expect(s.stack[1]!.frameId).not.toBe(first);
  const loaded = restoreMatch(JSON.parse(JSON.stringify(s)), cfg);
  if (loaded.status !== "restored") throw Error(loaded.status);
  expect(loaded.state.next).toEqual(s.next);
  s = loaded.state;
  expect(current()).toBe("second");
  answer("A", { kind: "resolve", index: 0 });
  expect(s.stack).toHaveLength(0);
  expect(s.players.A.discard).toHaveLength(1);
  expect(replayMatch(cfg, s.inputs, s).status).toBe("verified");
});

test("CP10/30 unknown permission references, unsupported predicates and inconsistent identities never authorize", () => {
  const c = catalog();
  loan(c);
  const pair = () => assessPair(c, context, { A: deck([188, 1]), B: deck([101, 1]) });
  c.permissions.push(
    permit("188:T:1", "101:T:1", "rival_hand"),
    permit("missing", "101:T:1", "rival_hand"),
  );
  expect(pair().code).toBe("PAIR_UNPROVEN");
  c.permissions.pop();
  c.exclusions.push({
    id: "extra",
    all: [{ source: "1:B:1", via: "grant" }],
    verdict: "restricted",
    unless: "ignored",
  } as never);
  expect(pair().code).toBe("PAIR_UNPROVEN");
  c.exclusions = [];
  const support = c.content.definitions.p101!;
  const other = c.content.definitions.p188!;
  support.definitionId = other.definitionId;
  c.prints[101]!.definitionId = other.definitionId;
  expect(pair().eligible).toBe(false);
});
test("CP30 static suppression guard is preserved even if the opposite evolution has no ordinary entry", () => {
  const c = catalog();
  insert(
    c,
    55,
    {
      ...basic(55),
      basic: false,
      stage: "stage1",
      evolvesFrom: "missing",
      attacks: [],
      abilities: [{ id: "field" as AbilitySlotId, name: "field", rule: "gas" }],
    },
    [slot("55:F:1", "field", "ability", ["gas"])],
  );
  insert(
    c,
    56,
    {
      ...basic(56),
      attacks: [],
      abilities: [{ id: "act" as AbilitySlotId, name: "act", mechanic: "suppress_active" }],
    },
    [slot("56:F:1", "act", "ability", ["suppress_active"])],
  );
  const check = () => assessPair(c, context, { A: deck([55, 1]), B: deck([56, 1]) });
  expect(check().code).toBe("PAIR_UNPROVEN");
  expect(assessPair(c, context, { A: deck([55, 1], [56, 1]), B: deck() }).eligible).toBe(true);
});
