import { posix } from "node:path";
import ts from "typescript";

// Inspect emitted ESM so erased type imports do not introduce phantom edges.
// Engine lint permits only local, static ESM imports and re-exports.
function dependencies(file, modules) {
  const source = ts.createSourceFile(
    file,
    modules.get(file),
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.JS,
  );
  const edges = new Set();
  for (const node of source.statements) {
    if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue;
    if (!node.moduleSpecifier) continue;
    const target = posix.join(posix.dirname(file), node.moduleSpecifier.text);
    if (!modules.has(target)) throw Error("Missing engine dependency: " + file + " -> " + target);
    edges.add(target);
  }
  return edges;
}

/** Tarjan's algorithm. Report every edge inside each cyclic strongly connected component. */
export function runtimeCycles(modules) {
  const graph = new Map([...modules.keys()].map((file) => [file, dependencies(file, modules)]));
  const index = new Map();
  const stack = [];
  const active = new Set();
  const cycles = [];

  function visit(file) {
    const start = index.size;
    index.set(file, start);
    let low = start;
    stack.push(file);
    active.add(file);
    for (const next of graph.get(file)) {
      if (!index.has(next)) low = Math.min(low, visit(next));
      else if (active.has(next)) low = Math.min(low, index.get(next));
    }
    if (low === start) {
      const members = new Set();
      while (!members.has(file)) {
        const member = stack.pop();
        members.add(member);
        active.delete(member);
      }
      const edges = [];
      for (const from of members)
        for (const to of graph.get(from)) if (members.has(to)) edges.push(from + " -> " + to);
      if (edges.length) cycles.push(edges.sort());
    }
    return low;
  }
  for (const file of graph.keys()) if (!index.has(file)) visit(file);
  return cycles.sort();
}
