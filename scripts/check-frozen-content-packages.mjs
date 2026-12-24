import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// This folder contains only frozen compatibility fixtures. New artifacts are not source.
const frozenPackages = new Set([
  "sample-1.json",
  "cn-standard-7.2-a.json",
  "cn-standard-7.2-b.json",
  "cn-standard-7.2-c.json",
  "cn-standard-7.2-d.json",
  "cn-multi-7.3-a.json",
  "cn-multi-7.3-b.json",
  "cn-multi-7.3-c.json",
  "cn-multi-7.3-d.json",
]);
const maxBytes = 200 * 1024;

export function checkFrozenContentPackages(dir) {
  const errors = [];
  const found = new Set();
  for (const entry of existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []) {
    if (!frozenPackages.has(entry.name)) {
      errors.push(
        "Unexpected entry in content/packages/: " +
          entry.name +
          ". New and full-card-pool compiled content must go to artifacts/packages/; never commit it to content/packages/.",
      );
      continue;
    }
    if (!entry.isFile()) {
      errors.push("Frozen content package must be a regular file: " + entry.name);
      continue;
    }
    found.add(entry.name);
    const bytes = statSync(join(dir, entry.name)).size;
    if (bytes > maxBytes)
      errors.push(
        "Frozen content package exceeds 200 KiB: " + entry.name + " (" + bytes + " bytes)",
      );
  }
  for (const name of frozenPackages)
    if (!found.has(name)) errors.push("Missing frozen content package: " + name);
  return { checked: found.size, errors };
}
