import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { canonicalBytes, digestContent, readContentJson } from "../src/index.js";

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const text = (v: unknown) => new TextDecoder().decode(canonicalBytes(v));

test("CP13 executes both independent v1 vectors and sorts integer-looking keys as UTF-16", () => {
  const v = { order: [2, 1], id: "T0297.2", note: "检索" };
  expect(text(v)).toBe('{"id":"T0297.2","note":"检索","order":[2,1]}');
  expect(digestContent("test", v, sha)).toBe(
    "25eca7c8b0501568df8ba1f9c92020ccf32ac80d435253755115b0c875222e7f",
  );
  expect(digestContent("test", { id: v.id, note: v.note, order: [1, 2] }, sha)).toBe(
    "75e3768eedec266a7f32b36c0c3e2d4d41ecf832a6f4144f4eb287b2364ab707",
  );
  expect(text({ "2": "\n", "10": "\u0000", "\ue000": 1, "𠀀": 2 })).toBe(
    '{"10":"\\u0000","2":"\\n","𠀀":2,"\ue000":1}',
  );
  expect(digestContent("ledger", v, sha)).not.toBe(digestContent("execution", v, sha));
});

const bytes = (v: string) => new TextEncoder().encode(v);

test("CP12 catches duplicate decoded keys and lossy lexemes before a schema can drop them", () => {
  for (const raw of ['{"a":1,"a":2}', '[{"a":1,"\\u0061":1}]', '{"x": {"z":0,"z":0}}']) {
    expect(() => readContentJson(bytes(raw), "authoring")).toThrow(/duplicate/);
  }
  for (const raw of [
    "-0",
    "1.0",
    "1e0",
    "-1.2",
    "9007199254740992",
    "1e400",
    '"\\ud800"',
    '{"\\udc00":0}',
    "\ufeff{}",
    '{"a":null,}',
    "[0 1]",
    '{"a":01}',
  ]) {
    expect(() => readContentJson(bytes(raw), "authoring"), raw).toThrow();
  }
  expect(() => readContentJson(new Uint8Array([34, 0xc0, 0xaf, 34]))).toThrow();
  const pretty = bytes(' { "x": [true, null, {"x":"-0"}] }');
  expect(() => readContentJson(pretty)).toThrow(/canonical/);
  expect(readContentJson(pretty, "authoring")).toEqual({ x: [true, null, { x: "-0" }] });
  const sequence = [{ "2": 0, "10": '\\"{}中' }, { a: "𠀀" }];
  expect(readContentJson(canonicalBytes(sequence))).toEqual(sequence);
  expect(() => readContentJson(bytes("[".repeat(80) + "]".repeat(80)))).toThrow(/RESOURCE_LIMIT/);
});
test("invalid structures cannot silently lose fields or execute getters", () => {
  const list: unknown[] = [];
  list.push(list);
  for (const value of [
    NaN,
    Infinity,
    -0,
    0.5,
    undefined,
    1n,
    () => 0,
    new Map(),
    new Array(3),
    { v: undefined },
    { [Symbol()]: 1 },
  ])
    expect(() => canonicalBytes(value)).toThrow();
  expect(() => canonicalBytes(list)).toThrow(/RESOURCE_LIMIT/);
  expect(() =>
    canonicalBytes({
      get value() {
        throw Error("executed");
      },
    }),
  ).toThrow(/accessor/);
});
