/** Host supplies SHA-256. The shared reader has no dependency on Node or I/O. */
export type Sha256 = (bytes: Uint8Array) => string;
export type ContentKind =
  | "test"
  | "ledger"
  | "execution"
  | "plan"
  | "candidate"
  | "evidence"
  | "decision"
  | "bundle"
  | "binding";
export const contentLimits = Object.freeze({ bytes: 16 * 1024 * 1024, depth: 64, nodes: 500_000 });
const utf8 = new TextEncoder();
const invalid = (reason: string): never => {
  throw Error("INVALID_CONTENT: " + reason);
};
function limit(exceeded: boolean) {
  if (exceeded) throw Error("RESOURCE_LIMIT");
}
function scalar(value: string) {
  if (!value.isWellFormed()) invalid("unpaired surrogate");
  return JSON.stringify(value);
}
function integer(value: number) {
  if (!Number.isSafeInteger(value) || Object.is(value, -0)) invalid("unsafe integer");
  return String(value);
}

/** Write sorted keys directly. JSON.stringify(object) would re-sort numeric keys. */
export function canonicalBytes(value: unknown): Uint8Array {
  let nodes = 0,
    size = 0;
  const chunks: string[] = [];
  function emit(s: string) {
    size += s.length;
    limit(size > contentLimits.bytes);
    chunks.push(s);
  }
  function write(v: unknown, depth: number): void {
    limit(++nodes > contentLimits.nodes || depth > contentLimits.depth);
    if (v === null || typeof v === "boolean") return emit(String(v));
    if (typeof v === "number") return emit(integer(v));
    if (typeof v === "string") return emit(scalar(v));
    if (typeof v !== "object") return invalid("not JSON");
    const array = Array.isArray(v);
    const proto = Object.getPrototypeOf(v);
    if (!array && proto !== null && proto !== Object.prototype) invalid("not a record");
    const keys = Object.keys(v);
    limit(keys.length > contentLimits.nodes);
    if (
      Reflect.ownKeys(v).length !== keys.length + Number(array) ||
      (array && keys.length !== v.length)
    )
      invalid("hidden keys or sparse array");
    if (!array) keys.sort();
    emit(array ? "[" : "{");
    keys.forEach((key, i) => {
      if (i) emit(",");
      if (array && key !== String(i)) invalid("invalid array index");
      const field = Object.getOwnPropertyDescriptor(v, key);
      if (!field || !("value" in field)) return invalid("accessor");
      if (!array) {
        emit(scalar(key));
        emit(":");
      }
      write(field.value, depth + 1);
    });
    emit(array ? "]" : "}");
  }
  write(value, 0);
  const bytes = utf8.encode(chunks.join(""));
  limit(bytes.length > contentLimits.bytes);
  return bytes;
}

export function digestContent(kind: ContentKind, value: unknown, sha256: Sha256): string {
  if (!/^[a-z]+$/u.test(kind)) invalid("digest domain");
  const header = utf8.encode("opd.content.v1\0" + kind + "\0");
  const bytes = canonicalBytes(value);
  const message = new Uint8Array(header.length + bytes.length);
  message.set(header);
  message.set(bytes, header.length);
  const hex = sha256(message);
  if (!/^[0-9a-f]{64}$/u.test(hex)) invalid("SHA-256");
  return hex;
}

/** Only editor input can contain whitespace or unsorted keys. Validate each
 * string and number before conversion, including escapes in object keys. */
export function readContentJson(
  bytes: Uint8Array,
  mode: "canonical" | "authoring" = "canonical",
): unknown {
  limit(bytes.byteLength > contentLimits.bytes);
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  let at = 0,
    nodes = 0;
  function space() {
    while (at < text.length && " \r\n\t".includes(text[at]!)) at++;
  }
  function take(symbol: string) {
    space();
    if (text[at] !== symbol) return false;
    at++;
    return true;
  }
  function quoted(): string {
    const start = at;
    if (text[at++] !== '"') return invalid("string expected");
    while (at < text.length) {
      const c = text[at++];
      if (c === "\\") at++;
      if (c === '"') {
        const value = JSON.parse(text.slice(start, at)) as string;
        if (!value.isWellFormed()) return invalid("unpaired surrogate");
        return value;
      }
    }
    return invalid("unterminated string");
  }
  const primitive = /(?:true|false|null|-?(?:0|[1-9]\d*))/uy;
  function read(depth: number): unknown {
    limit(++nodes > contentLimits.nodes || depth > contentLimits.depth);
    if (take("{")) {
      const obj: Record<string, unknown> = Object.create(null);
      if (take("}")) return obj;
      do {
        space();
        const key = quoted();
        if (Object.hasOwn(obj, key)) invalid("duplicate key");
        if (!take(":")) invalid("colon expected");
        obj[key] = read(depth + 1);
      } while (take(","));
      if (!take("}")) invalid("object not closed");
      return obj;
    }
    if (take("[")) {
      const list: unknown[] = [];
      if (take("]")) return list;
      do {
        list.push(read(depth + 1));
      } while (take(","));
      if (!take("]")) invalid("array not closed");
      return list;
    }
    if (text[at] === '"') return quoted();
    primitive.lastIndex = at;
    const token = primitive.exec(text)?.[0];
    if (!token) return invalid("value expected");
    at += token.length;
    const value: unknown = JSON.parse(token);
    if (typeof value === "number") integer(value);
    return value;
  }
  const result = read(0);
  space();
  if (at !== text.length) invalid("unexpected trailing input");
  if (mode !== "authoring") {
    const normalized = canonicalBytes(result);
    if (normalized.length !== bytes.length || normalized.some((b, i) => b !== bytes[i]))
      invalid("non-canonical bytes");
  }
  return result;
}
