/** Host supplies SHA-256. The shared reader has no dependency on Node or I/O. */
export type Sha256 = (bytes: Uint8Array) => string;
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

/** Only editor input can contain whitespace or unsorted keys. Validate each
 * string and number before conversion, including escapes in object keys. */
export function readContentJson(
  bytes: Uint8Array,
  mode: "canonical" | "authoring" = "canonical",
): unknown {
  return new JsonReader(bytes, mode !== "authoring").parse();
}

/** The host hash accepts one byte array. Copy the two canonical spans once,
 * without mutating a caller's Buffer or serializing the parsed tree again. */
export function readPackageJson(bytes: Uint8Array) {
  const reader = new JsonReader(bytes, true);
  const value = reader.parse();
  return { value, bodyBytes: () => reader.bodyBytes(bytes) };
}

class JsonReader {
  private readonly text: string;
  private at = 0;
  private nodes = 0;
  private nonCanonical = false;
  private extraBytes = 0;
  private digestStart = 0;
  private digestEnd = 0;

  constructor(
    bytes: Uint8Array,
    private readonly canonical: boolean,
  ) {
    limit(bytes.byteLength > contentLimits.bytes);
    this.text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  }

  parse(): unknown {
    const result = this.read(0);
    this.space();
    if (this.at !== this.text.length) invalid("unexpected trailing input");
    // Preserve precedence of syntax, duplicate-key and resource errors.
    if (this.canonical && this.nonCanonical) invalid("non-canonical bytes");
    return result;
  }

  bodyBytes(bytes: Uint8Array) {
    let start = this.digestStart,
      end = this.digestEnd;
    if (!start) return invalid("missing digest");
    if (bytes[end] === 44) end++;
    else if (bytes[start - 1] === 44) start--;
    const body = new Uint8Array(bytes.length - (end - start));
    body.set(bytes.subarray(0, start));
    body.set(bytes.subarray(end), start);
    return body;
  }

  private space() {
    while (this.text.charCodeAt(this.at) <= 32 && " \r\n\t".includes(this.text[this.at]!)) {
      this.nonCanonical = true;
      this.at++;
    }
  }

  private take(symbol: string) {
    this.space();
    if (this.text[this.at] !== symbol) return false;
    this.at++;
    return true;
  }

  private quoted(): string {
    const { text } = this;
    const start = this.at;
    if (text[this.at++] !== '"') return invalid("string expected");
    let escaped = false;
    while (this.at < text.length) {
      const c = text.charCodeAt(this.at++);
      if (c === 34) {
        // Fatal UTF-8 decoding already guarantees well-formed literal text.
        if (!escaped) return text.slice(start + 1, this.at - 1);
        const raw = text.slice(start, this.at);
        const value = JSON.parse(raw) as string;
        if (!value.isWellFormed()) return invalid("unpaired surrogate");
        if (this.canonical && JSON.stringify(value) !== raw) this.nonCanonical = true;
        return value;
      }
      if (c === 92) {
        escaped = true;
        this.at++;
      } else if (c < 32) {
        // Let JSON.parse report the original syntax error for raw controls.
        escaped = true;
      } else if (c > 127) {
        // The only non-ASCII source bytes are inside strings. A surrogate
        // pair takes four UTF-8 bytes, one extra byte per UTF-16 code unit.
        this.extraBytes += c < 0x800 || (c >= 0xd800 && c <= 0xdfff) ? 1 : 2;
      }
    }
    return invalid("unterminated string");
  }

  private number() {
    const { text } = this;
    const negative = text[this.at] === "-";
    if (negative) this.at++;
    let value = text.charCodeAt(this.at) - 48;
    if (!(value >= 0 && value <= 9)) return invalid("value expected");
    this.at++;
    // A leading zero consumes exactly one digit. Any suffix is a syntax error.
    if (value !== 0) {
      while (this.at < text.length) {
        const digit = text.charCodeAt(this.at) - 48;
        if (digit < 0 || digit > 9) break;
        value = value * 10 + digit;
        this.at++;
      }
    }
    if (!Number.isSafeInteger(value) || (negative && value === 0)) invalid("unsafe integer");
    return negative ? -value : value;
  }

  private object(depth: number) {
    if (this.take("}")) return Object.create(null);
    // Building repeated record shapes before removing the prototype avoids
    // one property dictionary per row. Never invoke an inherited setter.
    const obj: Record<string, unknown> = {};
    let previous: string | undefined;
    do {
      this.space();
      const start = this.at + this.extraBytes;
      const key = this.quoted();
      if (Object.hasOwn(obj, key)) invalid("duplicate key");
      if (previous !== undefined && key <= previous) this.nonCanonical = true;
      previous = key;
      if (!this.take(":")) invalid("colon expected");
      const value = this.read(depth + 1);
      if (key in obj) {
        Object.defineProperty(obj, key, {
          value,
          enumerable: true,
          configurable: true,
          writable: true,
        });
      } else obj[key] = value;
      if (depth === 0 && key === "sha256") {
        this.digestStart = start;
        this.digestEnd = this.at + this.extraBytes;
      }
    } while (this.take(","));
    if (!this.take("}")) invalid("object not closed");
    return Object.setPrototypeOf(obj, null);
  }

  private read(depth: number): unknown {
    limit(++this.nodes > contentLimits.nodes || depth > contentLimits.depth);
    if (this.take("{")) return this.object(depth);
    if (this.take("[")) {
      const list: unknown[] = [];
      if (this.take("]")) return list;
      do {
        list.push(this.read(depth + 1));
      } while (this.take(","));
      if (!this.take("]")) invalid("array not closed");
      return list;
    }
    if (this.text[this.at] === '"') return this.quoted();
    if (this.text.startsWith("true", this.at)) {
      this.at += 4;
      return true;
    }
    if (this.text.startsWith("false", this.at)) {
      this.at += 5;
      return false;
    }
    if (this.text.startsWith("null", this.at)) {
      this.at += 4;
      return null;
    }
    return this.number();
  }
}
