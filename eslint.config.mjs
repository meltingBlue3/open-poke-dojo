import path from "node:path";
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

// The engine has one dependency boundary: local modules inside its own source tree.
// Check resolved relative paths as well as package names and re-exports.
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
    files: ["apps/web/src/**/*.{ts,tsx}", "packages/ui/src/**/*.{ts,tsx}"],
    plugins: { dojo: { rules: { "no-emoji": noEmoji } } },
    rules: {
      "dojo/no-emoji": "error",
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
