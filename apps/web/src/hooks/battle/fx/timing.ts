export const CLOSING_MS = 480;
export const ENDING_PRIZE_BUDGET_MS = CLOSING_MS - 40;

export function battleSpeed(setting: "standard" | "fast") {
  return setting === "fast" ? 0.45 : 1;
}
