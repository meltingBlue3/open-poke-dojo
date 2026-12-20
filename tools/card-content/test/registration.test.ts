import { existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import { createDatabase, releaseRepository } from "@open-poke-dojo/database";
import { expect, test, onTestFinished } from "vitest";
import { stageRelease } from "../src/release/index.js";
import { operator, provision, solo } from "./release-credentials.js";
import { releaseFixture } from "./release-material.js";

test("CP18 registration binds exact bytes and predecessor, preserving the first receipt", async () => {
  const fixture = releaseFixture();
  onTestFinished(fixture.close);
  const database = await createDatabase();
  onTestFinished(() => database.close());
  await database.ensureSchema();
  await provision(database);
  const intake = operator("intake");
  await intake.grant(database, "register");
  const repo = releaseRepository(database);
  const send = (signed: Uint8Array) =>
    stageRelease({ database, realm: "rehearsal", ...fixture.paths }, signed);
  const a = fixture.build("r1");
  const register = intake.sign({ action: "register", ...a.pin }, "intake-A");
  const options = { database, realm: "rehearsal" as "rehearsal" | "production", ...fixture.paths };
  const pending = stageRelease(options, register);
  options.realm = "production";
  options.store = "not-the-store";
  const receipt = await pending;
  expect(receipt).toMatchObject({
    operationId: "intake-A",
    action: "register",
    candidateDigest: a.candidateDigest,
    evidenceDigest: a.evidenceDigest,
  });
  expect(await repo.channel(solo)).toMatchObject({ epoch: 0, decisionDigest: null });
  const material = await repo.material(a.candidateDigest, a.evidenceDigest);
  expect(material?.execution).toBe(Buffer.from(a.files["execution/content.json"]).toString());
  expect(
    existsSync(
      join(
        fixture.paths.archive,
        a.candidateDigest,
        a.evidenceDigest,
        "candidate",
        "ledger",
        "index.json",
      ),
    ),
  ).toBe(true);
  const conflict = fixture.build("r1", undefined, (s) => (s.entries[0]!.author = "another author"));
  await expect(
    send(intake.sign({ action: "register", ...conflict.pin }, "intake-A")),
  ).rejects.toThrow("OPERATION_CONFLICT");
  await expect(send(intake.sign({ action: "register", ...conflict.pin }))).rejects.toThrow(
    "REVISION_CONFLICT",
  );
  const orphan = fixture.build("r3", { revision: "absent", candidateDigest: a.candidateDigest });
  await expect(send(intake.sign({ action: "register", ...orphan.pin }))).rejects.toThrow(
    "PREDECESSOR",
  );
  const b = fixture.build("r2", a);
  await expect(send(intake.sign({ action: "register", ...b.pin }))).resolves.toMatchObject({
    candidateDigest: b.candidateDigest,
  });
  renameSync(fixture.paths.inbox, fixture.paths.inbox + "-unavailable");
  await expect(send(register)).resolves.toEqual(receipt);
  expect(await repo.material(a.candidateDigest, a.evidenceDigest)).toEqual(material);
}, 240000);

test("incomplete fixture setup leaves no partial source directory", () => {
  let store = "";
  const attempt = () =>
    releaseFixture((dir) => {
      store = dir;
      throw Error("source interrupted");
    });
  expect(attempt).toThrow("source interrupted");
  expect(store).not.toBe("");
  expect(existsSync(store)).toBe(false);
});
