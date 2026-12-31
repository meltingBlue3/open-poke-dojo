import { afterEach, describe, expect, test, vi } from "vitest";
import { board } from "./battle-fx-fixture";
import {
  playBoardMotion,
  resolveHandFlights,
  revealTiming,
} from "../src/components/battle/fx/boardMotion";
import type { Layout } from "../src/components/battle/fx/geometry";
import type { Flight, Motion } from "../src/hooks/battle/fx/motion";
import type { Anchor } from "../src/hooks/battle/fx/transition";

type FakeAnimRecord = {
  frames: Keyframe[];
  options: KeyframeAnimationOptions;
  animation: {
    cancel: ReturnType<typeof vi.fn>;
    onfinish: (() => void) | null;
    oncancel: (() => void) | null;
  };
};

function fakeNode() {
  const calls: FakeAnimRecord[] = [];
  const dataset: Record<string, string | undefined> = {};
  const node = {
    dataset,
    animate(frames: Keyframe[], options: KeyframeAnimationOptions) {
      const animation = {
        cancel: vi.fn(),
        onfinish: null as (() => void) | null,
        oncancel: null as (() => void) | null,
      };
      calls.push({ frames, options, animation });
      return animation;
    },
  } as unknown as HTMLElement;
  return { node, dataset, calls };
}

function makeNodes(owner: "self" | "opp", count: number) {
  const nodes = new Map<Anchor, HTMLElement>();
  const fakes: ReturnType<typeof fakeNode>[] = [];
  for (let i = 0; i < count; i++) {
    const fake = fakeNode();
    nodes.set(`${owner}:hand${i}`, fake.node);
    fakes.push(fake);
  }
  return { nodes, fakes };
}

const emptyLayout: Layout = { boxes: new Map(), scale: 1, portrait: false };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("revealTiming", () => {
  test("masks concrete hand slots for draw, prize, return, and incoming swap, never container anchors", () => {
    expect(
      revealTiming(
        { kind: "draw", owner: "self", from: "self:deck", to: "self:hand3", delay: 150 },
        false,
      ),
    ).toMatchObject({ duration: 600, delay: 150, hand: true });

    expect(
      revealTiming({ kind: "draw", owner: "self", from: "self:deck", to: "self:hand" }, false),
    ).toBeNull();

    expect(
      revealTiming(
        { kind: "prize", owner: "self", from: "self:prize4", to: "self:hand4", delay: 60 },
        false,
      ),
    ).toMatchObject({ duration: 880, delay: 60, hand: true });

    expect(
      revealTiming(
        { kind: "prize", owner: "self", from: "self:prize5", to: "self:hand5", delay: 60 },
        true,
      ),
    ).toMatchObject({ duration: 660, delay: 60, hand: true });

    expect(
      revealTiming(
        { kind: "return", owner: "self", from: "self:1", to: "self:hand2", delay: 45 },
        false,
      ),
    ).toMatchObject({ duration: 440, delay: 45, hand: true });

    expect(
      revealTiming(
        { kind: "swap", owner: "self", from: "self:deck", to: "self:hand1", delay: 90 },
        false,
      ),
    ).toMatchObject({ duration: 440, delay: 90, hand: true });

    expect(
      revealTiming({ kind: "swap", owner: "self", from: "self:hand", to: "self:deck" }, false),
    ).toBeNull();
  });
});

