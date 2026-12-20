import { randomUUID } from "node:crypto";
import { isDeepStrictEqual as equal } from "node:util";
import {
  and,
  asc,
  decks,
  eq,
  lockSelection,
  sql,
  type DojoDatabase,
  type Registry,
} from "@open-poke-dojo/database";
import * as P from "@open-poke-dojo/protocol";
import { assessDeck } from "@open-poke-dojo/rules";
import type { Identity } from "../sessions/auth.js";
import { fail } from "../sessions/failure.js";
import { publicCatalog, rehearsalScope } from "./catalog.js";
import { versionSource } from "./index.js";
import { admissionCatalog } from "./material.js";

type StoredDeck = typeof decks.$inferSelect;
function record({ id, name, cards, revision: deckRevision, catalogRef }: StoredDeck) {
  return P.DeckRecordV2Schema.parse({ ...catalogRef, id, name, cards, deckRevision });
}

function checkCode(code: string) {
  switch (code) {
    case "UNKNOWN_PRINT":
    case "GROUP_LIMIT":
    case "DECK_INVALID":
    case "FORMAT_NOT_ALLOWED":
      return code;
    default:
      return "UNSUPPORTED_PRINT";
  }
}

export function rehearsalDecks(database: DojoDatabase, registry: Registry) {
  const { db } = database;
  const versions = versionSource(database, registry);
  async function current(expected?: P.CatalogRef) {
    const v = await versions.resolveForNewMatch(rehearsalScope);
    if (v.status !== "ready") throw Error("CATALOG_CLOSED");
    const catalog = publicCatalog(v.execution, v.pin);
    if (expected && !equal(expected, catalog.ref)) throw Error("CATALOG_CHANGED");
    const rules = admissionCatalog(v.execution, v.pin.candidateDigest);
    const { catalogNamespace } = v.execution;
    const context = { ...v.pin, at: v.checkedAt };
    function check(cards: P.DeckShareV2["cards"]) {
      const { legal, total, issues } = assessDeck(rules, context, { cards, catalogNamespace });
      return P.DeckCheckSchema.parse({
        legal,
        total,
        issues: issues.map(({ code, line, printId }) => ({
          code: checkCode(code),
          line,
          printId,
        })),
      });
    }
    return { catalog, catalogNamespace, pin: v.pin, check };
  }
  const owned = (userId: string) =>
    and(eq(decks.ownerUserId, userId), sql`${decks.catalogRef} is not null`);
  const sameRevision = (userId: string, id: string, revision: number) =>
    and(owned(userId), eq(decks.id, id), eq(decks.revision, revision));
  async function save(
    user: Identity,
    draft: P.DeckShareV2 & { name: string },
    edit?: { id: string; revision: number },
  ) {
    const { name, cards, ...ref } = draft;
    const now = await current(ref);
    if (now.check(cards).issues.some((i) => i.code === "UNKNOWN_PRINT")) fail(400);
    const values = {
      name,
      cards,
      catalogRef: now.catalog.ref,
      format: ref.format,
      updatedAt: new Date(),
    };
    return db.transaction(async (tx) => {
      const where =
        edit &&
        and(
          sameRevision(user.userId, edit.id, edit.revision),
          eq(decks.catalogNamespace, now.catalogNamespace),
        );
      // Same channel then deck lock order as opening. Do not accept a save
      // that waited on an edit through the end of the release interval.
      await lockSelection(tx, now.pin, async () => {
        if (
          where &&
          !(await tx.select({ id: decks.id }).from(decks).where(where).for("update")).length
        )
          throw Error("DECK_CHANGED");
      });
      const [saved] = where
        ? await tx.update(decks).set(values).where(where).returning()
        : await tx
            .insert(decks)
            .values({
              ...values,
              id: randomUUID(),
              ownerUserId: user.userId,
              ownerTrainerId: user.trainerId,
              catalogNamespace: now.catalogNamespace,
              accentHex: "#1b2a4a",
            })
            .returning();
      if (!saved) throw Error("DECK_CHANGED");
      return record(saved);
    });
  }
  return {
    current,
    save,
    async importShare(ref: P.CatalogRef, code: string) {
      const source = P.decodeDeckShare(code);
      const { cards, ...origin } = source;
      if (origin.catalogNamespace !== ref.catalogNamespace) throw Error("INVALID_SHARE");
      const previous = await versions.readCatalogRevision(rehearsalScope, origin.catalogRevision);
      if (previous.status !== "ready") throw Error("INVALID_SHARE");
      const original = publicCatalog(previous.execution, previous.pin);
      const known = new Set(original.cards.map((p) => p.printId));
      if (!equal(origin, original.ref) || cards.some((row) => !known.has(row.printId)))
        throw Error("INVALID_SHARE");
      const now = await current(ref);
      return P.ImportedDeckV2Schema.parse({
        source,
        ref: now.catalog.ref,
        check: now.check(cards),
      });
    },
    async list(userId: string) {
      const rows = await db
        .select()
        .from(decks)
        .where(owned(userId))
        .orderBy(asc(decks.updatedAt), asc(decks.id));
      if (!rows.length) return [];
      // Check all revisions against one release. A closed catalog must not
      // prevent the owner from listing drafts or returning to older games.
      const active = await current().catch((error) => {
        if (
          error instanceof Error &&
          ["CATALOG_CLOSED", "CONTENT_INCOMPATIBLE"].includes(error.message)
        )
          return undefined;
        throw error;
      });
      return P.DeckListV2Schema.parse(
        rows.map((row) => ({
          ...record(row),
          selectable:
            !!active &&
            row.catalogNamespace === active.catalogNamespace &&
            equal(row.catalogRef, active.catalog.ref) &&
            active.check(row.cards).legal,
        })),
      );
    },
    async remove(userId: string, id: string, revision: number) {
      const deleted = await db
        .delete(decks)
        .where(sameRevision(userId, id, revision))
        .returning();
      if (!deleted.length) throw Error("DECK_CHANGED");
      return { deleted: true };
    },
  };
}
