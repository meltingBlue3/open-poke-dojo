import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { verificationFaces } from "@open-poke-dojo/test-utils/verification";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { readPackage, type CardCatalogEntry } from "@open-poke-dojo/cards";
import {
  lookup,
  readMatch,
  type AttackSlotDefinition,
  type MatchState,
} from "@open-poke-dojo/engine";
import { BattleViewEnvelopeSchema, buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import { currentPrompt, example, opening, step } from "../../../packages/test-utils/src/index.js";
import {
  BattleBoardOverlays,
  type BattleBoardOverlaysProps,
} from "../src/components/battle/BattleBoardOverlays";
import {
  analyzeRetreatState,
  actionSourceSlots,
  actionName,
} from "../src/components/battle/battleTypes";

const player = { role: "player", seat: "A" } as const;
function interrupt(fields: Partial<AttackSlotDefinition>) {
  const c = example();
  c.rules.granular = true;
  const attacker = lookup(c.content, c.decks.A[0]!);
  if (attacker.category !== "pokemon") throw Error("expected Pokemon");
  attacker.attacks = [{ name: "试验", id: "probe", cost: [], damage: 0, ...fields }];
  const s = step(step(opening(c), "A", { kind: "pass" }), "B", { kind: "pass" });
  return step(s, "A", { kind: "attack", attack: "probe" });
}
function expectPresentation(s: MatchState, reason: string, meta: object) {
  const persisted = structuredClone(currentPrompt(s));
  expect(persisted.reason).toBe(reason);
  expect(readMatch(s, player, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    prompt: persisted,
    promptMeta: meta,
  });
  const env = buildBattleViewEnvelope(s, player, "solo_mirror", () => "token");
  expect(BattleViewEnvelopeSchema.parse(env).view).toMatchObject({ promptMeta: meta });
  expect(env.prompt).toEqual(persisted);
  expect(env.view.prompt).toEqual(persisted);
  expect(currentPrompt(s)).toEqual(persisted);
  for (const observer of [{ role: "player", seat: "B" }, { role: "spectator" }] as const) {
    expect(buildBattleViewEnvelope(s, observer, "solo_mirror", () => "token").view).toMatchObject({
      prompt: null,
      promptMeta: null,
    });
  }
}
test("actual prize interruptions preserve persisted reasons and project private presentation metadata", () => {
  const reveal = interrupt({
    preDamageEffect: [{ kind: "behavior", id: "resource.reveal_prize", params: { attribute: 1 } }],
    preDamageCount: { step: 0, per: 50 },
  });
  expectPresentation(reveal, "reveal_prize", { prizeAction: "reveal" });
  const discard = interrupt({
    powerKind: "gx",
    a5Effect: [{ kind: "behavior", id: "prize.energy" }],
  });
  expectPresentation(discard, "discard_prize", { prizeAction: "discard" });
  const target = step(discard, "A", { kind: "choose_option", option: 0 });
  expectPresentation(target, "burst_energy_target", { reason: "attach_prize_energy" });
});

function checkEmbraceUi(card: CardCatalogEntry, abilityName: string) {
  const catalog = { [card.printId]: card };
  const env = buildBattleViewEnvelope(opening(example()), player, "solo_mirror", () => "token");
  const active = env.view.players.A.active;
  if (!active || "faceDown" in active) throw Error("expected live active");
  const selfPlayer = { ...env.view.players.A, active: { ...active, print: card.printId } };
  const scriptId = card.abilitiesSummary[0]!.behavior!;
  expect(actionName(catalog, card.printId, scriptId)).toBe(abilityName);
  const embrace = {
    kind: "card_action" as const,
    scriptId,
    sourceRef: "board-A-0-0",
    targets: [0, 0],
  };
  expect(actionSourceSlots([embrace])).toEqual([0]);
  const noop = () => {};
  const props: BattleBoardOverlaysProps = {
    boardRef: { current: null },
    isMobile: false,
    isSpectator: false,
    seat: "A",
    oppSeat: "B",
    oppName: "B",
    envelope: env,
    catalog,
    selfPlayer,
    oppPlayer: env.view.players.B,
    isMyTurn: true,
    mode: { kind: "context", slot: 0 },
    selected: null,
    activePrompt: null,
    retreatAnalysis: analyzeRetreatState([], selfPlayer.active, []),
    retreatActions: [],
    scriptActions: [embrace],
    legalActions: [embrace],
    scriptChoiceCount: 1,
    validHandTargetCount: 0,
    allocations: [],
    evolveBenchSelected: [],
    overflowBenchSelected: [],
    transferSourceSlot: null,
    transferTargetSlot: null,
    transferHoverSlot: null,
    otherSeatPending: false,
    commandPending: false,
    askAttack: false,
    onSetMode: noop,
    onCancelMode: noop,
    onSubmitDecision: noop,
    onResetAllocations: noop,
    onResetOverflowBench: noop,
    onOpenMobileInspector: noop,
    onSwitchSeat: noop,
    onFireAction: noop,
    onRequestConfirmAttack: noop,
    onToggleRetreatDiscard: noop,
    onStartRetreat: noop,
    onZoomCard: noop,
  };
  expect(renderToStaticMarkup(createElement(BattleBoardOverlays, props))).toContain(
    `特性 · ${abilityName}`,
  );
  expect(
    renderToStaticMarkup(
      createElement(BattleBoardOverlays, {
        ...props,
        mode: { kind: "card_action", sourceSlot: 0, scriptId },
      }),
    ),
  ).toContain(`${abilityName} · 点击己方`);
}
test("catalog metadata drives both UI labels for the frozen pack and for an unrelated ability name", () => {
  const { catalog } = readPackage(
    readFileSync(new URL("../../../content/packages/cn-multi-7.3-a.json", import.meta.url)),
    (bytes) => createHash("sha256").update(bytes).digest("hex"),
  ).profiles.standard!;
  const legacy = catalog["cn:12713"]!;
  expect(legacy.abilitiesSummary[0]).toMatchObject({ name: "精神拥抱", behavior: "embrace" });
  checkEmbraceUi(legacy, "精神拥抱");
  const liveLegacy = verificationFaces()["cn:12713"]!;
  expect(liveLegacy.abilitiesSummary[0]?.behavior).toBe("embrace");
  checkEmbraceUi(liveLegacy, "精神拥抱");
  const custom = {
    ...legacy,
    printId: "cn:76543",
    abilitiesSummary: [
      { id: "CUSTOM_01", name: "自定义充能", text: "说明文本", behavior: "custom-action" },
    ],
  };
  checkEmbraceUi(custom, "自定义充能");
  const noBehavior = {
    ...custom,
    abilitiesSummary: [{ id: "F0058", name: "精神拥抱", text: "说明文本" }],
  };
  expect(actionName({ [custom.printId]: noBehavior }, custom.printId, "other")).toBe(custom.name);
  expect(actionName({}, custom.printId, "missing")).toBe("卡牌效果");
});
