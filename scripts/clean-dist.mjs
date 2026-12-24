import fs from "node:fs";
import path from "node:path";

const cwd = process.cwd();
fs.rmSync(path.join(cwd, "dist"), { recursive: true, force: true });
for (const entry of fs.readdirSync(cwd)) {
  if (entry.endsWith(".tsbuildinfo")) {
    fs.rmSync(path.join(cwd, entry), { force: true });
  }
}
