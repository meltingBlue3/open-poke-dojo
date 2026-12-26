import type { SeatId } from "../domain/content.js";
import type { CardInstanceId, InPlayEntityId } from "../domain/identity.js";
import type {
  Position,
  PlayerPrompt,
  Decision,
  AttachmentRecord,
  InPlayEntityRecord,
} from "../state/model.js";
import { board, ref } from "../state/board.js";

type Entities = {
  seat: SeatId;
  reason: string;
  zone?: "active" | "bench" | "board";
  filter?: (entity: InPlayEntityRecord) => boolean;
};
type EntityGroup = {
  seat: SeatId;
  zone: "bench" | "board";
  reason: string;
  count: number;
  filter?: (host: InPlayEntityRecord) => boolean;
};
type CardChoice = {
  seat: SeatId;
  zone: "hand" | "discard" | "deck" | "prizes";
  reason: string;
  min?: number;
  max: number;
  filter?: (card: CardInstanceId) => boolean;
  revealAllToActor?: boolean;
  showCandidates?: boolean;
  confirmEmpty?: boolean;
};
type Attachments = {
  seat: SeatId;
  reason: string;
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
  private entityList({ seat, zone, filter, reason }: Entities): PlayerPrompt | null {
    const p = this.s.players[seat];
    board(p).forEach((host, i) => {
      if ((zone === "active" && host !== p.active) || (zone === "bench" && host === p.active))
        return;
      if (!filter || filter(host))
        this.entities.set([this.base.seat, this.base.generation, i].join("-"), host.id);
    });
    return this.entities.size
      ? {
          ...this.base,
          kind: "select_target",
          targetSeat: seat,
          reason,
          options: [...this.entities.keys()],
        }
      : null;
  }
  private groupList({ seat, zone, count, filter, reason }: EntityGroup): PlayerPrompt | null {
    const p = this.s.players[seat];
    const list = zone === "bench" ? p.bench : board(p);
    list.forEach((host, i) => {
      if (!filter || filter(host))
        this.entities.set([zone, this.base.seat, this.base.generation, i].join("-"), host.id);
    });
    if (count <= 0 || count > this.entities.size) return null;
    return {
      ...this.base,
      kind: "select_cards",
      zone: zone === "bench" ? "bench" : "field",
      filterDesc: reason,
      options: [...this.entities.keys()],
      targetSeat: seat,
      min: count,
      max: count,
      exact: count,
      uniqueEntities: true,
    };
  }
  private attachmentList({
    seat,
    host,
    filter,
    reason,
    min = 1,
    max = 1,
  }: Attachments): PlayerPrompt | null {
    const list = board(this.s.players[seat]);
    const candidates: Candidate[] = [];
    list.forEach((entity, slot) => {
      if (host && entity.id !== host) return;
      entity.attachments.forEach((a, index) => {
        if (filter && !filter(a, entity)) return;
        const searchRef = ["attached", this.base.seat, this.base.generation, slot, index].join("-");
        candidates.push({
          searchRef,
          print: this.s.instances[a.card]!.printId,
          owner: seat,
          host: slot,
        });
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
      const eligible = !filter || filter(card);
      if (!eligible && !revealAllToActor) return;
      const token = ownHand
        ? ref(this.s, seat, index)
        : [zone === "hand" ? "inspect" : zone, this.base.seat, this.base.generation, index].join(
            "-",
          );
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
        return this.groupList(selection.spec);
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
        return values.length
          ? {
              ...this.base,
              kind: "choose_option",
              options: [...values],
              ...(reason ? { reason } : {}),
              ...(targetSeat ? { targetSeat } : {}),
              ...(attackNames ? { attackNames: [...attackNames] } : {}),
            }
          : null;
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
      if (
        new Set(d.cards).size !== d.cards.length ||
        d.cards.length < (prompt.min ?? 0) ||
        d.cards.length > (prompt.max ?? 1)
      )
        throw Error("invalid script selection size");
      if (selection.kind === "entities")
        return { kind: "entities", entities: d.cards.map((key) => pick(this.entities, key)) };
      const cards = d.cards.map((key) => pick(this.cards, key));
      return selection.kind === "attachments"
        ? { kind: "attachments", host: pick(this.entities, d.cards[0]!), cards }
        : { kind: "cards", cards };
    }
    throw Error("invalid script answer");
  }
}
