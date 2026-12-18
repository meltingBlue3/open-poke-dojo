import type { SeatId } from "@open-poke-dojo/engine";
import type { BattleAck, ClientCommandEnvelope } from "@open-poke-dojo/protocol";
import {
  LocalMatchController,
  type ClientMatchResultSummary,
  type LocalMatchOptions,
  type LocalMatchSnapshot,
} from "../engine/localMatch";

export type MatchSnapshotListener = (snapshot: LocalMatchSnapshot | null) => void;

/**
 * Protocol-faithful transport seam ready for Phase 6 (`apps/server`) HTTP + Socket.IO plug-in.
 * Commands are sent as ClientCommandEnvelope carrying actionToken or expectedPromptGeneration,
 * returning async BattleAck, with push-based snapshot subscription.
 */
export interface DojoMatchTransport {
  readonly kind: "local" | "remote";
  startMatch(options: LocalMatchOptions): LocalMatchSnapshot;
  getSnapshot(): LocalMatchSnapshot | null;
  subscribe(listener: MatchSnapshotListener): () => void;
  setActiveSeat(seat: SeatId): LocalMatchSnapshot | null;
  submitCommand(seat: SeatId, envelope: ClientCommandEnvelope): Promise<BattleAck>;
  isAiTurnOrPrompt(): boolean;
  stepAiOnce(): Promise<{
    stepped: boolean;
    error?: string;
    snapshot: LocalMatchSnapshot | null;
  }>;
  resumeAiAfterError(): LocalMatchSnapshot | null;
  concede(seat: SeatId): LocalMatchSnapshot | null;
  buildResultSummary(): ClientMatchResultSummary | null;
  clear(): void;
}

class LocalDojoTransport implements DojoMatchTransport {
  public readonly kind = "local" as const;
  private controller: LocalMatchController | null = null;
  private readonly listeners = new Set<MatchSnapshotListener>();

  private notify(): void {
    const snap = this.controller ? this.controller.getSnapshot() : null;
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  public subscribe(listener: MatchSnapshotListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public startMatch(options: LocalMatchOptions): LocalMatchSnapshot {
    this.controller = new LocalMatchController(options);
    const snap = this.controller.getSnapshot();
    this.notify();
    return snap;
  }

  public getSnapshot(): LocalMatchSnapshot | null {
    return this.controller ? this.controller.getSnapshot() : null;
  }

  public setActiveSeat(seat: SeatId): LocalMatchSnapshot | null {
    if (!this.controller) return null;
    const snap = this.controller.setActiveSeat(seat);
    this.notify();
    return snap;
  }

  public async submitCommand(seat: SeatId, envelope: ClientCommandEnvelope): Promise<BattleAck> {
    if (!this.controller) {
      return {
        matchId: envelope.matchId,
        commandId: envelope.commandId,
        status: "rejected",
      };
    }
    const ack = this.controller.submitCommand(seat, envelope);
    if (ack.status === "accepted") {
      this.notify();
    }
    return ack;
  }

  public isAiTurnOrPrompt(): boolean {
    return this.controller ? this.controller.isAiTurnOrPrompt() : false;
  }

  public async stepAiOnce(): Promise<{
    stepped: boolean;
    error?: string;
    snapshot: LocalMatchSnapshot | null;
  }> {
    if (!this.controller) return { stepped: false, snapshot: null };
    const result = this.controller.stepAiOnce();
    this.notify();
    return result;
  }

  public resumeAiAfterError(): LocalMatchSnapshot | null {
    if (!this.controller) return null;
    const snap = this.controller.resumeAiAfterError();
    this.notify();
    return snap;
  }

  public concede(seat: SeatId): LocalMatchSnapshot | null {
    if (!this.controller) return null;
    const snap = this.controller.concede(seat);
    this.notify();
    return snap;
  }

  public buildResultSummary(): ClientMatchResultSummary | null {
    return this.controller ? this.controller.buildResultSummary() : null;
  }

  public clear(): void {
    this.controller = null;
    this.notify();
  }
}

export const dojoTransport: DojoMatchTransport = new LocalDojoTransport();
