import { randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import {
  and,
  eq,
  gt,
  lte,
  ne,
  or,
  friendRequests,
  friendships,
  sessions,
  users,
  trainerProfiles,
  type DojoDatabase,
} from "@open-poke-dojo/database";
import {
  AvatarAttributeSchema,
  TrainerProfileSchema,
  AuthResponseSchema,
} from "@open-poke-dojo/protocol";
import { fail } from "./failure.js";
export { fail };

const derive = promisify(scrypt);
const SESSION_TTL_MS = 30 * 86_400_000;

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const key = (await derive(password, salt, 64)) as Buffer;
  return `${salt}:${key.toString("hex")}`;
}

async function verifyPassword(password: string, passwordHash: string | null | undefined) {
  const [salt, hash] = passwordHash?.split(":") ?? [];
  const key = (await derive(password, salt ?? "missing", 64)) as Buffer;
  if (!hash) return false;
  const expected = Buffer.from(hash, "hex");
  return expected.length === key.length && timingSafeEqual(key, expected);
}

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

function randomTrainerId() {
  return (
    "#OPD-" +
    randomInt(36 ** 4)
      .toString(36)
      .toUpperCase()
      .padStart(4, "0")
  );
}

async function insertTrainerWithRetry(
  tx: Parameters<Parameters<DojoDatabase["db"]["transaction"]>[0]>[0],
  userId: string,
) {
  for (let attempt = 0; attempt < 32; attempt++) {
    const trainerId = randomTrainerId();
    const avatar = AvatarAttributeSchema.options[randomInt(AvatarAttributeSchema.options.length)]!;
    const created = await tx
      .insert(trainerProfiles)
      .values({
        userId,
        trainerId,
        nickname: "Trainer " + trainerId.slice(-4),
        avatar,
        defaultDeckId: null,
        onboarded: false,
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
    if (created.length) return;
  }
  fail(503);
}

export function authService({ db }: DojoDatabase) {
  async function issue(userId: string) {
    const token = randomBytes(32).toString("base64url");
    await db
      .insert(sessions)
      .values({ token, userId, expiresAt: new Date(Date.now() + SESSION_TTL_MS) });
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

  async function register(credentials: { email: string; password: string }) {
    const id = randomUUID();
    const passwordHash = await hashPassword(credentials.password);
    await db.transaction(async (tx) => {
      const user = await tx
        .insert(users)
        .values({
          id,
          email: credentials.email.toLowerCase(),
          passwordHash,
          isGuest: false,
        })
        .onConflictDoNothing()
        .returning();
      if (!user.length) fail(409);
      await insertTrainerWithRetry(tx, id);
    });
    return issue(id);
  }

  async function login({ email, password }: { email: string; password: string }) {
    const [user] = await db.select().from(users).where(eq(users.email, email.toLowerCase()));
    if (!(await verifyPassword(password, user?.passwordHash))) fail(401);
    return issue(user!.id);
  }

  async function logout(token: string) {
    await db.delete(sessions).where(eq(sessions.token, token));
    return { ok: true as const };
  }

  async function purgeExpiredSessions() {
    await db.delete(sessions).where(lte(sessions.expiresAt, new Date()));
  }

  async function changePassword(
    userId: string,
    currentToken: string,
    input: { currentPassword: string; newPassword: string },
  ) {
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    if (!user || !(await verifyPassword(input.currentPassword, user.passwordHash))) fail(401);
    const nextHash = await hashPassword(input.newPassword);
    await db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash: nextHash }).where(eq(users.id, userId));
      await tx
        .delete(sessions)
        .where(and(eq(sessions.userId, userId), ne(sessions.token, currentToken)));
    });
    return { ok: true as const };
  }

  async function deleteAccount(
    userId: string,
    trainerId: string,
    password: string,
    hasActiveMatch: () => Promise<boolean>,
  ) {
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    if (!user || !(await verifyPassword(password, user.passwordHash))) fail(401);
    if (await hasActiveMatch()) fail(409);
    await db.transaction(async (tx) => {
      await tx
        .delete(friendships)
        .where(or(eq(friendships.userA, trainerId), eq(friendships.userB, trainerId)));
      await tx
        .delete(friendRequests)
        .where(
          or(
            eq(friendRequests.fromTrainerId, trainerId),
            eq(friendRequests.toTrainerId, trainerId),
          ),
        );
      await tx.delete(users).where(eq(users.id, userId));
    });
    return { deleted: true as const };
  }

  return { resolve, register, login, logout, purgeExpiredSessions, changePassword, deleteAccount };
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
