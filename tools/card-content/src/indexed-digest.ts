import { createHash } from "node:crypto";
import { canonicalBytes, type PackageBody } from "@open-poke-dojo/cards";

/** Hash exactly the v2 canonical envelope body. Only a single DSL revision,
 * printing, preset, format scalar, binding or isolation group goes through the
 * bounded codec at once. Never serialize or parse a complete catalog here. */
export function indexedPackageSha(body: PackageBody) {
  const hash = createHash("sha256");
  const token = (s: string) => {
    hash.update(s);
  };
  const value = (v: unknown) => {
    hash.update(canonicalBytes(v));
  };
  const array = <T>(rows: T[], each: (item: T) => void) => {
    token("[");
    rows.forEach((item, i) => {
      if (i) token(",");
      each(item);
    });
    token("]");
  };
  token('{"formats":');
  array(body.formats, (f) => {
    token("{");
    Object.entries(f)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .forEach(([key, field], i) => {
        if (i) token(",");
        value(key);
        token(":");
        if (Array.isArray(field)) array(field as unknown[], value);
        else value(field);
      });
    token("}");
  });
  token(',"presets":');
  array(body.presets, value);
  token(',"prints":');
  array(body.prints, value);
  token(',"revisions":');
  array(body.revisions, value);
  token(',"schemaVersion":2,"version":');
  value(body.version);
  token("}");
  return hash.digest("hex");
}