describe("resolveHandFlights", () => {
  test("maps opponent incremental draws, capped stacks, and full redraws to exact newly visible backs", () => {
    const env = board();
    env.view.players.B.handCount = 5;
    const { nodes: opp5 } = makeNodes("opp", 5);
    const twoDraws: Flight[] = [
      { kind: "draw", owner: "opp", from: "opp:deck", to: "opp:hand", delay: 0 },
      { kind: "draw", owner: "opp", from: "opp:deck", to: "opp:hand", delay: 50 },
    ];
    expect(resolveHandFlights(twoDraws, opp5, env, "A").map((f) => f.to)).toEqual([
      "opp:hand3",
      "opp:hand4",
    ]);

    // Opponent hand grows from 10 to 14 with a 12-card desktop back cap: only slots 10 and 11 are new.
    env.view.players.B.handCount = 14;
    const { nodes: opp12 } = makeNodes("opp", 12);
    const fourDraws: Flight[] = [0, 50, 100, 150].map((delay) => ({
      kind: "draw",
      owner: "opp",
      from: "opp:deck",
      to: "opp:hand",
      delay,
    }));
    expect(resolveHandFlights(fourDraws, opp12, env, "A").map((f) => f.to)).toEqual([
      "opp:hand10",
      "opp:hand11",
      "opp:hand",
      "opp:hand",
    ]);

    // Opponent already at cap (12 -> 14): never mask older rendered card backs.
    expect(resolveHandFlights(twoDraws, opp12, env, "A").map((f) => f.to)).toEqual([
      "opp:hand",
      "opp:hand",
    ]);

    // Full redraw (e.g. Iono 7 -> 4): all 4 backs are newly drawn.
    env.view.players.B.handCount = 4;
    const { nodes: opp4 } = makeNodes("opp", 4);
    expect(resolveHandFlights(fourDraws, opp4, env, "A").map((f) => f.to)).toEqual([
      "opp:hand0",
      "opp:hand1",
      "opp:hand2",
      "opp:hand3",
    ]);
  });

  test("maps spectator bottom backs but never guesses slots for a visible player hand", () => {
    const spectatorEnv = board();
    spectatorEnv.observerRole = { role: "spectator" };
    spectatorEnv.view.players.A.hand = null;
    spectatorEnv.view.players.A.handCount = 6;
    const { nodes: self6 } = makeNodes("self", 6);
    const flights: Flight[] = [
      { kind: "draw", owner: "self", from: "self:deck", to: "self:hand", delay: 0 },
      { kind: "draw", owner: "self", from: "self:deck", to: "self:hand", delay: 50 },
    ];
    expect(resolveHandFlights(flights, self6, spectatorEnv, "A").map((f) => f.to)).toEqual([
      "self:hand4",
      "self:hand5",
    ]);

    const playerEnv = board();
    playerEnv.view.players.A.handCount = 6;
    playerEnv.view.players.A.hand = Array.from({ length: 6 }, (_, i) => ({
      ref: `r${i}`,
      print: `p${i}`,
    }));
    expect(resolveHandFlights(flights, self6, playerEnv, "A").map((f) => f.to)).toEqual([
      "self:hand",
      "self:hand",
    ]);
  });
});

describe("playBoardMotion", () => {
  test("hides incoming hand cards with backwards fill, clears data-fx-pending on finish or cancel, and respects reduced motion", () => {
    vi.stubGlobal("window", {
      matchMedia: () => ({ matches: false }),
    });
    const { nodes, fakes } = makeNodes("self", 3);
    const motion: Motion = {
      pulses: [],
      moves: [],
      floats: {},
      departingFloats: {},
      flights: [
        { kind: "draw", owner: "self", from: "self:deck", to: "self:hand1", delay: 0 },
        { kind: "draw", owner: "self", from: "self:deck", to: "self:hand2", delay: 50 },
      ],
    };

    const handles = playBoardMotion(motion, nodes, emptyLayout, emptyLayout, 0.45, false);
    expect(handles).toHaveLength(2);
    expect(fakes[0]!.dataset.fxPending).toBeUndefined();
    expect(fakes[1]!.dataset.fxPending).toBe("true");
    expect(fakes[2]!.dataset.fxPending).toBe("true");

    expect(fakes[1]!.calls[0]!.options).toMatchObject({
      duration: 600 * 0.45,
      delay: 0,
      fill: "backwards",
    });
    expect(fakes[2]!.calls[0]!.options).toMatchObject({
      duration: 600 * 0.45,
      delay: 50 * 0.45,
      fill: "backwards",
    });

    // Natural animation completion clears pending marker.
    fakes[1]!.calls[0]!.animation.onfinish?.();
    expect(fakes[1]!.dataset.fxPending).toBeUndefined();

    // Early user interaction / snapshot cancel clears pending marker synchronously.
    handles[1]!.cancel();
    expect(fakes[2]!.dataset.fxPending).toBeUndefined();
    expect(fakes[2]!.calls[0]!.animation.cancel).toHaveBeenCalledOnce();

    // Reduced motion skips masking altogether.
    vi.stubGlobal("window", {
      matchMedia: () => ({ matches: true }),
    });
    const reduced = playBoardMotion(motion, nodes, emptyLayout, emptyLayout, 1, false);
    expect(reduced).toEqual([]);
    expect(fakes[1]!.dataset.fxPending).toBeUndefined();
    expect(fakes[2]!.dataset.fxPending).toBeUndefined();
  });
});
