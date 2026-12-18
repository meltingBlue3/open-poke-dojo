// The same SQL includes the creation_key upgrade for existing installations.
import { readFile } from "node:fs/promises";
export const migration = () =>
  readFile(new URL("../drizzle/0000_initial.sql", import.meta.url), "utf8");
