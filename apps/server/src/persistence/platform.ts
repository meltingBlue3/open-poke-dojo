import { isDeckList, createDeckListParser } from "@open-poke-dojo/cards/client";
import { randomUUID } from "node:crypto";
import {
  and,
  sql,
  eq,
  or,
  asc,
  decks,
  friendships,
  friendRequests,
  trainerProfiles,
  type DojoDatabase,
} from "@open-poke-dojo/database";
import * as P from "@open-poke-dojo/protocol";
import { requireProfile, type ContentProvider } from "../content.js";
import { validateDeckForFormat } from "@open-poke-dojo/rules";
import { fail, profile, type Identity, type Presence } from "../sessions/auth.js";
function record({
  id,
  name,
  cards,
  format,
  ownerTrainerId: owner,
  catalogNamespace,
  contentVersion,
  revision,
}: typeof decks.$inferSelect) {
  return P.DeckRecordSchema.parse({
    id,
    name,
    cards,
    format,
    owner,
    catalogNamespace,
    contentVersion,
    revision,
  });
}
function request({
  id,
  fromTrainerId: from,
  toTrainerId: to,
  status,
}: typeof friendRequests.$inferSelect) {
  return P.FriendRequestSchema.parse({ id, from, to, status });
}
export function platform({ db }: DojoDatabase, presence: Presence, provider: ContentProvider) {
  const { catalog } = provider;
  const knownPrintIds = new Set<number>(
    Object.values(provider.profiles).flatMap((p) => Object.keys(p.content.prints).map(Number)),
  );
  const { catalogNamespace, contentVersion } = catalog;
  const scope = { catalogNamespace, contentVersion };
  const validate = ({ cards, format }: Pick<P.DeckRecord, "cards" | "format">) => {
    const { content, rules } = requireProfile(provider, format);
    const result = validateDeckForFormat(cards, content, rules, format);
    // Only the selected profile can supply card rules; classify missing print IDs separately.
    return P.ValidateDeckResponseSchema.parse({
      ...result,
      missingCards: result.missingCards.filter((id) => !knownPrintIds.has(id)),
      formatViolations: [
        ...result.formatViolations,
        ...result.missingCards.filter((id) => knownPrintIds.has(id)),
      ],
    });
  };
  const mine = (user: string) =>
    and(
      eq(decks.catalogNamespace, catalogNamespace),
      eq(decks.contentVersion, contentVersion),
      eq(decks.ownerUserId, user),
    );
  const owned = (user: string, id: string) => and(mine(user), eq(decks.id, id));
  // Only small, selected-format name indexes are retained; pasted text is never cached.
  const importParsers = new Map<string, ReturnType<typeof createDeckListParser>>();
  const maxImportProfiles = 4;
  function resolveImport(code: string, format: P.Format) {
    const profile = requireProfile(provider, format);
    const trimmed = code.trim();
    if (trimmed.startsWith("OPD2-")) {
      try {
        const share = P.decodeDeckShare(trimmed);
        if (
          share.catalogNamespace !== catalogNamespace ||
          share.contentVersion !== contentVersion ||
          share.format !== format ||
          share.cards.some((c) => !Object.hasOwn(profile.content.prints, c.printId))
        )
          fail();
        return { cards: share.cards, substitutions: [] };
      } catch {
        fail();
      }
    }
    if (!isDeckList(code)) fail();
    let parse = importParsers.get(format);
    if (parse) importParsers.delete(format);
    else {
      const faces = profile.summary
        ? Object.keys(profile.content.prints).map((k) => profile.summary!(Number(k))!)
        : Object.values(profile.catalog);
      parse = createDeckListParser(faces, format);
      if (importParsers.size >= maxImportProfiles)
        importParsers.delete(importParsers.keys().next().value!);
    }
    importParsers.set(format, parse);
    return parse(code);
  }
  function importCards(code: string, format: P.Format) {
    return resolveImport(code, format).cards;
  }
  async function deck(user: string, id: string) {
    const [d] = await db.select().from(decks).where(owned(user, id));
    return record(d ?? fail(404));
  }
  async function friend(id: string) {
    const [p] = await db.select().from(trainerProfiles).where(eq(trainerProfiles.trainerId, id));
    if (!p) fail(404);
    return P.FriendSchema.parse({
      trainerId: id,
      nickname: p.nickname,
      avatar: p.avatar,
      online: presence.has(id),
    });
  }
  async function friends(id: string) {
    const links = await db
      .select()
      .from(friendships)
      .where(or(eq(friendships.userA, id), eq(friendships.userB, id)));
    return Promise.all(links.map((l) => friend(l.userA === id ? l.userB : l.userA)));
  }
  async function checkFriend(from: string, to: string) {
    if (!(await friends(from)).some((f) => f.trainerId === to)) fail(403);
  }
  return {
    catalog,
    resolveImport,
    validate,
    importCards,
    deck,
    friend,
    friends,
    checkFriend,
    async update(
      u: Identity,
      patch: Partial<Omit<P.TrainerProfile, "trainerId" | "guest">> & { onboarded?: boolean },
    ) {
      if (patch.defaultDeckId) patch.defaultDeckId = (await deck(u.userId, patch.defaultDeckId)).id;
      const [p] = await db
        .update(trainerProfiles)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(trainerProfiles.userId, u.userId))
        .returning();
      return profile(p!, u.guest);
    },
    async list(user: string) {
      return (
        await db.select().from(decks).where(mine(user)).orderBy(asc(decks.updatedAt), asc(decks.id))
      ).map(record);
    },
    async save(
      u: Identity,
      input: Pick<P.DeckRecord, "cards" | "format" | "name">,
      edit?: { id: string; expectedRevision: number },
    ) {
      const { content } = requireProfile(provider, input.format);
      if (input.cards.some((c) => !content.prints[c.printId])) fail();
      const [d] = edit
        ? await db
            .update(decks)
            .set({ ...input, revision: sql`${decks.revision} + 1`, updatedAt: new Date() })
            .where(and(owned(u.userId, edit.id), eq(decks.revision, edit.expectedRevision)))
            .returning()
        : await db
            .insert(decks)
            .values({
              ...input,
              ...scope,
              id: randomUUID(),
              ownerUserId: u.userId,
              ownerTrainerId: u.trainerId,
              accentHex: "#9299A3",
            })
            .returning();
      return record(d ?? fail(409));
    },
    remove(user: string, id: string) {
      return db.transaction(async (tx) => {
        const deleted = await tx.delete(decks).where(owned(user, id)).returning();
        if (deleted.length)
          await tx
            .update(trainerProfiles)
            .set({
              defaultDeckId:
                (
                  await tx
                    .select({ id: decks.id })
                    .from(decks)
                    .where(mine(user))
                    .orderBy(asc(decks.updatedAt), asc(decks.id))
                    .limit(1)
                )[0]?.id ?? null,
            })
            .where(
              and(
                eq(trainerProfiles.userId, user),
                eq(trainerProfiles.defaultDeckId, deleted[0]!.id),
              ),
            );
        return { deleted: !!deleted.length };
      });
    },
    async playable(u: Identity, id: string, format: P.Format, expectedRevision?: number) {
      const d = await deck(u.userId, id);
      if (expectedRevision !== undefined && expectedRevision !== d.revision) fail(409);
      if (d.format !== format || !validate(d).legal) fail();
      return { user: u, deck: d };
    },
    async requests(id: string) {
      return (
        await db
          .select()
          .from(friendRequests)
          .where(or(eq(friendRequests.fromTrainerId, id), eq(friendRequests.toTrainerId, id)))
      ).map(request);
    },
    async send(from: string, to: string) {
      if (from === to) fail();
      await friend(to);
      if ((await friends(from)).some((f) => f.trainerId === to)) fail(409);
      const [r] = await db
        .insert(friendRequests)
        .values({ id: randomUUID(), fromTrainerId: from, toTrainerId: to, status: "pending" })
        .returning();
      return request(r!);
    },
    respond(to: string, id: string, accept: boolean) {
      return db.transaction(async (tx) => {
        const [r] = await tx
          .update(friendRequests)
          .set({ status: accept ? "accepted" : "declined" })
          .where(
            and(
              eq(friendRequests.id, id),
              eq(friendRequests.toTrainerId, to),
              eq(friendRequests.status, "pending"),
            ),
          )
          .returning();
        if (!r) fail(404);
        const [userA, userB] = [r.fromTrainerId, to].sort();
        if (accept)
          await tx
            .insert(friendships)
            .values({ id: randomUUID(), userA: userA!, userB: userB! })
            .onConflictDoNothing();
        return request(r);
      });
    },
    async share(u: Identity, to: string, id: string) {
      await checkFriend(u.trainerId, to);
      const d = await deck(u.userId, id);
      return P.DeckShareSchema.parse({
        from: u.trainerId,
        to,
        name: d.name,
        format: d.format,
        code: P.encodeDeckShare({ ...scope, cards: d.cards, format: d.format }),
      });
    },
  };
}
export type Platform = ReturnType<typeof platform>;
