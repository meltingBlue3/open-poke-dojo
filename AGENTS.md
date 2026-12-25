# AGENTS.md

Repository guidance for coding agents working on **Open Poké Dojo**.

## Repository Stage & Verification Commands

- **Stages 0–6** are implemented across the pnpm/Turborepo workspace (`packages/{engine,rules,cards,protocol,database,ui,test-utils}`, `tools/{card-import,rule-audit,simulator}`, `apps/web`, and `apps/server`). See the [verification record](docs/explanation/testing-and-verification.md) for evidence and limits.
- **Stage 7.1** reviews [content/source/ and authoring.lock.json](docs/how-to/build-card-content.md) in Git and checks deterministic builds with `pnpm content:check`; release artifacts go to `artifacts/packages/` (`content/packages/` contains only frozen historical fixtures). It uses one Web/API application. Inject either a verified package or the explicit development provider at startup. Keep opening inputs, private rosters, randomness, internal IDs and pair diagnostics out of player responses.
- Scope verification to your changes: always run `pnpm format:check` and `pnpm docs:check`; for TypeScript/package changes, also run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm health:check`, and affected unit tests (full `pnpm test` for core engine, rules, protocol, or server changes).
- For card-content authoring, run `pnpm card-content build`, `pnpm card-content check`, and `pnpm card-content play` on the package, plus relevant unit tests (and `pnpm typecheck`/`pnpm lint` if tests or code changed); skip Web E2E unless frontend, protocol, or server behavior changed.
- For frontend, UI, protocol, or server API/match-flow changes, also run `pnpm --filter @open-poke-dojo/web test` and `pnpm --filter @open-poke-dojo/web test:e2e` after building. Both content providers are covered by the ordinary Web E2E command. For UI/screen/style changes, also run `pnpm --filter @open-poke-dojo/web inspect:ui -- <route>` (see [UI Design System](docs/reference/ui-design-system.md#73-交互态截图与读图自查流程)) and inspect both viewports.
- For migration, match persistence, content selection or recovery changes, run `pnpm test:pg` after building. It creates a temporary PostgreSQL cluster with local tools. Never use player data or an existing service for these tests.
- Use [the offline import guide](docs/how-to/verify-card-import.md) for source checks and recovery. `pnpm test:baseline` requires `OPD_SOURCE_SQLITE` pointing at an independent frozen SQLite copy. Use `--validation-only` for experiments. Treat only a verified local receipt as a confirmed data batch. Use [the authoring guide](docs/how-to/author-card-rules.md) for rule admission.

## Non-Negotiable Product & UI Rules

- **Zero Emoji everywhere**: Render all icons, trainer avatars, energy symbols, status indicators, and mobile chrome as pure inline SVG or typographic glyphs.
- **No ranked ladder or ELO**: The platform intentionally omits ranking, tiers, and rating points. Keep online play unified as `在线匹配`, alongside `双边试牌`, `AI 练习`, and `好友房`.
- **Card-first minimalist UI**: Let layout and real Chinese PTCG card art communicate state. Keep field HUD non-occluding (HP bar, damage counters, SVG energy pips) and omit redundant text panels that repeat printed card text.
- **Dual-platform parity**: Every screen and interaction must support both Web (`1280×800`) and Mobile (`390×844`) responsive flows.
- **Login fan cards hover rule**: Hover lifts only the card image along its own local Y-axis (`translateY(-7.5%)`), preserving rotation angle, scale, order, and z-index.
- **Overlays detach from document flow**: All dropdowns, filter popovers, menus, tooltips, and dialogs must render out of normal document flow via shared Portal/overlay primitives (`AnchoredPopover`) with semantic `--z-*` tokens and viewport boundary clamping—never conditionally expand panels in normal flow (pushing sibling layout) or leave popovers trapped inside `overflow: hidden/clip/auto` containers.
- **Shared UI primitives first**: Before creating or editing UI controls, consult the component selection table in [UI Design System](docs/reference/ui-design-system.md#72-通用组件与原语选用对照表) and reuse or extend shared primitives instead of hand-rolling overlays, icons, or empty states.
- **Mandatory interactive visual self-check**: Any edit under `apps/web/src/screens/**`, `apps/web/src/components/**`, `apps/web/src/**/*.css`, or `packages/ui/**` cannot rely on unit or E2E pass alone—open affected pages in a real browser via `pnpm --filter @open-poke-dojo/web inspect:ui -- <route>`, click to trigger the modified interactive states, visually inspect both Web (`1280×800`) and Mobile (`390×844`) screenshots for zero layout shift/push, clipping, unintended occlusion, or horizontal overflow, and report the checked states and conclusions.

## Non-Negotiable Engine & Data Rules

- **Server-authoritative pure TS engine**: Keep `packages/engine` completely free of React, Fastify, Socket.IO, PostgreSQL, wall-clock time (`Date.now()`), and unseeded `Math.random()`.
- **Strict dependency direction**: `apps/* -> protocol -> (cards, rules) -> engine`. `engine` defines generic capabilities and never imports specific cards or rule packs. Its `behaviors/builtin/` is frozen to five historical compatibility behaviors; new card-specific L5 behaviors belong in `packages/rules` and are explicitly injected as immutable behavior sets (see [L5 effects](docs/explanation/battle-engine.md#51-五层效果抽象l0l5)).
- **Engine admission Rule-of-Three / L5 first**: Compose existing declarative primitives first. If they cannot express a mechanism, implement an external L5 behavior in `packages/rules/src/behaviors/`; never widen engine `EffectNode`, `CardDefinition`, or `Mutation` for a mechanism not yet proven to be a frequent cross-era pattern in at least three functionally distinct cards. Promote a proven pattern only in a dedicated primitive PR, extend the DSL combinability matrix, and pass P1–P4 (schema/audit, deadlock-free decisions, invariants/restore/replay, four-view visibility). Engine Surface Ratchet limits require explicit review; no silent growth.
- **Single mutation entry & persist-before-ack**: Card effects mutate state only through the engine's unified state-mutation module. The match coordinator commits the PostgreSQL transaction (snapshot + action log + events + idempotency key) before acknowledging or broadcasting views.
- **Observer-scoped visibility projection**: Send every client view, legal-action list, error message, and replay payload through the visibility projector. Issue ephemeral per-observer card references for hidden zones and rotate them on reshuffle so clients cannot track hidden cards by stable internal IDs.
- **Separate identity layers & current role**: Never collapse Card Print, Gameplay Card, Card Definition, Card Instance, In-Play Entity, Form, and Attachment, and track `Current Role` separately from printed category (e.g., Charjabug as energy, Shedinja as tool, Fossils/Dolls as Pokémon).
- **Isolate unresolved rulings**: Simplified Chinese official rules take precedence; cross-region rulings are marked explicitly. When an unverified card interaction is encountered, isolate the affected combination or pause safely at the last committed state—never silently apply a guess or assign a loss.
- **Decoupled card data**: Bind each playable gameplay identity to exactly one CardDefinition **per format**; distinct revisions can coexist in one package. Select the same profile for deck checks, faces and match creation. Review `content/source/` (including `authoring.lock.json`) in Git and use `pnpm content:check` to verify the deterministic build to `artifacts/packages/`. At match start, check both rosters, reject unresolved combinations or unresolved L5 behavior references and freeze the reachable definitions. Content audit also checks all behavior references before execution. Recover only from the frozen opening and log. Never query raw WishLab `cards.sqlite3` at runtime, and never trust `detail_json.abilityItemList` (attacks) vs `cardFeatureItemList` (abilities) vs `skills` (VSTAR powers) without running the cleaning pipeline.
- **Code health & anti-bloat ratchet**: Keep new or refactored source files within ESLint limits (`max-lines <= 400`, `max-lines-per-function <= 120`, `complexity <= 20`). Never add new files to `scripts/eslint-legacy-limits.mjs` or raise existing ceilings; only lower or remove entries as debt is retired. Annotate exported Zod schemas with explicit TypeScript interfaces so emitted `.d.ts` files stay `<= 80 KB` (`pnpm health:check`). Never hardcode card IDs, slot IDs, or card-specific prompt reasons in UI source (`dojo/no-hardcoded-card-logic`).

## Documentation & Workflow Discipline

- **Ubiquitous language first**: Use canonical terms from `CONTEXT.md` across code, tests, and docs; replace `_Avoid_` synonyms on sight.
- **Docs-as-Code**: Update affected docs in the same PR as code changes. Keep each fact in one SSoT document—link instead of duplicating.
- **ADR bar**: Add a new `docs/adr/NNNN-slug.md` only when a decision is hard to reverse, surprising without context, and resolves a real trade-off.

## Context Pointers (Read Before Acting)

| When your task involves...                                                                                                       | Read first                                     |
| :------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------- |
| Domain naming, glossary terms, or schema identifiers                                                                             | `CONTEXT.md`                                   |
| System boundaries, C4 layers, persistence, or concurrency                                                                        | `docs/explanation/architecture.md`             |
| State machines, resolution stack, A1–A7/D1–D6, modifiers, or engine interfaces                                                   | `docs/explanation/battle-engine.md`            |
| Card cleaning, WishLab SQLite traps, or immutable content packages                                                               | `docs/explanation/card-data-pipeline.md`       |
| Authoring or reviewing a specific card rule definition                                                                           | `docs/how-to/author-card-rules.md`             |
| Writing tests, invariants (`I01–I32`), recovery diffs, or hidden-info pairs                                                      | `docs/explanation/testing-and-verification.md` |
| Product scope, screens, gestures, drawers, or battle HUD                                                                         | `docs/explanation/product-and-ui-design.md`    |
| Exact CSS tokens, `z-index` layers, shared component table, overlay guardrails, or visual self-check                             | `docs/reference/ui-design-system.md`           |
| Monorepo packages, libraries, or database ownership                                                                              | `docs/reference/tech-stack-and-workspace.md`   |
| Implementation order, stage gates, or stress-test cards                                                                          | `docs/reference/roadmap.md`                    |
| Past architectural trade-offs and rejected alternatives                                                                          | `docs/adr/README.md`                           |
| Clause-level rules, `00–13` specs, coverage matrix (`JSON`/`XLSX`), `T01–T37`/`E01–E47`/`M01–M36`/`P01–P40`, or official rulings | `docs/specs/battle-rules/spec.md`              |
| Adding, restructuring, or linting documentation                                                                                  | `docs/how-to/maintain-docs.md`                 |
