import { afterEach, expect, it, vi } from "vitest";
import type { Action } from "@open-poke-dojo/engine";
import { makePointerDropHandler } from "../src/hooks/battle/battleDragDrop";
import { benchSelectionLabel } from "../src/hooks/battle/battleSlotProps";
import { normalizeRoomCode } from "../src/utils/roomCode";
import {
  resolveResultPresentation,
  resultReasonLabel,
} from "../src/components/result/resultPresentation";
afterEach(() => vi.unstubAllGlobals());
function drop(action: Action, slot: number | null) {
  const setMode = vi.fn(),
    setSelected = vi.fn(),
    fireAction = vi.fn();
  const gesture = {
    hasPointer: () => true,
    resolveDrop: () => ({ ref: "h", print: "cn:10", ready: true }),
    cancel: vi.fn(),
  };
  vi.stubGlobal("document", {
    elementFromPoint: () => ({
      closest: () => (slot === null ? null : { dataset: { fieldSlot: String(slot) } }),
    }),
  });
  const handle = makePointerDropHandler(
    gesture as never,
    null,
    { setMode, setSelected } as never,
    {
      legalActions: [action],
      candyEvolveActions: [],
      controlsLocked: false,
      activeBoardPrompt: null,
    } as never,
    { fireAction } as never,
  );
  handle({ isPrimary: true, button: 0, clientX: 24, clientY: 12 } as never);
  return { setMode, setSelected, fireAction };
}
it.each(["attach", "tool", "evolve"] as const)(
  "a single %s target is not a fallback for a blank or wrong drop",
  (kind) => {
    const action = { kind, card: "h", target: 0 };
    for (const slot of [null, 1]) {
      const { setMode, setSelected, fireAction } = drop(action, slot);
      expect(fireAction).not.toHaveBeenCalled();
      expect(setMode).toHaveBeenCalledWith({ kind: "idle" });
      expect(setSelected).toHaveBeenCalledWith(null);
    }
    expect(drop(action, 0).fireAction).toHaveBeenCalledWith(action);
  },
);
it.each([
  { kind: "play", card: "h" },
  { kind: "stadium", card: "h" },
  { kind: "trainer", cards: ["h"] },
] satisfies Action[])("still allows broad board drops for $kind", (action) => {
  expect(drop(action, null).fireAction).toHaveBeenCalledWith(action);
});
it.each([
  ["keep_bench", "保留"],
  ["evolve_bench", "进化"],
  ["heal_bench", "回复"],
  ["discard_bench", "弃置"],
  ["new_reason", "已选"],
])("labels %s by selection meaning", (desc, verb) => {
  expect(benchSelectionLabel(desc, 1)).toBe(verb + " #2");
});
it("accepts six raw digits without dropping leading zeros or legitimizing malformed room codes", () => {
  expect(normalizeRoomCode(" 002915 ")).toBe("002-915");
  expect(normalizeRoomCode("482-915")).toBe("482-915");
  expect(normalizeRoomCode("48-2915")).not.toMatch(/^\d{3}-\d{3}$/);
});
it("separates seat, outcome and cause even when deck names match", () => {
  const lastResult = {
    matchId: "r",
    winner: "B" as const,
    reason: "concede" as const,
    prizeScore: { A: 0, B: 0 },
    stats: { totalDamage: 0, knockouts: 0, supportersPlayed: 0, evolutions: 0 },
    keyCardPrintIds: [],
    timeline: [],
  };
  const params = {
    lastResult,
    lastResultMeta: {
      matchId: "r",
      mode: "solo_mirror" as const,
      deckAName: "相同卡组",
      deckBName: "相同卡组",
      seatAName: "甲",
      seatBName: "乙",
    },
    lastResultRole: "A" as const,
    activeMatch: null,
  };
  expect(resolveResultPresentation(params).title).toBe("席位 B · 相同卡组 胜出");
  expect(resolveResultPresentation({ ...params, lastResultRole: "spectator" }).title).toContain(
    "席位 B",
  );
  expect(resultReasonLabel(lastResult)).toBe("席位 A 投降");
  for (const mode of ["friend_room", "online_matchmaking"] as const)
    expect(
      resolveResultPresentation({ ...params, lastResultMeta: { ...params.lastResultMeta, mode } })
        .title,
    ).toBe("对局落败");
  expect(
    resolveResultPresentation({ ...params, lastResult: { ...lastResult, winner: "draw" } }).outcome,
  ).toBe("neutral");
});
