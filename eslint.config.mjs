import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "**/.turbo/**",
      "**/coverage/**",
      "docs/specs/battle-rules/**",
      "artifacts/**",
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
    // Non-negotiable engine boundary: packages/engine must remain pure TypeScript with zero I/O or card-pack coupling.
    files: ["packages/engine/src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@open-poke-dojo/cards",
                "@open-poke-dojo/cards/*",
                "@open-poke-dojo/rules",
                "@open-poke-dojo/rules/*",
                "@open-poke-dojo/protocol",
                "@open-poke-dojo/database",
                "@open-poke-dojo/card-import",
                "react",
                "react-dom",
                "fastify",
                "socket.io",
                "drizzle-orm",
                "pg",
                "node:*",
              ],
              message:
                "packages/engine must remain pure deterministic TypeScript with zero I/O, framework, or card/rule-pack imports.",
            },
          ],
        },
      ],
      "no-restricted-properties": [
        "error",
        {
          object: "Date",
          property: "now",
          message: "Rule engine must not read wall-clock time; accept explicit clock inputs.",
        },
        {
          object: "Math",
          property: "random",
          message: "Rule engine must not use unseeded Math.random(); use controlled RNG.",
        },
      ],
    },
  },
);
