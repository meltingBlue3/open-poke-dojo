import fs from "node:fs";
import path from "node:path";

const pkgRoot = path.resolve(import.meta.dirname, "..");
const srcDir = path.join(pkgRoot, "src");
const distDir = path.join(pkgRoot, "dist");

function copyCssModules(currentDir) {
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const srcPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      copyCssModules(srcPath);
    } else if (entry.name.endsWith(".module.css")) {
      const rel = path.relative(srcDir, srcPath);
      const destPath = path.join(distDir, rel);
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

copyCssModules(srcDir);
