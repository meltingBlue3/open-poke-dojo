import fs from "node:fs";

const file = process.env.OPD_SOURCE_SQLITE?.trim();
if (!file || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
  console.error(
    "Set OPD_SOURCE_SQLITE to a frozen SQLite source file for the full baseline check.",
  );
  process.exitCode = 1;
}
