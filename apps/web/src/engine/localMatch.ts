import {
  advanceMatch,
  createMatch,
  readMatch,
  restoreMatch,
  splitMixSeed,
  xoshiro128ss,
  type AdvanceInput,
  type MatchState,
  type SeatId,
} from "@open-poke-dojo/engine";
import { standardRuleset } from "@open-poke-dojo/rules";
import { expandDeck, type DeckCardEntry, type Format } from "@open-poke-dojo/cards";
import { CARD_CATALOG, standardPlayableContent } from "@open-poke-dojo/cards/verification";
import {
  buildBattleViewEnvelope,
  ClientCommandEnvelopeSchema,
  toEngineAdvanceInput,
  type BattleAck,
  type BattleViewEnvelope,
  type ClientCommandEnvelope,
  type MatchMode,
  type ReplayTurnSummary,
} from "@open-poke-dojo/protocol";
import { policyFacts, chooseObserverInput, type Difficulty } from "@open-poke-dojo/simulator";

export interface BattleLogEntry {
  id: string;
  turn: number;
  seat: SeatId | "system";
  text: string;
}

export interface ClientMatchResultSummary {
  matchId: string;
  winner: "A" | "B" | "draw";
  prizeScore: { A: number; B: number };
  stats: {
    totalDamage: number;
    knockouts: number;
    supportersPlayed: number;
    evolutions: number;
  };
  /** Only real printIds observed in the match (0–3 items, never padded with fabricated IDs). */
  keyCardPrintIds: number[];
  timeline: ReplayTurnSummary[];
}

export interface LocalMatchOptions {
  matchId: string;
  mode: MatchMode;
  format: Format;
  deckA: DeckCardEntry[];
  deckB: DeckCardEntry[];
  deckAName: string;
  deckBName: string;
  seatAName: string;
  seatBName: string;
  aiDifficulty?: Difficulty;
  seed?: number;
}

/**
 * Strictly observer-scoped match snapshot exposed to UI / Zustand.
 * Never exposes internal MatchState, RNG seed, commitVersion, or unauthorized seat views.
 */
export interface LocalMatchSnapshot {
  matchId: string;
  mode: MatchMode;
  format: Format;
  deckAName: string;
  deckBName: string;
  seatAName: string;
  seatBName: string;
  aiDifficulty: Difficulty;
  activeSeat: SeatId;
  envelope: BattleViewEnvelope;
  /** In solo_mirror, indicates if the opposite seat currently holds a prompt or turn. */
  otherSeatPending: boolean;
  logs: BattleLogEntry[];
  ended: boolean;
  concededBy: SeatId | null;
  aiError: string | null;
  isRemote?: boolean;
  isSpectator?: boolean;
  roomCode?: string | null;
}

interface IssuedTokenRecord {
  seat: SeatId;
  commitVersion: number;
  observerVersion: number;
}

interface StampedProjectedEvent {
  turn: number;
  event: BattleViewEnvelope["recentEvents"][number];
}

function makePolicyRng(seed: number, stream: number): () => number {
  let words = splitMixSeed(seed, stream);
  return () => {
    const next = xoshiro128ss(words);
    words = next.seed;
    return next.value / 2 ** 32;
  };
}

function cardName(printId: number): string {
  return CARD_CATALOG[printId]?.name ?? `卡牌 #${printId}`;
}

export function formatProjectedEvent(
  ev: BattleViewEnvelope["recentEvents"][number],
  seatLabel: (seat: SeatId) => string,
): string {
  const actor = seatLabel(ev.seat);
  switch (ev.type) {
    case "attack":
      return `${actor} 宣告攻击（${ev.attack}）`;
    case "damage":
      return `${actor} 对战斗宝可梦造成 ${ev.D6} 点伤害`;
    case "trainerUsed":
      return `${actor} 使用 ${ev.prints.map(cardName).join("、")}`;
    case "cardsDiscarded":
      return `${actor} 弃置 ${ev.prints.map(cardName).join("、")}`;
    case "cardsRevealed":
      return `${actor} 展示 ${ev.prints.map(cardName).join("、")}`;
    case "cardsLost":
      return `${actor} 将 ${ev.prints.map(cardName).join("、")} 放逐至放逐区`;
    case "returned":
      return `${actor} 将 ${cardName(ev.print)} 收回`;
    case "deckShuffled":
      return `${actor} 洗切牌库`;
    case "switched":
      return `${actor} 交替场上宝可梦`;
    case "trainerCheck":
      return `${actor} 训练家判定${ev.passed ? "通过" : "未通过"}`;
    case "effectBlocked":
      return `${actor} 效果被阻挡（${ev.count}）`;
    case "damageCountersPlaced":
      return `${actor} 放置 ${ev.count} 个伤害指示物`;
  }
}

