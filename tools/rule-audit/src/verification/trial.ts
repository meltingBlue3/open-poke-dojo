import { isDeepStrictEqual as equal } from "node:util";
import { canonicalBytes } from "@open-poke-dojo/cards";
import { sha } from "./profile.js";
import { difference } from "./difference.js";
import { assessPair, type AdmissionCatalog, type DeckSubmission } from "@open-poke-dojo/rules";
import {
  advanceMatch,
  createMatch,
  checkInvariants,
  handRefs,
  readMatch,
  replayMatch,
  restoreMatch,
  seats,
  type AdvanceInput,
  type Action,
  type Decision,
  type SeatId,
  type MatchConfig,
  type MatchState,
} from "@open-poke-dojo/engine";

export const identity = (n: number) => Array.from({ length: n }, (_, i) => i);
export const single = () => [209, ...Array<number>(59).fill(1)];
export const observers = [
  { role: "player", seat: "A" },
  { role: "player", seat: "B" },
  { role: "spectator" },
  { role: "public_replay" },
] as const;
export class TrialFailure extends Error {
  constructor(
    readonly axis: "facts" | "state" | "permissions" | "visibility",
    message: string,
  ) {
    super(message);
  }
}
export function views(s: MatchState) {
  return observers.map((observer) => {
    try {
      const result = readMatch(s, observer);
      if ("events" in result) return result;
    } catch {
      // Preserve which boundary failed without embedding an arbitrary exception.
    }
    throw new TrialFailure(
      "visibility",
      "projection." + observer.role + ("seat" in observer ? "." + observer.seat : ""),
    );
  });
}
function checkpoint(label: string, s: MatchState) {
  return {
    label,
    commitVersion: s.commitVersion,
    randomCursor: s.random.cursor,
    eventCount: s.events.length,
    players: seats.map((seat) => {
      const { hand, deck, discard, prizes } = s.players[seat];
      return { seat, hand, deck, discard, prizes };
    }),
    staging: s.staging,
    next: s.next,
    frames: s.stack,
    views: views(s),
  };
}
function roster(c: AdmissionCatalog, order: number[]): DeckSubmission {
  const counts = new Map<number, number>();
  for (const id of order) counts.set(id, (counts.get(id) ?? 0) + 1);
  return {
    catalogNamespace: c.scope.catalogNamespace,
    cards: Array.from(counts, ([printId, count]) => ({ printId, count })),
  };
}
function permutation(roster: number[], order: number[]) {
  const remaining = new Set(identity(roster.length));
  return order.map((id) => {
    const next = [...remaining].find((i) => roster[i] === id);
    if (next === undefined) throw Error("invalid roster");
    remaining.delete(next);
    return next;
  });
}

