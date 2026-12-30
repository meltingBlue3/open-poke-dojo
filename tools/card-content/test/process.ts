import { spawn } from "node:child_process";
import { resolve } from "node:path";

export function runContentCli(cwd: string, ...args: string[]) {
  return new Promise<{ status: number; stdout: string; stderr: string }>((done, reject) => {
    // Stream output because full membership reports grow with every registered print and format.
    const child = spawn(
      process.execPath,
      [resolve(import.meta.dirname, "../dist/cli.js"), ...args],
      { cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
    );
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.once("error", reject);
    child.once("close", (code, signal) => {
      if (signal) return reject(Error(`card-content cli terminated by ${signal}`));
      done({
        status: code ?? 1,
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8"),
      });
    });
  });
}
