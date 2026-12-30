// Deliberately synthetic and metadata-only. Never copy a frozen source snapshot into a release.
export function syntheticBrowseBytes(count = 21696) {
  const categories = ["pokemon", "trainer", "energy"];
  const prints = Array.from({ length: count }, (_, i) => ({
    printId: "cn:" + (500000 + i),
    name: "测量印刷" + (i % 400),
    category: categories[i % 3],
    attribute: i % 3 === 0 ? 1 + (i % 8) : null,
    setCode: "TEST" + Math.floor(i / 100),
    collectorNumber: String((i % 100) + 1).padStart(3, "0") + "/100",
    mark: null,
  }));
  return Buffer.from(
    JSON.stringify({ schemaVersion: 2, sourceSnapshotId: "synthetic-browse-qa", prints }),
  );
}