export class LocalMatchController {
  private state: MatchState;
  private readonly mode: MatchMode;
  private readonly format: Format;
  private readonly deckAName: string;
  private readonly deckBName: string;
  private readonly seatAName: string;
  private readonly seatBName: string;
  private readonly aiDifficulty: Difficulty;
  private readonly rngB: () => number;
  private commandCounter = 1;
  private tokenCounter = 1;
  private activeSeat: SeatId = "A";
  private concededBy: SeatId | null = null;
  private aiHalted = false;
  private aiError: string | null = null;
  private evolutionCount = 0;

  // Map of currently valid opaque actionTokens bound to the current commitVersion.
  private readonly validTokens = new Map<string, IssuedTokenRecord>();

  // Observer-safe projected event log with originating turn captured BEFORE each commit advances turn.
  private stampedEvents: StampedProjectedEvent[] = [];
  private syncedProjectedCount = 0;

  constructor(options: LocalMatchOptions) {
    this.mode = options.mode;
    this.format = options.format;
    this.deckAName = options.deckAName;
    this.deckBName = options.deckBName;
    this.seatAName = options.seatAName;
    this.seatBName = options.seatBName;
    this.aiDifficulty = options.aiDifficulty ?? "tactical";
    const seed = options.seed ?? (Date.now() & 0x7fffffff || 202605);
    this.rngB = makePolicyRng(seed, 2);

    const expandedA = expandDeck(options.deckA);
    const expandedB = expandDeck(options.deckB);
    const opening = createMatch({
      matchId: options.matchId,
      decks: { A: expandedA, B: expandedB },
      rules: { ...standardRuleset, format: options.format },
      content: standardPlayableContent,
      random: { version: "xoshiro128ss-v1", seed: splitMixSeed(seed) },
    });
    if (opening.status !== "candidate") {
      throw new Error(`无法创建对局：${opening.status}`);
    }
    this.state = opening.state;
    this.flushAutoContinue();
    this.captureProjectedEvents(this.state.turn);

    if (this.isAiControlled("B")) {
      this.stepAiIfPendingSetupChoice();
    }
    this.syncDefaultActiveSeat();
  }

  private nextInternalCommandId(prefix: string): string {
    const id = `${prefix}-${this.state.commitVersion}-${this.commandCounter}`;
    this.commandCounter += 1;
    return id;
  }

  private isAiControlled(seat: SeatId): boolean {
    if (this.mode === "solo_mirror") return false;
    return seat === "B";
  }

  private seatLabel(seat: SeatId): string {
    return seat === "A" ? this.seatAName : this.seatBName;
  }

  private invalidateTokens(): void {
    this.validTokens.clear();
  }

  private issueOpaqueToken(matchId: string, seat: SeatId, observerVersion: number): string {
    // Reuse active token for the exact same (seat, commitVersion, observerVersion) if still live.
    for (const [token, rec] of this.validTokens.entries()) {
      if (
        rec.seat === seat &&
        rec.commitVersion === this.state.commitVersion &&
        rec.observerVersion === observerVersion
      ) {
        return token;
      }
    }
    const token = `tok-${matchId}-${seat}-${this.tokenCounter}`;
    this.tokenCounter += 1;
    this.validTokens.set(token, {
      seat,
      commitVersion: this.state.commitVersion,
      observerVersion,
    });
    return token;
  }

  private captureProjectedEvents(originTurn: number): void {
    // Project using public_replay so we only ever record publicly observable events.
    const pub = readMatch(this.state, { role: "public_replay" });
    if (!("actions" in pub)) return;
    if (pub.events.length > this.syncedProjectedCount) {
      const added = pub.events.slice(this.syncedProjectedCount);
      for (const ev of added) {
        this.stampedEvents.push({ turn: originTurn, event: ev });
      }
      this.syncedProjectedCount = pub.events.length;
    }
  }

  private flushAutoContinue(): void {
    let guard = 0;
    while (this.state.next.type === "auto_continue" && guard < 40) {
      guard += 1;
      const turnBefore = this.state.turn;
      const input: AdvanceInput = {
        actorSeat: "system",
        commandId: this.nextInternalCommandId("sys"),
        expectedCommitVersion: this.state.commitVersion,
        payload: { type: "auto_continue" },
      };
      const result = advanceMatch(this.state, input);
      if (result.status !== "candidate") break;
      this.state = result.state;
      this.invalidateTokens();
      this.captureProjectedEvents(turnBefore);
    }
  }

