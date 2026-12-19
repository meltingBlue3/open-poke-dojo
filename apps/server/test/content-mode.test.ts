import { expect, test } from "vitest";
import { createDojoServer } from "../src/app.js";

test("CP50 missing approval fails before even opening application storage", async () => {
  for (const contentMode of ["formal", undefined] as const) {
    const server = createDojoServer({
      ...(contentMode ? { contentMode } : {}),
      get db(): never {
        throw Error("storage accessed");
      },
    });
    await expect(server).rejects.toThrow("NO_APPROVED_CONTENT");
  }
});
