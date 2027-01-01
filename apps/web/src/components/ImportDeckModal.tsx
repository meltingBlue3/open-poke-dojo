import { useEffect, useRef, useState } from "react";
import { isDeckList } from "@open-poke-dojo/cards/client";
import type { DeckCardEntry, Format } from "@open-poke-dojo/cards/client";
import { Button, ModalDialog } from "@open-poke-dojo/ui";
import { catalog, CatalogChanged, catalogScope, ensurePrintFaces } from "../services/catalog";
import { apiClient, ApiError } from "../services/apiClient";
import { useDojoStore } from "../services/dojoStore";
import {
  defaultPublicFormat,
  MAX_DECK_NAME_LENGTH,
  sanitizeDeckName,
} from "../utils/deckBuilderUtils";
import { FormatPicker } from "./FormatPicker";
import styles from "./ImportDeckModal.module.css";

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
  ) {
    throw new CatalogChanged("Import catalog changed");
  }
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

function isImportCatalogCurrent(
  result: ImportResolution,
  format: Format,
  ids: readonly string[],
  faces: Record<string, unknown>,
): boolean {
  return (
    result.catalogNamespace === catalog.catalogNamespace &&
    result.contentVersion === catalog.contentVersion &&
    (!catalog.formatRevisions || result.formatRevision === catalog.formatRevisions[format]) &&
    ids.every((id) => Boolean(faces[id]))
  );
}

function deriveImportPreviewState(
  preview: Preview | null,
  trimmedCode: string,
  format: Format,
  textList: boolean,
  submitting: boolean,
) {
  const current = preview?.code === trimmedCode && preview.format === format ? preview : null;
  const parsed = current && "result" in current ? current.result : null;
  const hint = parsed
    ? [parsed.cards.reduce((n, entry) => n + entry.count, 0) + " 张", ...parsed.substitutions].join(
        " · ",
      )
    : "";
  const issue =
    trimmedCode.length > 8192 ? "卡表过长" : current && "issue" in current ? current.issue : "";
  const retryable = Boolean(current && "issue" in current && current.retryable);
  const canSubmit = Boolean(!issue && !submitting && trimmedCode && (!textList || parsed));
  const statusText =
    issue ||
    hint ||
    (textList ? "正在核对卡表…" : "支持 OPD2 代码或 tcg.mik.moe 卡表（数量 卡名 系列 编号）");
  return { parsed, retryable, canSubmit, statusText };
}

function useImportDeckPreview(
  open: boolean,
  format: Format,
  trimmedCode: string,
  textList: boolean,
  authToken: string | null,
) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [retry, setRetry] = useState(0);
  const submitController = useRef<AbortController | null>(null);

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
                if (!controller.signal.aborted) {
                  setPreview({ code: trimmedCode, format, ...importIssue(cause, true) });
                }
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

  return {
    preview,
    error,
    setError,
    submitting,
    setSubmitting,
    triggerRetry: () => setRetry((n) => n + 1),
    submitController,
  };
}

interface ImportDeckFormProps {
  name: string;
  format: Format;
  code: string;
  statusText: string;
  retryable: boolean;
  error: string | null;
  onNameChange: (next: string) => void;
  onFormatChange: (next: Format) => void;
  onCodeChange: (next: string) => void;
  onRetry: () => void;
}

function ImportDeckForm({
  name,
  format,
  code,
  statusText,
  retryable,
  error,
  onNameChange,
  onFormatChange,
  onCodeChange,
  onRetry,
}: ImportDeckFormProps) {
  return (
    <div className={styles.body}>
      <input
        type="text"
        className="field-control"
        aria-label="卡组名称"
        maxLength={MAX_DECK_NAME_LENGTH}
        value={name}
        onChange={(e) => onNameChange(e.target.value)}
        placeholder="卡组名称"
      />
      <FormatPicker
        prefix="import-format"
        value={format}
        onChange={(next) => onFormatChange(next as Format)}
        ariaLabel="导入目标赛制"
        zIndex="calc(var(--z-modal) + 1)"
      />
      <div className={styles.statusRow} aria-live="polite">
        <span>{statusText}</span>
        {retryable && (
          <Button intent="secondary" size="sm" onClick={onRetry}>
            重试
          </Button>
        )}
      </div>
      <textarea
        className="field-control field-control-compact"
        aria-label="卡组代码或卡表"
        rows={6}
        value={code}
        onChange={(e) => onCodeChange(e.target.value)}
        placeholder="粘贴 OPD3-... 卡组代码或完整卡表"
      />
      {error && <div className={styles.error}>{error}</div>}
    </div>
  );
}

