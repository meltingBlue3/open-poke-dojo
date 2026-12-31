export function battleSpeed(setting: "standard" | "fast") {
  return setting === "fast" ? 0.45 : 1;
}
