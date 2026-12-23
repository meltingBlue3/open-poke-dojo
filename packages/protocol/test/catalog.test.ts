import { expect, test } from "vitest";
import { encodeDeckShare, decodeDeckShare } from "../src/index.js";

const ref = {
  catalogNamespace: "package" as const,
  contentVersion: "pack-17",
  format: "standard" as const,
};
const cards = [
  { printId: 209, count: 1 },
  { printId: 1, count: 59 },
];
const json =
  '{"cards":[{"count":1,"printId":209},{"count":59,"printId":1}],"catalogNamespace":"package","contentVersion":"pack-17","format":"standard"}';
const code = (text: string) => "OPD2-" + Buffer.from(text).toString("base64url");

test("CP49 share carries source, format and ordered lines, without ownership or a legality assertion", () => {
  expect(encodeDeckShare({ ...ref, cards })).toBe(code(json));
  expect(decodeDeckShare(code(json))).toEqual({ ...ref, cards });
  const eraRef = { ...ref, format: "era-csv3c" };
  expect(decodeDeckShare(encodeDeckShare({ ...eraRef, cards }))).toEqual({ ...eraRef, cards });
});

test("CP49 legacy, ambiguous and oversized shares fail closed before any print remapping", () => {
  const valid = code(json);
  for (const value of [
    "OPD1-9001x1-9002x1",
    valid.replace("OPD2", "OPD1"),
    valid + "=",
    valid + "\n",
    "OPD2-" + "A".repeat(8192),
    code(" " + json),
    code(json.replace('"cards"', '"cards":[],"cards"')),
    code(json.replace('"count":1', '"count":1.0')),
    code(json.replace('"printId":209', '"printId":1')),
    code(json.replace('"count":59', '"count":60')),
    code(json.replace("209", "9007199254740992")),
    code(json.replace("package", "source/")),
    code(json.replace("standard", "bad-format")),
    code(json.replace("pack-17", "")),
    code(json.replace('{"cards"', '{"approved":true,"cards"')),
  ])
    expect(() => decodeDeckShare(value)).toThrow("INVALID_SHARE");
  expect(() => encodeDeckShare({ ...ref, cards: [...cards, ...cards] })).toThrow();
});
