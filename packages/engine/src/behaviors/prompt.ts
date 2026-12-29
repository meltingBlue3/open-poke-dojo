import { canLeaveDiscard } from "../modifiers/protection.js";
import type { SeatId } from "../domain/content.js";
import type { CardInstanceId, InPlayEntityId } from "../domain/identity.js";
import type { Position, PlayerPrompt, Decision } from "../state/model.js";
import type { AttachmentRecord, InPlayEntityRecord } from "../state/model.js";
import { fitsCardSelection } from "../choices/selection.js";
import { board, ref } from "../state/board.js";

type Request = { seat: SeatId; reason: string };
type Entities = Request & {
  zone?: "active" | "bench" | "board";
  filter?: (entity: InPlayEntityRecord) => boolean;
};
type EntityGroup = Entities & { zone: "bench" | "board"; count: number };
type CardChoice = Request & {
  zone: "hand" | "discard" | "deck" | "prizes";
  min?: number;
  max: number;
  filter?: (card: CardInstanceId) => boolean;
  revealAllToActor?: boolean;
  destination?: "deck" | "hand" | "prize" | "lost_zone" | "play";
  showCandidates?: boolean;
  confirmEmpty?: boolean;
};
type Attachments = Request & {
  host?: InPlayEntityId;
  min?: number;
  max?: number;
  filter?: (attachment: AttachmentRecord, host: InPlayEntityRecord) => boolean;
};
type Options = {
  values: readonly number[];
  reason?: string;
  targetSeat?: SeatId;
  attackNames?: string[];
};

export type ScriptSelection =
  | { kind: "entity"; spec: Entities }
  | { kind: "entities"; spec: EntityGroup }
  | { kind: "cards"; spec: CardChoice }
  | { kind: "attachments"; spec: Attachments }
  | { kind: "option"; spec: Options };

export const promptBuilder = Object.freeze({
  selectEntities: (spec: Entities): ScriptSelection => ({ kind: "entity", spec }),
  selectGroup: (spec: EntityGroup): ScriptSelection => ({ kind: "entities", spec }),
  selectCards: (spec: CardChoice): ScriptSelection => ({ kind: "cards", spec }),
  selectAttachments: (spec: Attachments): ScriptSelection => ({ kind: "attachments", spec }),
  choose: (spec: Options): ScriptSelection => ({ kind: "option", spec }),
});
export type PromptBuilder = typeof promptBuilder;
export type RuleChoice =
  | { kind: "entity"; entity: InPlayEntityId }
  | { kind: "entities"; entities: InPlayEntityId[] }
  | { kind: "cards"; cards: CardInstanceId[] }
  | { kind: "attachments"; host: InPlayEntityId; cards: CardInstanceId[] }
  | { kind: "option"; option: number };

type Base = Pick<PlayerPrompt, "seat" | "generation" | "max">;
type Candidate = NonNullable<PlayerPrompt["candidates"]>[number];
function pick<T>(items: Map<string, T>, key: string) {
  const item = items.get(key);
  if (item === undefined) throw Error("invalid script choice");
  return item;
}

/** Never persist handles on the wire. Rebuild the allowed mapping from the same
 * read-only position and chooser generation when the pending answer is consumed. */
