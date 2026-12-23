import { useEffect, useRef, useState } from "react";
import { isDeckList } from "@open-poke-dojo/cards/client";
import type { Format } from "@open-poke-dojo/cards/client";
import { UiIcon } from "@open-poke-dojo/ui";
import { catalog, CatalogChanged, catalogScope, ensurePrintFaces } from "../services/catalog";
import { apiClient, ApiError } from "../services/apiClient";
import { useDojoStore } from "../services/dojoStore";
import { formatLabel } from "../utils/deckHelpers";

type ImportResolution = Awaited<ReturnType<typeof apiClient.importDeck>>;
type Preview =
  | { format: Format; code: string; result: ImportResolution }
  | { format: Format; code: string; issue: string; retryable: boolean };

async function resolveImport(format: Format, code: string, signal: AbortSignal) {
  const scope = catalogScope();
  const formatRevision = catalog.formatRevisions?.[format];
  const result = await apiClient.importDeck(
    { format, code, ...scope, ...(formatRevision ? { formatRevision } : {}) },
    signal,
  );
  if (
    result.format !== format ||
    result.catalogNamespace !== scope.catalogNamespace ||
    result.contentVersion !== scope.contentVersion ||
    (formatRevision !== undefined && result.formatRevision !== formatRevision) ||
    scope.catalogNamespace !== catalog.catalogNamespace ||
    scope.contentVersion !== catalog.contentVersion ||
    formatRevision !== catalog.formatRevisions?.[format]
  )
    throw new CatalogChanged("Import catalog changed");
  return result;
}

function importIssue(cause: unknown, isText: boolean): { issue: string; retryable: boolean } {
  if (cause instanceof ApiError && cause.status === 400) {
    if (isText && /^(?:第\d+行|卡表过长|请粘贴卡表正文)/u.test(cause.message)) {
      return { issue: cause.message, retryable: false };
    }
    return { issue: "卡组代码无效，或与当前卡池版本、赛制不匹配", retryable: false };
  }
  if (cause instanceof CatalogChanged || (cause instanceof ApiError && cause.status === 409)) {
    return { issue: "卡池版本已更新，请刷新页面后重新导入", retryable: false };
  }
  return { issue: "无法核对卡表，请检查服务连接后重试", retryable: true };
}

export interface ImportDeckModalProps {
  open: boolean;
  onClose: () => void;
}

