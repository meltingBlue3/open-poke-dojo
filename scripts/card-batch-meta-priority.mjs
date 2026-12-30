import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { cli, options, read } from "./card-batch-io.mjs";
import { expand } from "./card-batch-sync.mjs";

const defaultPath = "../../FullStack/serene-grace/server/data/analytics.sqlite3";

export function coverage(entries, available, names, top) {
  const blocked = new Map();
  let playable = 0,
    total = 0,
    unmapped = 0;
  for (const { weight, cards } of entries) {
    total += weight;
    if (cards.some((id) => !names.has(id))) {
      unmapped += weight;
      continue;
    }
    const missing = new Set(cards.filter((id) => !available.has(id)));
    if (!missing.size) playable += weight;
    for (const id of missing) {
      if (!blocked.has(id)) blocked.set(id, { id, name: names.get(id), entries: 0, decks: [] });
      const item = blocked.get(id);
      item.entries += weight;
      item.decks.push({ weight, missing });
    }
  }
  const ranked = [...blocked.values()].sort((a, b) => b.entries - a.entries || a.id - b.id);
  const rate = (count) => (total ? Number(((100 * count) / total).toFixed(4)) : null);
  const greedy = [];
  let cumulative = playable;
  while (blocked.size && greedy.length < top) {
    let best,
      unlocked = -1;
    for (const item of ranked) {
      if (!blocked.has(item.id)) continue;
      const gain = item.decks.reduce((sum, d) => sum + (d.missing.size === 1 ? d.weight : 0), 0);
      if (gain > unlocked) {
        best = item;
        unlocked = gain;
      }
    }
    blocked.delete(best.id);
    for (const d of best.decks) d.missing.delete(best.id);
    cumulative += unlocked;
    greedy.push({ id: best.id, name: best.name, unlocked, cumulative, percent: rate(cumulative) });
  }
  return {
    total,
    unmapped,
    playable,
    percent: rate(playable),
    topMissing: ranked.slice(0, top).map(({ id, name, entries }) => ({ id, name, entries })),
    greedy,
  };
}

function analyze(v) {
  const path = v.analytics ?? defaultPath;
  if (!existsSync(path)) return { skipped: "未找到赛事库，请用 --analytics 指定文件", path };
  const top = Number(v.top ?? 20);
  if (!Number.isSafeInteger(top) || top < 1) throw Error("Invalid --top");
  const format = read("content/source/formats/01-standard.json");
  const era = v.era ?? format.eraId;
  const lock = read("content/source/authoring.lock.json").formats.find((f) => f.id === format.id);
  const prints = expand(lock.playablePrints);
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec("PRAGMA query_only=ON; BEGIN");
    const available = new Set(),
      names = new Map();
    for (const r of db
      .prepare("SELECT gameplay_card_id,canonical_name,print_ids_json FROM dim_gameplay_cards")
      .all()) {
      names.set(r.gameplay_card_id, r.canonical_name);
      if (JSON.parse(r.print_ids_json).some((id) => prints.has("cn:" + id)))
        available.add(r.gameplay_card_id);
    }
    const rows = db
      .prepare(
        `
      WITH entries AS (
        SELECT deck_id, count(*) weight FROM fact_deck_entries
        WHERE format_era_id=? AND effective_regulation='标准' AND has_complete_deck=1
        GROUP BY deck_id
      )
      SELECT e.deck_id,e.weight,json_group_array(c.gameplay_card_id) ids,sum(c.card_count) copies
      FROM entries e LEFT JOIN fact_deck_gameplay_cards c ON c.deck_id=e.deck_id
      GROUP BY e.deck_id`,
      )
      .all(era);
    const entries = rows.map(({ deck_id, weight, ids, copies }) => {
      const cards = JSON.parse(ids);
      if (copies !== 60) throw Error("Incomplete gameplay mapping for deck " + deck_id);
      return { weight, cards };
    });
    return {
      era,
      standardPrints: prints.size,
      distinctDecks: entries.length,
      ...coverage(entries, available, names, top),
    };
  } finally {
    db.close();
  }
}
cli(import.meta.url, () => analyze(options(["analytics", "era", "top"], [])));
