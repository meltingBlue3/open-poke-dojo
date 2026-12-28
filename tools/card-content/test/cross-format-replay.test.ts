import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { buildPackage, readPackage } from "@open-poke-dojo/cards";
import { authoringInput } from "../src/authoring.js";
import { sha256 } from "../src/hash.js";
import { deriveMembership } from "../src/membership.js";
import { authoringSchema, revisionSchema } from "../src/membership-schema.js";
import { actions, pass, play, resume, starter } from "./batch-fixture.js";
import { act, hand } from "./match.js";

const root = resolve(import.meta.dirname, "../../..");

describe("PR-3A cross-format same-card divergence & deterministic replay", () => {
  test("shared Tool print 11943 follows era-scoped toolsAreItems rules across Standard and mounted era-cs6ac-cs6bc", () => {
    const derived = deriveMembership(authoringInput(resolve(root, "content/source")), false);
    const pkg = readPackage(buildPackage(derived.body, sha256), sha256);

    const std = pkg.profiles.standard!;
    const era = pkg.profiles["era-cs6ac-cs6bc"]!;
    expect(std.rules.toolsAreItems).toBeFalsy();
    expect(era.rules.toolsAreItems).toBe(true);
    expect(std.content.prints[11943]).toBeDefined();
    expect(era.content.prints[11943]).toBeDefined();

    const firstBasic = (profile: typeof std) =>
      Number(
        Object.keys(profile.content.prints).find((id) => {
          const p = profile.content.prints[Number(id)]!;
          const d = profile.content.definitions[p.gameplayId];
          return d?.category === "pokemon" && d.basic;
        }),
      );
    const firstBasicEnergy = (profile: typeof std) =>
      Number(
        Object.keys(profile.content.prints).find((id) => {
          const p = profile.content.prints[Number(id)]!;
          const d = profile.content.definitions[p.gameplayId];
          return d?.category === "energy" && d.basic;
        }),
      );

    for (const [formatId, profile, expectBlocked] of [
      ["standard", std, false],
      ["era-cs6ac-cs6bc", era, true],
    ] as const) {
      const basic = firstBasic(profile);
      const energy = firstBasicEnergy(profile);
      const start = starter(profile, basic, energy);
      const opened = start([basic, 11943]);

      const toolRef = hand(opened, "A", 11943);
      const locked = {
        ...opened,
        modifiers: [
          ...opened.modifiers,
          {
            id: "test-item-lock",
            sourceCardId: opened.players.B.deck[0]!,
            owner: "B" as const,
            seat: "A" as const,
            scope: "seat" as const,
            kind: "cannot_play_item" as const,
            value: 1,
            duration: "until_end_of_own_turn" as const,
            expires: { seat: "A" as const, turn: opened.turn },
          },
        ],
      };
      const canAttachLocked = actions(locked).some((a) => a.kind === "tool" && a.card === toolRef);
      expect(canAttachLocked, `format=${formatId}`).toBe(!expectBlocked);

      expect(actions(opened).some((a) => a.kind === "tool" && a.card === toolRef)).toBe(true);
      const attached = act(opened, { kind: "tool", card: toolRef, target: 0 });
      expect(attached.players.A.active?.attachments).toHaveLength(1);
      resume(pass(attached));
    }
  });

  test("same printId with distinct format-bound revisions replays deterministically in one multi-format package", () => {
    const starterDoc = authoringSchema.parse(
      JSON.parse(readFileSync(resolve(root, "tools/card-content/examples/starter.json"), "utf8")),
    );
    const baseRev = starterDoc.revisions.find((r) => r.definition.gameplayId === "ball")!;
    if (baseRev.definition.category !== "trainer") throw Error("expected trainer");
    baseRev.definition = {
      ...baseRev.definition,
      effect: [{ kind: "draw_cards", side: "self", count: 1 }],
    };
    baseRev.face = { text: "标准版：从牌库抽 1 张卡。" };

    const altRev = revisionSchema.parse({
      definition: {
        ...baseRev.definition,
        definitionId: "ball.expanded",
        effect: [{ kind: "draw_cards", side: "self", count: 2 }],
      },
      face: { text: "开放版：从牌库抽 2 张卡。" },
    });
    starterDoc.revisions.push(altRev);
    starterDoc.reviewedDefinitions.push("ball.expanded");

    const stdFmt = starterDoc.formats[0]!;
    stdFmt.definitionOverrides = [
      { gameplayId: "ball", definitionId: baseRev.definition.definitionId },
    ];
    const expFmt = structuredClone(stdFmt);
    expFmt.id = "expanded";
    expFmt.name = "开放赛制";
    expFmt.definitionOverrides = [{ gameplayId: "ball", definitionId: "ball.expanded" }];
    for (const preset of starterDoc.presets.slice()) {
      starterDoc.presets.push({
        ...structuredClone(preset),
        id: `${preset.id}-exp`,
        format: "expanded",
      });
    }
    if (expFmt.membership.kind !== "reviewed-practice") throw Error("fixture");
    expFmt.membership.rosters = starterDoc.presets
      .filter((p) => p.format === "expanded")
      .map((p) => p.id);
    starterDoc.formats.push(expFmt);

    const derived = deriveMembership(starterDoc, false);
    const pkg = readPackage(buildPackage(derived.body, sha256), sha256);

    expect(pkg.profiles.standard!.catalog[881]!.trainerText).toBe("标准版：从牌库抽 1 张卡。");
    expect(pkg.profiles.expanded!.catalog[881]!.trainerText).toBe("开放版：从牌库抽 2 张卡。");

    const deltas: Record<string, number> = {};
    for (const formatId of ["standard", "expanded"] as const) {
      const start = starter(pkg.profiles[formatId]!, 209, 1);
      const opened = start([209, 881]);
      const handBefore = opened.players.A.hand.length;
      const after = play(opened, 881);
      deltas[formatId] = after.players.A.hand.length - handBefore;
      resume(pass(after));
    }

    // Playing 1 card and drawing 1 -> net 0; playing 1 card and drawing 2 -> net +1.
    expect(deltas).toEqual({ standard: 0, expanded: 1 });
  });
});