export function ImportDeckModal({ open, onClose }: ImportDeckModalProps) {
  const authToken = useDojoStore((s) => s.authToken);
  const createDeck = useDojoStore((s) => s.createDeck);
  const setRoute = useDojoStore((s) => s.setRoute);
  const showToast = useDojoStore((s) => s.showToast);

  const [name, setName] = useState("导入卡组");
  const [format, setFormat] = useState<Format>(catalog.formats[0]!);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [retry, setRetry] = useState(0);
  const submitController = useRef<AbortController | null>(null);
  const trimmedCode = code.trim();
  const textList = isDeckList(trimmedCode);
  // Resolve only the pasted list. Results stay in this dialog, not in a
  // shared query cache. A late answer for a different input cannot be used.
  useEffect(() => {
    setPreview(null);
    setError(null);
    setSubmitting(false);
    const controller = new AbortController();
    const timer =
      open && textList && trimmedCode.length <= 8192
        ? window.setTimeout(() => {
            void resolveImport(format, trimmedCode, controller.signal).then(
              (result) => {
                if (!controller.signal.aborted) setPreview({ code: trimmedCode, format, result });
              },
              (cause: unknown) => {
                if (!controller.signal.aborted)
                  setPreview({ code: trimmedCode, format, ...importIssue(cause, true) });
              },
            );
          }, 220)
        : undefined;
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      submitController.current?.abort();
    };
  }, [open, trimmedCode, textList, format, retry, authToken]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [open]);

  if (!open) return null;

  const current = preview?.code === trimmedCode && preview.format === format ? preview : null;
  const parsed = current && "result" in current ? current.result : null;
  const hint = parsed
    ? [parsed.cards.reduce((n, entry) => n + entry.count, 0) + " 张", ...parsed.substitutions].join(
        " · ",
      )
    : "";
  const issue =
    trimmedCode.length > 8192 ? "卡表过长" : current && "issue" in current ? current.issue : "";
  const canSubmit = Boolean(!issue && !submitting && trimmedCode && (!textList || parsed));

  const handleImport = async () => {
    if (!canSubmit || (submitController.current && !submitController.current.signal.aborted))
      return;
    const request = new AbortController();
    submitController.current = request;
    setSubmitting(true);
    setError(null);
    try {
      const result = parsed ?? (await resolveImport(format, trimmedCode, request.signal));
      if (request.signal.aborted) return;
      const ids = result.cards.map(({ printId }) => printId);
      const faces = await ensurePrintFaces(format, ids);
      if (request.signal.aborted) return;
      if (useDojoStore.getState().authToken !== authToken) return;
      if (
        result.catalogNamespace !== catalog.catalogNamespace ||
        result.contentVersion !== catalog.contentVersion ||
        (catalog.formatRevisions && result.formatRevision !== catalog.formatRevisions[format]) ||
        ids.some((id) => !faces[id])
      ) {
        setError("卡池版本已更新，请刷新页面后重新导入");
        return;
      }
      createDeck(name.trim() || "导入卡组", format, result.cards);
      setCode("");
      setName("导入卡组");
      onCloseRef.current();
      showToast("卡组导入成功");
      setRoute("builder");
    } catch (cause) {
      if (!request.signal.aborted) setError(importIssue(cause, textList).issue);
    } finally {
      if (submitController.current === request) {
        submitController.current = null;
        if (!request.signal.aborted) setSubmitting(false);
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="导入卡组"
      data-testid="import-deck-modal"
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        backgroundColor: "rgba(15,25,45,0.6)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(92vw, 460px)",
          maxHeight: "90dvh",
          overflowY: "auto",
          backgroundColor: "var(--surface)",
          borderRadius: 20,
          padding: 20,
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>导入卡组</h3>
          <button
            type="button"
            aria-label="关闭导入弹窗"
            onClick={onClose}
            style={{ border: "none", background: "none", cursor: "pointer", color: "var(--ink2)" }}
          >
            <UiIcon name="close" size={18} />
          </button>
        </div>
        <input
          type="text"
          className="field-control"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="卡组名称"
        />
        <select
          className="field-control"
          value={format}
          onChange={(e) => setFormat(e.target.value as Format)}
        >
          {catalog.formats.map((fmt) => (
            <option key={fmt} value={fmt}>
              {formatLabel(fmt)}
            </option>
          ))}
        </select>
        <div style={{ fontSize: 13 }} aria-live="polite">
          {issue ||
            hint ||
            (textList
              ? "正在核对卡表…"
              : "支持 OPD2 代码或 tcg.mik.moe 卡表（数量 卡名 系列 编号）")}
          {current && "issue" in current && current.retryable && (
            <button type="button" onClick={() => setRetry((n) => n + 1)}>
              重试
            </button>
          )}
        </div>
        <textarea
          className="field-control field-control-compact"
          aria-label="卡组代码或卡表"
          rows={6}
          value={code}
          onChange={(e) => {
            setError(null);
            setCode(e.target.value);
          }}
          placeholder="粘贴 OPD2-... 卡组代码或完整卡表"
        />
        {error && (
          <div style={{ color: "var(--coral-d)", fontSize: 12, fontWeight: 700 }}>{error}</div>
        )}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              border: "1px solid var(--line)",
              borderRadius: 10,
              padding: "8px 14px",
              backgroundColor: "var(--surface)",
              cursor: "pointer",
            }}
          >
            取消
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => void handleImport()}
            style={{
              border: "none",
              borderRadius: 10,
              padding: "8px 16px",
              backgroundColor: canSubmit ? "var(--yellow)" : "var(--line)",
              color: canSubmit ? "var(--navy)" : "var(--ink3)",
              fontWeight: 900,
              cursor: submitting ? "wait" : canSubmit ? "pointer" : "not-allowed",
            }}
          >
            确认导入
          </button>
        </div>
      </div>
    </div>
  );
}
