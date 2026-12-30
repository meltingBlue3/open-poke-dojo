import { toCnSourceRow } from "@open-poke-dojo/cards/print-id";
import { comparePrintId } from "@open-poke-dojo/cards/print-id";
import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parseDeckList } from "@open-poke-dojo/cards/client";
import { expandDeck } from "@open-poke-dojo/cards";
import { materialize } from "@open-poke-dojo/rules";
import { readMatch } from "@open-poke-dojo/engine";
import { readPackage, sha256 } from "../src/index.js";
import { runContentCli } from "./process.js";
import { act, answer, hand, permutation } from "./match.js";
import {
  active,
  attach,
  attack,
  can,
  cycle,
  pass,
  play,
  prints,
  prompt,
  resume,
  select,
  starter,
} from "./batch-fixture.js";
const load = (v: string) =>
  readPackage(
    readFileSync(new URL(`../../../content/packages/${v}.json`, import.meta.url)),
    sha256,
  );
const batch = load("cn-multi-7.3-b"),
  old = load("cn-multi-7.3-a"),
  era = "era-lugia-mew",
  lugia = "lugia-vstar-historic",
  mew = "fusion-mew-historic";
const start = starter(batch.profiles[era]!, "cn:7932", "cn:12655");
// Independent golden from 10ed8919 (before the profile migration): for each format,
// sort the legal [print, gameplay, definition] triples by print; keep deck order.
test("the seven-deck migration preserves every roster and all 173 format memberships", () => {
  const memberships = batch.formats.map((id) => {
    const { content } = batch.profiles[id]!;
    const rows = Object.values(content.prints)
      .sort((a, b) => comparePrintId(a.printId, b.printId))
      .map((p) => [
        toCnSourceRow(p.printId),
        p.gameplayId,
        content.definitions[p.gameplayId]!.definitionId,
      ]);
    return [id, rows] as const;
  });
  const rosters = batch.presets.map((p) => [
    p.id,
    p.format,
    p.cards.map((c) => [toCnSourceRow(c.printId), c.count]),
  ]);
  const digest = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
  expect(memberships.map(([, rows]) => rows.length)).toEqual([78, 48, 47]);
  expect(digest(memberships)).toBe(
    "b12abca2fb38f1cb1d7ef03655d32069d52c119a826cf3037b778007be24b3d1",
  );
  expect(rosters).toHaveLength(7);
  expect(digest(rosters)).toBe("90c0b7dfeb89dbc6de7a4ddaf67aa48de3bca35b1195ed3a3c3d497ecb6098e2");
});
test("preserves prior formats and five rosters; both exact text imports round-trip without replacement", () => {
  expect(batch.presets.slice(0, 5)).toEqual(old.presets);
  for (const f of old.formats) expect(batch.profiles[f]!.catalog).toEqual(old.profiles[f]!.catalog);
  for (const [id, printsN] of [
    [lugia, 28],
    [mew, 26],
  ] as const) {
    const list = readFileSync(new URL(`./fixtures/${id}.txt`, import.meta.url), "utf8"),
      p = batch.presets.find((x) => x.id === id)!;
    const parsed = parseDeckList(list, batch.profiles[era]!.catalog, era);
    expect(parsed).toEqual({ cards: p.cards, substitutions: [] });
    expect(p.cards).toHaveLength(printsN);
    expect(expandDeck(p.cards)).toHaveLength(60);
    for (const f of old.formats)
      expect(() => parseDeckList(list, batch.profiles[f]!.catalog, f)).toThrow();
  }
  for (const c of Object.values(batch.profiles[era]!.catalog)) {
    if (
      c.category === "trainer" &&
      old.formats.every((f) => !old.profiles[f]!.catalog[c.printId])
    ) {
      expect(c.trainerText, c.name).toBeTruthy();
      expect(c.trainerText, c.name).not.toBe(c.name);
    }
  }
  expect(batch.profiles[era]!.catalog["cn:12655"]).toMatchObject({
    setCode: "CSVH1C",
    productAliases: expect.arrayContaining(["CSVE1C"]),
    gameplayId: "Y461",
  });
  expect(batch.profiles[era]!.catalog["cn:12655"]?.formats).toEqual([era]);
  const a = expandDeck(batch.presets[5]!.cards),
    b = expandDeck(batch.presets[6]!.cards);
  const m = materialize(
    batch.profiles[era]!.content,
    batch.profiles[era]!.rules,
    { A: a, B: b },
    DEFAULT_RULE_SCRIPTS,
  );
  expect(m?.rules.toolsAreItems).toBe(true);
  expect(
    materialize(
      batch.profiles.standard!.content,
      batch.profiles.standard!.rules,
      { A: a, B: b },
      DEFAULT_RULE_SCRIPTS,
    ),
  ).toBeNull();
});
test("Cram-o-matic accepts another Item, including an era Tool, never itself; tails pays but does not search", () => {
  const solo = start(["cn:7932", "cn:8297"]);
  expect(can(solo, "cn:8297")).toBe(false);
  const c = start(["cn:7932", "cn:8297", "cn:11943"], { tape: [false] });
  const paid = play(c, "cn:8297");
  expect(prompt(paid).options).toEqual([hand(paid, "A", "cn:11943")]);
  const ended = select(resume(paid), "cn:11943");
  expect(ended.window).toBe("M");
  expect(prints(ended, ended.players.A.discard)).toEqual(["cn:11943", "cn:8297"]);
});
test("Irida privately selects at most one Water Pokémon and one historic Item or Tool", () => {
  let s = cycle(
    start(["cn:7932", "cn:9413"], {
      tail: ["cn:9556", "cn:11943", "cn:4152"],
      tape: [permutation(43)],
    }),
  );
  s = play(s, "cn:9413");
  const p = prompt(s);
  expect(p.candidates?.filter((c) => c.bucket).map((c) => [c.print, c.bucket])).toEqual([
    ["cn:9556", "water_pokemon"],
    ["cn:11943", "item"],
    ["cn:4152", "item"],
  ]);
  for (const role of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const)
    expect(JSON.stringify(readMatch(s, role, DEFAULT_RULE_SCRIPTS))).not.toContain("water_pokemon");
  s = select(resume(s), "cn:9556", "cn:11943");
  expect(prints(s, s.players.A.hand)).toEqual(expect.arrayContaining(["cn:9556", "cn:11943"]));
  expect(resume(s).window).toBe("M");
});
test("Avery's opponent selects which of their benched Pokémon to discard; no prize or Lost City replacement", () => {
  let s = start(["cn:7932", "cn:7470", "cn:10433"], {
    B: ["cn:7932", "cn:7969", "cn:8253", "cn:8272", "cn:7921"],
    benchB: [1, 2, 3, 4],
  });
  s = act(s, { kind: "stadium", card: hand(s, "A", "cn:10433") });
  s = cycle(s);
  s = play(s, "cn:7470");
  const p = prompt(s, "B");
  expect(p).toMatchObject({ seat: "B", filterDesc: "discard_bench", zone: "bench", exact: 1 });
  expect(readMatch(s, { role: "spectator" }, DEFAULT_RULE_SCRIPTS)).toHaveProperty("prompt", null);
  s = answer(resume(s), "B", { kind: "select_cards", cards: [String(p.options[2])] });
  expect(prints(s, s.players.B.discard)).toContain("cn:8272");
  expect(s.players.B.lostZone).toHaveLength(0);
  expect(s.pendingPrizes).toHaveLength(0);
});
test("Power Tablet stacks and Choice Belt adds only against an opposing Active V; power survives switching attacker within the turn", () => {
  let s = start(["cn:8272", "cn:8002", "cn:8002", "cn:11943", "cn:8016"], {
    B: ["cn:7932", "cn:7969"],
    benchB: [1],
  });
  s = cycle(attach(s, "cn:8016"));
  s = attach(s, "cn:12655");
  s = act(s, { kind: "tool", target: 0, card: hand(s, "A", "cn:11943") });
  s = play(play(s, "cn:8002"), "cn:8002");
  s = attack(resume(s), "E2109");
  expect(active(s, "B").damageCounters).toBe(16);
});
test("an actual knockout in Lost City sends the form to Lost Zone, but its Tool goes to discard", () => {
  let s = start(["cn:8272", "cn:8002", "cn:8002", "cn:8016", "cn:10433"], {
    B: ["cn:8253", "cn:7932", "cn:11943"],
    benchB: [1],
  });
  s = act(s, { kind: "stadium", card: hand(s, "A", "cn:10433") });
  s = pass(attach(s, "cn:8016"));
  s = act(s, { kind: "tool", target: 0, card: hand(s, "B", "cn:11943") });
  s = pass(s);
  s = attach(s, "cn:12655");
  s = play(play(s, "cn:8002"), "cn:8002");
  s = attack(s, "E2109");
  expect(prints(s, s.players.B.lostZone)).toEqual(["cn:8253"]);
  expect(prints(s, s.players.B.discard)).toEqual(["cn:11943"]);
  expect(resume(s).pendingPrizes).toHaveLength(1);
});
test("both submitted rosters finish after swapping seats with deterministic replay", async () => {
  // Keep the Vitest worker responsive while the compiled CLI plays two complete games.
  const result = await runContentCli(
    import.meta.dirname,
    "play",
    "--input",
    "../../../content/packages/cn-multi-7.3-b.json",
    "--a",
    lugia,
    "--b",
    mew,
    "--seed",
    "42",
  );
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout).games).toEqual([
    expect.objectContaining({ A: lugia, B: mew, reason: "ordinary", replay: "verified" }),
    expect.objectContaining({ A: mew, B: lugia, reason: "ordinary", replay: "verified" }),
  ]);
}, 120000);
