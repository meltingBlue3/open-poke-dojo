import { expect, test } from "vitest";
import {
  createDatabase,
  sql,
  releaseReader,
  lockSelection,
  canActivate,
  type ReleaseReceipt,
} from "../src/index.js";
import { storageFixture, selected, friend, solo } from "./release-fixture.js";

test("CP38/41/42 a stale member aborts a group switch, reactivation advances the epoch and revoke is final", async () => {
  const db = await createDatabase();
  try {
    await db.ensureSchema();
    const { repo, release, operation } = await storageFixture(db);
    const modes = ["friend_room", "solo_mirror"] as const;
    const a = await release("A", { modes: [...modes] }),
      b = await release("B", { modes: [...modes] });
    const A = a.decisionDigest,
      B = b.decisionDigest;
    const both = (epoch: number, id: string | null) => modes.map((m) => selected(epoch, id, m));
    const first = operation("activate", A, both(0, null));
    const receipt = await repo.switchRelease(first, [a]);
    expect(receipt.changes.map((c) => c.after.mode)).toEqual(modes);
    await expect(
      repo.switchRelease(operation("activate", B, [selected(1, A, "friend_room"), selected(0)]), [
        a,
        b,
      ]),
    ).rejects.toThrow("STALE");
    expect(await repo.channel(friend)).toMatchObject({ decisionDigest: A, epoch: 1 });
    await repo.switchRelease(operation("activate", B, both(1, A)), [a, b]);
    await repo.switchRelease(operation("activate", A, both(2, B)), [a, b]);
    await expect(repo.switchRelease(operation("activate", B, both(1, A)), [a, b])).rejects.toThrow(
      "STALE",
    );
    await expect(repo.switchRelease(first, [])).resolves.toEqual(receipt);
    expect(await repo.channel(solo)).toMatchObject({ decisionDigest: A, epoch: 3 });
    await expect(repo.switchRelease(operation("revoke", A, [selected(3, A)]), [])).rejects.toThrow(
      "SCOPE",
    );
    await repo.switchRelease(operation("revoke", A, both(3, A)), []);
    await expect(repo.switchRelease(operation("activate", A, both(4, null)), [a])).rejects.toThrow(
      "REVOKED",
    );
    expect(await repo.channel(friend)).toMatchObject({ epoch: 4, decisionDigest: null });
    expect(await repo.decision(A)).toMatchObject({ authorized: false, decision: a.decision });
  } finally {
    await db.close();
  }
});

// Independently checked traces. A/B select, - stops, ^ revokes, ? races a
// stale predecessor, ! replays an earlier request. Each expected step consists
// of pointer, relative epoch, and s (success), f (refusal) or r (receipt).
const traces = [
  ["A B A !1 - B", "A1s B2s A3s A3r _4s B5s"],
  ["A ^B B - A", "A1s A1s A1f _2s A3s"],
  ["B ^B A B ^A A", "B1s _2s A3s A3f _4s _4f"],
  ["A A !1 !2 - -", "A1s A2s A2r A2r _3s _3f"],
  ["- A - !2 B ^A A", "_0f A1s _2s _2r B3s B3s B3f"],
  ["^A A B ^B -", "_0s _0f B1s _2s _2f"],
  ["A B ^A A !2 B", "A1s B2s B2s B2f B2r B3s"],
  ["B A - B !1 ^B !4", "B1s A2s _3s B4s B4r _5s _5r"],
  ["^B ^A ^A B A", "_0s _0s _0f _0f _0f"],
  ["A - A ^A !1 !2 !3 B", "A1s _2s A3s _4s _4r _4r _4r B5s"],
  ["B !1 - !1 B !3", "B1s B1r _2s _2r B3s B3r"],
  ["A ^A ^A !2 B - A", "A1s _2s _2f _2r B3s _4s _4f"],
  ["A ?B B ?A !1 ^B", "A1s A1f B2s B2f B2r _3s"],
  ["^A ?B A B !4 ?A", "_0s _0f _0f B1s B1r B1f"],
  ["A ^B !2 ?A A -", "A1s A1s A1r A1f A2s _3s"],
  ["B A !1 ?B - ^A ^B", "B1s A2s A2r A2f _3s _3s _3s"],
] as const;

