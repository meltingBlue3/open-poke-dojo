import { isCardPrintId } from "@open-poke-dojo/engine/identity";
export { isCardPrintId };

export function parsePrintArtPath(printId: unknown) {
  if (!isCardPrintId(printId)) return null;
  return { locale: printId.slice(0, 2), slug: printId.slice(3) };
}

export function comparePrintId(a: string, b: string): number {
  if (a.startsWith("cn:") && b.startsWith("cn:") && a.length !== b.length)
    return a.length - b.length;
  return a < b ? -1 : a > b ? 1 : 0;
}

export function formatPrintArtUrl(base: string, printId: string) {
  const path = parsePrintArtPath(printId);
  if (!path) return null;
  const { locale, slug } = path;
  const key = locale + "/" + slug;
  if (/\{(?:locale|artId|printId)\}/u.test(base))
    return base
      .replaceAll("{locale}", locale)
      .replaceAll("{artId}", slug)
      .replaceAll("{printId}", key);
  return base.replace(/\/+$/u, "") + "/" + key + ".webp";
}

export function parsePrintRanges(ranges: readonly string[], limit: number): string[] {
  const ids: string[] = [];
  for (const row of ranges)
    for (const field of row.split(",")) {
      const value = field.trim();
      if (ids.length >= limit) throw Error("INVALID_PRINT_RANGE: " + value);
      if (isCardPrintId(value)) {
        ids.push(value);
        continue;
      }
      const match = /^cn:([1-9]\d*)\.\.([1-9]\d*)$/u.exec(value);
      if (!match) throw Error("INVALID_PRINT_RANGE: " + value);
      const first = BigInt(match[1]!),
        last = BigInt(match[2]!);
      if (first > last || last - first >= BigInt(limit - ids.length))
        throw Error("INVALID_PRINT_RANGE: " + value);
      for (let n = first; n <= last; n++) ids.push("cn:" + n);
    }
  return ids;
}

export function compactPrintIds(values: readonly string[]): string {
  const sorted = [...new Set(values)].sort(comparePrintId);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const first = sorted[i]!;
    if (!isCardPrintId(first)) throw Error("INVALID_PRINT_ID: " + first);
    let last = first;
    while (last.startsWith("cn:") && sorted[i + 1] === "cn:" + (BigInt(last.slice(3)) + 1n))
      last = sorted[++i]!;
    parts.push(last === first ? first : first + ".." + last.slice(3));
  }
  return parts.join(",");
}

/** Bridge only for integer row handles of the immutable Chinese source, never for game/HTTP inputs. */
export function fromCnSourceRow(rowId: number): string {
  if (!Number.isSafeInteger(rowId) || rowId <= 0) throw Error("Invalid frozen CN source row");
  return "cn:" + rowId;
}
export function toCnSourceRow(uid: string): number {
  const rowId = Number(uid.slice(3));
  if (fromCnSourceRow(rowId) !== uid) throw Error("Not a frozen CN print: " + uid);
  return rowId;
}
