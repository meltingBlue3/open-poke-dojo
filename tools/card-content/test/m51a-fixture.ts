import { buildPackage, readPackage } from "@open-poke-dojo/cards";
import { authoringInput } from "../src/authoring.js";
import { sha256 } from "../src/hash.js";
import { deriveMembership } from "../src/membership.js";
import { starter } from "./batch-fixture.js";
import { fileURLToPath } from "node:url";

export const source = fileURLToPath(new URL("../../../content/source", import.meta.url));
export const format = "era-csve1c2";
export const derived = deriveMembership(authoringInput(source), false);
export const release = readPackage(buildPackage(derived.body, sha256), sha256);
export const profile = release.profiles[format]!;
export const start = starter(profile, "cn:13094", "cn:12655");
