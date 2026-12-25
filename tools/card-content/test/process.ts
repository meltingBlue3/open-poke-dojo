import { execFile } from "node:child_process";
import { resolve } from "node:path";

export function runContentCli(cwd: string, ...args: string[]) {
  return new Promise<{ status: number; stdout: string; stderr: string }>((done, reject) => {
    execFile(
      process.execPath,
      [resolve(import.meta.dirname, "../dist/cli.js"), ...args],
      // A full membership report contains each registered print for every format.
      { cwd, encoding: "utf8", windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error && typeof error.code !== "number") return reject(error);
        done({ status: error ? Number(error.code) : 0, stdout, stderr });
      },
    );
  });
}
