// Ratchet allowlist for pre-existing complexity/size debt (M0 baseline).
// Policy: limits may ONLY be lowered or removed as files are refactored.
// Never add new files here or raise an existing ceiling.
export const CODE_HEALTH_DEFAULTS = {
  maxLines: 400,
  maxFn: 120,
  complexity: 20,
};

export const LEGACY_COMPLEXITY_LIMITS = {
  "apps/server/src/catalog/browse.ts": {
    maxFn: 143,
    complexity: 37,
  },
  "apps/server/src/http/routes.ts": {
    maxFn: 248,
  },
  "apps/server/src/persistence/platform.ts": {
    maxFn: 225,
  },
  "apps/server/src/realtime/socket.ts": {
    maxFn: 205,
  },
  "apps/server/src/rooms/coordinator.ts": {
    maxFn: 664,
    complexity: 30,
    maxLines: 717,
  },
  "apps/server/src/rooms/faces.ts": {
    complexity: 29,
  },
  "apps/server/src/rooms/recovery.ts": {
    complexity: 58,
  },
  "apps/web/src/App.tsx": {
    complexity: 24,
  },
  "apps/web/src/components/AppShell.tsx": {
    maxFn: 580,
    complexity: 38,
    maxLines: 601,
  },
  "apps/web/src/components/BattlePromptModals.tsx": {
    maxFn: 228,
    complexity: 38,
  },
  "apps/web/src/components/FormatPicker.tsx": {
    maxFn: 123,
  },
  "apps/web/src/components/ImportDeckModal.tsx": {
    maxFn: 228,
    complexity: 26,
  },
  "apps/web/src/components/battle/BattleAuxModals.tsx": {
    maxFn: 486,
    complexity: 32,
    maxLines: 538,
  },
  "apps/web/src/components/battle/BattleBoardOverlays.tsx": {
    maxFn: 629,
    complexity: 56,
    maxLines: 1017,
  },
  "apps/web/src/components/battle/BattleBoardZones.tsx": {
    maxFn: 224,
    complexity: 22,
    maxLines: 866,
  },
  "apps/web/src/components/battle/BattleFieldCard.tsx": {
    maxFn: 247,
    complexity: 62,
  },
  "apps/web/src/components/battle/BattleInspectorPanel.tsx": {
    maxFn: 361,
    complexity: 53,
    maxLines: 464,
  },
  "apps/web/src/components/battle/battleTypes.ts": {
    complexity: 45,
    maxLines: 837,
    maxFn: 142,
  },
  "apps/web/src/components/battle/prompts/CardSearchPromptModal.tsx": {
    maxFn: 247,
    complexity: 25,
  },
  "apps/web/src/components/battle/prompts/CopyAttackPromptModal.tsx": {
    complexity: 26,
  },
  "apps/web/src/components/battle/prompts/GenericPromptModal.tsx": {
    maxFn: 377,
    complexity: 44,
    maxLines: 451,
  },
  "apps/web/src/components/battle/prompts/promptShared.tsx": {
    complexity: 47,
  },
  "apps/web/src/hooks/useBattleEventFx.ts": {
    complexity: 22,
  },
  "apps/web/src/hooks/useBattleGesture.tsx": {
    maxFn: 267,
    complexity: 22,
    maxLines: 427,
  },
  "apps/web/src/hooks/useBattleInteraction.ts": {
    maxFn: 855,
    complexity: 73,
    maxLines: 910,
  },
  "apps/web/src/hooks/useBattleTimers.ts": {
    complexity: 25,
  },
  "apps/web/src/screens/BattleScreen.tsx": {
    maxFn: 964,
    complexity: 106,
    maxLines: 1009,
  },
  "apps/web/src/screens/DeckBuilderScreen.tsx": {
    maxFn: 952,
    complexity: 42,
    maxLines: 980,
  },
  "apps/web/src/screens/DecksScreen.tsx": {
    maxFn: 317,
  },
  "apps/web/src/screens/FriendsScreen.tsx": {
    maxFn: 487,
    maxLines: 493,
  },
  "apps/web/src/screens/GalleryScreen.tsx": {
    maxFn: 524,
    complexity: 35,
    maxLines: 551,
  },
  "apps/web/src/screens/HomeScreen.tsx": {
    maxFn: 468,
    complexity: 29,
    maxLines: 486,
  },
  "apps/web/src/screens/LoginScreen.tsx": {
    maxFn: 217,
  },
  "apps/web/src/screens/PlayLobbyScreen.tsx": {
    maxFn: 1267,
    complexity: 71,
    maxLines: 1294,
  },
  "apps/web/src/screens/PreMatchScreen.tsx": {
    maxFn: 811,
    complexity: 85,
    maxLines: 823,
  },
  "apps/web/src/screens/ProfileScreen.tsx": {
    maxFn: 870,
    complexity: 29,
    maxLines: 897,
  },
  "apps/web/src/screens/ResultScreen.tsx": {
    complexity: 33,
    maxFn: 181,
  },
  "apps/web/src/services/dojoStore.ts": {
    maxLines: 2438,
    complexity: 53,
    maxFn: 1599,
  },
  "apps/web/src/utils/events.ts": {
    complexity: 22,
  },
  "packages/cards/src/deck-list.ts": {
    complexity: 22,
  },
  "packages/cards/src/package/content.ts": {
    complexity: 31,
  },
  "packages/cards/src/package/definition.ts": {
    maxFn: 346,
    complexity: 87,
    maxLines: 844,
  },
  "packages/cards/src/stage3.ts": {
    maxLines: 405,
  },
  "packages/database/src/matchRepository.ts": {
    maxFn: 324,
    maxLines: 404,
  },
  "packages/engine/src/choices/effect.ts": {
    maxFn: 901,
    complexity: 225,
    maxLines: 986,
  },
  "packages/engine/src/choices/filters.ts": {
    complexity: 34,
  },
  "packages/engine/src/choices/selection.ts": {
    complexity: 21,
  },
  "packages/engine/src/core/engine.ts": {
    maxFn: 168,
    complexity: 84,
  },
  "packages/engine/src/domain/content.ts": {
    complexity: 40,
    maxLines: 427,
  },
  "packages/engine/src/effects/interpreter.ts": {
    maxFn: 795,
    complexity: 338,
    maxLines: 840,
  },
  "packages/engine/src/effects/mutate.ts": {
    complexity: 46,
    maxLines: 2412,
  },
  "packages/engine/src/invariants/advanced.ts": {
    maxFn: 521,
    complexity: 211,
    maxLines: 526,
  },
  "packages/engine/src/invariants/checks.ts": {
    complexity: 210,
    maxFn: 689,
    maxLines: 872,
  },
  "packages/engine/src/legality/queries.ts": {
    maxFn: 389,
    complexity: 58,
    maxLines: 594,
  },
  "packages/engine/src/lifecycle/attack.ts": {
    complexity: 33,
  },
  "packages/engine/src/lifecycle/resume.ts": {
    complexity: 57,
  },
  "packages/engine/src/modifiers/index.ts": {
    complexity: 46,
    maxLines: 548,
  },
  "packages/engine/src/replay/verify.ts": {
    complexity: 24,
  },
  "packages/engine/src/visibility/projector.ts": {
    maxFn: 263,
    complexity: 83,
  },
  "packages/protocol/src/battle.ts": {
    complexity: 41,
    maxLines: 482,
  },
  "packages/rules/src/index.ts": {
    complexity: 35,
  },
  "packages/ui/src/AnchoredPopover.tsx": {
    complexity: 30,
    maxFn: 234,
    maxLines: 415,
  },
  "packages/ui/src/CardFace.tsx": {
    maxFn: 771,
    complexity: 130,
    maxLines: 1058,
  },
  "packages/ui/src/CardZoomModal.tsx": {
    maxFn: 250,
    complexity: 31,
  },
  "packages/ui/src/UiIcon.tsx": {
    maxFn: 322,
    complexity: 54,
  },
  "tools/card-content/src/cli.ts": {
    maxFn: 131,
    complexity: 36,
  },
  "tools/card-content/src/membership.ts": {
    maxFn: 213,
    complexity: 53,
  },
  "tools/card-content/src/recipe-corrections.ts": {
    complexity: 44,
  },
  "tools/card-content/src/recipes.ts": {
    maxFn: 235,
    complexity: 95,
  },
  "tools/card-import/src/artifacts.ts": {
    complexity: 29,
  },
  "tools/card-import/src/checks.ts": {
    complexity: 57,
    maxFn: 138,
  },
  "tools/card-import/src/cleaning.ts": {
    maxFn: 713,
    complexity: 195,
    maxLines: 1052,
  },
  "tools/card-import/src/cli.ts": {
    maxFn: 181,
    complexity: 42,
  },
  "tools/card-import/src/confirmed-source.ts": {
    complexity: 26,
  },
  "tools/card-import/src/decisions.ts": {
    maxFn: 384,
    complexity: 171,
    maxLines: 648,
  },
  "tools/card-import/src/dependencies.ts": {
    complexity: 35,
  },
  "tools/card-import/src/incremental.ts": {
    maxFn: 203,
    complexity: 65,
  },
  "tools/card-import/src/lineage.ts": {
    maxFn: 153,
    complexity: 28,
  },
  "tools/card-import/src/matrix.ts": {
    complexity: 80,
    maxFn: 189,
  },
  "tools/card-import/src/pipeline.ts": {
    maxFn: 201,
    complexity: 64,
  },
  "tools/card-import/src/reconcile.ts": {
    maxFn: 194,
    complexity: 29,
  },
  "tools/card-import/src/snapshot.ts": {
    maxFn: 201,
    complexity: 69,
    maxLines: 401,
  },
  "tools/card-import/src/trainer.ts": {
    complexity: 58,
    maxFn: 218,
    maxLines: 470,
  },
  "tools/card-import/src/transition.ts": {
    complexity: 27,
  },
  "tools/card-import/src/types.ts": {
    maxLines: 491,
  },
  "tools/format-policy/src/batch-cli.ts": {
    complexity: 21,
  },
  "tools/format-policy/src/batch-facts.ts": {
    complexity: 22,
  },
  "tools/format-policy/src/evaluate.ts": {
    complexity: 42,
    maxFn: 123,
  },
  "tools/rule-audit/src/index.ts": {
    complexity: 89,
    maxFn: 200,
  },
  "tools/simulator/src/ai.ts": {
    complexity: 69,
    maxFn: 126,
  },
  "tools/simulator/src/runner.ts": {
    complexity: 24,
  },
};

// Temporary UI allowlist for pre-existing card-specific branching (scheduled for removal in M3).
export const LEGACY_HARDCODED_UI_FILES = [
  "apps/web/src/components/BattlePromptModals.tsx",
  "apps/web/src/components/battle/BattleBoardOverlays.tsx",
  "apps/web/src/components/battle/battleTypes.ts",
  "apps/web/src/components/battle/prompts/PrizePromptModal.tsx",
  "apps/web/src/components/battle/prompts/promptShared.tsx",
];
