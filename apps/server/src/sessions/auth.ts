import { randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import {
  and,
  eq,
  gt,
  sessions,
  users,
  trainerProfiles,
  decks,
  type DojoDatabase,
} from "@open-poke-dojo/database";
import { presetId, type ContentProvider } from "../content.js";
import { TrainerProfileSchema, AuthResponseSchema } from "@open-poke-dojo/protocol";
import { fail } from "./failure.js";
export { fail };
const derive = promisify(scrypt);
export function profile(p: typeof trainerProfiles.$inferSelect, guest: boolean) {
  const { trainerId, nickname, avatar, defaultDeckId, settings, cosmetics } = p;
  return TrainerProfileSchema.parse({
    trainerId,
    nickname,
    avatar,
    defaultDeckId,
    settings,
    cosmetics,
    guest,
    onboarded: p.onboarded,
  });
}
export type Identity = { userId: string; trainerId: string; nickname: string; guest: boolean };
export function authService(
  { db }: DojoDatabase,
  { catalog: { presets, contentVersion, catalogNamespace } }: ContentProvider,
) {
  async function issue(userId: string) {
    const token = randomBytes(32).toString("base64url");
    await db
      .insert(sessions)
      .values({ token, userId, expiresAt: new Date(Date.now() + 30 * 86400000) });
    return AuthResponseSchema.parse({ token, profile: (await resolve(token)).profile });
  }
  async function resolve(token?: string) {
    if (!token) fail(401);
    const [row] = await db
      .select({ p: trainerProfiles, expiresAt: sessions.expiresAt, guest: users.isGuest })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .innerJoin(trainerProfiles, eq(users.id, trainerProfiles.userId))
      .where(and(eq(sessions.token, token), gt(sessions.expiresAt, new Date())));
    if (!row) fail(401);
    const { userId, trainerId, nickname } = row.p;
    return {
      userId,
      trainerId,
      nickname,
      expiresAt: row.expiresAt,
      guest: row.guest,
      profile: profile(row.p, row.guest),
    };
  }
  return {
    resolve,
    async register(credentials?: { email: string; password: string }) {
      const salt = randomBytes(16).toString("hex"),
        id = randomUUID();
      const passwordHash = credentials
        ? salt + ":" + ((await derive(credentials.password, salt, 64)) as Buffer).toString("hex")
        : null;
      await db.transaction(async (tx) => {
        const user = await tx
          .insert(users)
          .values({
            id,
            email: credentials?.email.toLowerCase() ?? null,
            passwordHash,
            isGuest: !credentials,
          })
          .onConflictDoNothing()
          .returning();
        if (!user.length) fail(409);
        for (let attempt = 0; attempt < 32; attempt++) {
          const trainerId =
            "#OPD-" +
            randomInt(36 ** 4)
              .toString(36)
              .toUpperCase()
              .padStart(4, "0");
          const created = await tx
            .insert(trainerProfiles)
            .values({
              userId: id,
              trainerId,
              nickname: "Trainer " + trainerId.slice(-4),
              avatar: "grass",
              cosmetics: { cardBackId: "default", coinId: "default", playmatId: "default" },
              settings: {
                animationSpeed: 1,
                dragSensitivity: 1,
                autoSkip: false,
                hoverPreview: true,
                volume: 1,
                allowInvites: true,
              },
            })
            .onConflictDoNothing()
            .returning();
          if (!created.length) continue;
          if (presets.length)
            await tx.insert(decks).values(
              presets.map((d) => ({
                ...d,
                id: presetId(id, contentVersion, d.id),
                contentVersion,
                catalogNamespace,
                ownerUserId: id,
                ownerTrainerId: trainerId,
              })),
            );
          return;
        }
        fail(503);
      });
      return issue(id);
    },
    async login({ email, password }: { email: string; password: string }) {
      const [user] = await db.select().from(users).where(eq(users.email, email.toLowerCase()));
      const [salt, hash] = user?.passwordHash?.split(":") ?? [];
      const key = (await derive(password, salt ?? "missing", 64)) as Buffer;
      if (!user || !hash || !timingSafeEqual(key, Buffer.from(hash, "hex"))) fail(401);
      return issue(user.id);
    },
  };
}
export class Presence {
  private online = new Map<string, Set<string>>();
  connect(id: string, socket: string) {
    const set = this.online.get(id) ?? new Set<string>();
    set.add(socket);
    this.online.set(id, set);
  }
  disconnect(id: string, socket: string) {
    const set = this.online.get(id);
    set?.delete(socket);
    if (!set?.size) this.online.delete(id);
  }
  has(id: string) {
    return this.online.has(id);
  }
}
