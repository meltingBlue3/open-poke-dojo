import { expect, test } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { join } from "node:path";
import ts from "typescript";
import * as wire from "@open-poke-dojo/protocol";
import { clone, lookup } from "@open-poke-dojo/engine";
import { expandDeck } from "@open-poke-dojo/cards";
import {
  CARD_CATALOG,
  standardPlayableContent as content,
  PRESET_DECKS,
} from "@open-poke-dojo/test-utils/verification";
import { standardRuleset } from "@open-poke-dojo/rules";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { runSimulatedMatch } from "@open-poke-dojo/simulator";
test("identity, match modes and room codes", () => {
  expect(wire.TrainerIdSchema.parse("#OPD-1A2B")).toBe("#OPD-1A2B");
  for (const id of ["OPD-1234", "#OPD-abcd", "#OPD-12345"])
    expect(wire.TrainerIdSchema.safeParse(id).success).toBe(false);
  expect(wire.MatchModeSchema.options).toEqual([
    "online_matchmaking",
    "solo_mirror",
    "ai_practice",
    "friend_room",
  ]);
  expect(wire.MatchModeSchema.safeParse("ranked").success).toBe(false);
  expect(wire.FriendRoomJoinSchema.parse({ roomCode: "001-123", deckId: "a" }).roomCode).toBe(
    "001-123",
  );
  expect(wire.RoomCodeSchema.safeParse("123456").success).toBe(false);
});
test("deck CRUD and results reject extra fields", () => {
  const { id, name, format, cards } = PRESET_DECKS[0]!;
  const deck = wire.CreateDeckRequestSchema.parse({ name, format, cards });
  wire.DeckRecordSchema.parse({
    ...deck,
    id,
    owner: "#OPD-1234",
    catalogNamespace: "verification",
    contentVersion: "verification",
    revision: 1,
  });
  wire.UpdateDeckRequestSchema.parse({ id, name, expectedRevision: 1 });
  expect(wire.UpdateDeckRequestSchema.safeParse({ id, name }).success).toBe(false);
  wire.DeleteDeckRequestSchema.parse({ id });
  expect(
    wire.CreateDeckRequestSchema.safeParse({ ...deck, cards: [{ printId: "cn:1", count: 0 }] })
      .success,
  ).toBe(false);
  const result = wire.MatchResultSummarySchema.parse({
    matchId: "game",
    winner: "A",
    stats: { totalDamage: 40, knockouts: 1, supportersPlayed: 0, evolutions: 1 },
    prizeScore: { A: 1, B: 0 },
    keyCardPrintIds: ["cn:1", "cn:2", "cn:3"],
    timeline: [{ turn: 1, seat: "A", events: [] }],
  });
  for (const key of ["elo", "rank", "tier", "ladder"])
    expect(wire.MatchResultSummarySchema.safeParse({ ...result, [key]: 1 }).success).toBe(false);
});
test("actual projected view and input envelopes", () => {
  const ids = expandDeck(PRESET_DECKS[0]!.cards);
  for (const maxCommits of [0, 10]) {
    const { state } = runSimulatedMatch({
      content,
      decks: { A: ids, B: ids },
      seed: 42,
      maxCommits,
    });
    for (const input of state.inputs) {
      if (input.actorSeat === "system" || input.actorSeat === "spectator") continue;
      const cmd = wire.ClientCommandEnvelopeSchema.parse({
        matchId: "game",
        commandId: input.commandId,
        payload: input.payload,
        ...(input.payload.type === "action"
          ? { actionToken: "opaque" }
          : { expectedPromptGeneration: input.expectedPromptGeneration }),
      });
      expect(
        wire.toEngineAdvanceInput(cmd, input.actorSeat, input.expectedCommitVersion ?? 0),
      ).toEqual(input);
    }
    const env = wire.buildBattleViewEnvelope(
      state,
      { role: "player", seat: "A" },
      "solo_mirror",
      () => "opaque",
    );
    const { view } = env;
    for (const patch of [
      { observerRole: { role: "player", seat: "B" } },
      { recentEvents: [{ type: "switched", seat: "A" }] },
      { view: { ...view, viewing: [1] } },
      { view: { ...view, provisionalCoins: [true] } },
      { view: { ...view, window: "X" } },
      { actionCommitVersion: 42 },
    ])
      expect(wire.BattleViewEnvelopeSchema.safeParse({ ...env, ...patch }).success).toBe(false);
    expect(
      wire.BattleViewEnvelopeSchema.safeParse({ ...env, observerRole: { role: "spectator" } })
        .success,
    ).toBe(false);
    expect(
      wire.BattleViewEnvelopeSchema.safeParse({ ...env, view: { ...view, state } }).success,
    ).toBe(false);
  }
  expect(
    wire.ClientCommandEnvelopeSchema.safeParse({
      matchId: "game",
      commandId: "1",
      expectedCommitVersion: 0,
      payload: { type: "auto_continue" },
    }).success,
  ).toBe(false);
});
test("bundle audit includes missing evolution, duplicate slots, costs, deck sizes and pair conflicts", () => {
  const audit = (c = content, decks = PRESET_DECKS) =>
    auditContentBundle(c, CARD_CATALOG, decks, standardRuleset);
  expect(audit().errors).toEqual([]);
  const c = clone(content),
    mon = lookup(c, "cn:212"),
    trainer = lookup(c, "cn:9003");
  if (mon.category !== "pokemon" || trainer.category !== "trainer") throw Error();
  mon.evolvesFrom = "missing";
  mon.attacks.push(mon.attacks[0]!);
  trainer.effect.push({ kind: "pay_discard_cost", count: 1 });
  c.unresolvedCombinations = [
    [lookup(c, "cn:32003").definitionId, lookup(c, "cn:12713").definitionId],
  ];
  const { errors, blockedPairs } = audit(c, [...PRESET_DECKS, { ...PRESET_DECKS[0]!, cards: [] }]);
  expect(blockedPairs).toContain(PRESET_DECKS[0]!.id + "/" + PRESET_DECKS[1]!.id);
  for (const kind of ["slots", "evolution", "deck", "cost"])
    expect(
      errors.some((e) => e.startsWith(kind)),
      kind,
    ).toBe(true);
});
function unsafe(source: string) {
  const tree = ts.createSourceFile("source.ts", source, ts.ScriptTarget.Latest);
  function visit(node: ts.Node): boolean {
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      ["Buffer", "process"].includes(node.expression.text)
    )
      return true;
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const arg = node.arguments[0];
      return (
        !arg || !ts.isStringLiteralLike(arg) || isBuiltin(arg.text) || arg.text.startsWith("node:")
      );
    }
    return ts.forEachChild(node, visit) ?? false;
  }
  return visit(tree);
}
test("browser scan rejects Node globals and computed imports", () => {
  for (const code of ["Buffer.from(x)", "process.env", "import(name)", "import('node:fs')"])
    expect(unsafe(code)).toBe(true);
  expect(unsafe("import('./local.js')")).toBe(false);
});
test("browser sources have no Node imports", () => {
  for (const root of [
    "packages/engine",
    "packages/rules",
    "packages/cards",
    "packages/protocol",
    "tools/simulator",
  ]) {
    const dir = join(root, "src");
    for (const file of readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) =>
      f.endsWith(".ts"),
    )) {
      const path = join(dir, file);
      expect(unsafe(readFileSync(path, "utf8")), path).toBe(false);
      for (const { fileName } of ts.preProcessFile(readFileSync(path, "utf8"), true, true)
        .importedFiles)
        expect(fileName.startsWith("node:") || isBuiltin(fileName), path + " " + fileName).toBe(
          false,
        );
    }
  }
});