test("99 channel steps retain their exact pointers and receipts, including inactive revocation", async () => {
  const db = await createDatabase();
  try {
    await db.ensureSchema();
    const { repo, release, operation } = await storageFixture(db);
    for (const [n, [trace, expected]] of traces.entries()) {
      const a = await release("A" + n),
        b = await release("B" + n);
      const A = a.decisionDigest,
        B = b.decisionDigest;
      const get = async () => (await repo.channel(solo))!;
      const origin = (await get()).epoch;
      const commands: ReturnType<typeof operation>[] = [];
      const results = [];
      const issued = new Map<string, ReleaseReceipt>();
      for (const step of trace.split(" ")) {
        const { epoch, decisionDigest } = await get();
        const target = step === "-" ? (decisionDigest ?? A) : step.endsWith("B") ? B : A;
        const replay = step.startsWith("!");
        const action = step === "-" ? "stop" : step.startsWith("^") ? "revoke" : "activate";
        const request = replay
          ? commands[Number(step.slice(1)) - 1]!
          : operation(action, target, [
              selected(epoch + Number(step.startsWith("?")), decisionDigest),
            ]);
        commands.push(request);
        let result = "s";
        try {
          const receipt = await repo.switchRelease(request, [a, b]);
          expect(receipt.operationId).toBe(request.operationId);
          const original = issued.get(request.operationId);
          if (original) {
            expect(receipt).toEqual(original);
            result = "r";
          } else issued.set(request.operationId, receipt);
        } catch (e) {
          expect(String(e)).toMatch(/APPROVAL_REVOKED|NOT_ACTIVE|CHANNEL_STALE/);
          result = "f";
        }
        const actual = await get();
        results.push(
          (actual.decisionDigest === A
            ? "A"
            : actual.decisionDigest === B
              ? "B"
              : actual.decisionDigest === null
                ? "_"
                : "?") +
            (actual.epoch - origin) +
            result,
        );
      }
      expect(results.join(" "), trace).toEqual(expected);
      const { epoch, decisionDigest } = await get();
      if (decisionDigest)
        await repo.switchRelease(
          operation("stop", decisionDigest, [selected(epoch, decisionDigest)]),
          [],
        );
    }
  } finally {
    await db.close();
  }
});

test("CP41/42 failure rolls back pointer, audit receipt and notification together", async () => {
  const db = await createDatabase();
  try {
    await db.ensureSchema();
    const { repo, release, operation } = await storageFixture(db);
    const a = await release("v1"),
      b = await release("v2");
    const first = operation("activate", a.decisionDigest, [selected(0)]);
    await repo.switchRelease(first, [a]);
    const next = operation("activate", b.decisionDigest, [selected(1, a.decisionDigest)], "fault");
    for (const bad of [
      [b],
      [a],
      [a, { ...b, material: { ...b.material, execution: "changed" } }],
    ]) {
      await expect(repo.switchRelease(next, bad)).rejects.toThrow("MATERIAL_MISMATCH");
    }
    await db.db.execute(sql`alter table content_notifications add constraint fault
      check (operation_id <> 'fault')`);
    await expect(repo.switchRelease(next, [a, b])).rejects.toThrow();
    expect(await repo.receipt(next)).toBeUndefined();
    expect(await repo.channel(solo)).toMatchObject({ epoch: 1, decisionDigest: a.decisionDigest });
    await db.db.execute(sql`alter table content_notifications drop constraint fault`);
    const changed = await repo.switchRelease(next, [a, b]);
    expect(await repo.switchRelease(next, [])).toEqual(changed);
    const messages = await repo.pendingNotifications();
    expect(messages).toHaveLength(2);
    expect(messages.map((m) => m.operationId).sort()).toEqual(
      [first.operationId, next.operationId].sort(),
    );
    const failed = messages[0]!.operationId;
    await repo.recordNotification(failed, false);
    expect(await repo.pendingNotifications()).toEqual([
      messages[1],
      { operationId: failed, attempts: 1 },
    ]);
    await repo.recordNotification(failed, true);
    await repo.recordNotification(failed, false);
    expect(await repo.pendingNotifications()).toEqual([messages[1]]);
    expect(await repo.channel(solo)).toMatchObject({ epoch: 2, decisionDigest: b.decisionDigest });
  } finally {
    await db.close();
  }
});