  private stepAiIfPendingSetupChoice(): void {
    if (this.state.window === "S0") {
      const viewB = readMatch(this.state, { role: "player", seat: "B" });
      if ("actions" in viewB && viewB.prompt && viewB.prompt.seat === "B") {
        this.stepAiOnce();
      }
    }
  }

  private syncDefaultActiveSeat(): void {
    if (this.mode !== "solo_mirror") {
      this.activeSeat = "A";
      return;
    }
    const viewA = readMatch(this.state, { role: "player", seat: "A" });
    const viewB = readMatch(this.state, { role: "player", seat: "B" });
    if (!("actions" in viewA) || !("actions" in viewB)) return;
    const aNeedsInput = Boolean(viewA.prompt) || viewA.actions.length > 0;
    const bNeedsInput = Boolean(viewB.prompt) || viewB.actions.length > 0;
    if (aNeedsInput && !bNeedsInput) {
      this.activeSeat = "A";
    } else if (bNeedsInput && !aNeedsInput) {
      this.activeSeat = "B";
    }
  }

  private buildEnvelope(seat: SeatId): BattleViewEnvelope {
    return buildBattleViewEnvelope(
      this.state,
      { role: "player", seat },
      this.mode,
      (matchId, s, obsVersion) => this.issueOpaqueToken(matchId, s, obsVersion),
      this.format,
    );
  }

  private buildObserverLogs(): BattleLogEntry[] {
    const entries: BattleLogEntry[] = [
      {
        id: "log-start",
        turn: 0,
        seat: "system",
        text: `对局开始：${this.seatAName}（${this.deckAName}） vs ${this.seatBName}（${this.deckBName}）`,
      },
    ];
    this.stampedEvents.forEach((item, idx) => {
      entries.push({
        id: `log-ev-${idx + 1}`,
        turn: item.turn,
        seat: item.event.seat,
        text: formatProjectedEvent(item.event, (s) => this.seatLabel(s)),
      });
    });
    if (this.concededBy !== null) {
      entries.push({
        id: "log-concede",
        turn: this.state.turn,
        seat: this.concededBy,
        text: `${this.seatLabel(this.concededBy)} 结束本次练习对局`,
      });
    }
    return entries;
  }

  public getSnapshot(): LocalMatchSnapshot {
    const seat: SeatId = this.mode === "solo_mirror" ? this.activeSeat : "A";
    const envelope = this.buildEnvelope(seat);
    let otherSeatPending = false;
    if (this.mode === "solo_mirror") {
      const otherSeat: SeatId = seat === "A" ? "B" : "A";
      const otherView = readMatch(this.state, { role: "player", seat: otherSeat });
      if ("actions" in otherView) {
        otherSeatPending = Boolean(otherView.prompt) || otherView.actions.length > 0;
      }
    }
    return {
      matchId: this.state.config.matchId,
      mode: this.mode,
      format: this.format,
      deckAName: this.deckAName,
      deckBName: this.deckBName,
      seatAName: this.seatAName,
      seatBName: this.seatBName,
      aiDifficulty: this.aiDifficulty,
      activeSeat: seat,
      envelope,
      otherSeatPending,
      logs: this.buildObserverLogs(),
      ended: this.state.next.type === "ended" || this.concededBy !== null,
      concededBy: this.concededBy,
      aiError: this.aiError,
    };
  }

  public setActiveSeat(seat: SeatId): LocalMatchSnapshot {
    if (this.mode === "solo_mirror") {
      this.activeSeat = seat;
    }
    return this.getSnapshot();
  }

