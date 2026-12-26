/** Data-only vocabulary shared by engine types and content-package validation. */
export const RULE_TAGS = Object.freeze([
  "ex",
  "V",
  "VSTAR",
  "VMAX",
  "V-UNION",
  "GX",
  "tag_team",
  "EX",
  "radiant",
  "ace_spec",
  "prism_star",
  "future",
  "ancient",
  "rapid_strike",
  "single_strike",
  "fusion_strike",
  "tera",
  "ultra_beast",
] as const);
export const STADIUM_RULES = Object.freeze(["suppress_energy", "suppress_tools"] as const);
export const TRAINER_REQUIREMENTS = Object.freeze([
  "deck",
  "hand_or_deck",
  "deck_or_stadium",
  "either_hand",
  "bench",
  "opponent_bench",
  "either_bench",
  "none",
] as const);
export const POKEMON_STAGES = Object.freeze([
  "basic",
  "stage1",
  "stage2",
  "vstar",
  "vmax",
  "vunion",
] as const);
export const CARD_CATEGORIES = Object.freeze(["pokemon", "trainer", "energy"] as const);
