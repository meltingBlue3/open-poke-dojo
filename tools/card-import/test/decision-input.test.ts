import { expect, it } from "vitest";
import { ZodError } from "zod";
import { parseDecisions } from "../src/decision-input.js";
import { DEFAULT_AUDITED_DECISIONS, decisionDigest } from "../src/decisions.js";
import type { CorrectionDecision } from "../src/types.js";

const tool = DEFAULT_AUDITED_DECISIONS[0]!;
const gx = DEFAULT_AUDITED_DECISIONS[1]!;
const supplement: CorrectionDecision = {
  decisionId: "test-retreat",
  revision: 1,
  status: "approved",
  actionType: "supplement_base_field",
  scope: {
    region: "CN",
    language: "zh-CN",
    printIds: [13927],
    effectiveFrom: "2026-01-01T00:00:00+08:00",
    effectiveTo: "2026-12-31T00:00:00Z",
  },
  precondition: {
    fieldPath: "detail.retreatCost",
    expectedRawValue: null,
    expectedMissingness: "missing_key",
  },
  adoptedValue: 0,
  evidence: "fixture",
};

it("accepts the complete audited JSON and an explicit withdrawal", () => {
  const input = JSON.parse(JSON.stringify(DEFAULT_AUDITED_DECISIONS)) as unknown;
  const parsed = parseDecisions(input);
  expect(parsed).toStrictEqual(DEFAULT_AUDITED_DECISIONS);
  for (const printId of [12402, 1716]) {
    expect(decisionDigest(printId, parsed)).toBe(
      decisionDigest(printId, DEFAULT_AUDITED_DECISIONS),
    );
  }
  expect(parseDecisions([])).toStrictEqual([]);
});

it("preserves history, narrowed targets, restrictions and zero retreat costs", () => {
  const set = [
    { ...gx, status: "superseded" },
    { ...gx, revision: 2, scope: { ...gx.scope, printIds: [1938] } },
    supplement,
    {
      ...supplement,
      decisionId: "restricted",
      actionType: "keep_raw_and_restrict",
      precondition: { fieldPath: "detail.cardName", expectedRawValue: "name" },
    },
  ];
  expect(parseDecisions(set)).toStrictEqual(set);
  const first = { ...tool, scope: { ...tool.scope, slotOrder: 1 } };
  expect(parseDecisions([first])).toEqual([first]);
});

it("rejects duplicate versions even when other fields differ", () => {
  expect(() => parseDecisions([gx, { ...gx, status: "revoked" }])).toThrow(
    /Duplicate decision revision/,
  );
});
it.each([null, {}, { decisions: [] }, "[]", [null]])(
  "requires a JSON array of decisions (%#)",
  (value) => {
    expect(() => parseDecisions(value)).toThrow(ZodError);
  },
);

it.each([
  { decisionId: " " },
  { revision: 0 },
  { revision: 1.1 },
  { revision: Number.MAX_SAFE_INTEGER + 1 },
  { status: "active" },
  { actionType: "bind_effective_text_scope" },
  { evidence: " \n" },
  { supersedesDecisionId: supplement.decisionId },
  { unknown: true },
  { adoptedValue: -1 },
  { adoptedValue: 1.5 },
  { adoptedValue: "0" },
])("rejects invalid fields (%#)", (patch) => {
  expect(() => parseDecisions([{ ...supplement, ...patch }])).toThrow(ZodError);
});

it.each([
  { effectiveFrom: "2026-02-30T00:00:00Z" },
  { effectiveTo: "2026-02-01" },
  { effectiveTo: "2025-12-31T16:00:00Z" },
  { effectiveTo: "2025-01-01T00:00:00Z" },
  { printIds: [] },
  { printIds: [1, 1] },
  { printIds: ["1"] },
  { printIds: [-1] },
  { slotOrder: 1 },
  { sourceSystem: " " },
  { bogus: true },
])("rejects invalid scopes (%#)", (patch) => {
  expect(() =>
    parseDecisions([{ ...supplement, scope: { ...supplement.scope, ...patch } }]),
  ).toThrow(ZodError);
});

it.each([
  { ...gx, scope: { ...gx.scope, slotOrder: 0 } },
  { ...tool, scope: { ...tool.scope, slotOrder: 99 } },
  { ...gx, precondition: { ...gx.precondition, identities: {} } },
  {
    ...gx,
    precondition: {
      ...gx.precondition,
      expectedAttack: { ...gx.precondition.expectedAttack, extra: true },
    },
  },
  { ...gx, precondition: { ...gx.precondition, expectedRawValue: "12" } },
  { ...gx, adoptedValue: { baseRequired: [6, 6, 11] } },
  { ...tool, precondition: { ...tool.precondition, requireOldToolBoilerplate: false } },
  {
    ...tool,
    precondition: {
      ...tool.precondition,
      identities: {
        ...tool.precondition.identities,
        12401: { ...tool.precondition.identities![12401], ruleText: "" },
      },
    },
  },
  { ...supplement, precondition: { ...supplement.precondition, fieldPath: "detail.hp" } },
  { ...supplement, precondition: { ...supplement.precondition, expectedMissingness: "unknown" } },
  { ...supplement, precondition: { ...supplement.precondition, extra: true } },
  {
    ...supplement,
    actionType: "keep_raw_and_restrict",
    precondition: { fieldPath: "detail.deep.key", expectedRawValue: null },
  },
])("rejects invalid action-specific targets and unknown nested keys (%#)", (item) => {
  expect(() => parseDecisions([item])).toThrow(ZodError);
});

it("rejects incomplete grant decisions, missing print identity and invalid energy codes", () => {
  const decision = DEFAULT_AUDITED_DECISIONS.find(
    (d) => d.actionType === "confirm_granted_attack",
  )!;
  for (const override of [
    { scope: { ...decision.scope, slotOrder: 2 } },
    { scope: { ...decision.scope, printIds: [22164, 14776] } },
    { precondition: { ...decision.precondition, identities: {} } },
    { precondition: { ...decision.precondition, expectedRawValue: null } },
    { adoptedValue: { name: "进化", cost: [] } },
    { adoptedValue: { name: "进化", cost: [12] } },
    { adoptedValue: { cost: [11] } },
  ]) {
    expect(() => parseDecisions([{ ...decision, ...override }])).toThrow(ZodError);
  }
});