test("a closed channel retains only its exact activation and a revoked version cannot be locked", async () => {
  const db = await createDatabase();
  try {
    await db.ensureSchema();
    const { repo, registryId, release, operation } = await storageFixture(db);
    const reader = releaseReader(db, { registryId, realm: "rehearsal" });
    expect(await reader.active(solo)).toBeUndefined();
    const a = await release("A"),
      A = a.decisionDigest;
    const receipt = await repo.switchRelease(operation("activate", A, [selected(0)]), [a]);
    const live = (await reader.active(solo))!;
    expect(live.pin).toEqual({
      ...solo,
      registryId,
      realm: "rehearsal",
      epoch: 1,
      activationId: receipt.operationId,
      decisionDigest: A,
      candidateDigest: a.material.candidateDigest,
      executionDigest: a.material.executionDigest,
    });
    expect(live).not.toHaveProperty("evidence");
    expect(live).not.toHaveProperty("plan");
    expect(await reader.active(friend)).toBeUndefined();
    expect(
      await releaseReader(db, { realm: "production", registryId }).active(solo),
    ).toBeUndefined();
    await db.db.transaction(async (tx) => {
      expect(await lockSelection(tx, live.pin)).toMatch(/Z$/);
    });
    await repo.switchRelease(operation("revoke", A, [selected(1, A)]), []);
    expect(await reader.active(solo)).toBeUndefined();
    await expect(db.db.transaction((tx) => lockSelection(tx, live.pin))).rejects.toThrow(
      "SELECTION_STALE",
    );
    expect(await reader.history(live.pin)).toMatchObject({
      pin: live.pin,
      execution: a.material.execution,
    });
    for (const change of [
      { epoch: 2 },
      { mode: friend.mode },
      { activationId: "other" },
      { candidateDigest: "f".repeat(64) },
      { decisionDigest: "f".repeat(64) },
    ])
      expect(await reader.history({ ...live.pin, ...change })).toBeUndefined();
  } finally {
    await db.close();
  }
});

test("a signed low-level request cannot mix grant fields with a different activation scope", async () => {
  const db = await createDatabase();
  try {
    await db.ensureSchema();
    const { repo, command, operation, release } = await storageFixture(db);
    const expanded = await release("expanded", { format: "expanded" });
    await db.db.execute(sql`delete from content_grants where format='expanded'`);
    const A = expanded.decisionDigest;
    const ordinary = operation("activate", A, [selected(0)]).command;
    const hidden = [
      {
        ...ordinary,
        format: "expanded",
        scope: { ...expanded.material.scope, format: "standard" as const },
      },
      { ...ordinary, expected: [{ ...selected(0), format: "expanded" }] },
      { ...ordinary, action: "approve", expected: [selected(0)] },
    ];
    for (const invalid of hidden) {
      const signed = command(invalid as Parameters<typeof command>[0]);
      await expect(repo.switchRelease(signed, [expanded])).rejects.toThrow("RELEASE_FORBIDDEN");
    }
    expect((await repo.channel({ ...solo, format: "expanded" }))?.epoch).toBe(0);
  } finally {
    await db.close();
  }
});

test("CP39 activation is left-closed, right-open and never predates the approval", async () => {
  const from = "2026-12-15T00:00:00.000Z",
    until = "2026-12-15T01:00:00.000Z";
  const interval = { effectiveFrom: from, effectiveUntil: until };
  expect(canActivate(interval, from, from)).toBe(true);
  expect(canActivate(interval, from, "2026-12-15T00:59:59.999Z")).toBe(true);
  expect(canActivate(interval, from, until)).toBe(false);
  expect(canActivate(interval, "2026-12-15T00:00:00.001Z", from)).toBe(false);
  expect(canActivate({ effectiveFrom: from, effectiveUntil: null }, from, until)).toBe(true);
  const db = await createDatabase();
  try {
    await db.ensureSchema();
    const { repo, operation, release } = await storageFixture(db);
    const a = await release("clock");
    await expect(
      db.db.execute(sql`update content_decisions set decided_at=clock_timestamp()`),
    ).rejects.toThrow();
    await db.db.execute(sql`alter table content_decisions disable trigger keep_history`);
    await db.db.execute(
      sql`update content_decisions set decided_at=clock_timestamp()+interval '1 hour'`,
    );
    await db.db.execute(sql`alter table content_decisions enable trigger keep_history`);
    await expect(
      repo.switchRelease(operation("activate", a.decisionDigest, [selected(0)]), [a]),
    ).rejects.toThrow("OUTSIDE_EFFECTIVE_INTERVAL");
    expect(await repo.channel(solo)).toMatchObject({ epoch: 0, decisionDigest: null });
  } finally {
    await db.close();
  }
});
