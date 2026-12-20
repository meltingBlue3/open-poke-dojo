import { expect, test } from "vitest";
import { encodeDeckShare, decodeDeckShare } from "../src/index.js";

const ref = {
  protocolVersion: 2 as const,
  catalogNamespace: "rehearsal/" + "a".repeat(32),
  catalogRevision: 17,
  displayRevision: "b".repeat(32),
  mode: "solo_mirror" as const,
  format: "standard" as const,
};
const cards = [
  { printId: 209, count: 1 },
  { printId: 1, count: 59 },
];
const json =
  '{"cards":[{"count":1,"printId":209},{"count":59,"printId":1}],"catalogNamespace":"rehearsal/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","catalogRevision":17,"displayRevision":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","format":"standard","mode":"solo_mirror","protocolVersion":2}';
const code = (text: string) => "OPD2-" + Buffer.from(text).toString("base64url");

test("CP49 share carries source, format and ordered lines, without ownership or a legality assertion", () => {
  expect(encodeDeckShare({ ...ref, cards })).toBe(code(json));
  expect(decodeDeckShare(code(json))).toEqual({ ...ref, cards });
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
    code(json.replace("rehearsal/", "source/")),
    code(json.replace("standard", "expanded")),
    code(json.replace("solo_mirror", "ai_practice")),
    code(json.replace('{"cards"', '{"approved":true,"cards"')),
  ])
    expect(() => decodeDeckShare(value)).toThrow("INVALID_SHARE");
  expect(() => encodeDeckShare({ ...ref, cards: [...cards, ...cards] })).toThrow();
});
