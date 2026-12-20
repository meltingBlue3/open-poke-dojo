import * as P from "@open-poke-dojo/protocol/client";
import { io } from "socket.io-client";

const messages = {
  MATCH_UNAVAILABLE: "无法建立本局，请刷新并重新选择卡组。",
  START_UNCONFIRMED: "正在确认开局，请用原请求重试。",
  CATALOG_CHANGED: "目录已更新，请刷新目录并重新确认卡组。",
  DECK_CHANGED: "卡组已有更新，请刷新后重新打开。",
  INVALID_SHARE: "无法确认分享码的来源。旧版分享码请在验证版中查看。",
  CATALOG_CLOSED: "当前没有可用的演练目录，已有对局仍可按原版读取。",
};
export class RequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(
      Object.hasOwn(messages, code)
        ? messages[code as keyof typeof messages]
        : status === 401
          ? "会话已过期，请重新进入。"
          : status === 403
            ? "当前账号无权读取这个视角。"
            : status === 409
              ? "对局暂时无法读取，请稍后重试。"
              : "操作未完成，请检查连接并重试。",
    );
  }
}
export function message(e: unknown) {
  return e instanceof RequestError ? e.message : "暂时无法连接演练服务，请重试。";
}

export type Session = ReturnType<typeof P.RehearsalSessionSchema.parse>;
export type Observer = "A" | "B" | "spectator";
export type MatchList = ReturnType<typeof P.MirrorMatchesSchema.parse>;
export type Replay = ReturnType<typeof P.MirrorReplaySchema.parse>;
type Reader<T> = { parse: (input: unknown) => T };
async function request<T>(
  token: string,
  path: string,
  reader: Reader<T>,
  method = "GET",
  body?: object,
) {
  const response = await fetch("/api/v2/" + path, {
    method,
    cache: "no-store",
    headers: {
      "X-OPD-Protocol": "2",
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data: unknown = await response.json();
  if (!response.ok)
    throw new RequestError(response.status, (data as { error?: string })?.error ?? "");
  return reader.parse(data);
}

export const signIn = () => request("", "guest", P.RehearsalSessionSchema, "POST", {});
export function client(token: string) {
  const ask = <T>(path: string, schema: Reader<T>, method = "GET", body?: object) =>
    request(token, path, schema, method, body);
  return {
    catalog: () => ask("catalog?format=standard&mode=solo_mirror", P.PublicCatalogSchema),
    decks: () => ask("decks", P.DeckListV2Schema),
    check: (deck: P.DeckShareV2) => ask("decks/validate", P.DeckCheckSchema, "POST", deck),
    importShare: (ref: P.CatalogRef, code: string) =>
      ask("decks/import", P.ImportedDeckV2Schema, "POST", { ref, code }),
    save: (draft: P.DeckShareV2 & { name: string }, original?: P.DeckRecordV2) =>
      original
        ? ask("decks/" + original.id, P.DeckRecordV2Schema, "PUT", {
            ...draft,
            expectedDeckRevision: original.deckRevision,
          })
        : ask("decks", P.DeckRecordV2Schema, "POST", draft),
    remove: (deck: P.DeckRecordV2) =>
      ask("decks/" + deck.id, P.DeleteDeckResponseSchema, "DELETE", {
        expectedDeckRevision: deck.deckRevision,
      }),
    matches: () => ask("matches", P.MirrorMatchesSchema),
    start: (intent: P.MirrorStart) => ask("matches", P.MirrorViewSchema, "POST", intent),
    async view(matchId: string, as: Observer) {
      const page = await ask("matches/" + matchId + "?as=" + as, P.MirrorViewSchema);
      const role = page.envelope.observerRole;
      if (
        page.envelope.matchId !== matchId ||
        (role.role === "player" ? role.seat : role.role) !== as
      )
        throw Error("Unexpected observer");
      return page;
    },
    replay: async (matchId: string) => {
      const replay = await ask("matches/" + matchId + "/replay", P.MirrorReplaySchema);
      if (replay.result.matchId !== matchId) throw Error("Unexpected replay");
      return replay;
    },
    submit: (seat: "A" | "B", command: P.ClientCommandEnvelope) =>
      ask("matches/" + command.matchId + "/commands", P.BattleAckSchema, "POST", { seat, command }),
    concede: (id: string, seat: "A" | "B") =>
      ask("matches/" + id + "/concede", P.MatchResultSummarySchema, "POST", { seat }),
    subscribe: (matchId: string, as: Observer, refresh: () => void, offline: () => void) => {
      const socket = io({
        transports: ["websocket"],
        forceNew: true,
        auth: { protocolVersion: 2, token, matchId, as },
      });
      socket
        .on("connect", refresh)
        .on("battle:changed", refresh)
        .on("disconnect", offline)
        .on("connect_error", offline);
      return () => {
        socket.removeAllListeners();
        socket.disconnect();
      };
    },
  };
}
export type Client = ReturnType<typeof client>;