export class RefCodec {
  private readonly entities = new Map<string, InPlayEntityId>();
  private readonly cards = new Map<string, CardInstanceId>();
  constructor(
    private readonly s: Position,
    private readonly base: Base,
  ) {}
  private entityList(spec: Entities | EntityGroup): PlayerPrompt | null {
    const { seat, zone, filter, reason } = spec;
    const p = this.s.players[seat],
      group = "count" in spec;
    const list = group && zone === "bench" ? p.bench : board(p);
    const { seat: actor, generation } = this.base;
    list.forEach((host, i) => {
      if ((zone === "active" && host !== p.active) || (zone === "bench" && host === p.active))
        return;
      const refKey = group ? [zone, actor, generation, i] : [actor, generation, i];
      if (!filter || filter(host)) this.entities.set(refKey.join("-"), host.id);
    });
    const options = [...this.entities.keys()],
      base = { ...this.base, options, targetSeat: seat };
    if (!group) return options.length ? { ...base, kind: "select_target", reason } : null;
    const { count } = spec;
    if (count <= 0 || count > this.entities.size) return null;
    return {
      ...base,
      kind: "select_cards",
      zone: zone === "bench" ? "bench" : "field",
      filterDesc: reason,
      min: count,
      max: count,
      exact: count,
      uniqueEntities: true,
    };
  }
  private attachmentList(spec: Attachments): PlayerPrompt | null {
    const { seat, host, filter, reason, min = 1, max = 1 } = spec;
    const list = board(this.s.players[seat]);
    const candidates: Candidate[] = [];
    list.forEach((entity, slot) => {
      if (host && entity.id !== host) return;
      entity.attachments.forEach((a, index) => {
        if (filter && !filter(a, entity)) return;
        const searchRef = ["attached", this.base.seat, this.base.generation, slot, index].join("-");
        const print = this.s.instances[a.card]!.printId;
        candidates.push({ searchRef, print, owner: seat, host: slot });
        this.cards.set(searchRef, a.card);
        this.entities.set(searchRef, entity.id);
      });
    });
    if (!this.cards.size || min > this.cards.size) return null;
    return {
      ...this.base,
      kind: "select_cards",
      zone: "attachment",
      min,
      max: Math.min(max, this.cards.size),
      ...(min === max ? { exact: min } : {}),
      ...(min === 0 ? { allowZero: true } : {}),
      uniqueEntities: true,
      options: [...this.cards.keys()],
      filterDesc: reason,
      reason,
      candidates,
    };
  }
  private cardList(spec: CardChoice): PlayerPrompt | null {
    const { seat, zone, reason, filter, revealAllToActor } = spec;
    const player = this.s.players[seat];
    const pool =
      zone === "prizes" ? player.prizes.flatMap((x) => (x.card ? [x.card] : [])) : player[zone];
    const ownHand = zone === "hand" && seat === this.base.seat;
    if (seat !== this.base.seat && zone !== "discard" && !revealAllToActor)
      throw Error("private script selection requires inspection");
    const candidates: Candidate[] = [];
    pool.forEach((card, index) => {
      const eligible =
        (!filter || filter(card)) &&
        (zone !== "discard" ||
          !spec.destination ||
          canLeaveDiscard(this.s, card, spec.destination));
      if (!eligible && !revealAllToActor) return;
      const prefix = zone === "hand" ? "inspect" : zone;
      const token = ownHand
        ? ref(this.s, seat, index)
        : [prefix, this.base.seat, this.base.generation, index].join("-");
      if (!ownHand || spec.showCandidates)
        candidates.push({ searchRef: token, print: this.s.instances[card]!.printId });
      if (eligible) this.cards.set(token, card);
    });
    const available = Math.min(spec.max, this.cards.size);
    const min = spec.min ?? available;
    const max = spec.confirmEmpty && spec.min === 0 ? spec.max : available;
    if (!pool.length || (!max && !spec.confirmEmpty) || min > available) return null;
    return {
      ...this.base,
      kind: "select_cards",
      zone,
      filterDesc: reason,
      reason,
      ...(zone === "prizes" ? { uniqueEntities: true } : {}),
      options: [...this.cards.keys()],
      min,
      max,
      ...(min === max ? { exact: max } : {}),
      ...(!min ? { allowZero: true } : {}),
      ...(seat !== this.base.seat ? { targetSeat: seat } : {}),
      ...(!ownHand || spec.showCandidates ? { candidates } : {}),
    };
  }
  encode(selection: ScriptSelection | null): PlayerPrompt | null {
    if (!selection) return null;
    switch (selection.kind) {
      case "entities":
      case "entity":
        return this.entityList(selection.spec);
      case "cards":
        return this.cardList(selection.spec);
      case "attachments":
        return this.attachmentList(selection.spec);
      case "option": {
        const { values, reason, targetSeat, attackNames } = selection.spec;
        if (!values.every(Number.isSafeInteger) || new Set(values).size !== values.length)
          throw Error("invalid option list");
        if (!values.length) return null;
        const base = { ...this.base, kind: "choose_option" as const, options: [...values] };
        return {
          ...base,
          ...(reason ? { reason } : {}),
          ...(targetSeat ? { targetSeat } : {}),
          ...(attackNames ? { attackNames: [...attackNames] } : {}),
        };
      }
    }
  }
  decode(selection: ScriptSelection | null, d: Decision): RuleChoice {
    const prompt = this.encode(selection);
    if (!prompt || !selection || d.kind !== prompt.kind) throw Error("script decision mismatch");
    if (d.kind === "choose_option" && prompt.options.includes(d.option))
      return { kind: "option", option: d.option };
    if (d.kind === "select_target")
      return { kind: "entity", entity: pick(this.entities, d.target) };
    if (d.kind === "select_cards") {
      if (!fitsCardSelection(prompt, d.cards)) throw Error("invalid script selection size");
      if (selection.kind === "entities")
        return { kind: "entities", entities: d.cards.map((key) => pick(this.entities, key)) };
      const cards = d.cards.map((key) => pick(this.cards, key));
      if (selection.kind !== "attachments") return { kind: "cards", cards };
      const host = cards.length ? pick(this.entities, d.cards[0]!) : selection.spec.host;
      return host ? { kind: "attachments", host, cards } : { kind: "cards", cards };
    }
    throw Error("invalid script answer");
  }
}
