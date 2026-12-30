import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  encodeDeckShare,
  type PublicCatalog,
  type PublicCatalogLookup,
} from "@open-poke-dojo/protocol";
import { createDojoServer } from "../src/app.js";
import { packageProvider } from "../src/content.js";
import { api, registerTestUser } from "./helpers.js";

test("all seven practice lists import, save, validate and start under their live API format", async () => {
  const provider = packageProvider(
    readFileSync(new URL("../../../content/packages/cn-multi-7.3-b.json", import.meta.url)),
  );
  const server = await createDojoServer({ provider, nextMatchSeed: () => 425 });
  try {
    const pub = api(server);
    const { catalogNamespace, contentVersion, formats }: PublicCatalog = await pub("catalog");
    const { token } = await registerTestUser(server);
    const player = api(server, token);
    expect(formats).toEqual(["standard", "era-csv3c", "era-lugia-mew"]);
    expect(provider.presets).toHaveLength(7);
    for (const format of formats) {
      for (const preset of provider.presets.filter((p) => p.format === format)) {
        const ids = preset.cards.map((c) => c.printId).join(",");
        const { cards: faces }: PublicCatalogLookup = await pub(
          "catalog/formats/" + format + "/lookup?ids=" + ids,
        );
        const code = encodeDeckShare({
          catalogNamespace,
          contentVersion,
          format,
          cards: preset.cards,
        });
        const imported = await player("decks/import", { code, format });
        expect(imported.cards).toEqual(preset.cards);
        const draft = { format, cards: imported.cards };
        expect(await player("decks/validate", draft)).toMatchObject({
          legal: true,
          totalCards: 60,
        });
        const saved = await player("decks", { ...draft, name: preset.name }, "POST", 201);
        const pick = { deckId: saved.id, revision: saved.revision };
        const match = await player(
          "matches/mirror",
          { catalogNamespace, contentVersion, format, requestId: preset.id, A: pick, B: pick },
          "POST",
          201,
        );
        expect(match.matchMeta.format).toBe(format);
        expect(match.envelope.format).toBe(format);
        const frozen = (await server.coordinator.repo.getMatchRecord(match.matchId))!
          .openingSnapshot;
        expect(Object.keys(frozen.faces).sort()).toEqual(
          preset.cards.map((c) => String(c.printId)).sort(),
        );
        for (const { printId } of preset.cards)
          expect(frozen.faces[printId]).toEqual(faces[printId]);
        await player("matches/" + match.matchId + "/concede?as=A", {});
      }
    }
    expect((await player("matches/history")).history).toHaveLength(7);
  } finally {
    await server.close();
  }
});