function semantics(s: MatchState) {
  // Execution data differs in size. Receipts also carry a whole-state hash.
  // Keep every game field and compare projected legal actions at each commit.
  const { config, receipts, manifest, ...state } = s;
  return {
    state,
    manifest: { ...manifest, contentDigest: null },
    views: views(s),
    rules: config.rules,
    receipts: receipts.map((r) => ({ ...r, stateDigest: null })),
  };
}
type PlayerInput = Exclude<AdvanceInput, { actorSeat: "system" }>;
export interface TrialOptions {
  order?: number[];
  tape?: (boolean | number[])[];
  check?: boolean;
  compare?: boolean;
}
export type StartTrial = (options: TrialOptions) => Trial;
export class Trial {
  readonly config: MatchConfig;
  readonly attempts: AdvanceInput[] = [];
  readonly outcomes: string[] = [];
  readonly restores: number[] = [];
  s: MatchState;
  private full?: MatchState;
  private readonly checkpoints: ReturnType<typeof checkpoint>[] = [];
  private readonly comparisons: {
    commitVersion: number;
    fullSha256: string;
    minimalSha256: string;
  }[] = [];
  get recordedViews() {
    return this.checkpoints.map((c) => c.views);
  }
  get equalSteps() {
    return this.comparisons.length;
  }
  constructor(
    c: AdmissionCatalog,
    { order = single(), tape = [], check = false, compare = false }: TrialOptions,
  ) {
    const { scope } = c;
    const pair = assessPair(
      c,
      {
        region: "CN",
        language: "zh-CN",
        mode: "solo_mirror",
        format: "standard",
        at: scope.effectiveFrom,
      },
      { A: roster(c, order), B: roster(c, single()) },
    );
    if (!pair.eligible) throw Error("admission");
    const { content, rules, rosters } = pair.bundle;
    this.config = {
      matchId: "isolated-profile",
      decks: rosters,
      content,
      rules: check ? { ...rules, trainerCheck: true } : rules,
      random: {
        version: "scripted-tape-v1",
        tape: [true, permutation(rosters.A, order), permutation(rosters.B, single()), ...tape],
      },
    };
    const opening = createMatch(this.config);
    if (opening.status !== "candidate") throw Error("opening");
    this.s = opening.state;
    if (compare) {
      const full = createMatch({ ...this.config, content: c.content });
      if (full.status !== "candidate") throw Error("full opening");
      this.full = full.state;
    }
  }
  private compare() {
    if (!this.full) return;
    const full = semantics(this.full),
      minimal = semantics(this.s);
    const step = this.equalSteps;
    this.comparisons.push({
      commitVersion: this.s.commitVersion,
      fullSha256: sha(canonicalBytes(full)),
      minimalSha256: sha(canonicalBytes(minimal)),
    });
    const path = difference("CP31.step." + step, full, minimal);
    if (path) {
      const axis = path.includes(".views.")
        ? "visibility"
        : path.includes(".state.next")
          ? "permissions"
          : path.includes(".state.events")
            ? "facts"
            : "state";
      throw new TrialFailure(axis, path);
    }
  }
  mark(label: string) {
    const row = checkpoint(label, this.s);
    this.checkpoints.push(row);
    return row;
  }
  open(bench = false) {
    // The trial has been registered by now. Even a frame-zero mismatch must
    // retain the exact configuration and both fingerprints in the report.
    this.compare();
    this.answer("A", { kind: "order", choice: "first" });
    for (const seat of seats) {
      const refs = handRefs(this.s, seat);
      this.answer(seat, {
        kind: "placement",
        active: refs[0]!,
        bench: bench && seat === "A" ? [refs[1]!] : [],
      });
    }
  }
  input(actorSeat: SeatId, payload: PlayerInput["payload"]): PlayerInput {
    const base = { actorSeat, commandId: "trial-" + this.s.commitVersion };
    return payload.type === "decision"
      ? { ...base, payload, expectedPromptGeneration: this.s.observerPromptSeq[actorSeat] }
      : { ...base, payload, expectedCommitVersion: this.s.commitVersion };
  }
  submit(input: AdvanceInput) {
    this.attempts.push(input);
    const r = advanceMatch(this.s, input);
    this.outcomes.push(r.status);
    if (r.status !== "candidate")
      throw new TrialFailure("permissions", "commit." + this.s.commitVersion + "." + r.status);
    this.s = r.state;
    if (this.full) {
      const f = advanceMatch(this.full, input);
      if (f.status !== "candidate") throw Error("full commit " + this.equalSteps);
      this.full = f.state;
      this.compare();
    }
    return this.s;
  }
  act(action: Action) {
    return this.submit(this.input(this.s.current, { type: "action", action }));
  }
  answer(seat: SeatId, decision: Decision) {
    return this.submit(this.input(seat, { type: "decision", decision }));
  }
  hand(id: number) {
    const p = this.s.players[this.s.current];
    const i = p.hand.findIndex((c) => this.s.instances[c]?.printId === id);
    const ref = handRefs(this.s, this.s.current)[i];
    if (!ref) throw Error("missing hand card");
    return ref;
  }
  probe(input: AdvanceInput) {
    this.attempts.push(input);
    const before = structuredClone(this.s);
    const r = advanceMatch(this.s, input);
    this.outcomes.push(r.status);
    const expectedReceipt =
      r.status === "idempotent_replay"
        ? before.receipts.find((x) => x.seat === input.actorSeat && x.commandId === input.commandId)
        : null;
    return [
      r.status,
      r.events.length,
      equal(r.state, before) && equal(this.s, before),
      equal(r.receipt, expectedReceipt),
    ];
  }
  restore() {
    this.restores.push(this.attempts.length);
    const r = restoreMatch(JSON.parse(JSON.stringify(this.s)), this.config);
    if (r.status !== "restored") throw new TrialFailure("state", "restore");
    const same = equal(views(this.s), views(r.state)) && equal(this.s, r.state);
    this.s = r.state;
    return same;
  }
  verifyReplay() {
    const { s } = this;
    if (
      this.full &&
      replayMatch(this.full.config, this.full.inputs, this.full).status !== "verified"
    )
      throw new TrialFailure("state", "full replay");
    if (checkInvariants(s).length || replayMatch(this.config, s.inputs, s).status !== "verified")
      throw new TrialFailure("state", "replay");
  }
  evidence(partial = false) {
    const { content, ...input } = this.config;
    const { s } = this;
    return {
      input: {
        config: input,
        prints: Object.keys(content.prints),
        attempts: this.attempts,
        restores: this.restores,
      },
      actual: {
        comparisons: this.comparisons,
        checkpoints: this.checkpoints,
        outcomes: this.outcomes,
        events: s.events,
        random: s.random.records,
        next: s.next,
        views: partial ? null : views(s),
        commitVersion: s.commitVersion,
      },
    };
  }
}
