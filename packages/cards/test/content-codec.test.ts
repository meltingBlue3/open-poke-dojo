import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { canonicalBytes, contentLimits, readContentJson } from "../src/index.js";

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const text = (v: unknown) => new TextDecoder().decode(canonicalBytes(v));

test("the digest is stable for object order, sensitive to arrays and sorts keys as UTF-16", () => {
  const v = { order: [2, 1], id: "T0297.2", note: "检索" };
  expect(text(v)).toBe('{"id":"T0297.2","note":"检索","order":[2,1]}');
  expect(sha(canonicalBytes(v))).toBe(
    sha(canonicalBytes({ id: v.id, note: v.note, order: [2, 1] })),
  );
  expect(sha(canonicalBytes(v))).not.toBe(sha(canonicalBytes({ ...v, order: [1, 2] })));
  expect(text({ "2": "\n", "10": "\u0000", "\ue000": 1, "𠀀": 2 })).toBe(
    '{"10":"\\u0000","2":"\\n","𠀀":2,"\ue000":1}',
  );
});

const bytes = (v: string) => new TextEncoder().encode(v);

test("canonical input uses UTF-16 key order and exactly the JSON.stringify spelling of strings", () => {
  const literal = '{"":0,"10":-9007199254740991,"2":9007199254740991,"𠀀":"中文","\uffff":true}';
  expect(readContentJson(bytes(literal))).toEqual(JSON.parse(literal));
  const characters = String.fromCharCode(...Array.from({ length: 128 }, (_, i) => i)) + "𠀀";
  expect(readContentJson(bytes(JSON.stringify(characters)))).toBe(characters);
  for (const raw of [
    literal.replace("\uffff", "\\uffff"),
    '{"2":1,"10":2}',
    '{"\ue000":0,"𠀀":1}',
    '{"x":[{"b":1,"a":2}]}',
    '{"\\u0061":1}',
    '"\\u000A"',
    '"\\u000B"',
    '"\\ud840\\udc00"',
    '"\\/"',
    ' {"a":1}',
    '{"a" :1}',
    '{"a": 1}',
    "[1,\t2]",
    "[]\n",
  ]) {
    expect(() => readContentJson(bytes(raw)), raw).toThrow("INVALID_CONTENT: non-canonical bytes");
    expect(readContentJson(bytes(raw), "authoring")).toEqual(JSON.parse(raw));
  }
});

test("records have null prototypes and inherited property names are ordinary data keys", () => {
  const raw = '{"__proto__":{"own":1},"constructor":{},"hasOwnProperty":0,"toString":false}';
  for (const mode of ["canonical", "authoring"] as const) {
    const record = readContentJson(bytes(raw), mode) as Record<string, unknown>;
    expect(Object.getPrototypeOf(record)).toBeNull();
    expect(Object.getPrototypeOf(record.__proto__)).toBeNull();
    expect(Object.getPrototypeOf(record.constructor)).toBeNull();
    expect(Object.getOwnPropertyDescriptor(record, "__proto__")).toEqual({
      value: { own: 1 },
      enumerable: true,
      configurable: true,
      writable: true,
    });
    expect(text(record)).toBe(raw);
    expect(() => readContentJson(bytes('{"__proto__":0,"__proto__":1}'), mode)).toThrow(
      "duplicate key",
    );
  }
});

test("lexical errors and resource limits still take precedence over canonical ordering", () => {
  for (const mode of ["canonical", "authoring"] as const) {
    expect(() => readContentJson(bytes('{"b":0,"a":1,"\\u0062":2}'), mode)).toThrow(
      "duplicate key",
    );
    expect(() => readContentJson(bytes("true false"), mode)).toThrow("unexpected trailing input");
    for (const raw of [
      "-0",
      "-9007199254740992",
      "9007199254740992",
      "01",
      "-01",
      "1.0",
      "1E0",
      '"\n"',
      '"\\x00"',
      '"\\udfff"',
    ])
      expect(() => readContentJson(bytes(raw), mode), raw).toThrow();
  }
  const { depth, nodes } = contentLimits;
  const nested = "[".repeat(depth) + "0" + "]".repeat(depth);
  expect(() => readContentJson(bytes(nested))).not.toThrow();
  expect(() => readContentJson(bytes("[" + nested + "]"))).toThrow("RESOURCE_LIMIT");
  const values = "[" + "0,".repeat(nodes - 2) + "0]";
  expect(readContentJson(bytes(values))).toHaveLength(nodes - 1);
  expect(() => readContentJson(bytes("[0," + values.slice(1)))).toThrow("RESOURCE_LIMIT");
});

test("the JSON reader catches duplicate decoded keys and lossy lexemes before a schema can drop them", () => {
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
