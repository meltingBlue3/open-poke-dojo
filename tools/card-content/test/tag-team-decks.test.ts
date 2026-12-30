import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parseDeckList } from "@open-poke-dojo/cards/client";
import { expandDeck } from "@open-poke-dojo/cards";
import { readMatch } from "@open-poke-dojo/engine";
import { readPackage, sha256 } from "../src/index.js";
import { runContentCli } from "./process.js";
import { act, answer, hand } from "./match.js";
import {
  starter,
  resume,
  select,
  target,
  invoke,
  evolve,
  cycle,
  attach,
  prompt,
  hosts,
  actions,
  active,
  outside,
  prints,
} from "./batch-fixture.js";
const load = (version: string) =>
  readPackage(
    readFileSync(new URL(`../../../content/packages/${version}.json`, import.meta.url)),
    sha256,
  );
const era = "era-tag-team-cde",
  pkg = load("cn-multi-7.3-c"),
  old = load("cn-multi-7.3-b");
const start = starter(pkg.profiles[era]!, "cn:3435", "cn:12657");
const dark = "dark-mewtwo-historic",
  shadow = "shadow-rider-historic";
test("same seven historical decks and same three legal pools and faces; exact uploaded lists import without fallback", () => {
  expect(pkg.formats).toEqual([...old.formats, era]);
  expect(pkg.presets.slice(0, 7)).toEqual(old.presets);
  for (const f of old.formats) {
    expect(pkg.profiles[f]!.catalog).toEqual(old.profiles[f]!.catalog);
    expect(pkg.profiles[f]!.content.definitions).toEqual(old.profiles[f]!.content.definitions);
  }
  for (const [id, len] of [
    [dark, 27],
    [shadow, 21],
  ] as const) {
    const text = readFileSync(new URL(`./fixtures/${id}.txt`, import.meta.url), "utf8");
    const preset = pkg.presets.find((p) => p.id === id)!;
    expect(preset.cards).toHaveLength(len);
    expect(expandDeck(preset.cards)).toHaveLength(60);
    expect(parseDeckList(text, pkg.profiles[era]!.catalog, era)).toEqual({
      cards: preset.cards,
      substitutions: [],
    });
    for (const f of old.formats)
      expect(() => parseDeckList(text, pkg.profiles[f]!.catalog, f)).toThrow();
  }
  expect(new Set(pkg.presets.slice(7).flatMap((p) => p.cards.map((c) => c.printId))).size).toBe(39);
  expect(pkg.profiles[era]!.rules.toolsAreItems).toBe(true);
});
test("first player's first turn bars Supporters and attacks, including GX; the next player's first turn allows both", () => {
  const s = start(["cn:1748", "cn:3435", "cn:21845", "cn:12657"], {
    B: ["cn:1748", "cn:3435", "cn:21845", "cn:12657"],
    benchA: [1],
    benchB: [1],
  });
  const first = attach(s, "cn:12657");
  expect(
    actions(first).some(
      (a) =>
        a.kind === "attack" ||
        (a.kind === "trainer" && a.cards.includes(hand(first, "A", "cn:21845"))),
    ),
  ).toBe(false);
  const second = attach(act(first, { kind: "pass" }), "cn:12657");
  expect(actions(second).some((a) => a.kind === "attack" && a.attack === "E0849")).toBe(true);
  expect(
    actions(second).some(
      (a) => a.kind === "trainer" && a.cards.includes(hand(second, "B", "cn:21845")),
    ),
  ).toBe(true);
});
test("Dark Squall can move the same basic Darkness repeatedly, not to its source or in place of a manual attachment", () => {
  let s = start(["cn:3435", "cn:1748", "cn:3436", "cn:12656", "cn:12657"], { benchA: [1] });
  s = cycle(attach(s, "cn:12656", 0));
  s = evolve(s, "cn:3436");
  expect(hosts(s, "F0459")).toEqual([]);
  s = attach(s, "cn:12657", 1);
  const pick = resume(invoke(s, "F0459"));
  expect(prompt(pick).candidates?.map((x) => [x.print, x.host])).toEqual([["cn:12657", 1]]);
  const to = resume(select(pick, "cn:12657"));
  expect(prompt(to).options).toHaveLength(1);
  expect(String(prompt(to).options[0])).toMatch(/-0$/);
  const moved = resume(target(to, 0));
  expect(
    prints(
      moved,
      active(moved).attachments.map((a) => a.card),
    ),
  ).toEqual(["cn:12656", "cn:12657"]);
  expect(moved.players.A.attached).toBe(true);
  const back = resume(target(select(invoke(moved, "F0459"), "cn:12657"), 0));
  expect(
    prints(
      back,
      active(back).attachments.map((a) => a.card),
    ),
  ).toEqual(["cn:12656"]);
  expect(hosts(back, "F0459")).toEqual([0]);
});
test("declining Dedechange preserves the other copy's option; accepting consumes a single named use and private draw is not exposed", () => {
  let s = start([
    "cn:3435",
    "cn:1687",
    "cn:1687",
    ...Array<string>(11).fill("cn:12657"),
    "cn:1687",
  ]);
  const place = (state: typeof s) =>
    act(state, { kind: "play", card: hand(state, "A", "cn:1687") });
  const first = resume(place(s));
  expect(prompt(first).reason).toBe("optional_named_ability");
  s = answer(first, "A", { kind: "choose_option", option: 0 });
  expect(s.players.A.namedAbilityUsed).not.toContain("Dedechange");
  const later = resume(place(s));
  for (const who of outside)
    expect(readMatch(later, who, DEFAULT_RULE_SCRIPTS)).toHaveProperty("prompt", null);
  const used = resume(answer(later, "A", { kind: "choose_option", option: 1 }));
  expect(used.players.A.hand).toHaveLength(6);
  expect(place(used).next.type).toBe("action");
  expect(used.players.A.namedAbilityUsed).toContain("Dedechange");
  const opening = start(["cn:3435", "cn:1687", "cn:1687"], { benchA: [1] });
  expect(opening.players.A.namedAbilityUsed).toEqual([]);
  expect(prompt(place(opening)).reason).toBe("optional_named_ability");
});
test("both rosters reach a real terminal result and deterministic replays in both seats", async () => {
  const r = await runContentCli(
    import.meta.dirname,
    "play",
    "--input",
    "../../../content/packages/cn-multi-7.3-c.json",
    "--a",
    dark,
    "--b",
    shadow,
    "--seed",
    "42",
  );
  expect(r.status, r.stderr).toBe(0);
  expect(JSON.parse(r.stdout).games).toEqual(
    [
      [dark, shadow],
      [shadow, dark],
    ].map(([A, B]) =>
      expect.objectContaining({ A, B, replay: "verified", reason: expect.any(String) }),
    ),
  );
}, 120000);
