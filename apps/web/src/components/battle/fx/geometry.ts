import type { Anchor, Owner } from "../../../hooks/battle/fx/transition";
import { CARD_ASPECT_RATIO, handCardWidth } from "../screen/battleBoardModel";

export type Box = { x: number; y: number; width: number; height: number };
export type Layout = { boxes: Map<Anchor, Box>; scale: number; portrait: boolean };

export function box(node: Element): Box {
  const { left, top, width, height } = node.getBoundingClientRect();
  return { x: left + width / 2, y: top + height / 2, width, height };
}

export function boardNodes(board: HTMLElement) {
  const nodes = new Map<Anchor, HTMLElement>();
  function find(root: Element, key: Anchor, selector: string) {
    const node = root.querySelector<HTMLElement>(selector);
    if (node) nodes.set(key, node);
  }
  find(board, "stadium", ".table-stadium-card, .mobile-guide-stadium-chip");
  find(board, "center", ".table-mid");
  for (const owner of ["self", "opp"] as const) {
    const half = board.querySelector(owner === "self" ? ".own" : ".opponent");
    if (!half) continue;
    find(half, `${owner}:deck`, '[data-fx-anchor="deck"]');
    find(half, `${owner}:discard`, '[data-fx-anchor="discard"]');
    find(half, `${owner}:lost`, '[data-fx-anchor="lost"]');
    find(half, `${owner}:hand`, ".table-hand, .opponent-hand, .mobile-opp-hand");
    // A new perspective has no earlier screen coordinates. Empty slots are
    // still valid origins for the outgoing card or a compacting bench.
    find(half, `${owner}:0`, ".table-active:empty");
    half
      .querySelectorAll<HTMLElement>("[data-fx-bench-empty]")
      .forEach((el) => nodes.set(`${owner}:${Number(el.dataset.fxBenchEmpty)}`, el));
    half.querySelectorAll<HTMLElement>('[data-fx-anchor^="prize"]').forEach((el) => {
      const match = /^prize(\d+)$/.exec(el.dataset.fxAnchor ?? "");
      if (match) nodes.set(`${owner}:prize${Number(match[1])}`, el);
    });
    half
      .querySelectorAll<HTMLElement>(
        ".hand-item, .opponent-hand-cards > *, .mobile-opp-hand-cards > *",
      )
      .forEach((el, i) => nodes.set(`${owner}:hand${i}`, el));
    half
      .querySelectorAll<HTMLElement>("[data-board-slot]")
      .forEach((el) => nodes.set(`${owner}:${Number(el.dataset.boardSlot)}`, el));
  }
  return nodes;
}

// Rects already include the mat's CSS zoom. Keep the body portal entirely in viewport pixels.
export function measureBoard(board: HTMLElement, nodes: ReturnType<typeof boardNodes>): Layout {
  const boxes = new Map<Anchor, Box>();
  const scale = Number(board.style.getPropertyValue("--battle-scale")) || 1;
  const portrait = Boolean(board.closest(".mobile-match"));
  for (const [key, node] of nodes) boxes.set(key, box(node));
  const center = boxes.get("center");
  if (center) {
    const x = center.x;
    center.width = (portrait ? 54 : 92) * scale;
    center.height = center.width * CARD_ASPECT_RATIO;
    center.x -= (portrait ? 55 : 120) * scale;
    center.y += (portrait ? 0 : 83) * scale;
    for (const owner of ["self", "opp"] as const) {
      const sign = owner === "self" ? 1 : -1;
      boxes.set(`${owner}:field`, { ...center, x: x - sign * (portrait ? 72 : 99) * scale });
      const field = boxes.get(`${owner}:field`)!;
      field.y = boxes.get(`${owner}:0`)?.y ?? center.y;
      sizeHand(boxes, owner, portrait, scale);
    }
  }
  return { boxes, scale, portrait };
}

// The picker may mount after the board's layout effect (commandPending) and
// disappear on submit. Measure it at activation, before dispatching the command.
export function prizeChoices() {
  const choices = new Map<number, Box>();
  document.querySelectorAll<HTMLElement>("[data-prize-choice]").forEach((node) => {
    const origin = box(node);
    if (origin.width) choices.set(Number(node.dataset.prizeChoice), origin);
  });
  return choices;
}

export function withPrizeChoices(layout: Layout, owner: Owner, choices?: Map<number, Box>) {
  if (!choices?.size) return layout;
  const boxes = new Map(layout.boxes);
  for (const [slot, origin] of choices) boxes.set(`${owner}:prize${slot}`, origin);
  return { ...layout, boxes };
}

function sizeHand(boxes: Map<Anchor, Box>, owner: Owner, portrait: boolean, scale: number) {
  const zone = boxes.get(`${owner}:hand`);
  if (!zone) return;
  const width = handCardWidth(owner, portrait) * scale;
  const edge = Math.max(0, (zone.width - width) / 2);
  for (const [key, value] of boxes) {
    if (value !== zone && key.startsWith(`${owner}:hand`)) {
      value.x = Math.max(zone.x - edge, Math.min(zone.x + edge, value.x));
    }
  }
  zone.width = width;
  zone.height = width * CARD_ASPECT_RATIO;
  zone.y = Math.max(8 * scale, Math.min(window.innerHeight - zone.height / 2, zone.y));
}

export function movementFrames(first: Box, last: Box, zoom: number, exchange: boolean) {
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const distance = Math.hypot(dx, dy);
  // Swapping cards need opposite arcs or they completely eclipse each other at
  // the midpoint. Reversing the direction reverses the perpendicular as well.
  const bend = exchange && distance ? (0.31 * (first.width + last.width)) / distance : 0;
  const steps = bend ? 8 : 1;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const arc = 4 * t * (1 - t) * bend;
    // Unlike portal flights, these cards are descendants of the zoomed mat.
    const x = (dx * (t - 1) - dy * arc) / zoom;
    const y = (dy * (t - 1) + dx * arc) / zoom;
    return {
      translate: `${x}px ${y}px`,
      scale: String((first.width * (1 - t) + last.width * t) / last.width),
    };
  });
}