  /**
   * Protocol-faithful command execution: validates ClientCommandEnvelope,
   * enforces seat authorization (blocking AI seat spoofing), checks opaque actionToken
   * / expectedPromptGeneration without silently rewriting stale versions, and returns BattleAck.
   */
  public submitCommand(seat: SeatId, rawEnvelope: ClientCommandEnvelope): BattleAck {
    const parsed = ClientCommandEnvelopeSchema.safeParse(rawEnvelope);
    if (!parsed.success) {
      return {
        matchId: this.state.config.matchId,
        commandId: rawEnvelope.commandId || "invalid",
        status: "rejected",
      };
    }
    const envelope = parsed.data;
    if (envelope.matchId !== this.state.config.matchId) {
      return { matchId: envelope.matchId, commandId: envelope.commandId, status: "rejected" };
    }
    // Enforce seat authorization: outside solo_mirror, external callers may ONLY act as Seat A.
    if (this.isAiControlled(seat)) {
      return { matchId: envelope.matchId, commandId: envelope.commandId, status: "rejected" };
    }

    let resolvedCommitVersion = this.state.commitVersion;
    if ("actionToken" in envelope) {
      const tokenRecord = this.validTokens.get(envelope.actionToken);
      if (!tokenRecord || tokenRecord.seat !== seat) {
        return { matchId: envelope.matchId, commandId: envelope.commandId, status: "stale" };
      }
      resolvedCommitVersion = tokenRecord.commitVersion;
    }

    const input = toEngineAdvanceInput(envelope, seat, resolvedCommitVersion);
    return this.applyEngineInput(input);
  }

  private applyEngineInput(input: AdvanceInput): BattleAck {
    const matchId = this.state.config.matchId;
    const turnBefore = this.state.turn;
    const result = advanceMatch(this.state, input);
    if (result.status !== "candidate") {
      return { matchId, commandId: input.commandId, status: result.status };
    }
    if (input.payload.type === "action" && input.payload.action.kind === "evolve") {
      this.evolutionCount += 1;
    }
    this.state = result.state;
    this.invalidateTokens();
    this.captureProjectedEvents(turnBefore);
    this.flushAutoContinue();
    this.syncDefaultActiveSeat();

    const ackSeat: SeatId = this.mode === "solo_mirror" ? this.activeSeat : "A";
    const nextEnv = this.buildEnvelope(ackSeat);
    return {
      matchId,
      commandId: input.commandId,
      status: "accepted",
      ...(nextEnv.actionToken ? { actionToken: nextEnv.actionToken } : {}),
    };
  }

  public isAiTurnOrPrompt(): boolean {
    if (
      this.aiHalted ||
      !this.isAiControlled("B") ||
      this.state.next.type === "ended" ||
      this.concededBy !== null
    ) {
      return false;
    }
    const viewB = readMatch(this.state, { role: "player", seat: "B" });
    if (!("actions" in viewB)) return false;
    // During simultaneous S4 placement, wait until human Seat A submits first if Seat A still has an S4 prompt.
    if (viewB.prompt && viewB.window === "S4") {
      const viewA = readMatch(this.state, { role: "player", seat: "A" });
      if ("actions" in viewA && viewA.prompt && viewA.prompt.kind === "placement") {
        return false;
      }
    }
    return Boolean(viewB.prompt) || viewB.actions.length > 0;
  }

  public stepAiOnce(): { stepped: boolean; error?: string; snapshot: LocalMatchSnapshot } {
    if (!this.isAiTurnOrPrompt()) {
      return { stepped: false, snapshot: this.getSnapshot() };
    }
    try {
      const viewB = readMatch(this.state, { role: "player", seat: "B" });
      if (!("actions" in viewB) || (!viewB.prompt && viewB.actions.length === 0)) {
        return { stepped: false, snapshot: this.getSnapshot() };
      }
      const payload = chooseObserverInput(
        viewB,
        "B",
        this.aiDifficulty,
        this.rngB,
        policyFacts(this.state.config.content),
      );
      if (payload.type === "auto_continue") {
        throw new Error("AI 决策返回了无效系统指令");
      }
      const input: AdvanceInput =
        payload.type === "action"
          ? {
              actorSeat: "B",
              commandId: this.nextInternalCommandId("ai-act"),
              expectedCommitVersion: this.state.commitVersion,
              payload,
            }
          : {
              actorSeat: "B",
              commandId: this.nextInternalCommandId("ai-dec"),
              expectedPromptGeneration: viewB.prompt!.generation,
              payload,
            };
      const ack = this.applyEngineInput(input);
      if (ack.status !== "accepted") {
        this.aiHalted = true;
        this.aiError =
          ack.status === "unresolved_ruling"
            ? "AI 回合触发待裁定规则，已安全暂停在上一已提交状态"
            : `AI 指令未能提交（${ack.status}），已暂停自动推进`;
        return { stepped: false, error: this.aiError, snapshot: this.getSnapshot() };
      }
      this.aiError = null;
      return { stepped: true, snapshot: this.getSnapshot() };
    } catch (err) {
      this.aiHalted = true;
      this.aiError =
        err instanceof Error ? `AI 推进异常：${err.message}` : "AI 推进异常，已安全暂停";
      return { stepped: false, error: this.aiError, snapshot: this.getSnapshot() };
    }
  }

