// Local verification prints only. These asset aliases never enter decks or match state.
// A representative illustration does not imply rule admission for that print.
const localArt: Readonly<Record<number, number | null>> = {
  9001: 22787, // 博士的研究
  9002: 23324, // 宝可梦交替
  9003: 5970, // 古兹马
  30003: null,
  30004: null,
  30016: null,
  30018: null, // Synthetic fixtures
  30006: 210,
  30007: 211, // 多边兽、多边兽2型
  30008: 16918, // 神奇糖果
  30009: 10204, // 洗翠 黏美龙V
  30021: 4158, // 大护符
  31029: 16903, // 奇鲁莉安
  31031: 13761, // 老大的指令
  32001: 16931,
  32002: 16007,
  32003: 16936, // 小火龙、火恐龙、喷火龙ex
  32004: 16902, // 拉鲁拉丝
  32007: 20715, // 巢穴球
};

export function imageUrl(id: number, thumbnail = false) {
  const root = import.meta.env.VITE_CARD_ART_ROOT?.trim().replace(/\/+$/, "");
  if (!root) {
    const base = import.meta.env.VITE_CARD_ART_BASE_URL?.trim().replace(/\/+$/, "");
    if (!base) return null;
    return base.includes("{printId}")
      ? base.replaceAll("{printId}", String(id))
      : `${base}/${id}.webp`;
  }
  return `${root}/${thumbnail ? "thumbs" : "webp"}/${id}.webp`;
}

export function catalogImage(printId: number, thumbnail = false) {
  const id = localArt[printId] === undefined ? printId : localArt[printId];
  return id == null ? null : imageUrl(id, thumbnail);
}

// Keep the reference showcase order where the matching cards are in the local pool.
const showcaseOrder = [32003, 32001, 32002, 12713, 32004, 31029, 16257, 16275, 30009, 10234];
export function byShowcase(a: { printId: number }, b: { printId: number }) {
  const position = (id: number) => {
    const i = showcaseOrder.indexOf(id);
    return i < 0 ? showcaseOrder.length : i;
  };
  return position(a.printId) - position(b.printId);
}
