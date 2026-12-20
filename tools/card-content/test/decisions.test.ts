import { renameSync } from "node:fs";
import { join } from "node:path";
import { parseRuntimeRelease } from "@open-poke-dojo/cards";
import { sha256 } from "../src/hash.js";
import { createDatabase, releaseRepository, releaseReader } from "@open-poke-dojo/database";
import { expect, test, onTestFinished } from "vitest";
import { stageRelease } from "../src/release/index.js";
import { operator, provision, solo, target as registry } from "./release-credentials.js";
import { releaseFixture } from "./release-material.js";

test("CP17 approval is independently authorized and never moves a pointer", async () => {
  const fixture = releaseFixture();
  onTestFinished(fixture.close);
  const database = await createDatabase();
  onTestFinished(() => database.close());
  await database.ensureSchema();
  await provision(database);
  const intake = operator("intake"),
    approver = operator("approver");
  await intake.grant(database, "register");
  await approver.grant(database, "approve");
  const repo = releaseRepository(database);
  const send = (signed: Uint8Array) =>
    stageRelease({ database, realm: "rehearsal", ...fixture.paths }, signed);
  const a = fixture.build("1");
  const approve = { action: "approve", ...a.pin, predecessorDecision: null };
  await expect(send(approver.sign(approve))).rejects.toThrow("NOT_REGISTERED");
  await send(intake.sign({ action: "register", ...a.pin }));
  await expect(send(intake.sign(approve))).rejects.toThrow("RELEASE_FORBIDDEN");
  await expect(
    send(
      approver.sign({
        ...approve,
        scope: { ...a.scope, effectiveUntil: "2030-01-01T00:00:00.000Z" },
      }),
    ),
  ).rejects.toThrow("SCOPE_MISMATCH");
  const report = join(
    fixture.paths.archive,
    a.candidateDigest,
    a.evidenceDigest,
    "evidence",
    "attachments",
  );
  renameSync(report, report + ".missing");
  const signed = approver.sign(approve);
  await expect(send(signed)).rejects.toThrow("EVIDENCE_INVALID");
  renameSync(report + ".missing", report);
  const reject = await send(approver.sign({ ...approve, action: "reject" }));
  expect(await repo.decision(reject.decisionDigest!)).toMatchObject({
    action: "reject",
    authorized: null,
  });
  const receipt = await send(signed);
  expect(receipt.decisionDigest).toMatch(/^[0-9a-f]{64}$/u);
  expect(await send(signed)).toEqual(receipt);
  expect(await repo.decision(receipt.decisionDigest!)).toMatchObject({
    action: "approve",
    candidateDigest: a.candidateDigest,
    evidenceDigest: a.evidenceDigest,
    authorized: true,
  });
  expect(await repo.channel(solo)).toMatchObject({ epoch: 0, decisionDigest: null });
  const publisher = operator("publisher");
  await publisher.grant(database, "publish");
  await approver.grant(database, "revoke");
  const target = receipt.decisionDigest!;
  const command = {
    action: "activate",
    decisionDigest: target,
    region: "CN",
    language: "zh-CN",
    format: "standard",
    expected: [{ mode: "solo_mirror", epoch: 0, decisionDigest: null }],
  };
  await expect(
    send(publisher.sign({ ...command, decisionDigest: reject.decisionDigest })),
  ).rejects.toThrow("NO_APPROVAL");
  const activate = publisher.sign(command);
  renameSync(report, report + ".missing");
  await expect(send(activate)).rejects.toThrow("EVIDENCE_INVALID");
  expect(await repo.channel(solo)).toMatchObject({ epoch: 0, decisionDigest: null });
  renameSync(report + ".missing", report);
  const enabled = await send(activate);
  expect(enabled.changes[0]!.after).toEqual({ ...solo, epoch: 1, decisionDigest: target });
  const reader = releaseReader(database, registry);
  const selected = (await reader.active(solo))!;
  const verified = parseRuntimeRelease(selected, sha256);
  expect(verified).toEqual(a.parsed.execution);
  expect(Object.isFrozen(verified.definitions[0])).toBe(true);
  for (const altered of [
    { ...selected, execution: selected.execution.replace('"hp":60', '"hp":61') },
    { ...selected, decision: selected.decision.replace('"approve"', '"reject"') },
    { ...selected, pin: { ...selected.pin, mode: "ai_practice" as const } },
    { ...selected, pin: { ...selected.pin, realm: "production" as const } },
    { ...selected, pin: { ...selected.pin, decisionDigest: "0".repeat(64) } },
    { ...selected, descriptor: selected.descriptor + " " },
  ])
    expect(() => parseRuntimeRelease(altered, sha256)).toThrow();
  const revoke = approver.sign({
    ...command,
    action: "revoke",
    expected: [{ mode: solo.mode, epoch: 1, decisionDigest: target }],
  });
  renameSync(fixture.paths.archive, fixture.paths.archive + ".offline");
  await send(revoke);
  await expect(send(activate)).resolves.toEqual(enabled);
  expect(await repo.channel(solo)).toMatchObject({ epoch: 2, decisionDigest: null });
  expect(await repo.decision(target)).toMatchObject({ authorized: false });
  expect(await reader.active(solo)).toBeUndefined();
  const retained = (await reader.history(selected.pin))!;
  expect(parseRuntimeRelease(retained, sha256)).toEqual(verified);
}, 180000);
