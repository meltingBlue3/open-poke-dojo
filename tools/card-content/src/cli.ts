import { cliArgs } from "./cli-args.js";
import { run } from "./cli-commands.js";

const [operation, ...args] = process.argv.slice(2);
try {
  console.log(JSON.stringify(run(operation, cliArgs(args))));
} catch (error) {
  console.error(error instanceof Error ? error.message : "Invalid input");
  process.exitCode = 1;
}
