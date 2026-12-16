import { describe, expect, it } from "vitest";
import { ENERGY_ATTRIBUTE_BY_CODE, ENGINE_VERSION } from "../src/index.js";

describe("@open-poke-dojo/engine Stage 0 boundary", () => {
  it("exports canonical energy attribute mapping (1..11) and engine version", () => {
    expect(ENGINE_VERSION).toBe("0.1.0-stage0");
    expect(Object.keys(ENERGY_ATTRIBUTE_BY_CODE)).toHaveLength(11);
    expect(ENERGY_ATTRIBUTE_BY_CODE[1]).toBe("草");
    expect(ENERGY_ATTRIBUTE_BY_CODE[11]).toBe("无色");
  });
});
