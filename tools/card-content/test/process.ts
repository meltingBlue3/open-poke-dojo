import { execFile } from "node:child_process";
import { resolve } from "node:path";

// A full verification includes several match replays. Keep the Vitest worker
// responsive while the separate CLI process is computing them.
export function runContentCli(cwd: string, ...args: string[]) {
  return new Promise<{ status: number; stdout: string; stderr: string }>((done, reject) => {
    execFile(
      process.execPath,
      [resolve(import.meta.dirname, "../dist/cli.js"), ...args],
      { cwd, encoding: "utf8", windowsHide: true },
      (error, stdout, stderr) => {
        if (error && typeof error.code !== "number") return reject(error);
        done({ status: error ? Number(error.code) : 0, stdout, stderr });
      },
    );
  });
}
