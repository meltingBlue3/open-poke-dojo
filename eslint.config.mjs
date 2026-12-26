import path from "node:path";
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import { CODE_HEALTH_DEFAULTS, LEGACY_COMPLEXITY_LIMITS } from "./scripts/eslint-legacy-limits.mjs";

// The engine has one dependency boundary: local modules inside its own source tree.
// Check resolved relative paths as well as package names and re-exports.
const moduleBinding = ":matches(Program, Program > ExportNamedDeclaration) > VariableDeclaration";
const moduleValue = moduleBinding + " > VariableDeclarator";
const assertedValue = moduleValue + " > :matches(TSAsExpression, TSSatisfiesExpression)";
const engineSource = path.join(import.meta.dirname, "packages/engine/src");
const localModules = {
  meta: { type: "problem", schema: [] },
  create(context) {
    function check(node) {
      if (!node.source) return;
      const specifier = node.source.value;
      const relative = path.relative(
        engineSource,
        path.resolve(path.dirname(context.filename), specifier),
      );
      if (
        !specifier.startsWith(".") ||
        relative === ".." ||
        relative.startsWith(".." + path.sep) ||
        path.isAbsolute(relative)
      ) {
        context.report({
          node: node.source,
          message: "Engine imports must stay inside packages/engine/src.",
        });
      }
    }
    return { ImportDeclaration: check, ExportNamedDeclaration: check, ExportAllDeclaration: check };
  },
};

// Zero-Emoji guardrail (ADR-0008): reject Unicode Emoji in authored UI source files.
const EMOJI_RE =
  /(?:\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}\u{1F300}-\u{1F9FF}\u{1FA00}-\u{1FAFF}\u2600-\u26FF\u2700-\u27BF]|\uFE0F)/gu;
const noEmoji = {
  meta: { type: "problem", schema: [] },
  create(context) {
    return {
      Program(node) {
        const text = context.sourceCode.getText();
        for (const match of text.matchAll(EMOJI_RE)) {
          const start = context.sourceCode.getLocFromIndex(match.index);
          context.report({
            node,
            loc: {
              start,
              end: { line: start.line, column: start.column + match[0].length },
            },
            message:
              "Forbidden Emoji character (ADR-0008 Zero-Emoji rule). Use @open-poke-dojo/ui SVG icons instead.",
          });
        }
      },
    };
  },
};

// UI anti-hardcoding guardrail (M0): prevent card-specific slot IDs, gameplay IDs,
// or card-specific prompt reasons from leaking into UI presentation code.
const CARD_ID_LITERAL_RE = /^(?:[EF]\d{4}|[PY]\d{2,5}(?:\.\d+)?)$/u;
const FORBIDDEN_UI_CARD_REASONS = new Set(["discard_prize", "reveal_prize", "burst_energy_target"]);
const noHardcodedCardLogic = {
  meta: { type: "problem", schema: [] },
  create(context) {
    function inspectString(node, value) {
      if (CARD_ID_LITERAL_RE.test(value)) {
        context.report({
          node,
          message: `Hardcoded card/slot identifier "${value}" is forbidden in UI source. Drive UI from protocol/catalog metadata instead.`,
        });
      } else if (FORBIDDEN_UI_CARD_REASONS.has(value)) {
        context.report({
          node,
          message: `Card-specific prompt reason "${value}" is forbidden in UI source. Use generic prompt presentation fields instead.`,
        });
      } else if (value.includes("精神拥抱")) {
        context.report({
          node,
          message:
            'Card-specific ability name "精神拥抱" is forbidden in UI source. Render ability names from catalog metadata instead.',
        });
      }
    }
    return {
      Literal(node) {
        if (typeof node.value === "string") inspectString(node, node.value);
      },
      JSXText(node) {
        if (typeof node.value === "string" && node.value.includes("精神拥抱")) {
          inspectString(node, node.value);
        }
      },
    };
  },
};

const legacyComplexityOverrides = Object.entries(LEGACY_COMPLEXITY_LIMITS).map(
  ([file, limits]) => ({
    files: [file],
    rules: {
      ...(limits.maxLines
        ? {
            "max-lines": [
              "error",
              { max: limits.maxLines, skipBlankLines: true, skipComments: true },
            ],
          }
        : {}),
      ...(limits.maxFn
        ? {
            "max-lines-per-function": [
              "error",
              { max: limits.maxFn, skipBlankLines: true, skipComments: true, IIFEs: true },
            ],
          }
        : {}),
      ...(limits.complexity ? { complexity: ["error", limits.complexity] } : {}),
    },
  }),
);

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "apps/web/dist-*/**",
      "**/node_modules/**",
      "**/.turbo/**",
      "**/coverage/**",
      "**/playwright-report/**",
      "**/test-results/**",
      "docs/specs/battle-rules/**",
      "artifacts/**",
      ".scratch/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module",
      globals: {
        ...globals.node,
      },
    },
    rules: {
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    files: ["apps/web/**/*.{ts,tsx}", "packages/ui/**/*.{ts,tsx}"],
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
  },
  {
    // Code-health size & complexity guardrail (M0 ratchet).
    files: [
      "packages/*/src/**/*.{ts,tsx}",
      "apps/*/src/**/*.{ts,tsx}",
      "tools/*/src/**/*.{ts,tsx}",
    ],
    rules: {
      "max-lines": [
        "error",
        { max: CODE_HEALTH_DEFAULTS.maxLines, skipBlankLines: true, skipComments: true },
      ],
      "max-lines-per-function": [
        "error",
        {
          max: CODE_HEALTH_DEFAULTS.maxFn,
          skipBlankLines: true,
          skipComments: true,
          IIFEs: true,
        },
      ],
      complexity: ["error", CODE_HEALTH_DEFAULTS.complexity],
    },
  },
  ...legacyComplexityOverrides,
  {
    files: ["apps/web/src/**/*.{ts,tsx}", "packages/ui/src/**/*.{ts,tsx}"],
    plugins: {
      dojo: {
        rules: {
          "no-emoji": noEmoji,
          "no-hardcoded-card-logic": noHardcodedCardLogic,
        },
      },
    },
    rules: {
      "dojo/no-emoji": "error",
      "dojo/no-hardcoded-card-logic": "error",
    },
  },
  {
    // Non-negotiable engine boundary: packages/engine must remain pure TypeScript with zero I/O or card-pack coupling.
    files: ["packages/engine/src/**/*.ts"],
    plugins: { dojo: { rules: { "engine-local": localModules } } },
    rules: {
      "dojo/engine-local": "error",
      "no-restricted-globals": [
        "error",
        "Date",
        "fetch",
        "WebSocket",
        "XMLHttpRequest",
        "performance",
        "crypto",
        "process",
        "require",
        "setTimeout",
        "setInterval",
        "globalThis",
        "window",
        "document",
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: moduleBinding + "[kind!='const']",
          message: "Keep mutable bindings inside the match or transition.",
        },
        {
          selector:
            ":matches(" +
            moduleValue +
            ", " +
            assertedValue +
            ") > :matches(ArrayExpression, ObjectExpression, NewExpression)",
          message: "Freeze module-level data or construct it per match.",
        },
        { selector: "ImportExpression", message: "Dynamic imports are not an engine dependency." },
        { selector: "TSImportEqualsDeclaration", message: "Use local ESM imports in the engine." },
      ],
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: "Use the controlled random input." },
      ],
    },
  },
);
