import { expect, test } from "vitest";
import { runtimeCycles } from "./engine-dependencies.mjs";

test("counts distinct internal ESM edges in disjoint cycles, including a self-import", () => {
  const modules = new Map([
    ["entry.js", 'import "./a.js"; export * from "./self.js";'],
    ["a.js", 'import "./nested/b.js"; export * from "./nested/b.js";'],
    ["nested/b.js", 'export { x } from "../a.js"; import "../c.js";'],
    ["c.js", 'export * as all from "./a.js"; import "./self.js";'],
    ["self.js", 'import "./self.js";'],
  ]);
  expect(runtimeCycles(modules)).toEqual([
    ["a.js -> nested/b.js", "c.js -> a.js", "nested/b.js -> a.js", "nested/b.js -> c.js"],
    ["self.js -> self.js"],
  ]);
});

test("does not count shared dependencies, comments or strings as cycles", () => {
  const modules = new Map([
    ["a.js", 'import "./b.js"; import "./c.js";'],
    ["b.js", 'export * from "./c.js";'],
    ["c.js", '// import "./b.js";\nconst message = \'export * from "./a.js";\';'],
  ]);
  expect(runtimeCycles(modules)).toEqual([]);
});

test("a missing local dependency cannot silently disappear from the graph", () => {
  expect(() => runtimeCycles(new Map([["a.js", 'import "./absent.js";']]))).toThrow("absent.js");
});

test("reports both cycles even when a one-way import connects the two groups", () => {
  const modules = new Map([
    ["a.js", 'import "./b.js"'],
    ["b.js", 'import "./a.js"; import "./c.js"'],
    ["c.js", 'import "./d.js"'],
    ["d.js", 'import "./c.js"'],
  ]);
  expect(runtimeCycles(modules)).toEqual([
    ["a.js -> b.js", "b.js -> a.js"],
    ["c.js -> d.js", "d.js -> c.js"],
  ]);
});