  public resumeAiAfterError(): LocalMatchSnapshot {
    this.aiHalted = false;
    this.aiError = null;
    return this.getSnapshot();
  }

  public concede(seat: SeatId): LocalMatchSnapshot {
    if (this.isAiControlled(seat)) return this.getSnapshot();
    this.concededBy = seat;
    return this.getSnapshot();
  }

  public canRestoreSnapshot(): boolean {
    try {
      const restored = restoreMatch(this.state, this.state.config);
      return (
        restored.status === "restored" && restored.state.commitVersion === this.state.commitVersion
      );
    } catch {
      return false;
    }
  }

  public buildResultSummary(): ClientMatchResultSummary {
    const pub = readMatch(this.state, { role: "public_replay" });
    if (!("actions" in pub)) {
      throw new Error("invalid public replay projection");
    }
    const prizesRemainingA = pub.players.A.prizes.filter(Boolean).length;
    const prizesRemainingB = pub.players.B.prizes.filter(Boolean).length;
    const prizesTakenA = 6 - prizesRemainingA;
    const prizesTakenB = 6 - prizesRemainingB;

    let winner: "A" | "B" | "draw" = "draw";
    if (this.concededBy === "A") winner = "B";
    else if (this.concededBy === "B") winner = "A";
    else if (pub.result) winner = pub.result.winner;
    else if (prizesTakenA > prizesTakenB) winner = "A";
    else if (prizesTakenB > prizesTakenA) winner = "B";

    let totalDamage = 0;
    let supportersPlayed = 0;
    const observedPrints: number[] = [];

    for (const item of this.stampedEvents) {
      const ev = item.event;
      if (ev.type === "damage") {
        totalDamage += ev.D6;
      } else if (ev.type === "trainerUsed") {
        for (const p of ev.prints) {
          if (CARD_CATALOG[p]?.subtype === "supporter") supportersPlayed += 1;
          observedPrints.push(p);
        }
      } else if (
        ev.type === "cardsDiscarded" ||
        ev.type === "cardsRevealed" ||
        ev.type === "cardsLost"
      ) {
        observedPrints.push(...ev.prints);
      } else if (ev.type === "returned") {
        observedPrints.push(ev.print);
      }
    }

    // Real knockout count from authoritative engine knockout events (NOT prize count sum).
    const knockouts = this.state.events.filter((e) => e.type === "knockout").length;

    // Collect ONLY real printIds actually observed in play or public events (no hardcoded padding).
    const fieldPrints: number[] = [];
    for (const s of ["A", "B"] as const) {
      const pl = pub.players[s];
      if (pl.active && !("faceDown" in pl.active)) fieldPrints.push(pl.active.print);
      for (const b of pl.bench) {
        if (!("faceDown" in b)) fieldPrints.push(b.print);
      }
      fieldPrints.push(...pl.discard);
    }

    const keyCardPrintIds: number[] = [];
    for (const pid of [...fieldPrints, ...observedPrints]) {
      if (CARD_CATALOG[pid] && !keyCardPrintIds.includes(pid)) {
        keyCardPrintIds.push(pid);
      }
      if (keyCardPrintIds.length === 3) break;
    }

    // Group stamped projected events by their true originating turn.
    const byTurn = new Map<number, BattleViewEnvelope["recentEvents"]>();
    for (const item of this.stampedEvents) {
      const t = Math.max(1, item.turn);
      const list = byTurn.get(t) ?? [];
      list.push(item.event);
      byTurn.set(t, list);
    }
    const maxTurn = Math.max(pub.turn, ...byTurn.keys(), 0);
    const timeline: ReplayTurnSummary[] = [];
    for (let t = 1; t <= maxTurn; t += 1) {
      const evs = byTurn.get(t) ?? [];
      const firstSeat = pub.firstPlayer ?? "A";
      const turnSeat: SeatId = t % 2 === 1 ? firstSeat : firstSeat === "A" ? "B" : "A";
      timeline.push({ turn: t, seat: turnSeat, events: evs });
    }

    return {
      matchId: this.state.config.matchId,
      winner,
      prizeScore: { A: prizesTakenA, B: prizesTakenB },
      stats: {
        totalDamage,
        knockouts,
        supportersPlayed,
        evolutions: this.evolutionCount,
      },
      keyCardPrintIds,
      timeline,
    };
  }
}
