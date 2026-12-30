import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  comparePrintId,
  compactPrintIds,
  parsePrintRanges,
  parsePrintArtPath,
  isCardPrintId,
  formatPrintArtUrl,
} from "@open-poke-dojo/cards/print-id";

const base = new URL("../../../content/source/", import.meta.url);
const files = (part: string) =>
  readdirSync(new URL(part + "/", base))
    .sort()
    .map((name) => new URL(part + "/" + name, base));
const json = (p: URL) => JSON.parse(readFileSync(p, "utf8"));

test("every authored print, deck entry and eligibility fact uses the canonical Silver ID", () => {
  const cards = files("cards"),
    decks = files("presets");
  expect(cards.length).toBeGreaterThanOrEqual(1878);
  expect(decks.length).toBeGreaterThanOrEqual(33);
  const registry = new Set<string>();
  for (const p of cards)
    for (const { printId } of json(p).prints) {
      expect(isCardPrintId(printId)).toBe(true);
      expect(registry.has(printId)).toBe(false);
      registry.add(printId);
    }
  expect(registry.size).toBeGreaterThanOrEqual(4819);
  for (const p of decks)
    for (const { printId } of json(p).cards) expect(registry.has(printId)).toBe(true);
  let factCount = 0;
  for (const p of files("eligibility/facts"))
    for (const line of readFileSync(p, "utf8").trim().split("\n")) {
      const row = JSON.parse(line);
      expect(isCardPrintId(row.printId)).toBe(true);
      expect(JSON.parse(row.facts.key).at(-1)).toBe(row.printId);
      factCount++;
    }
  expect(factCount).toBeGreaterThanOrEqual(363);
});
test("UID comparison, bounded ranges and locale art routes work without Number coercion", () => {
  const ids = [
    "ja:Z",
    "en:a",
    "cn:10",
    "cn:2",
    "en:A",
    "cn:9007199254740993",
    "cn:9007199254740992",
  ];
  expect(ids.sort(comparePrintId)).toEqual([
    "cn:2",
    "cn:10",
    "cn:9007199254740992",
    "cn:9007199254740993",
    "en:A",
    "en:a",
    "ja:Z",
  ]);
  const range = compactPrintIds(ids);
  expect(range).toContain("cn:9007199254740992..9007199254740993");
  expect(parsePrintRanges([range], ids.length)).toEqual(ids);
  for (const bad of [
    1,
    "1",
    "cn:0",
    "cn:01",
    "en:",
    "en:../x",
    "ja:a..b",
    "en:a\\b",
    "cn:1\n",
    "en:" + "a".repeat(65),
  ])
    expect(parsePrintArtPath(bad)).toBeNull();
  for (const bad of ["cn:5..2", "2..6", "en:2..3", "cn:2..2000000", "cn:01..2"])
    expect(() => parsePrintRanges([bad], 64)).toThrow("INVALID_PRINT_RANGE");
  expect(formatPrintArtUrl("/assets/{locale}/{artId}.webp", "en:sv9-045")).toBe(
    "/assets/en/sv9-045.webp",
  );
  expect(formatPrintArtUrl("/assets/{printId}.webp", "ja:x")).toBe("/assets/ja/x.webp");
});
