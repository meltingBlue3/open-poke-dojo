import { describe, expect, it } from "vitest";
import { expandDeck, simulateTestHand } from "@open-poke-dojo/cards";
import { PRESET_DECKS, standardPlayableContent } from "@open-poke-dojo/cards/verification";
import { chooseObserverInput, policyFacts } from "@open-poke-dojo/simulator";
import { splitMixSeed, xoshiro128ss, type Decision } from "@open-poke-dojo/engine";
import { LocalMatchController } from "../src/engine/localMatch";
import { buildHudFromProjectedEntity } from "../src/utils/battleHud";
import { verificationCatalog } from "../src/services/verificationCatalog";
import {
  DEFAULT_COSMETICS,
  DEFAULT_SETTINGS,
  sanitizePersistedSlice,
  useDojoStore,
} from "../src/services/dojoStore";
import { checkDeckLegality } from "../src/utils/deckHelpers";

describe("Open Poke Dojo client hardening & engine boundary unit tests", () => {
  it("repairs corrupted or partial localStorage hydration and handles empty decks safely", () => {
    const repaired = sanitizePersistedSlice({
      account: {
        loggedIn: true,
        onboarded: true,
        nickname: "   ",
        avatar: "invalid-type",
        trainerId: "bad-id",
        defaultDeckId: "non-existent-deck",
        cosmetics: { cardBackId: "invalid", playmatId: "polar-starlight" },
        settings: { volume: 999, dragSensitivity: -3, animationSpeed: "fast" },
      },
      decks: [],
      editingDeckId: "missing-deck",
    });

    expect(repaired.decks).toEqual([]);
    expect(repaired.account.defaultDeckId).toBe("");
    expect(repaired.editingDeckId).toBe("");
    expect(repaired.account.nickname).toBe("道馆训练家");
    expect(repaired.account.avatar).toBe("fire");
    expect(repaired.account.trainerId).toBe("#OPD-3K8N");
    expect(repaired.account.cosmetics.cardBackId).toBe(DEFAULT_COSMETICS.cardBackId);
    expect(repaired.account.cosmetics.playmatId).toBe("polar-starlight");
    expect(repaired.account.settings.volume).toBe(DEFAULT_SETTINGS.volume);
    expect(repaired.account.settings.dragSensitivity).toBe(DEFAULT_SETTINGS.dragSensitivity);
    expect(repaired.account.settings.animationSpeed).toBe("fast");
  });

  it("encapsulates MatchState, blocks AI seat spoofing, and rejects stale actionTokens", () => {
    const deckA = PRESET_DECKS[0]!;
    const deckB = PRESET_DECKS[1]!;
    const ctrl = new LocalMatchController({
      matchId: "unit-ai-1",
      mode: "ai_practice",
      format: "standard",
      deckA: deckA.cards,
      deckB: deckB.cards,
      deckAName: deckA.name,
      deckBName: deckB.name,
      seatAName: "测试员",
      seatBName: "AI",
      seed: 424242,
    });

    const snap0 = ctrl.getSnapshot();
    // Must never expose raw MatchState, seed, commitVersion, or Seat B hand in AI practice
    expect("state" in snap0).toBe(false);
    expect("seed" in snap0).toBe(false);
    expect(snap0.activeSeat).toBe("A");
    expect(snap0.envelope.view.players.B.hand).toBeNull();

    // Reject external commands targeting AI-controlled Seat B
    const spoofAck = ctrl.submitCommand("B", {
      matchId: "unit-ai-1",
      commandId: "spoof-b",
      expectedPromptGeneration: 1,
      payload: { type: "decision", decision: { kind: "order", choice: "first" } },
    });
    expect(spoofAck.status).toBe("rejected");

    // Advance prematch cleanly into turn 1 live battle
    for (let guard = 0; guard < 30; guard += 1) {
      const cur = ctrl.getSnapshot();
      if (cur.envelope.view.turn > 0 && cur.envelope.actionToken) break;
      if (cur.envelope.prompt) {
        const p = cur.envelope.prompt;
        const decision: Decision =
          p.kind === "order"
            ? { kind: "order", choice: "first" }
            : p.kind === "placement"
              ? { kind: "placement", active: String(p.options[0]!), bench: [] }
              : p.kind === "bonus"
                ? { kind: "bonus", count: 0 }
                : { kind: "supplement", bench: [] };
        ctrl.submitCommand("A", {
          matchId: "unit-ai-1",
          commandId: `setup-${guard}`,
          expectedPromptGeneration: p.generation,
          payload: { type: "decision", decision },
        });
      } else if (ctrl.isAiTurnOrPrompt()) {
        ctrl.stepAiOnce();
      }
    }

    const battleSnap = ctrl.getSnapshot();
    expect(battleSnap.envelope.view.turn).toBeGreaterThanOrEqual(1);
    const firstToken = battleSnap.envelope.actionToken;
    expect(firstToken).toBeTruthy();

    // Pass turn using valid token -> accepted
    const passAck = ctrl.submitCommand("A", {
      matchId: "unit-ai-1",
      commandId: "pass-1",
      actionToken: firstToken!,
      payload: { type: "action", action: { kind: "pass" } },
    });
    expect(passAck.status).toBe("accepted");

    // Reusing the old actionToken must be rejected as stale (never silently rewritten!)
    const staleAck = ctrl.submitCommand("A", {
      matchId: "unit-ai-1",
      commandId: "pass-stale",
      actionToken: firstToken!,
      payload: { type: "action", action: { kind: "pass" } },
    });
    expect(staleAck.status).toBe("stale");

    // Result summary must only contain observed prints and never fabricate non-present prints
    const summary = ctrl.buildResultSummary();
    expect(summary.stats.knockouts).toBe(0);
    expect(summary.keyCardPrintIds.length).toBeLessThanOrEqual(3);
  });

  it("computes accurate boosted max HP and damage counters for 大护符 (+50 HP)", () => {
    // Print 209 = 伊布 (base HP 60), Print 30021 = 大护符 (+50 HP)
    const hudWithCharm = buildHudFromProjectedEntity(verificationCatalog, {
      print: 209,
      hp: 90,
      statuses: [],
      roles: ["pokemon_tool", "basic_energy"],
      forms: [[209]],
      attachments: [30021, 2],
    });
    expect(hudWithCharm.maxHp).toBe(110);
    expect(hudWithCharm.hpBonus).toBe(50);
    expect(hudWithCharm.remainingHp).toBe(90);
    expect(hudWithCharm.maxHp - hudWithCharm.remainingHp).toBe(20);
    expect(hudWithCharm.toolCount).toBe(1);
    expect(hudWithCharm.energyCodes).toEqual([2]);

    // After removing 大护符, remaining HP drops by 50 -> 40/60 (still 20 damage)
    const hudWithoutCharm = buildHudFromProjectedEntity(verificationCatalog, {
      print: 209,
      hp: 40,
      statuses: [],
      roles: ["basic_energy"],
      forms: [[209]],
      attachments: [2],
    });
    expect(hudWithoutCharm.maxHp).toBe(60);
    expect(hudWithoutCharm.hpBonus).toBeUndefined();
    expect(hudWithoutCharm.maxHp - hudWithoutCharm.remainingHp).toBe(20);
  });

  it("synchronizes repeated consecutive deck edits via deckRevision and protects active matches", () => {
    useDojoStore.getState().restoreStarterDecks();
    const deckId = PRESET_DECKS[0]!.id;
    const rev0 = useDojoStore.getState().deckRevision;

    // 3 consecutive quantity edits on print 2 (基本火能量)
    const adjustFire = (delta: number) => {
      const cur = useDojoStore.getState().decks.find((d) => d.id === deckId)!;
      const nextCards = cur.cards.map((c) =>
        c.printId === 2 ? { ...c, count: c.count + delta } : c,
      );
      useDojoStore.getState().updateDeck(deckId, { cards: nextCards });
    };

    adjustFire(-1);
    expect(useDojoStore.getState().deckRevision).toBe(rev0 + 1);
    expect(
      checkDeckLegality(
        useDojoStore.getState().decks.find((d) => d.id === deckId)!.cards,
        "standard",
      ).legal,
    ).toBe(false);

    adjustFire(-1);
    expect(useDojoStore.getState().deckRevision).toBe(rev0 + 2);
    expect(
      checkDeckLegality(
        useDojoStore.getState().decks.find((d) => d.id === deckId)!.cards,
        "standard",
      ).totalCards,
    ).toBe(58);

    adjustFire(2);
    expect(useDojoStore.getState().deckRevision).toBe(rev0 + 3);
    const restoredDeck = useDojoStore.getState().decks.find((d) => d.id === deckId)!;
    expect(checkDeckLegality(restoredDeck.cards, "standard").legal).toBe(true);

    // Test hand simulation works immediately on updated deck
    const hand = simulateTestHand(expandDeck(restoredDeck.cards), standardPlayableContent, 999);
    expect(hand.hand).toHaveLength(7);
    expect(hand.prizes).toHaveLength(6);

    // Active match replacement guard
    useDojoStore.getState().clearActiveMatch();
    const started = useDojoStore.getState().startMatch({
      mode: "solo_mirror",
      format: "standard",
      deckAId: PRESET_DECKS[0]!.id,
      deckBId: PRESET_DECKS[1]!.id,
      seed: 101,
    });
    expect(started).toBe(true);

    const blocked = useDojoStore.getState().startMatch({
      mode: "ai_practice",
      format: "standard",
      deckAId: PRESET_DECKS[0]!.id,
      deckBId: PRESET_DECKS[2]!.id,
      seed: 202,
    });
    expect(blocked).toBe(false);
    expect(useDojoStore.getState().pendingMatchRequest?.mode).toBe("ai_practice");

    useDojoStore.getState().confirmReplaceMatch();
    expect(useDojoStore.getState().pendingMatchRequest).toBeNull();
    expect(useDojoStore.getState().activeMatch?.mode).toBe("ai_practice");
    useDojoStore.getState().clearActiveMatch();
  });

  it("completes a full deterministic AI practice match to real engine victory with accurate stats", () => {
    const deckA = PRESET_DECKS[0]!;
    const deckB = PRESET_DECKS[1]!;
    const ctrl = new LocalMatchController({
      matchId: "unit-full-win",
      mode: "ai_practice",
      format: "standard",
      deckA: deckA.cards,
      deckB: deckB.cards,
      deckAName: deckA.name,
      deckBName: deckB.name,
      seatAName: "人类测试",
      seatBName: "战术 AI",
      aiDifficulty: "tactical",
      seed: 202605,
    });

    let words = splitMixSeed(202605, 1);
    const rngA = () => {
      const next = xoshiro128ss(words);
      words = next.seed;
      return next.value / 2 ** 32;
    };

    for (let step = 0; step < 600; step += 1) {
      const snap = ctrl.getSnapshot();
      if (snap.ended) break;

      if (snap.envelope.prompt || snap.envelope.legalActions.length > 0) {
        const payload = chooseObserverInput(
          snap.envelope.view,
          "A",
          "tactical",
          rngA,
          policyFacts(standardPlayableContent),
        );
        if (payload.type === "action") {
          const ack = ctrl.submitCommand("A", {
            matchId: snap.matchId,
            commandId: `a-act-${step}`,
            actionToken: snap.envelope.actionToken!,
            payload,
          });
          expect(ack.status).toBe("accepted");
        } else if (payload.type === "decision") {
          const ack = ctrl.submitCommand("A", {
            matchId: snap.matchId,
            commandId: `a-dec-${step}`,
            expectedPromptGeneration: snap.envelope.prompt!.generation,
            payload,
          });
          expect(ack.status).toBe("accepted");
        }
      } else if (ctrl.isAiTurnOrPrompt()) {
        const res = ctrl.stepAiOnce();
        expect(res.stepped).toBe(true);
      } else {
        break;
      }
    }

    const finalSnap = ctrl.getSnapshot();
    expect(finalSnap.ended).toBe(true);
    expect(finalSnap.concededBy).toBeNull();
    const summary = ctrl.buildResultSummary();
    expect(["A", "B"]).toContain(summary.winner);
    expect(summary.stats.totalDamage).toBeGreaterThan(0);
    expect(summary.stats.knockouts).toBeGreaterThan(0);
    expect(summary.keyCardPrintIds.length).toBeGreaterThan(0);
    expect(summary.timeline.length).toBeGreaterThan(0);
  });
});
