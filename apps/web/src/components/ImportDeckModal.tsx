import { useEffect, useRef, useState } from "react";
import type { Format } from "@open-poke-dojo/cards/client";
import { UiIcon } from "@open-poke-dojo/ui";
import { catalog } from "../services/catalog";
import { apiClient } from "../services/apiClient";
import { useDojoStore } from "../services/dojoStore";
import { formatLabel } from "../utils/deckHelpers";

export interface ImportDeckModalProps {
  open: boolean;
  onClose: () => void;
}

export function ImportDeckModal({ open, onClose }: ImportDeckModalProps) {
  const createDeck = useDojoStore((s) => s.createDeck);
  const setRoute = useDojoStore((s) => s.setRoute);
  const showToast = useDojoStore((s) => s.showToast);

  const [name, setName] = useState("导入卡组");
  const [format, setFormat] = useState<Format>(catalog.formats[0]!);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [open]);

  if (!open) return null;

  const trimmedCode = code.trim();
  const canSubmit = !submitting && trimmedCode.length > 0;

  const handleImport = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      const { cards: parsed } = await apiClient.importDeck({
        code: trimmedCode,
        format,
      });
      createDeck(name.trim() || "导入卡组", format, parsed);
      setCode("");
      setName("导入卡组");
      onCloseRef.current();
      showToast("卡组清单代码导入成功");
      setRoute("builder");
    } catch {
      setError("卡组代码无效，或与当前卡池版本、赛制不匹配");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="导入 OPD2 卡组代码"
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
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>导入 OPD2 卡组代码</h3>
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
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="卡组名称"
          style={{
            border: "1px solid var(--line)",
            borderRadius: 10,
            padding: "9px 12px",
            fontSize: 13.5,
          }}
        />
        <select
          value={format}
          onChange={(e) => setFormat(e.target.value as Format)}
          style={{
            border: "1px solid var(--line)",
            borderRadius: 10,
            padding: "9px 12px",
            fontSize: 13.5,
          }}
        >
          {catalog.formats.map((fmt) => (
            <option key={fmt} value={fmt}>
              {formatLabel(fmt)}
            </option>
          ))}
        </select>
        <textarea
          rows={3}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="粘贴 OPD2-... 卡组代码"
          style={{
            border: "1px solid var(--line)",
            borderRadius: 10,
            padding: "9px 12px",
            fontSize: 13,
          }}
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
