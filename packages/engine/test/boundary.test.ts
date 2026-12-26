import { describe, expect, expectTypeOf, it } from "vitest";
import { ENERGY_ATTRIBUTE_BY_CODE, ENGINE_VERSION } from "../src/index.js";

describe("@open-poke-dojo/engine Stage 0 boundary", () => {
  it("exports canonical energy attribute mapping (1..11) and engine version", () => {
    expect(ENGINE_VERSION).toBe("0.4.0-stage4");
    expect(Object.keys(ENERGY_ATTRIBUTE_BY_CODE)).toHaveLength(11);
    expect(ENERGY_ATTRIBUTE_BY_CODE[1]).toBe("草");
    expect(ENERGY_ATTRIBUTE_BY_CODE[11]).toBe("无色");
  });
});

import type {
  CardDefinitionId,
  CardInstanceId,
  InPlayEntityId,
  AttachmentId,
  FormId,
  GameplayCardId,
  AbilitySlotId,
} from "../src/index.js";
import { ESLint } from "eslint";
import path from "node:path";

it("keeps definition, instance, role and slot identities separate", () => {
  expectTypeOf<GameplayCardId>().not.toMatchTypeOf<CardDefinitionId>();
  expectTypeOf<CardInstanceId>().not.toMatchTypeOf<InPlayEntityId>();
  expectTypeOf<FormId>().not.toMatchTypeOf<AttachmentId>();
  expectTypeOf<AbilitySlotId>().not.toMatchTypeOf<CardDefinitionId>();
});

it("rejects external dependencies, cross-package escapes, I/O and implicit clocks", async () => {
  const root = path.resolve(import.meta.dirname, "../../..");
  const lint = new ESLint({ cwd: root });
  const errors = async (source: string) =>
    (
      await lint.lintText(source, {
        filePath: path.join(root, "packages/engine/src/domain/check.ts"),
      })
    )[0]!.messages.map((m) => m.ruleId);
  for (const source of [
    "import 'fs';",
    "import 'node:fs';",
    "import '@open-poke-dojo/cards';",
    "export * from '../../../cards/src/index.js';",
    "import('node:fs');",
    "new Date();",
    "Date.now();",
    "fetch('unused');",
    "Math.random();",
    "let active = 1;",
    "export var mutable = false;",
    "const shared = new Map();",
    "export const handlers = [];",
    "const flags = { typed: true } as const;",
  ]) {
    expect(await errors(source), source).toEqual(
      expect.arrayContaining([expect.stringMatching(/^(?:dojo\/engine-local|no-restricted-)/)]),
    );
  }
  expect(await errors("export * from './identity.js';")).toEqual([]);
  expect(await errors("export const list = Object.freeze([1]);")).toEqual([]);
  expect(await errors("export function local() { let i=0;return ++i; }")).toEqual([]);
});
