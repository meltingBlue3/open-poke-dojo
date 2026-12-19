import type { Branch } from "./profile.js";

// Hand-worked outcomes from spec 10, checked in separately from compilation
// and observation. Do not derive these values from a candidate or a replay.
const refused = ["rejected", 0, true, true];
const retry = ["idempotent_replay", 0, true, true];
const paid = [2, 20, 2, 1, 35];
export function expected(branch: Branch) {
  switch (branch) {
    case "insufficient":
      return {
        facts: { probe: refused, newChecks: 0, newRandom: 0, newPayments: 0 },
        state: { ledger: [2, 20, 3, 0, 35] },
        permissions: { canPlay: false, next: "action" },
        visibility: { prompts: [null, null, null, null], privateHands: true },
      };
    case "resume":
      return {
        facts: {
          exactPayment: true,
          paid: 2,
          used: 1,
          shuffled: 0,
          position: ["881:T:1", "T0297.2", "native.search", "1", "1", "search"],
        },
        state: { ledger: paid, restored: true },
        permissions: { foreign: refused, repeat: retry, choice: ["deck", 0, 1, 1] },
        visibility: {
          prompts: ["select_cards", null, null, null],
          privateHands: true,
          reveals: [[], [], [], []],
        },
      };
    case "take-none":
    case "take-one": {
      const one = branch === "take-one";
      const reveal = one ? [[209]] : [];
      return {
        facts: {
          used: 1,
          shuffled: 1,
          exactPayment: true,
          exactSettlement: true,
          epoch: 1,
          revealedEntities: one ? 1 : 0,
          exactMovement: true,
        },
        state: {
          before: paid,
          ledger: one ? [3, 19, 3, 0, 35] : [2, 20, 3, 0, 35],
          restored: [true, true],
        },
        permissions: {
          next: "action",
          foreign: refused,
          repeat: retry,
          changed: ["command_id_conflict", 0, true, true],
          oldPrompt: refused,
        },
        visibility: {
          prompts: [null, null, null, null],
          privateHands: true,
          reveals: [reveal, reveal, reveal, reveal],
        },
      };
    }
    case "hidden-pair":
      return {
        facts: { exactPayments: [true, true], revealed: [0, 0], shuffles: [1, 1] },
        state: {
          ledgers: [
            [2, 20, 3, 0, 35],
            [2, 20, 3, 0, 35],
          ],
          restored: [true, true],
        },
        permissions: { choices: [1, 0], foreign: [refused, refused] },
        visibility: {
          checkpoints: 5,
          sameOutsideA: [true, true, true],
          privateHands: true,
          noOtherPrompt: true,
        },
      };
    case "external-check":
      return {
        facts: {
          exactPayment: true,
          random: [[["trainer-check", false]], [["trainer-check", true]]],
          checks: [[false], [true]],
          used: [0, 1],
          failedDisposal: [881],
        },
        state: {
          restored: true,
          held: true,
          failed: [4, 20, 1, 0, 35],
          success: [5, 20, 0, 0, 35],
          paid,
        },
        permissions: { failure: "action", success: ["hand", 2, 2, 4] },
        visibility: {
          prompts: [
            [null, null, null, null],
            ["select_cards", null, null, null],
          ],
          privateHands: true,
        },
      };
    case "six-turns":
      return {
        facts: {
          turn: 6,
          attachments: 2,
          damage: [
            [20, 40],
            [20, 40],
            [20, 20],
            [20, 20],
            [20, 0],
          ],
          a7: 5,
          knockoutAfterA7: true,
        },
        state: {
          winner: "B",
          players: [
            [44, 8, 6, 2, 0, 0],
            [44, 9, 5, 0, 1, 1],
          ],
          instances: 120,
          minimalPrints: [1, 209],
          equalSteps: 13,
        },
        permissions: {
          beforePrize: [null, "prize", null, null],
          next: "ended",
          actions: [0, 0, 0, 0],
        },
        visibility: { privateHands: true, winners: ["B", "B", "B", "B"] },
      };
  }
}
