import type { FastifyReply } from "fastify";
import { fail } from "../sessions/auth.js";

export interface RateLimitRule {
  max: number;
  windowMs: number;
}

export interface RateLimitOptions {
  login?: RateLimitRule;
  loginAccount?: RateLimitRule;
  register?: RateLimitRule;
  accountMutation?: RateLimitRule;
  friendRequest?: RateLimitRule;
}

export type RateLimitBucket = keyof RateLimitOptions;

interface WindowEntry {
  count: number;
  resetAt: number;
}

const MAX_KEYS = 10_000;

const PRODUCTION_DEFAULTS: Record<RateLimitBucket, RateLimitRule> = {
  login: { max: 30, windowMs: 5 * 60_000 },
  loginAccount: { max: 10, windowMs: 5 * 60_000 },
  register: { max: 10, windowMs: 10 * 60_000 },
  accountMutation: { max: 10, windowMs: 10 * 60_000 },
  friendRequest: { max: 30, windowMs: 5 * 60_000 },
};

const DEV_DEFAULTS: Record<RateLimitBucket, RateLimitRule> = {
  login: { max: 300, windowMs: 60_000 },
  loginAccount: { max: 100, windowMs: 60_000 },
  register: { max: 300, windowMs: 60_000 },
  accountMutation: { max: 100, windowMs: 60_000 },
  friendRequest: { max: 300, windowMs: 60_000 },
};

export interface RateLimiter {
  check(bucket: RateLimitBucket, key: string, reply: FastifyReply): void;
}

export function createRateLimiter(
  production: boolean,
  override?: RateLimitOptions | false,
): RateLimiter {
  if (override === false) {
    return { check() {} };
  }
  const rules: Record<RateLimitBucket, RateLimitRule> = {
    ...(production ? PRODUCTION_DEFAULTS : DEV_DEFAULTS),
    ...(override ?? {}),
  };
  const entries = new Map<string, WindowEntry>();

  function prune(now: number) {
    if (entries.size < MAX_KEYS) return;
    for (const [k, v] of entries) {
      if (v.resetAt <= now) entries.delete(k);
    }
    while (entries.size >= MAX_KEYS) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
  }

  return {
    check(bucket, key, reply) {
      const rule = rules[bucket];
      const now = Date.now();
      const mapKey = `${bucket}:${key}`;
      const existing = entries.get(mapKey);
      if (!existing || existing.resetAt <= now) {
        prune(now);
        entries.set(mapKey, { count: 1, resetAt: now + rule.windowMs });
        return;
      }
      if (existing.count >= rule.max) {
        const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
        reply.header("Retry-After", String(retryAfterSec));
        fail(429);
      }
      existing.count += 1;
    },
  };
}
