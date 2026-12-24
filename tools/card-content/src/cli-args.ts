import { parseArgs } from "node:util";

export function cliArgs(args: string[]) {
  const string = { type: "string" } as const;
  const { values, tokens } = parseArgs({
    args,
    tokens: true,
    options: {
      input: string,
      out: string,
      source: string,
      era: string,
      format: string,
      store: string,
      "confirmed-batch": string,
      "manifest-sha256": string,
      prints: string,
      a: string,
      b: string,
      seed: string,
    },
  });
  type Key = keyof typeof values;
  function required(k: Key) {
    const value = values[k];
    if (!value?.trim()) throw Error("Missing --" + k);
    return value;
  }
  function allow(...keys: Key[]) {
    if (
      tokens.length !== Object.keys(values).length ||
      Object.keys(values).some((k) => !keys.includes(k as Key))
    )
      throw Error("Duplicate or unexpected option");
  }
  return { values, required, allow };
}
export type CliArgs = ReturnType<typeof cliArgs>;