export interface ImportDeckModalProps {
  open: boolean;
  onClose: () => void;
  onImport?: (data: { name: string; format: Format; cards: DeckCardEntry[] }) => void;
  initialFormat?: Format | undefined;
}

export function ImportDeckModal({ open, onClose, initialFormat, onImport }: ImportDeckModalProps) {
  const authToken = useDojoStore((s) => s.authToken);
  const createDeck = useDojoStore((s) => s.createDeck);
  const setRoute = useDojoStore((s) => s.setRoute);
  const showToast = useDojoStore((s) => s.showToast);

  const [name, setName] = useState("导入卡组");
  const [format, setFormat] = useState<Format>(() => initialFormat ?? defaultPublicFormat());
  const [code, setCode] = useState("");
  const trimmedCode = code.trim();
  const textList = isDeckList(trimmedCode);

  useEffect(() => {
    if (open && initialFormat && catalog.formats.includes(initialFormat)) {
      setFormat(initialFormat);
    }
  }, [open, initialFormat]);

  const { preview, error, setError, submitting, setSubmitting, triggerRetry, submitController } =
    useImportDeckPreview(open, format, trimmedCode, textList, authToken);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const { parsed, retryable, canSubmit, statusText } = deriveImportPreviewState(
    preview,
    trimmedCode,
    format,
    textList,
    submitting,
  );

  const handleImport = async () => {
    if (!canSubmit || (submitController.current && !submitController.current.signal.aborted)) {
      return;
    }
    const request = new AbortController();
    submitController.current = request;
    setSubmitting(true);
    setError(null);
    try {
      const result = parsed ?? (await resolveImport(format, trimmedCode, request.signal));
      if (request.signal.aborted) return;
      const ids = result.cards.map(({ printId }) => printId);
      const faces = await ensurePrintFaces(format, ids);
      if (request.signal.aborted || useDojoStore.getState().authToken !== authToken) return;
      if (!isImportCatalogCurrent(result, format, ids, faces)) {
        setError("卡池版本已更新，请刷新页面后重新导入");
        return;
      }
      const deckName = sanitizeDeckName(name, "导入卡组");
      if (onImport) onImport({ name: deckName, format, cards: result.cards });
      else createDeck(deckName, format, result.cards);
      setCode("");
      setName("导入卡组");
      onCloseRef.current();
      showToast("卡组导入成功");
      if (!onImport) setRoute("builder");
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
    <ModalDialog
      open={open}
      portal
      size="md"
      cardClassName={styles.card}
      ariaLabel="导入卡组"
      title="导入卡组"
      closeLabel="关闭导入弹窗"
      testId="import-deck-modal"
      onClose={onClose}
      footer={
        <div className={styles.actions}>
          <Button intent="secondary" size="sm" onClick={onClose}>
            取消
          </Button>
          <Button
            intent="primary"
            size="sm"
            disabled={!canSubmit}
            onClick={() => void handleImport()}
            className={submitting ? styles.submitting : undefined}
          >
            确认导入
          </Button>
        </div>
      }
    >
      <ImportDeckForm
        name={name}
        format={format}
        code={code}
        statusText={statusText}
        retryable={retryable}
        error={error}
        onNameChange={setName}
        onFormatChange={setFormat}
        onCodeChange={(next) => {
          setError(null);
          setCode(next);
        }}
        onRetry={triggerRetry}
      />
    </ModalDialog>
  );
}
